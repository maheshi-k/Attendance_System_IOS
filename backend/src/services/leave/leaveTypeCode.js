const knownLeaveTypeCodes = new Map([
  ["ANNUAL LEAVE", "ANNUAL"],
  ["CASUAL LEAVE", "CASUAL"],
  ["MEDICAL LEAVE", "MEDICAL"],
  ["NO PAY LEAVE", "NO_PAY"],
]);

export const validateLeaveTypeCode = (code) => {
  if (code === undefined || code === null || code === "") {
    return null;
  }

  if (
    typeof code !== "string" ||
    code.length > 30 ||
    !/^[A-Z0-9_]+$/.test(code)
  ) {
    const error = new Error(
      "Leave type code must contain only uppercase letters, digits, and underscores (maximum 30 characters)"
    );
    error.code = "INVALID_LEAVE_TYPE_CODE";
    throw error;
  }

  return code;
};

export const mapKnownLeaveTypeCode = (leaveTypeName) => {
  const normalizedName = String(leaveTypeName ?? "")
    .trim()
    .toUpperCase();

  return knownLeaveTypeCodes.get(normalizedName) ?? null;
};

export const planKnownLeaveTypeCodeBackfill = (leaveTypes) => {
  const existingCodes = new Map();

  for (const leaveType of leaveTypes) {
    if (leaveType.leave_type_code == null) {
      continue;
    }

    const codeKey = String(leaveType.leave_type_code)
      .trim()
      .toUpperCase();
    const existingId = existingCodes.get(codeKey);

    if (
      existingId !== undefined &&
      String(existingId) !== String(leaveType.leave_type_id)
    ) {
      throw new Error(
        `Duplicate existing leave type code: ${leaveType.leave_type_code}`
      );
    }

    existingCodes.set(codeKey, leaveType.leave_type_id);
  }

  const mappedCodes = new Map();
  const assignments = [];

  for (const leaveType of leaveTypes) {
    if (leaveType.leave_type_code != null) {
      continue;
    }

    const code = mapKnownLeaveTypeCode(leaveType.leave_type_name);
    if (!code) {
      continue;
    }

    const existingMappingId = mappedCodes.get(code);
    if (existingMappingId !== undefined) {
      throw new Error(
        `Multiple leave types map to code ${code}; resolve duplicate names before backfilling`
      );
    }

    const existingCodeId = existingCodes.get(code);
    if (existingCodeId !== undefined) {
      throw new Error(
        `Cannot map leave type ${leaveType.leave_type_name} to ${code}; that code is already assigned`
      );
    }

    mappedCodes.set(code, leaveType.leave_type_id);
    assignments.push({
      leave_type_id: leaveType.leave_type_id,
      leave_type_code: code,
    });
  }

  return assignments;
};
