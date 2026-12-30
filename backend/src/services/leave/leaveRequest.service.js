import sql from "mssql";
import {
  calculateWorkingDays,
  getActiveHolidayDates,
  normalizeDate,
} from "./leaveHoliday.service.js";
import {
  calculatePendingWorkingDaysForYear,
  getPendingDaysForYear,
} from "./leavePending.service.js";
import { sendLeaveRequestNotificationEmail } from "../email.service.js";

export {
  calculatePendingWorkingDaysForYear,
  calculateWorkingDays,
};

export const getWorkingDaysByYear = (
  startDate,
  endDate,
  holidayDates = new Set()
) => {
  const startString = normalizeDate(startDate);
  const endString = normalizeDate(endDate);

  const start = new Date(`${startString}T00:00:00.000Z`);
  const end = new Date(`${endString}T00:00:00.000Z`);

  if (start > end) {
    throw new Error("Invalid leave date range");
  }

  const yearlyDays = [];

  for (
    let year = start.getUTCFullYear();
    year <= end.getUTCFullYear();
    year++
  ) {
    const yearStart = new Date(Date.UTC(year, 0, 1));
    const yearEnd = new Date(Date.UTC(year, 11, 31));

    const rangeStart = start > yearStart ? start : yearStart;
    const rangeEnd = end < yearEnd ? end : yearEnd;

    const totalDays = calculateWorkingDays(
      rangeStart.toISOString().slice(0, 10),
      rangeEnd.toISOString().slice(0, 10),
      holidayDates
    );

    if (totalDays > 0) {
      yearlyDays.push({
        leave_year: year,
        total_days: totalDays,
      });
    }
  }

  return yearlyDays;
};

export const calculateApprovalWorkingDays = (
  startDate,
  endDate,
  holidayDates = new Set()
) => {
  const yearlyDays = getWorkingDaysByYear(
    startDate,
    endDate,
    holidayDates
  );
  const totalDays = yearlyDays.reduce(
    (total, item) => total + item.total_days,
    0
  );

  if (totalDays === 0) {
    throw new Error("The selected date range contains no working days");
  }

  return { totalDays, yearlyDays };
};

const resolveLeaveDateSelection = (leaveData) => {
  const durationMode = leaveData.duration_mode === "single_day"
    ? "single_day"
    : "date_range";

  if (durationMode === "single_day") {
    const selectedDate = leaveData.date ?? leaveData.start_date;

    if (!selectedDate) {
      throw new Error("Date is required for single-day leave requests");
    }

    const dayType = leaveData.day_type === "half_day"
      ? "half_day"
      : "full_day";
    const halfDayPeriod = leaveData.half_day_period ?? null;

    if (
      dayType === "half_day" &&
      !["morning", "afternoon"].includes(String(halfDayPeriod))
    ) {
      throw new Error(
        "Half-day period must be selected as morning or afternoon"
      );
    }

    const normalizedDate = normalizeDate(selectedDate);

    return {
      durationMode,
      dayType,
      halfDayPeriod,
      normalizedStartDate: normalizedDate,
      normalizedEndDate: normalizedDate,
    };
  }

  return {
    durationMode,
    dayType: null,
    halfDayPeriod: null,
    normalizedStartDate: normalizeDate(leaveData.start_date),
    normalizedEndDate: normalizeDate(leaveData.end_date),
  };
};

const calculateRequestedDaysBreakdown = ({
  normalizedStartDate,
  normalizedEndDate,
  durationMode,
  dayType,
  holidayDates,
}) => {
  if (durationMode === "single_day" && dayType === "half_day") {
    const workingDays = calculateWorkingDays(
      normalizedStartDate,
      normalizedEndDate,
      holidayDates
    );

    if (workingDays === 0) {
      throw new Error("The selected date range contains no working days");
    }

    return {
      totalDays: 0.5,
      yearlyDays: [
        {
          leave_year: Number(normalizedStartDate.slice(0, 4)),
          total_days: 0.5,
        },
      ],
    };
  }

  const totalDays = calculateWorkingDays(
    normalizedStartDate,
    normalizedEndDate,
    holidayDates
  );

  if (totalDays === 0) {
    throw new Error("The selected date range contains no working days");
  }

  return {
    totalDays,
    yearlyDays: getWorkingDaysByYear(
      normalizedStartDate,
      normalizedEndDate,
      holidayDates
    ),
  };
};

const isNoPayLeaveType = (leaveType) => {
  const leaveTypeCode = String(leaveType.leave_type_code ?? "")
    .trim()
    .toUpperCase();
  const leaveTypeName = String(leaveType.leave_type_name ?? "")
    .trim()
    .toUpperCase();
  const isPaid = leaveType.is_paid === true || leaveType.is_paid === 1;
  const maxDays = Number(leaveType.max_days ?? 0);

  return (
    leaveTypeCode === "NO_PAY" &&
    leaveTypeName.includes("NO PAY") &&
    !isPaid &&
    maxDays === 0
  );
};

// Lock and retrieve the employee's balance for a specific year.
const getLockedLeaveBalance = async (
  transaction,
  emp_id,
  leave_type_id,
  leave_year
) => {
  const request = new sql.Request(transaction);

  request.input("emp_id", sql.Int, emp_id);
  request.input("leave_type_id", sql.Int, leave_type_id);
  request.input("leave_year", sql.Int, leave_year);

  const result = await request.query(`
    SELECT
      allocated_days,
      carried_forward_days,
      used_days
    FROM LEAVE_EmployeeBalance WITH (UPDLOCK, HOLDLOCK)
    WHERE emp_id = @emp_id
      AND leave_type_id = @leave_type_id
      AND leave_year = @leave_year
  `);

  if (result.recordset.length === 0) {
    throw new Error(
      `No leave balance found for leave type ${leave_type_id} in ${leave_year}`
    );
  }

  return result.recordset[0];
};

