import sql from "mssql";
import {
  addPendingDaysToBalance,
} from "./leavePending.service.js";
import { getActiveHolidayDates } from "./leaveHoliday.service.js";
import {
  calculateEmploymentBasedLeaveAllocation,
  validateProbationCasualMonthlyRate,
} from "./leaveAllocation.service.js";
import {
  SUPPORTED_AUTOMATIC_CODES,
  normalizeLeaveTypes,
  normalizeDatabaseDate,
  groupBalancesByEmployeeAndType,
  calculateApprovedUsageByEmployeeAndType,
  calculatePendingUsageByEmployeeAndType,
  buildEmploymentHistoryByEmployee,
  resolveEmploymentHistoryForAllocation,
  resolveEmploymentTypeForDisplay,
  getVisibleLeaveTypes,
} from "./leaveBalance.util.js";

const getProbationCasualMonthlyRate = () =>
  validateProbationCasualMonthlyRate(
    process.env.PROBATION_CASUAL_LEAVE_PER_MONTH
  );

const buildLeaveBalancePayload = async ({ leave_year, emp_id = null }) => {
  const yearStart = `${leave_year}-01-01`;
  const yearEnd = `${leave_year}-12-31`;

  const employeeRequest = new sql.Request();
  employeeRequest.input("leave_year", sql.Int, leave_year);
  if (emp_id != null) {
    employeeRequest.input("emp_id", sql.Int, emp_id);
  }

  const employeesResult = await employeeRequest.query(`
    SELECT
      e.emp_id,
      e.emp_code,
      e.first_name,
      e.last_name,
      e.joining_date,
      e.employment_status
    FROM EMP_Emp e
    WHERE e.is_active = 1
      AND e.joining_date < DATEFROMPARTS(@leave_year + 1, 1, 1)
      ${emp_id != null ? "AND e.emp_id = @emp_id" : ""}
    ORDER BY e.emp_id DESC;
  `);

  const leaveTypesResult = await new sql.Request().query(`
    SELECT
      leave_type_id,
      leave_type_name,
      leave_type_code,
      is_paid,
      max_days,
      carry_forward,
      carry_forward_days AS max_carry_forward_days
    FROM LEAVE_LeaveType
    WHERE is_active = 1
    ORDER BY leave_type_id;
  `);

  const balanceRequest = new sql.Request();
  balanceRequest.input("leave_year", sql.Int, leave_year);
  if (emp_id != null) {
    balanceRequest.input("emp_id", sql.Int, emp_id);
  }
  const balanceResult = await balanceRequest.query(`
    SELECT
      leave_balance_id,
      emp_id,
      leave_type_id,
      leave_year,
      allocated_days,
      carried_forward_days,
      used_days,
      created_at,
      updated_at
    FROM LEAVE_EmployeeBalance
    WHERE leave_year = @leave_year
      ${emp_id != null ? "AND emp_id = @emp_id" : ""};
  `);

  const pendingRequest = new sql.Request();
  pendingRequest.input("year_start", sql.Date, yearStart);
  pendingRequest.input("year_end", sql.Date, yearEnd);
  if (emp_id != null) {
    pendingRequest.input("emp_id", sql.Int, emp_id);
  }
  const pendingResult = await pendingRequest.query(`
    SELECT
      emp_id,
      leave_type_id,
      start_date,
      end_date,
      status
    FROM LEAVE_Request
    WHERE status = 'Pending'
      AND is_active = 1
      AND start_date <= @year_end
      AND end_date >= @year_start
      ${emp_id != null ? "AND emp_id = @emp_id" : ""};
  `);

  const approvedRequest = new sql.Request();
  approvedRequest.input("year_start", sql.Date, yearStart);
  approvedRequest.input("year_end", sql.Date, yearEnd);
  if (emp_id != null) {
    approvedRequest.input("emp_id", sql.Int, emp_id);
  }
  const approvedResult = await approvedRequest.query(`
    SELECT
      emp_id,
      leave_type_id,
      start_date,
      end_date,
      status
    FROM LEAVE_Request
    WHERE status = 'Approved'
      AND is_active = 1
      AND start_date <= @year_end
      AND end_date >= @year_start
      ${emp_id != null ? "AND emp_id = @emp_id" : ""};
  `);

  const historyRequest = new sql.Request();
  if (emp_id != null) {
    historyRequest.input("emp_id", sql.Int, emp_id);
  }
  const historyResult = await historyRequest.query(`
    SELECT
      emp_id,
      employment_type,
      CONVERT(VARCHAR(10), effective_from, 23) AS effective_from,
      CONVERT(VARCHAR(10), effective_to, 23) AS effective_to
    FROM EMP_DesignationHistory
    ${emp_id != null ? "WHERE emp_id = @emp_id" : ""};
  `);

  const holidayDates = await getActiveHolidayDates(yearStart, yearEnd);
  const probationCasualMonthlyRate = getProbationCasualMonthlyRate();

  const leaveTypes = normalizeLeaveTypes(leaveTypesResult.recordset);
  const visibleLeaveTypes = getVisibleLeaveTypes(leaveTypes);
  const leaveTypesById = new Map(
    leaveTypes.map((leaveType) => [Number(leaveType.leave_type_id), leaveType])
  );
  const balanceByEmployeeAndType = groupBalancesByEmployeeAndType(
    balanceResult.recordset
  );
  const historyByEmployee = buildEmploymentHistoryByEmployee(
    historyResult.recordset
  );
  const approvedUsageByEmployeeAndType =
    calculateApprovedUsageByEmployeeAndType({
      approvedRequests: approvedResult.recordset,
      leaveTypesById,
      employmentHistoryByEmployee: historyByEmployee,
      leaveYear: leave_year,
      holidayDates,
    });
  const pendingUsageByEmployeeAndType =
    calculatePendingUsageByEmployeeAndType({
      pendingRequests: pendingResult.recordset,
      leaveTypesById,
      employmentHistoryByEmployee: historyByEmployee,
      leaveYear: leave_year,
      holidayDates,
    });

  const employees = employeesResult.recordset.map((employee) => {
    const employeeId = employee.emp_id;
    const joiningDate = normalizeDatabaseDate(employee.joining_date);
    const employeeHistory = resolveEmploymentHistoryForAllocation({
      joiningDate,
      employmentStatus: employee.employment_status,
      histories: historyByEmployee.get(employeeId) ?? [],
    });

    const employmentAllocationByCode = new Map();

    if (employeeHistory.length > 0) {
      const allocation = calculateEmploymentBasedLeaveAllocation({
        joiningDate,
        employmentHistory: employeeHistory,
        targetYear: leave_year,
        leaveTypes: visibleLeaveTypes.filter(
          (leaveType) =>
            leaveType.leave_type_code &&
            SUPPORTED_AUTOMATIC_CODES.has(leaveType.leave_type_code)
        ),
        evaluationDate: `${leave_year}-12-31`,
        probationCasualMonthlyRate,
      });

      for (const item of allocation.allocations) {
        employmentAllocationByCode.set(
          item.leave_type_code,
          Number(item.allocated_days)
        );
      }
    }

    const balances = visibleLeaveTypes.map((leaveType) => {
      const balanceKey = `${employeeId}:${leaveType.leave_type_id}`;
      const existingBalance = balanceByEmployeeAndType.get(balanceKey);
      const leaveTypeCode = leaveType.leave_type_code;
      const allocatedDays =
        leaveTypeCode && employmentAllocationByCode.has(leaveTypeCode)
          ? Number(employmentAllocationByCode.get(leaveTypeCode))
          : Number(existingBalance?.allocated_days ?? 0);
      const carriedForwardDays = Number(
        existingBalance?.carried_forward_days ?? 0
      );
      const usedDays = Number(
        approvedUsageByEmployeeAndType.get(balanceKey) ??
          existingBalance?.used_days ??
          0
      );

      const pendingDays = Number(
        pendingUsageByEmployeeAndType.get(balanceKey) ?? 0
      );

      return addPendingDaysToBalance(
        {
          leave_balance_id: existingBalance?.leave_balance_id ?? null,
          leave_type_id: leaveType.leave_type_id,
          leave_type_name: leaveType.leave_type_name,
          is_paid: leaveType.is_paid,
          max_days: leaveType.max_days,
          carry_forward: leaveType.carry_forward,
          max_carry_forward_days: leaveType.max_carry_forward_days,
          leave_year,
          allocated_days: allocatedDays,
          carried_forward_days: carriedForwardDays,
          used_days: usedDays,
          created_at: existingBalance?.created_at ?? null,
          updated_at: existingBalance?.updated_at ?? null,
        },
        pendingDays
      );
    });

    return {
      emp_id: employee.emp_id,
      emp_code: employee.emp_code,
      first_name: employee.first_name,
      last_name: employee.last_name,
      joining_date: employee.joining_date,
      employment_status: employee.employment_status,
      employment_type: resolveEmploymentTypeForDisplay({
        employmentStatus: employee.employment_status,
        histories: historyByEmployee.get(employeeId) ?? [],
      }),
      balances,
    };
  });

  return { leave_year, employees };
};

