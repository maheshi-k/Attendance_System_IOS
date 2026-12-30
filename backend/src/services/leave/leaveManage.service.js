import sql from "mssql";
import { getEmployeeLeaveBalances } from "./leaveBalance.service.js";

export const getLeaveHistoryByEmpID = async (user) => {
  const request = new sql.Request();

  request.input("emp_id", sql.Int, user.emp_id);

  const result = await request.query(`
    SELECT
      lr.leave_request_id,
      lr.emp_id,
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

    INNER JOIN LEAVE_LeaveType lt
      ON lr.leave_type_id = lt.leave_type_id

    LEFT JOIN EMP_Emp approver
      ON lr.action_by = approver.emp_id

    WHERE lr.emp_id = @emp_id
      AND lr.is_active = 1

    ORDER BY lr.created_at DESC;
  `);

  return result.recordset;
};

export const getMyLeaveSummary = async (emp_id, leave_year) => {
  const request = new sql.Request();

  request.input("emp_id", sql.Int, emp_id);
  request.input("leave_year", sql.Int, leave_year);

  const [balances, result] = await Promise.all([
    getEmployeeLeaveBalances(emp_id, leave_year),
    request.query(`
    SELECT
      COUNT(CASE WHEN status = 'Approved' THEN 1 END)
        AS approved_requests,

      COUNT(CASE WHEN status = 'Pending' THEN 1 END)
        AS pending_requests

    FROM LEAVE_Request

    WHERE emp_id = @emp_id
      AND is_active = 1
      AND start_date < DATEFROMPARTS(@leave_year + 1, 1, 1)
      AND end_date >= DATEFROMPARTS(@leave_year, 1, 1);
  `),
  ]);

  return {
    leave_year,
    balances,
    ...result.recordset[0],
  };
};
