import sql from "mssql";
import {
  getLeaveBalancesWithPendingDays,
  calculatePendingWorkingDaysForYear,
  addPendingDaysToBalance,
} from "./leavePending.service.js";

import { getActiveHolidayDates } from "./leaveHoliday.service.js";

export const getEmployeeLeaveBalances = async (emp_id, leave_year) => {
  const request = new sql.Request();

  request.input("emp_id", sql.Int, emp_id);
  request.input("leave_year", sql.Int, leave_year);

  const result = await request.query(`
    SELECT
      b.leave_balance_id,
      b.emp_id,
      b.leave_type_id,
      lt.leave_type_name,
      lt.is_paid,
      lt.max_days,
      lt.carry_forward,
      lt.carry_forward_days AS max_carry_forward_days,
      b.leave_year,
      b.allocated_days,
      b.carried_forward_days,
      b.used_days,
      b.created_at,
      b.updated_at
    FROM LEAVE_EmployeeBalance b
    INNER JOIN LEAVE_LeaveType lt
      ON b.leave_type_id = lt.leave_type_id
    WHERE b.emp_id = @emp_id
      AND b.leave_year = @leave_year
      AND lt.is_active = 1
    ORDER BY lt.leave_type_id;
  `);

  return getLeaveBalancesWithPendingDays(result.recordset, {
    emp_id,
    leave_year,
  });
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

  const yearStart = `${leave_year}-01-01`;
  const yearEnd = `${leave_year}-12-31`;

  // 1. Get all active employees and their actual balances for the selected year.
  const balanceResult = await new sql.Request()
    .input("leave_year", sql.Int, leave_year)
    .query(`
      SELECT
        e.emp_id,
        e.emp_code,
        e.first_name,
        e.last_name,
        e.joining_date,
        e.employment_status,

        b.leave_balance_id,
        b.leave_type_id,
        lt.leave_type_name,
        lt.is_paid,
        lt.max_days,
        lt.carry_forward,
        lt.carry_forward_days AS max_carry_forward_days,
        b.leave_year,
        b.allocated_days,
        b.carried_forward_days,
        b.used_days,
        b.created_at,
        b.updated_at

      FROM EMP_Emp e

      LEFT JOIN LEAVE_EmployeeBalance b
        ON e.emp_id = b.emp_id
        AND b.leave_year = @leave_year

      LEFT JOIN LEAVE_LeaveType lt
        ON b.leave_type_id = lt.leave_type_id
        AND lt.is_active = 1

      WHERE e.is_active = 1
        AND e.joining_date < DATEFROMPARTS(@leave_year + 1, 1, 1)

      ORDER BY e.emp_id DESC, lt.leave_type_id;
    `);

  // 2. Get pending leave requests overlapping the selected year.
  const pendingResult = await new sql.Request()
    .input("year_start", sql.Date, yearStart)
    .input("year_end", sql.Date, yearEnd)
    .query(`
      SELECT
        emp_id,
        leave_type_id,
        start_date,
        end_date,
        status
      FROM LEAVE_Request
      WHERE status = 'Pending'
        AND start_date <= @year_end
        AND end_date >= @year_start;
    `);

  // 3. Retrieve active holidays once for the selected year.
  const holidayDates = await getActiveHolidayDates(yearStart, yearEnd);

  // 4. Group pending requests by employee and leave type.
  const pendingByBalance = new Map();

  for (const request of pendingResult.recordset) {
    const key = `${request.emp_id}-${request.leave_type_id}`;

    if (!pendingByBalance.has(key)) {
      pendingByBalance.set(key, []);
    }

    pendingByBalance.get(key).push(request);
  }

  // 5. Group actual balances under their employees.
  const employees = new Map();

  for (const row of balanceResult.recordset) {
    if (!employees.has(row.emp_id)) {
      employees.set(row.emp_id, {
        emp_id: row.emp_id,
        emp_code: row.emp_code,
        first_name: row.first_name,
        last_name: row.last_name,
        joining_date: row.joining_date,
        employment_status: row.employment_status,
        balances: [],
      });
    }

    // Employees without balance records remain in the response.
    if (
      row.leave_balance_id == null ||
      row.leave_type_id == null ||
      row.leave_type_name == null
    ) {
      continue;
    }

    const balance = {
      leave_balance_id: row.leave_balance_id,
      leave_type_id: row.leave_type_id,
      leave_type_name: row.leave_type_name,
      is_paid: row.is_paid,
      max_days: row.max_days,
      carry_forward: row.carry_forward,
      max_carry_forward_days: row.max_carry_forward_days,
      leave_year: row.leave_year,
      allocated_days: row.allocated_days,
      carried_forward_days: row.carried_forward_days,
      used_days: row.used_days,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };

    const key = `${row.emp_id}-${row.leave_type_id}`;
    const pendingRequests = pendingByBalance.get(key) || [];

    const pendingDays = calculatePendingWorkingDaysForYear(
      pendingRequests,
      leave_year,
      holidayDates,
    );

    employees.get(row.emp_id).balances.push(
      addPendingDaysToBalance(balance, pendingDays),
    );
  }

  return {
    leave_year,
    employees: Array.from(employees.values()),
  };
};