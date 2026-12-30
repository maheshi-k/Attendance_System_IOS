import sql from "mssql";
import {
  calculateWorkingDays,
  getActiveHolidayDates,
  normalizeDate,
} from "./leaveHoliday.service.js";

export const calculatePendingWorkingDaysForYear = (
  pendingRequests,
  leave_year,
  holidayDates = new Set()
) => {
  let pendingDays = 0;

  for (const pendingRequest of pendingRequests) {
    if (
      pendingRequest.status !== undefined &&
      pendingRequest.status !== "Pending"
    ) {
      continue;
    }

    const requestStart = normalizeDate(pendingRequest.start_date);
    const requestEnd = normalizeDate(pendingRequest.end_date);
    const overlapStart =
      requestStart > `${leave_year}-01-01`
        ? requestStart
        : `${leave_year}-01-01`;
    const overlapEnd =
      requestEnd < `${leave_year}-12-31`
        ? requestEnd
        : `${leave_year}-12-31`;

    if (overlapStart <= overlapEnd) {
      pendingDays += calculateWorkingDays(
        overlapStart,
        overlapEnd,
        holidayDates
      );
    }
  }

  return pendingDays;
};

export const getPendingDaysForYear = async ({
  executor = null,
  emp_id,
  leave_type_id,
  leave_year,
  holidayDates = null,
  excludeRequestId = null,
}) => {
  const normalizedLeaveYear = Number(leave_year);
  if (
    !Number.isInteger(normalizedLeaveYear) ||
    normalizedLeaveYear < 1900 ||
    normalizedLeaveYear > 9998
  ) {
    throw new RangeError("leave_year must be an integer between 1900 and 9998");
  }

  const resolvedHolidayDates =
    holidayDates ??
    (await getActiveHolidayDates(
      `${normalizedLeaveYear}-01-01`,
      `${normalizedLeaveYear}-12-31`,
      executor
    ));
  const request = executor
    ? new sql.Request(executor)
    : new sql.Request();

  request.input("emp_id", sql.Int, emp_id);
  request.input("leave_type_id", sql.Int, leave_type_id);
  request.input("year_start", sql.Date, `${normalizedLeaveYear}-01-01`);
  request.input("year_end", sql.Date, `${normalizedLeaveYear + 1}-01-01`);
  request.input("exclude_request_id", sql.Int, excludeRequestId);

  const result = await request.query(`
    SELECT
      leave_request_id,
      start_date,
      end_date,
      status
    FROM LEAVE_Request
    WHERE emp_id = @emp_id
      AND leave_type_id = @leave_type_id
      AND is_active = 1
      AND status = 'Pending'
      AND start_date < @year_end
      AND end_date >= @year_start
      AND (
        @exclude_request_id IS NULL
        OR leave_request_id <> @exclude_request_id
      )
  `);

  return calculatePendingWorkingDaysForYear(
    result.recordset,
    normalizedLeaveYear,
    resolvedHolidayDates
  );
};

export const addPendingDaysToBalance = (balance, pendingDays) => {
  const allocatedDays = Number(balance.allocated_days ?? 0);
  const carriedForwardDays = Number(balance.carried_forward_days ?? 0);
  const usedDays = Number(balance.used_days ?? 0);
  const remainingBalance =
    allocatedDays + carriedForwardDays - usedDays;

  return {
    ...balance,
    pending_days: pendingDays,
    remaining_balance: remainingBalance,
    available_days: remainingBalance - pendingDays,
  };
};

export const getLeaveBalancesWithPendingDays = async (
  balances,
  { executor = null, emp_id, leave_year }
) => {
  if (balances.length === 0) {
    return [];
  }

  const holidayDates = await getActiveHolidayDates(
    `${leave_year}-01-01`,
    `${leave_year}-12-31`,
    executor
  );
  const balancesWithPendingDays = [];

  for (const balance of balances) {
    const pendingDays = await getPendingDaysForYear({
      executor,
      emp_id,
      leave_type_id: balance.leave_type_id,
      leave_year,
      holidayDates,
    });

    balancesWithPendingDays.push(
      addPendingDaysToBalance(balance, pendingDays)
    );
  }

  return balancesWithPendingDays;
};