export const getEmployeeLeaveBalances = async (emp_id, leave_year) => {
  const result = await buildLeaveBalancePayload({
    emp_id: Number(emp_id),
    leave_year,
  });

  return result.employees[0]?.balances ?? [];
};

/** @deprecated Approval updates balances transactionally in leaveRequest.service.js. */
export const updateLeaveBalanceOnApproval = async (
  emp_id,
  leave_type_id,
  start_date,
  total_days
) => {
  const request = new sql.Request();

  // Extract the year from start_date
  const leaveYear = new Date(start_date).getFullYear();

  request.input("emp_id", sql.Int, emp_id);
  request.input("leave_type_id", sql.Int, leave_type_id);
  request.input("leave_year", sql.Int, leaveYear);
  request.input("total_days", sql.Decimal(5, 2), total_days);

  const result = await request.query(`
    UPDATE LEAVE_EmployeeBalance
    SET
      used_days = ISNULL(used_days, 0) + @total_days,
      updated_at = GETDATE()
    WHERE
      emp_id = @emp_id
      AND leave_type_id = @leave_type_id
      AND leave_year = @leave_year
  `);

  if (result.rowsAffected[0] === 0) {
    throw new Error(
      `No leave balance record found for employee ${emp_id}, leave type ${leave_type_id}, and year ${leaveYear}`
    );
  }

  return result;
};

export const getAllEmployeesLeaveBalances = async (leave_year) => {
  if (
    !Number.isInteger(leave_year) ||
    leave_year < 2000 ||
    leave_year > 9998
  ) {
    throw new Error("Invalid leave year");
  }

  return buildLeaveBalancePayload({ leave_year });
};