const assertNoOverlappingLeaveRequest = async ({
  transaction,
  emp_id,
  start_date,
  end_date,
  exclude_leave_request_id = null,
}) => {
  const request = new sql.Request(transaction);

  request.input("emp_id", sql.Int, emp_id);
  request.input("start_date", sql.Date, start_date);
  request.input("end_date", sql.Date, end_date);
  request.input("exclude_leave_request_id", sql.Int, exclude_leave_request_id);

  const result = await request.query(`
    SELECT TOP (1)
      leave_request_id
    FROM LEAVE_Request WITH (UPDLOCK, HOLDLOCK)
    WHERE emp_id = @emp_id
      AND is_active = 1
      AND status IN ('Pending', 'Approved')
      AND (
        @exclude_leave_request_id IS NULL
        OR leave_request_id <> @exclude_leave_request_id
      )
      AND start_date <= @end_date
      AND end_date >= @start_date
  `);

  if (result.recordset.length > 0) {
    throw new Error(
      "An overlapping leave request already exists for the selected date range."
    );
  }
};

export const getAllLeaveRequests = async (user) => {
  const request = new sql.Request();

  request.input("emp_id", sql.Int, user.emp_id);
  request.input("role_id", sql.Int, user.role_id);

  const result = await request.query(`
    SELECT
      lr.leave_request_id,
      lr.emp_id,
      e.emp_code,
      e.first_name,
      e.last_name,

      lr.leave_type_id,
      lt.leave_type_name,

      lr.start_date,
      lr.end_date,
      lr.duration_mode,
      lr.day_type,
      lr.half_day_period,
      lr.total_days,
      lr.reason,
      lr.status,

      lr.action_by,
      approver.first_name AS action_by_first_name,
      approver.last_name AS action_by_last_name,

      lr.action_at,
      lr.comment,
      lr.created_at,
      lr.updated_at

    FROM LEAVE_Request lr

    INNER JOIN EMP_Emp e
      ON lr.emp_id = e.emp_id

    INNER JOIN LEAVE_LeaveType lt
      ON lr.leave_type_id = lt.leave_type_id

    LEFT JOIN EMP_Emp approver
      ON lr.action_by = approver.emp_id

    WHERE
      lr.is_active = 1
      AND
      (
        @role_id = 1
        OR
        lr.emp_id = @emp_id
        OR
        (
          @role_id = 2
          AND e.supervisor_id = @emp_id
        )
      )

    ORDER BY lr.created_at DESC;
  `);

  return result.recordset;
};

export const getLeaveRequestByID = async (leave_request_id, user) => {
  const request = new sql.Request();

  request.input("leave_request_id", sql.Int, leave_request_id);
  request.input("emp_id", sql.Int, user.emp_id);
  request.input("role_id", sql.Int, user.role_id);

  const result = await request.query(`
    SELECT
      lr.leave_request_id,
      lr.emp_id,
      e.emp_code,
      e.first_name,
      e.last_name,

      lr.leave_type_id,
      lt.leave_type_name,

      lr.start_date,
      lr.end_date,
      lr.duration_mode,
      lr.day_type,
      lr.half_day_period,
      lr.total_days,
      lr.reason,
      lr.status,

      lr.action_by,
      approver.first_name AS action_by_first_name,
      approver.last_name AS action_by_last_name,

      lr.action_at,
      lr.comment,

      lr.created_at,
      lr.updated_at

    FROM LEAVE_Request lr

    INNER JOIN EMP_Emp e
      ON lr.emp_id = e.emp_id

    INNER JOIN LEAVE_LeaveType lt
      ON lr.leave_type_id = lt.leave_type_id

    LEFT JOIN EMP_Emp approver
      ON lr.action_by = approver.emp_id

    WHERE
      lr.leave_request_id = @leave_request_id
      AND lr.is_active = 1
      AND
      (
        @role_id = 1
        OR
        lr.emp_id = @emp_id
        OR
        (
          @role_id = 2
          AND e.supervisor_id = @emp_id
        )
      );
  `);

  return result.recordset[0] || null;
};

export const getLeaveRequestsByEmployeeID = async (emp_id, user) => {
  const request = new sql.Request();

  request.input("target_emp_id", sql.Int, emp_id);
  request.input("emp_id", sql.Int, user.emp_id);
  request.input("role_id", sql.Int, user.role_id);

  const result = await request.query(`
    SELECT
      lr.leave_request_id,
      lr.emp_id,
      e.emp_code,
      e.first_name,
      e.last_name,

      lr.leave_type_id,
      lt.leave_type_name,

      lr.start_date,
      lr.end_date,
      lr.duration_mode,
      lr.day_type,
      lr.half_day_period,
      lr.total_days,
      lr.reason,
      lr.status,

      lr.action_by,
      approver.first_name AS action_by_first_name,
      approver.last_name AS action_by_last_name,

      lr.action_at,
      lr.comment,
      lr.created_at,
      lr.updated_at

    FROM LEAVE_Request lr

    INNER JOIN EMP_Emp e
      ON lr.emp_id = e.emp_id

    INNER JOIN LEAVE_LeaveType lt
      ON lr.leave_type_id = lt.leave_type_id

    LEFT JOIN EMP_Emp approver
      ON lr.action_by = approver.emp_id

    WHERE
      lr.emp_id = @target_emp_id
      AND lr.is_active = 1
      AND
      (
        @role_id = 1
        OR
        lr.emp_id = @emp_id
        OR
        (
          @role_id = 2
          AND e.supervisor_id = @emp_id
        )
      )

    ORDER BY lr.created_at DESC;
  `);

  return result.recordset;
};

