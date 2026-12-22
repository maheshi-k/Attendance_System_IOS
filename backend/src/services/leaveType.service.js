import sql from "mssql";
import { validateLeaveTypeCode } from "./leaveTypeCode.js";

const assertLeaveTypeCodeAvailable = async (
  leave_type_code,
  exclude_leave_type_id = null
) => {
  if (leave_type_code === null) {
    return;
  }

  const request = new sql.Request();
  request.input("leave_type_code", sql.VarChar(30), leave_type_code);
  request.input(
    "exclude_leave_type_id",
    sql.Int,
    exclude_leave_type_id
  );

  const result = await request.query(`
    SELECT TOP (1) leave_type_id
    FROM LEAVE_LeaveType
    WHERE UPPER(LTRIM(RTRIM(leave_type_code))) = @leave_type_code
      AND (
        @exclude_leave_type_id IS NULL
        OR leave_type_id <> @exclude_leave_type_id
      );
  `);

  if (result.recordset.length > 0) {
    const error = new Error("Leave type code is already assigned");
    error.code = "LEAVE_TYPE_CODE_CONFLICT";
    throw error;
  }
};

const getExistingLeaveTypeCode = async (leave_type_id) => {
  const request = new sql.Request();
  request.input("leave_type_id", sql.Int, leave_type_id);

  const result = await request.query(`
    SELECT leave_type_code
    FROM LEAVE_LeaveType
    WHERE leave_type_id = @leave_type_id;
  `);

  return result.recordset[0]?.leave_type_code ?? null;
};

const createCannotClearLeaveTypeCodeError = () => {
  const error = new Error("An assigned leave type code cannot be cleared");
  error.code = "LEAVE_TYPE_CODE_CANNOT_CLEAR";
  return error;
};

export const getAllLeaveTypes = async () => {
  const result = await sql.query(`
    SELECT
      leave_type_id,
      leave_type_name,
      leave_type_code,
      description,
      max_days,
      is_paid,
      carry_forward,
      carry_forward_days,
      is_active,
      created_at,
      updated_at
    FROM LEAVE_LeaveType
    ORDER BY leave_type_id DESC;
  `);

  return result.recordset;
};

export const getLeaveTypeByID = async (leave_type_id) => {
  const result = await sql.query`
    SELECT
      leave_type_id,
      leave_type_name,
      leave_type_code,
      description,
      max_days,
      is_paid,
      carry_forward,
      carry_forward_days,
      is_active,
      created_at,
      updated_at
    FROM LEAVE_LeaveType
    WHERE leave_type_id = ${leave_type_id}
      AND is_active = 1
  `;

  return result.recordset[0] || null;
};

export const createLeaveType = async (leaveTypeData) => {
  const {
    leave_type_name,
    leave_type_code,
    description,
    max_days,
    is_paid = true,
    carry_forward = false,
    carry_forward_days,
  } = leaveTypeData;

  const leaveTypeCode = validateLeaveTypeCode(leave_type_code);
  await assertLeaveTypeCodeAvailable(leaveTypeCode);

  const request = new sql.Request();

  request.input("leave_type_name", sql.VarChar(100), leave_type_name);
  request.input("leave_type_code", sql.VarChar(30), leaveTypeCode);
  request.input("description", sql.VarChar(255), description || null);
  request.input("max_days", sql.Decimal(5, 2), max_days);
  request.input("is_paid", sql.Bit, is_paid);
  request.input("carry_forward", sql.Bit, carry_forward);
  request.input(
    "carry_forward_days",
    sql.Decimal(5, 2),
    carry_forward ? carry_forward_days : null
  );

  const result = await request.query(`
    INSERT INTO LEAVE_LeaveType (
      leave_type_name,
      leave_type_code,
      description,
      max_days,
      is_paid,
      carry_forward,
      carry_forward_days
    )
    OUTPUT
      INSERTED.leave_type_id,
      INSERTED.leave_type_name,
      INSERTED.leave_type_code,
      INSERTED.description,
      INSERTED.max_days,
      INSERTED.is_paid,
      INSERTED.carry_forward,
      INSERTED.carry_forward_days,
      INSERTED.is_active,
      INSERTED.created_at,
      INSERTED.updated_at
    VALUES (
      @leave_type_name,
      @leave_type_code,
      @description,
      @max_days,
      @is_paid,
      @carry_forward,
      @carry_forward_days
    )
  `);

  return result.recordset[0];
};

