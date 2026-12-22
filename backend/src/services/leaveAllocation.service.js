const SUPPORTED_LEAVE_TYPE_CODES = new Set([
  "ANNUAL",
  "CASUAL",
  "MEDICAL",
  "NO_PAY",
]);

const toDateOnly = (value) => {
  if (typeof value !== "string") {
    throw new Error("Invalid joining date format");
  }

  const dateString = value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateString)) {
    throw new Error("Invalid joining date format");
  }

  const [year, month, day] = dateString.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new Error("Invalid joining date");
  }

  return { dateString, year, month, day };
};

export const validateJoiningDate = (value) => toDateOnly(value).dateString;

export const validateAvailabilityYear = (value) => {
  if (!Number.isInteger(value) || value < 2000 || value > 9998) {
    const error = new Error(
      "Availability year must be an integer between 2000 and 9998"
    );
    error.code = "INVALID_AVAILABILITY_YEAR";
    throw error;
  }
  return value;
};

const normalizeLeaveTypeCode = (code) => {
  const normalized = String(code ?? "").trim().toUpperCase();

  if (!SUPPORTED_LEAVE_TYPE_CODES.has(normalized)) {
    const error = new Error(
      `Unsupported leave type code: ${normalized || "(missing)"}`
    );
    error.code = "UNSUPPORTED_LEAVE_TYPE_CODE";
    throw error;
  }

  return normalized;
};

export const validateMedicalMaxDays = (value) => {
  if (
    value === undefined ||
    value === null ||
    value === "" ||
    typeof value === "boolean"
  ) {
    const error = new Error(
      "Medical Leave max_days must be a valid non-negative decimal"
    );
    error.code = "INVALID_MEDICAL_MAX_DAYS";
    throw error;
  }

  const amount = Number(value);
  if (
    !Number.isFinite(amount) ||
    amount < 0 ||
    amount > 999.99 ||
    !/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(String(value).trim())
  ) {
    const error = new Error(
      "Medical Leave max_days must be a valid non-negative decimal"
    );
    error.code = "INVALID_MEDICAL_MAX_DAYS";
    throw error;
  }

  return amount;
};

const lastValidDay = (year, monthIndex, preferredDay) => {
  const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  return Math.min(preferredDay, lastDay);
};

const addTwoMonthsClamped = (joining, period) => {
  const totalMonths =
    (joining.year * 12 + joining.month - 1) + period * 2;
  const year = Math.floor(totalMonths / 12);
  const monthIndex = totalMonths % 12;
  const day = lastValidDay(year, monthIndex, joining.day);
  return { year, monthIndex, day };
};

export const calculateAnnualLeaveEntitlement = (
  joiningDate,
  availabilityYear
) => {
  const joining = toDateOnly(joiningDate);
  const year = validateAvailabilityYear(availabilityYear);

  if (year <= joining.year) {
    return 0;
  }

  const earnedYear = year - 1;
  if (joining.year < earnedYear) {
    return 14;
  }

  if (joining.month <= 3) return 14;
  if (joining.month <= 6) return 10;
  if (joining.month <= 9) return 7;
  return 4;
};

export const calculateCasualLeaveEntitlement = (
  joiningDate,
  availabilityYear
) => {
  const joining = toDateOnly(joiningDate);
  const year = validateAvailabilityYear(availabilityYear);

  if (year < joining.year) {
    return 0;
  }

  if (year > joining.year) {
    return 7;
  }

  const yearEnd = new Date(Date.UTC(year, 11, 31));
  let completedPeriods = 0;

  for (let period = 1; period <= 6; period += 1) {
    const anniversary = addTwoMonthsClamped(joining, period);
    const anniversaryDate = new Date(
      Date.UTC(anniversary.year, anniversary.monthIndex, anniversary.day)
    );

    if (anniversaryDate <= yearEnd) {
      completedPeriods += 1;
    } else {
      break;
    }
  }

  return Math.min(completedPeriods, 7);
};

export const calculateMedicalLeaveEntitlement = (
  joiningDate,
  availabilityYear,
  maxDays
) => {
  const joining = toDateOnly(joiningDate);
  const year = validateAvailabilityYear(availabilityYear);
  const amount = validateMedicalMaxDays(maxDays);

  if (year < joining.year) {
    return 0;
  }

  return amount;
};

export const calculateLeaveAllocation = (
  joiningDate,
  leaveTypeCode,
  availabilityYear,
  maxDays
) => {
  const code = normalizeLeaveTypeCode(leaveTypeCode);

  if (code === "ANNUAL") {
    return calculateAnnualLeaveEntitlement(joiningDate, availabilityYear);
  }
  if (code === "CASUAL") {
    return calculateCasualLeaveEntitlement(joiningDate, availabilityYear);
  }
  if (code === "MEDICAL") {
    return calculateMedicalLeaveEntitlement(
      joiningDate,
      availabilityYear,
      maxDays
    );
  }
  return 0;
};

export const generateInitialLeaveBalances = (
  joiningDate,
  referenceYear,
  leaveTypes
) => {
  const joining = toDateOnly(joiningDate);
  const year = validateAvailabilityYear(referenceYear);

  if (!Array.isArray(leaveTypes)) {
    throw new Error("Leave types must be provided as an array");
  }

  for (const leaveType of leaveTypes) {
    if (leaveType?.is_active === false) {
      continue;
    }

    const code = normalizeLeaveTypeCode(leaveType.leave_type_code);
    if (code === "MEDICAL") {
      validateMedicalMaxDays(leaveType.max_days);
    }
  }

  if (joining.year > year) {
    return [];
  }

  const balances = [];

  for (const leaveType of leaveTypes) {
    if (leaveType?.is_active === false) {
      continue;
    }

    const code = normalizeLeaveTypeCode(leaveType.leave_type_code);

    for (const availabilityYear of [year, year + 1]) {
      if (availabilityYear > 9998) {
        break;
      }

      const allocatedDays = calculateLeaveAllocation(
        joining.dateString,
        code,
        availabilityYear,
        leaveType.max_days
      );

      if (code === "NO_PAY") {
        continue;
      }

      if (code === "MEDICAL" || allocatedDays > 0) {
        const row = {
          leave_type_code: code,
          leave_year: availabilityYear,
          allocated_days: allocatedDays,
        };

        if (leaveType.leave_type_id !== undefined) {
          row.leave_type_id = leaveType.leave_type_id;
        }

        balances.push(row);
      }
    }
  }

  return balances;
};

export const calculateAnnualLeave = calculateAnnualLeaveEntitlement;
export const calculateCasualLeave = calculateCasualLeaveEntitlement;
export const calculateMedicalLeave = calculateMedicalLeaveEntitlement;
export const calculateInitialLeaveBalances = generateInitialLeaveBalances;
export const determineInitialLeaveBalances = generateInitialLeaveBalances;