export const getCurrentMonthLeaveSummary = async (user, employeeId = null) => {
  const request = new sql.Request();

  request.input("emp_id", sql.Int, user.emp_id);
  request.input("role_id", sql.Int, user.role_id);
  request.input("target_emp_id", sql.Int, employeeId);

  const result = await request.query(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN LOWER(lr.status) = 'pending' THEN 1 ELSE 0 END) AS pending,
      SUM(CASE WHEN LOWER(lr.status) = 'approved' THEN 1 ELSE 0 END) AS approved,
      SUM(CASE WHEN LOWER(lr.status) = 'rejected' THEN 1 ELSE 0 END) AS rejected
    FROM LEAVE_Request lr

    INNER JOIN EMP_Emp e
      ON lr.emp_id = e.emp_id

    WHERE
      lr.is_active = 1
      AND
      (
        @role_id = 1
        OR
        lr.emp_id = @emp_id
        OR
        (
          @role_id = 2
          AND e.supervisor_id = @emp_id
        )
      )
      AND
      (
        @target_emp_id IS NULL
        OR lr.emp_id = @target_emp_id
      );
  `);

  const summary = result.recordset[0] ?? {};

  return {
    total: Number(summary.total ?? 0),
    pending: Number(summary.pending ?? 0),
    approved: Number(summary.approved ?? 0),
    rejected: Number(summary.rejected ?? 0),
  };
};

export const getEmployeesOnLeaveToday = async (user, employeeId = null) => {
  const request = new sql.Request();

  request.input("emp_id", sql.Int, user.emp_id);
  request.input("role_id", sql.Int, user.role_id);
  request.input("target_emp_id", sql.Int, employeeId);

  const result = await request.query(`
    SELECT
      lr.leave_request_id,
      lr.emp_id,
      e.emp_code,
      e.first_name,
      e.last_name,
      lt.leave_type_name,
      lr.start_date,
      lr.end_date
    FROM LEAVE_Request lr

    INNER JOIN EMP_Emp e
      ON lr.emp_id = e.emp_id

    INNER JOIN LEAVE_LeaveType lt
      ON lr.leave_type_id = lt.leave_type_id

    WHERE
      LOWER(lr.status) = 'approved'
      AND lr.is_active = 1
      AND CAST(lr.start_date AS DATE) <= CAST(GETDATE() AS DATE)
      AND CAST(lr.end_date AS DATE) >= CAST(GETDATE() AS DATE)
      AND (@target_emp_id IS NULL OR lr.emp_id = @target_emp_id)
      AND
      (
        @role_id = 1
        OR
        lr.emp_id = @emp_id
        OR
        (
          @role_id = 2
          AND e.supervisor_id = @emp_id
        )
      )
    ORDER BY e.first_name, e.last_name;
  `);

  return result.recordset;
};

export const createLeaveRequest = async (leaveData, user) => {
  const {
    emp_id,
    leave_type_id,
    reason,
  } = leaveData;

  const loggedInEmpId = Number(user.emp_id);
  const requestedEmpId =
    emp_id === undefined || emp_id === null ? null : Number(emp_id);
  const leaveTypeId = Number(leave_type_id);

  if (!Number.isInteger(loggedInEmpId) || loggedInEmpId <= 0) {
    throw new Error("Invalid logged-in employee");
  }

  let targetEmpId = loggedInEmpId;

  if (requestedEmpId !== null) {
    if (!Number.isInteger(requestedEmpId) || requestedEmpId <= 0) {
      throw new Error("Invalid employee");
    }

    if (Number(user.role_id) !== 1 && requestedEmpId !== loggedInEmpId) {
      throw new Error("You can only create leave requests for yourself");
    }

    targetEmpId = requestedEmpId;
  }

  if (!Number.isInteger(leaveTypeId) || leaveTypeId <= 0) {
    throw new Error("Invalid leave type");
  }

  const dateSelection = resolveLeaveDateSelection(leaveData);
  const normalizedStartDate = dateSelection.normalizedStartDate;
  const normalizedEndDate = dateSelection.normalizedEndDate;
  const durationMode = dateSelection.durationMode;
  const dayType = dateSelection.dayType;
  const halfDayPeriod =
    dateSelection.dayType === "half_day"
      ? dateSelection.halfDayPeriod
      : null;

  const transaction = new sql.Transaction();
  let transactionStarted = false;

  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    transactionStarted = true;

    const firstLeaveYear = Number(normalizedStartDate.slice(0, 4));
    const lastLeaveYear = Number(normalizedEndDate.slice(0, 4));
    const holidayDates = await getActiveHolidayDates(
      `${firstLeaveYear}-01-01`,
      `${lastLeaveYear}-12-31`,
      transaction
    );

    const { totalDays, yearlyDays } = calculateRequestedDaysBreakdown({
      normalizedStartDate,
      normalizedEndDate,
      durationMode: dateSelection.durationMode,
      dayType: dateSelection.dayType,
      holidayDates
    });

    // Verify employee exists and is active.
    const employeeRequest = new sql.Request(transaction);

    employeeRequest.input("emp_id", sql.Int, targetEmpId);

    const employeeResult = await employeeRequest.query(`
      SELECT
        e.emp_id,
        e.is_active,
        e.first_name,
        e.last_name,
        e.supervisor_id,
        supervisor.first_name AS supervisor_first_name,
        supervisor.last_name AS supervisor_last_name,
        supervisor.email_1 AS supervisor_email
      FROM EMP_Emp e
      LEFT JOIN EMP_Emp supervisor
        ON e.supervisor_id = supervisor.emp_id
      WHERE e.emp_id = @emp_id
    `);

    if (employeeResult.recordset.length === 0) {
      throw new Error("Employee not found");
    }

    if (!employeeResult.recordset[0].is_active) {
      throw new Error("Employee account is inactive");
    }

    // Get leave type information.
    const leaveTypeRequest = new sql.Request(transaction);

    leaveTypeRequest.input("leave_type_id", sql.Int, leaveTypeId);

    const leaveTypeResult = await leaveTypeRequest.query(`
      SELECT
        leave_type_id,
        leave_type_name,
        leave_type_code,
        max_days,
        is_paid,
        carry_forward,
        carry_forward_days,
        is_active
      FROM LEAVE_LeaveType
      WHERE leave_type_id = @leave_type_id
    `);

    if (leaveTypeResult.recordset.length === 0) {
      throw new Error("Leave type not found");
    }

    const leaveType = leaveTypeResult.recordset[0];

    if (!leaveType.is_active) {
      throw new Error("Leave type is inactive");
    }

    await assertNoOverlappingLeaveRequest({
      transaction,
      emp_id: targetEmpId,
      start_date: normalizedStartDate,
      end_date: normalizedEndDate,
    });

    if (!isNoPayLeaveType(leaveType)) {
      // Validate balance separately for every calendar year.
      for (const item of yearlyDays) {
        const balance = await getLockedLeaveBalance(
          transaction,
          targetEmpId,
          leaveTypeId,
          item.leave_year
        );

        const pendingDays = await getPendingDaysForYear(
          {
            executor: transaction,
            emp_id: targetEmpId,
            leave_type_id: leaveTypeId,
            leave_year: item.leave_year,
            holidayDates,
          }
        );

        const availableDays =
          Number(balance.allocated_days || 0) +
          Number(balance.carried_forward_days || 0) -
          Number(balance.used_days || 0) -
          pendingDays;

        if (item.total_days > availableDays) {
          throw new Error(
            `Insufficient leave balance for ${item.leave_year}. ` +
            `You have ${Math.max(0, availableDays)} days available, ` +
            `but requested ${item.total_days} days.`
          );
        }
      }
    }

    // Insert leave request.
    const insertRequest = new sql.Request(transaction);

    insertRequest.input("emp_id", sql.Int, targetEmpId);
    insertRequest.input("leave_type_id", sql.Int, leaveTypeId);
    insertRequest.input("start_date", sql.Date, normalizedStartDate);
    insertRequest.input("end_date", sql.Date, normalizedEndDate);
    insertRequest.input("duration_mode", sql.VarChar(20), durationMode);
    insertRequest.input("day_type", sql.VarChar(20), dayType);
    insertRequest.input("half_day_period", sql.VarChar(20), halfDayPeriod);
    insertRequest.input("total_days", sql.Decimal(5, 2), totalDays);
    insertRequest.input("reason", sql.VarChar(500), reason || null);

    const insertResult = await insertRequest.query(`
      INSERT INTO LEAVE_Request (
        emp_id,
        leave_type_id,
        start_date,
        end_date,
        duration_mode,
        day_type,
        half_day_period,
        total_days,
        reason
      )
      OUTPUT
        INSERTED.leave_request_id,
        INSERTED.emp_id,
        INSERTED.leave_type_id,
        INSERTED.start_date,
        INSERTED.end_date,
        INSERTED.duration_mode,
        INSERTED.day_type,
        INSERTED.half_day_period,
        INSERTED.total_days,
        INSERTED.reason,
        INSERTED.status,
        INSERTED.action_by,
        INSERTED.action_at,
        INSERTED.comment,
        INSERTED.created_at,
        INSERTED.updated_at
      VALUES (
        @emp_id,
        @leave_type_id,
        @start_date,
        @end_date,
        @duration_mode,
        @day_type,
        @half_day_period,
        @total_days,
        @reason
      )
    `);

    const leaveRequest = insertResult.recordset[0];

    // Insert submission history.
    const historyRequest = new sql.Request(transaction);

    historyRequest.input(
      "leave_request_id",
      sql.Int,
      leaveRequest.leave_request_id
    );

    historyRequest.input("action_by", sql.Int, loggedInEmpId);

    historyRequest.input(
      "comments",
      sql.VarChar(500),
      reason || null
    );

    await historyRequest.query(`
      INSERT INTO LEAVE_RequestHistory (
        leave_request_id,
        action,
        action_by,
        comments
      )
      VALUES (
        @leave_request_id,
        'Submitted',
        @action_by,
        @comments
      )
    `);

    await transaction.commit();

    const employee = employeeResult.recordset[0];
    const supervisorEmail = String(employee.supervisor_email ?? "").trim();

    if (supervisorEmail) {
      const employeeName = [employee.first_name, employee.last_name]
        .filter(Boolean)
        .join(" ")
        .trim();
      const supervisorName = [
        employee.supervisor_first_name,
        employee.supervisor_last_name,
      ]
        .filter(Boolean)
        .join(" ")
        .trim();

      try {
        await sendLeaveRequestNotificationEmail({
          to: supervisorEmail,
          supervisorName,
          employeeName,
          leaveTypeName: leaveType.leave_type_name,
          startDate: normalizedStartDate,
          endDate: normalizedEndDate,
          totalDays,
          reason: reason || "",
          leaveRequestId: leaveRequest.leave_request_id,
        });
      } catch (notificationError) {
        console.error(
          "Leave request created but supervisor notification failed:",
          {
            leave_request_id: leaveRequest.leave_request_id,
            emp_id: loggedInEmpId,
            requested_for_emp_id: targetEmpId,
            supervisor_email: supervisorEmail,
            error: notificationError,
          }
        );
      }
    } else {
      console.warn("Leave request created without supervisor notification email", {
        leave_request_id: leaveRequest.leave_request_id,
        emp_id: loggedInEmpId,
        requested_for_emp_id: targetEmpId,
      });
    }

    return leaveRequest;

  } catch (error) {
    if (transactionStarted) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error("Leave creation rollback failed:", rollbackError);
      }
    }

    throw error;
  }
};

export const deleteLeaveRequest = async (leave_request_id, user) => {
  const emp_id = Number(user.emp_id);

  if (!Number.isInteger(emp_id) || emp_id <= 0) {
    throw new Error("Invalid logged-in employee");
  }

  const transaction = new sql.Transaction();
  let transactionStarted = false;

  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    transactionStarted = true;

    const lockRequest = new sql.Request(transaction);
    lockRequest.input("leave_request_id", sql.Int, leave_request_id);

    const existingResult = await lockRequest.query(`
      SELECT
        lr.leave_request_id,
        lr.emp_id,
        lr.status,
        lr.is_active,
        lr.leave_type_id,
        lr.start_date,
        lr.end_date,
        lr.duration_mode,
        lr.day_type,
        lr.half_day_period,
        lr.total_days,
        lr.reason,
        lr.action_by,
        lr.action_at,
        lr.comment,
        lr.created_at,
        lr.updated_at
      FROM LEAVE_Request lr WITH (UPDLOCK, HOLDLOCK)
      WHERE lr.leave_request_id = @leave_request_id
    `);

    if (existingResult.recordset.length === 0) {
      throw new Error("Leave request not found");
    }

    const existingRequest = existingResult.recordset[0];

    if (Number(existingRequest.emp_id) !== emp_id) {
      throw new Error("You can only delete your own leave requests");
    }

    if (!existingRequest.is_active) {
      throw new Error("Leave request has already been deleted");
    }

    if (existingRequest.status !== "Pending") {
      throw new Error(
        `Leave request cannot be deleted because it is already ${existingRequest.status}`
      );
    }

    const updateRequest = new sql.Request(transaction);

    updateRequest.input("leave_request_id", sql.Int, leave_request_id);

    const updateResult = await updateRequest.query(`
      UPDATE LEAVE_Request
      SET is_active = 0
      WHERE leave_request_id = @leave_request_id
        AND status = 'Pending'
        AND is_active = 1
    `);

    if (updateResult.rowsAffected[0] !== 1) {
      throw new Error("Leave request has already been processed");
    }

    await transaction.commit();

    return existingRequest;
  } catch (error) {
    if (transactionStarted) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error("Leave deletion rollback failed:", rollbackError);
      }
    }

    throw error;
  }
};

export const updateLeaveRequest = async (
  leave_request_id,
  leaveData,
  user
) => {
  const {
    leave_type_id,
    reason,
  } = leaveData;

  const emp_id = Number(user.emp_id);
  const leaveTypeId = Number(leave_type_id);

  if (!Number.isInteger(emp_id) || emp_id <= 0) {
    throw new Error("Invalid logged-in employee");
  }

  if (!Number.isInteger(leaveTypeId) || leaveTypeId <= 0) {
    throw new Error("Invalid leave type");
  }

  const transaction = new sql.Transaction();
  let transactionStarted = false;

  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    transactionStarted = true;

    const lockRequest = new sql.Request(transaction);
    lockRequest.input("leave_request_id", sql.Int, leave_request_id);
    const existingResult = await lockRequest.query(`
      SELECT
        lr.leave_request_id,
        lr.emp_id,
        lr.status,
        lr.is_active
      FROM LEAVE_Request lr WITH (UPDLOCK, HOLDLOCK)
      WHERE lr.leave_request_id = @leave_request_id
    `);

    if (existingResult.recordset.length === 0) {
      throw new Error("Leave request not found");
    }

    const existingRequest = existingResult.recordset[0];
    if (Number(existingRequest.emp_id) !== emp_id) {
      throw new Error("You can only edit your own leave requests");
    }

    if (existingRequest.status !== "Pending") {
      throw new Error(
        `Leave request cannot be edited because it is already ${existingRequest.status}`
      );
    }

    if (!existingRequest.is_active) {
      throw new Error("Leave request has already been deleted");
    }

    const dateSelection = resolveLeaveDateSelection(leaveData);
    const normalizedStartDate = dateSelection.normalizedStartDate;
    const normalizedEndDate = dateSelection.normalizedEndDate;
    const durationMode = dateSelection.durationMode;
    const dayType = dateSelection.dayType;
    const halfDayPeriod =
      dateSelection.dayType === "half_day"
        ? dateSelection.halfDayPeriod
        : null;

    const firstLeaveYear = Number(normalizedStartDate.slice(0, 4));
    const lastLeaveYear = Number(normalizedEndDate.slice(0, 4));
    const holidayDates = await getActiveHolidayDates(
      `${firstLeaveYear}-01-01`,
      `${lastLeaveYear}-12-31`,
      transaction
    );

    const { totalDays, yearlyDays } = calculateRequestedDaysBreakdown({
      normalizedStartDate,
      normalizedEndDate,
      durationMode: dateSelection.durationMode,
      dayType: dateSelection.dayType,
      holidayDates
    });

    const leaveTypeRequest = new sql.Request(transaction);
    leaveTypeRequest.input("leave_type_id", sql.Int, leaveTypeId);
    const leaveTypeResult = await leaveTypeRequest.query(`
      SELECT
        leave_type_id,
        leave_type_name,
        leave_type_code,
        max_days,
        is_paid,
        is_active
      FROM LEAVE_LeaveType
      WHERE leave_type_id = @leave_type_id
    `);

    if (leaveTypeResult.recordset.length === 0) {
      throw new Error("Leave type not found");
    }

    const leaveType = leaveTypeResult.recordset[0];
    if (!leaveType.is_active) {
      throw new Error("Leave type is inactive");
    }

    await assertNoOverlappingLeaveRequest({
      transaction,
      emp_id,
      start_date: normalizedStartDate,
      end_date: normalizedEndDate,
      exclude_leave_request_id: Number(leave_request_id),
    });

    if (!isNoPayLeaveType(leaveType)) {
      for (const item of yearlyDays) {
        const balance = await getLockedLeaveBalance(
          transaction,
          emp_id,
          leaveTypeId,
          item.leave_year
        );

        const pendingDays = await getPendingDaysForYear({
          executor: transaction,
          emp_id,
          leave_type_id: leaveTypeId,
          leave_year: item.leave_year,
          holidayDates,
          excludeRequestId: Number(leave_request_id),
        });

        const availableDays =
          Number(balance.allocated_days || 0) +
          Number(balance.carried_forward_days || 0) -
          Number(balance.used_days || 0) -
          pendingDays;

        if (item.total_days > availableDays) {
          throw new Error(
            `Insufficient leave balance for ${item.leave_year}. ` +
            `You have ${Math.max(0, availableDays)} days available, ` +
            `but requested ${item.total_days} days.`
          );
        }
      }
    }

    const updateRequest = new sql.Request(transaction);
    updateRequest.input("leave_request_id", sql.Int, leave_request_id);
    updateRequest.input("leave_type_id", sql.Int, leaveTypeId);
    updateRequest.input("start_date", sql.Date, normalizedStartDate);
    updateRequest.input("end_date", sql.Date, normalizedEndDate);
    updateRequest.input("duration_mode", sql.VarChar(20), durationMode);
    updateRequest.input("day_type", sql.VarChar(20), dayType);
    updateRequest.input("half_day_period", sql.VarChar(20), halfDayPeriod);
    updateRequest.input("total_days", sql.Decimal(5, 2), totalDays);
    updateRequest.input("reason", sql.VarChar(500), reason || null);
    const updateResult = await updateRequest.query(`
      UPDATE LEAVE_Request
      SET
        leave_type_id = @leave_type_id,
        start_date = @start_date,
        end_date = @end_date,
        duration_mode = @duration_mode,
        day_type = @day_type,
        half_day_period = @half_day_period,
        total_days = @total_days,
        reason = @reason,
        updated_at = GETDATE()
      OUTPUT
        INSERTED.leave_request_id,
        INSERTED.emp_id,
        INSERTED.leave_type_id,
        INSERTED.start_date,
        INSERTED.end_date,
        INSERTED.duration_mode,
        INSERTED.day_type,
        INSERTED.half_day_period,
        INSERTED.total_days,
        INSERTED.reason,
        INSERTED.status,
        INSERTED.action_by,
        INSERTED.action_at,
        INSERTED.comment,
        INSERTED.created_at,
        INSERTED.updated_at
      WHERE leave_request_id = @leave_request_id
        AND status = 'Pending'
        AND is_active = 1
    `);

    if (updateResult.recordset.length !== 1) {
      throw new Error("Leave request has already been processed");
    }

    const historyRequest = new sql.Request(transaction);
    historyRequest.input("leave_request_id", sql.Int, leave_request_id);
    historyRequest.input("action_by", sql.Int, emp_id);
    historyRequest.input(
      "comments",
      sql.VarChar(500),
      reason || "Leave request updated"
    );
    await historyRequest.query(`
      INSERT INTO LEAVE_RequestHistory (
        leave_request_id,
        action,
        action_by,
        comments
      )
      VALUES (
        @leave_request_id,
        'Edited',
        @action_by,
        @comments
      )
    `);

    await transaction.commit();
    return updateResult.recordset[0];
  } catch (error) {
    if (transactionStarted) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error("Leave update rollback failed:", rollbackError);
      }
    }

    throw error;
  }
};

export const approveLeaveRequest = async (leave_request_id, user) => {
  if (![1, 2].includes(Number(user.role_id))) {
    throw new Error("You do not have permission to approve leave requests");
  }

  const transaction = new sql.Transaction();
  let transactionStarted = false;

  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    transactionStarted = true;

    // First read the request to identify the employee and yearly balances.
    const initialRequest = new sql.Request(transaction);

    initialRequest.input(
      "leave_request_id",
      sql.Int,
      leave_request_id
    );

    const initialResult = await initialRequest.query(`
      SELECT
        lr.leave_request_id,
        lr.emp_id,
        lr.leave_type_id,
        lr.start_date,
        lr.end_date,
        lr.total_days,
        lr.status,
        lt.leave_type_name,
        lt.leave_type_code,
        lt.max_days,
        lt.is_paid
      FROM LEAVE_Request lr
      INNER JOIN LEAVE_LeaveType lt
        ON lr.leave_type_id = lt.leave_type_id
      WHERE lr.leave_request_id = @leave_request_id
        AND lr.is_active = 1
    `);

    if (initialResult.recordset.length === 0) {
      throw new Error("Leave request not found");
    }

    const initialLeave = initialResult.recordset[0];

    if (initialLeave.status !== "Pending") {
      throw new Error(
        `Leave request cannot be approved because it is already ${initialLeave.status}`
      );
    }

    const normalizedStartDate = normalizeDate(initialLeave.start_date);
    const normalizedEndDate = normalizeDate(initialLeave.end_date);
    const firstLeaveYear = Number(normalizedStartDate.slice(0, 4));
    const lastLeaveYear = Number(normalizedEndDate.slice(0, 4));
    const holidayDates = await getActiveHolidayDates(
      `${firstLeaveYear}-01-01`,
      `${lastLeaveYear}-12-31`,
      transaction
    );

    const storedTotalDays = Number(initialLeave.total_days);
    const isStoredHalfDaySingleDate =
      storedTotalDays === 0.5 &&
      normalizedStartDate === normalizedEndDate;

    const { totalDays, yearlyDays } = isStoredHalfDaySingleDate
      ? calculateRequestedDaysBreakdown({
          normalizedStartDate,
          normalizedEndDate,
          durationMode: "single_day",
          dayType: "half_day",
          holidayDates,
        })
      : calculateApprovalWorkingDays(
          normalizedStartDate,
          normalizedEndDate,
          holidayDates
        );

    const skipBalanceForNoPay = isNoPayLeaveType(initialLeave);

    if (!skipBalanceForNoPay) {
      // Check every year's balance before approval.
      for (const item of yearlyDays) {
        const balance = await getLockedLeaveBalance(
          transaction,
          initialLeave.emp_id,
          initialLeave.leave_type_id,
          item.leave_year
        );

        // Exclude this request because we are about to approve it.
        const otherPendingDays = await getPendingDaysForYear(
          {
            executor: transaction,
            emp_id: initialLeave.emp_id,
            leave_type_id: initialLeave.leave_type_id,
            leave_year: item.leave_year,
            holidayDates,
            excludeRequestId: Number(leave_request_id),
          }
        );

        const availableDays =
          Number(balance.allocated_days || 0) +
          Number(balance.carried_forward_days || 0) -
          Number(balance.used_days || 0) -
          otherPendingDays;

        if (item.total_days > availableDays) {
          throw new Error(
            `Insufficient leave balance for ${item.leave_year}. ` +
            `Available: ${Math.max(0, availableDays)} days. ` +
            `Required: ${item.total_days} days.`
          );
        }
      }
    }

    // Lock and recheck the request before processing.
    const lockedRequest = new sql.Request(transaction);

    lockedRequest.input(
      "leave_request_id",
      sql.Int,
      leave_request_id
    );

    const lockedResult = await lockedRequest.query(`
      SELECT
        lr.leave_request_id,
        lr.emp_id,
        lr.leave_type_id,
        lr.start_date,
        lr.end_date,
        lr.total_days,
        lr.status,
        e.supervisor_id
      FROM LEAVE_Request lr WITH (UPDLOCK, HOLDLOCK)
      INNER JOIN EMP_Emp e
        ON lr.emp_id = e.emp_id
      WHERE lr.leave_request_id = @leave_request_id
        AND lr.is_active = 1
    `);

    if (lockedResult.recordset.length === 0) {
      throw new Error("Leave request not found");
    }

    const leaveRequest = lockedResult.recordset[0];

    if (leaveRequest.status !== "Pending") {
      throw new Error("Leave request has already been processed");
    }

    // Ensure the request hasn't changed while checking its balances.
    if (
      Number(leaveRequest.emp_id) !== Number(initialLeave.emp_id) ||
      Number(leaveRequest.leave_type_id) !== Number(initialLeave.leave_type_id) ||
      normalizeDate(leaveRequest.start_date) !==
        normalizeDate(initialLeave.start_date) ||
      normalizeDate(leaveRequest.end_date) !==
        normalizeDate(initialLeave.end_date)
    ) {
      throw new Error(
        "Leave request details changed. Please refresh and try again."
      );
    }

    // Supervisor authorization.
    if (
      Number(user.role_id) === 2 &&
      Number(leaveRequest.supervisor_id) !== Number(user.emp_id)
    ) {
      throw new Error(
        "You can only approve leave requests for employees assigned to you"
      );
    }

    // Approve the request.
    const updateRequest = new sql.Request(transaction);

    updateRequest.input(
      "leave_request_id",
      sql.Int,
      leave_request_id
    );

    updateRequest.input("action_by", sql.Int, user.emp_id);
    updateRequest.input("total_days", sql.Decimal(5, 2), totalDays);

    const updateResult = await updateRequest.query(`
      UPDATE LEAVE_Request
      SET
        total_days = @total_days,
        status = 'Approved',
        action_by = @action_by,
        action_at = GETDATE(),
        comment = NULL,
        updated_at = GETDATE()
      OUTPUT
        INSERTED.leave_request_id,
        INSERTED.emp_id,
        INSERTED.leave_type_id,
        INSERTED.start_date,
        INSERTED.end_date,
        INSERTED.duration_mode,
        INSERTED.day_type,
        INSERTED.half_day_period,
        INSERTED.total_days,
        INSERTED.reason,
        INSERTED.status,
        INSERTED.action_by,
        INSERTED.action_at,
        INSERTED.comment,
        INSERTED.created_at,
        INSERTED.updated_at
      WHERE leave_request_id = @leave_request_id
        AND status = 'Pending'
        AND is_active = 1
    `);

    if (updateResult.recordset.length !== 1) {
      throw new Error("Leave request has already been processed");
    }

    const approvedLeave = updateResult.recordset[0];

    // Insert approval history.
    const historyRequest = new sql.Request(transaction);

    historyRequest.input(
      "leave_request_id",
      sql.Int,
      leave_request_id
    );

    historyRequest.input(
      "action_by",
      sql.Int,
      user.emp_id
    );

    historyRequest.input(
      "comments",
      sql.VarChar(500),
      "Leave request approved"
    );

    await historyRequest.query(`
      INSERT INTO LEAVE_RequestHistory (
        leave_request_id,
        action,
        action_by,
        comments
      )
      VALUES (
        @leave_request_id,
        'Approved',
        @action_by,
        @comments
      )
    `);

    if (!skipBalanceForNoPay) {
      // Deduct balance separately for each calendar year.
      for (const item of yearlyDays) {
        const balanceRequest = new sql.Request(transaction);

        balanceRequest.input(
          "emp_id",
          sql.Int,
          approvedLeave.emp_id
        );

        balanceRequest.input(
          "leave_type_id",
          sql.Int,
          approvedLeave.leave_type_id
        );

        balanceRequest.input(
          "leave_year",
          sql.Int,
          item.leave_year
        );

        balanceRequest.input(
          "total_days",
          sql.Decimal(5, 2),
          item.total_days
        );

        const balanceResult = await balanceRequest.query(`
          UPDATE LEAVE_EmployeeBalance
          SET
            used_days = ISNULL(used_days, 0) + @total_days,
            updated_at = GETDATE()
          WHERE emp_id = @emp_id
            AND leave_type_id = @leave_type_id
            AND leave_year = @leave_year
        `);

        if (balanceResult.rowsAffected[0] !== 1) {
          throw new Error(
            `Failed to update leave balance for ${item.leave_year}`
          );
        }
      }
    }

    await transaction.commit();

    return approvedLeave;

  } catch (error) {
    if (transactionStarted) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error("Leave approval rollback failed:", rollbackError);
      }
    }

    throw error;
  }
};

export const rejectLeaveRequest = async (
  leave_request_id,
  comment,
  user
) => {
  if (![1, 2].includes(Number(user.role_id))) {
    throw new Error("You do not have permission to reject leave requests");
  }

  const transaction = new sql.Transaction();
  let transactionStarted = false;

  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    transactionStarted = true;

    // Lock the request.
    const request = new sql.Request(transaction);

    request.input(
      "leave_request_id",
      sql.Int,
      leave_request_id
    );

    const result = await request.query(`
      SELECT
        lr.leave_request_id,
        lr.emp_id,
        lr.status,
        e.supervisor_id
      FROM LEAVE_Request lr WITH (UPDLOCK, HOLDLOCK)
      INNER JOIN EMP_Emp e
        ON lr.emp_id = e.emp_id
      WHERE lr.leave_request_id = @leave_request_id
        AND lr.is_active = 1
    `);

    if (result.recordset.length === 0) {
      throw new Error("Leave request not found");
    }

    const leaveRequest = result.recordset[0];

    if (leaveRequest.status !== "Pending") {
      throw new Error(
        `Leave request cannot be rejected because it is already ${leaveRequest.status}`
      );
    }

    // Supervisor authorization.
    if (
      Number(user.role_id) === 2 &&
      Number(leaveRequest.supervisor_id) !== Number(user.emp_id)
    ) {
      throw new Error(
        "You can only reject leave requests for employees assigned to you"
      );
    }

    // Update only if the request is still Pending.
    const updateRequest = new sql.Request(transaction);

    updateRequest.input(
      "leave_request_id",
      sql.Int,
      leave_request_id
    );

    updateRequest.input(
      "action_by",
      sql.Int,
      user.emp_id
    );

    updateRequest.input(
      "comment",
      sql.VarChar(500),
      comment || null
    );

    const updateResult = await updateRequest.query(`
      UPDATE LEAVE_Request
      SET
        status = 'Rejected',
        action_by = @action_by,
        action_at = GETDATE(),
        comment = @comment,
        updated_at = GETDATE()
      OUTPUT
        INSERTED.leave_request_id,
        INSERTED.emp_id,
        INSERTED.leave_type_id,
        INSERTED.start_date,
        INSERTED.end_date,
        INSERTED.duration_mode,
        INSERTED.day_type,
        INSERTED.half_day_period,
        INSERTED.total_days,
        INSERTED.reason,
        INSERTED.status,
        INSERTED.action_by,
        INSERTED.action_at,
        INSERTED.comment,
        INSERTED.created_at,
        INSERTED.updated_at
      WHERE leave_request_id = @leave_request_id
        AND status = 'Pending'
        AND is_active = 1
    `);

    if (updateResult.recordset.length !== 1) {
      throw new Error("Leave request has already been processed");
    }

    const rejectedLeave = updateResult.recordset[0];

    // Insert rejection history.
    const historyRequest = new sql.Request(transaction);

    historyRequest.input(
      "leave_request_id",
      sql.Int,
      leave_request_id
    );

    historyRequest.input(
      "action",
      sql.VarChar(20),
      "Rejected"
    );

    historyRequest.input(
      "action_by",
      sql.Int,
      user.emp_id
    );

    historyRequest.input(
      "comments",
      sql.VarChar(500),
      comment || null
    );

    await historyRequest.query(`
      INSERT INTO LEAVE_RequestHistory (
        leave_request_id,
        action,
        action_by,
        comments
      )
      VALUES (
        @leave_request_id,
        @action,
        @action_by,
        @comments
      )
    `);

    await transaction.commit();

    return rejectedLeave;

  } catch (error) {
    if (transactionStarted) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error("Leave rejection rollback failed:", rollbackError);
      }
    }

    throw error;
  }
};

export const getSupervisedEmployees = async (user) => {
  const request = new sql.Request();

  request.input("supervisor_id", sql.Int, user.emp_id);

  const result = await request.query(`
    SELECT
      e.emp_id,
      e.emp_code,
      e.first_name,
      e.last_name,
      e.email_1,
      e.designation,
      e.profile_photo
    FROM EMP_Emp e
    WHERE e.supervisor_id = @supervisor_id
      AND e.is_active = 1
    ORDER BY e.first_name, e.last_name;  
  `);

  return result.recordset;
}