export const updateLeaveType = async (leave_type_id, leaveTypeData) => {
  const {
    leave_type_name,
    leave_type_code,
    description,
    max_days,
    is_paid,
    carry_forward,
    carry_forward_days,
  } = leaveTypeData;

  const shouldUpdateCode = Object.prototype.hasOwnProperty.call(
    leaveTypeData,
    "leave_type_code"
  );
  const leaveTypeCode = shouldUpdateCode
    ? validateLeaveTypeCode(leave_type_code)
    : null;
  if (shouldUpdateCode) {
    if (leaveTypeCode === null) {
      if ((await getExistingLeaveTypeCode(leave_type_id)) !== null) {
        throw createCannotClearLeaveTypeCodeError();
      }
    } else {
      await assertLeaveTypeCodeAvailable(leaveTypeCode, leave_type_id);
    }
  }

  const request = new sql.Request();

  request.input("leave_type_id", sql.Int, leave_type_id);
  request.input("leave_type_name", sql.VarChar(100), leave_type_name);
  request.input("leave_type_code", sql.VarChar(30), leaveTypeCode);
  request.input("update_leave_type_code", sql.Bit, shouldUpdateCode);
  request.input("description", sql.VarChar(255), description || null);
  request.input("max_days", sql.Decimal(5, 2), max_days);
  request.input("is_paid", sql.Bit, is_paid);
  request.input("carry_forward", sql.Bit, carry_forward);
  request.input(
    "carry_forward_days",
    sql.Decimal(5, 2),
    carry_forward ? carry_forward_days : null
  );

  const result = await request.query(`
    UPDATE LEAVE_LeaveType
    SET
      leave_type_name = @leave_type_name,
      leave_type_code = CASE
        WHEN @update_leave_type_code = 1
          AND @leave_type_code IS NOT NULL THEN @leave_type_code
        ELSE leave_type_code
      END,
      description = @description,
      max_days = @max_days,
      is_paid = @is_paid,
      carry_forward = @carry_forward,
      carry_forward_days = @carry_forward_days,
      updated_at = GETDATE()
    OUTPUT
      INSERTED.leave_type_id,
      INSERTED.leave_type_name,
      INSERTED.leave_type_code,
      INSERTED.description,
      INSERTED.max_days,
      INSERTED.is_paid,
      INSERTED.carry_forward,
      INSERTED.carry_forward_days,
      INSERTED.is_active,
      INSERTED.created_at,
      INSERTED.updated_at
    WHERE leave_type_id = @leave_type_id
      AND NOT (
        @update_leave_type_code = 1
        AND @leave_type_code IS NULL
        AND leave_type_code IS NOT NULL
      )
  `);

  if (
    result.recordset.length === 0 &&
    shouldUpdateCode &&
    leaveTypeCode === null &&
    (await getExistingLeaveTypeCode(leave_type_id)) !== null
  ) {
    throw createCannotClearLeaveTypeCodeError();
  }

  return result.recordset[0] || null;
};

export const deleteLeaveType = async (leave_type_id) => {
  const request = new sql.Request();

  request.input("leave_type_id", sql.Int, leave_type_id);

  const result = await request.query(`
    UPDATE LEAVE_LeaveType
    SET
      is_active = 0,
      updated_at = GETDATE()
    WHERE leave_type_id = @leave_type_id
  `);

  return result.rowsAffected[0] > 0;
};