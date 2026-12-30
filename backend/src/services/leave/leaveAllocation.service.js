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

const normalizeEmploymentDate = (value, fieldName) => {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }

  try {
    return toDateOnly(value).dateString;
  } catch {
    throw new Error(`Invalid employment history ${fieldName}`);
  }
};

export const processEmployeeEmploymentHistory = (history) => {
  if (!Array.isArray(history)) {
    throw new Error("Employment history must be an array");
  }

  const records = history.map((record, index) => {
    if (!record || typeof record !== "object" || Array.isArray(record)) {
      throw new Error(`Invalid employment history record at index ${index}`);
    }

    if (!["Probation", "Permanent"].includes(record.employment_type)) {
      throw new Error(
        `Invalid employment type at employment history index ${index}`
      );
    }

    const effectiveFrom = normalizeEmploymentDate(
      record.effective_from,
      `effective_from at index ${index}`
    );
    const effectiveTo =
      record.effective_to === null
        ? null
        : normalizeEmploymentDate(
            record.effective_to,
            `effective_to at index ${index}`
          );

    if (effectiveTo !== null && effectiveTo < effectiveFrom) {
      throw new Error(
        `Employment history effective_to precedes effective_from at index ${index}`
      );
    }

    return {
      ...record,
      effective_from: effectiveFrom,
      effective_to: effectiveTo,
    };
  });

  records.sort((left, right) =>
    left.effective_from.localeCompare(right.effective_from)
  );

  let previousPeriod = null;
  for (const record of records) {
    if (
      previousPeriod &&
      (previousPeriod.effective_to === null ||
        record.effective_from < previousPeriod.effective_to)
    ) {
      throw new Error("Employment history periods overlap");
    }

      if (
    !previousPeriod ||
    record.effective_to === null ||
    (previousPeriod.effective_to !== null &&
      record.effective_to > previousPeriod.effective_to)
  ) {
    previousPeriod = record;
  }
  }

  const probationPeriods = records.filter(
    (record) => record.employment_type === "Probation"
  );
  const permanentPeriods = records.filter(
    (record) => record.employment_type === "Permanent"
  );

  return {
    records,
    probationPeriods,
    permanentPeriods,
    permanentLeaveCalculationBaseDate:
      permanentPeriods[0]?.effective_from ?? null,
  };
};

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

export const validateProbationCasualMonthlyRate = (value) => {
  if (value === undefined || value === null || value === "") {
    return 0.5;
  }

  const amount = Number(value);
  if (!Number.isFinite(amount) || (amount !== 0.5 && amount !== 1)) {
    const error = new Error(
      "Probation Casual Leave monthly rate must be either 0.5 or 1"
    );
    error.code = "INVALID_PROBATION_CASUAL_MONTHLY_RATE";
    throw error;
  }

  return amount;
};

const validateConfiguredLeaveDays = (
  value,
  defaultValue,
  settingName
) => {
  if (value === undefined || value === null || value === "") {
    return defaultValue;
  }

  const amount = validateMedicalMaxDays(value);
  if (amount <= 0) {
    const error = new Error(
      `${settingName} must be greater than zero`
    );
    error.code = `INVALID_${settingName}`;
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

const addOneMonthClamped = (date, period) => {
  const totalMonths = date.year * 12 + date.month - 1 + period;
  const year = Math.floor(totalMonths / 12);
  const monthIndex = totalMonths % 12;
  const day = lastValidDay(year, monthIndex, date.day);
  return { year, monthIndex, day };
};

const roundToTwoDecimals = (value) => Math.round(value * 100) / 100;

const calculateRemainingFullMonthsFromDate = (dateString, targetYear) => {
  const date = toDateOnly(dateString);

  if (date.year < targetYear) {
    return 12;
  }

  if (date.year > targetYear) {
    return 0;
  }

  if (date.month === 12 && date.day > 1) {
    return 0;
  }

  if (date.day === 1) {
    return 13 - date.month;
  }

  return 12 - date.month;
};

const calculateProratedPermanentLeave = (
  annualEntitlementDays,
  permanentBaseDate,
  targetYear
) => {
  if (!permanentBaseDate) {
    return 0;
  }

  const permanentDate = toDateOnly(permanentBaseDate);
  if (targetYear < permanentDate.year) {
    return 0;
  }

  if (targetYear > permanentDate.year) {
    return annualEntitlementDays;
  }

  const remainingFullMonths = calculateRemainingFullMonthsFromDate(
    permanentBaseDate,
    targetYear
  );
  return roundToTwoDecimals((annualEntitlementDays / 12) * remainingFullMonths);
};

const calculateAnnualLeaveFromPermanentDate = (
  permanentBaseDate,
  targetYear,
  fullEntitlementDays
) => {
  if (!permanentBaseDate) {
    return 0;
  }

  const permanentDate = toDateOnly(permanentBaseDate);
  if (targetYear < permanentDate.year) {
    return 0;
  }

  if (targetYear > permanentDate.year) {
    return fullEntitlementDays;
  }

  const q2 = roundToTwoDecimals((fullEntitlementDays * 10) / 14);
  const q3 = roundToTwoDecimals((fullEntitlementDays * 7) / 14);
  const q4 = roundToTwoDecimals((fullEntitlementDays * 4) / 14);
  const dateString = permanentDate.dateString;

  if (dateString < `${targetYear}-04-01`) return fullEntitlementDays;
  if (dateString < `${targetYear}-07-01`) return q2;
  if (dateString < `${targetYear}-10-01`) return q3;
  return q4;
};

const getSriLankaCalendarDate = () => {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: "Asia/Colombo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const getPart = (type) => parts.find((part) => part.type === type).value;

  return `${getPart("year")}-${getPart("month")}-${getPart("day")}`;
};

export const calculateProbationCasualLeaveEntitlement = (
  employmentHistory,
  asOfDate = getSriLankaCalendarDate(),
  monthlyRate = 0.5
) => {
  const { probationPeriods } =
    processEmployeeEmploymentHistory(employmentHistory);
  const validatedMonthlyRate =
    validateProbationCasualMonthlyRate(monthlyRate);
  let asOf;
  try {
    asOf = toDateOnly(asOfDate);
  } catch {
    throw new Error("Invalid evaluation date");
  }

  const mergedPeriods = [];

  for (const period of probationPeriods) {
    const previousPeriod = mergedPeriods[mergedPeriods.length - 1];

    if (
      previousPeriod &&
      previousPeriod.effective_to === period.effective_from
    ) {
      previousPeriod.effective_to = period.effective_to;
    } else {
      mergedPeriods.push({ ...period });
    }
  }

  let completedMonths = 0;

  for (const period of mergedPeriods) {
    const start = toDateOnly(period.effective_from);
    // An anniversary on the shared end/confirmation date counts, but never afterward.
    const endDate =
      period.effective_to === null ||
      period.effective_to > asOf.dateString
        ? asOf.dateString
        : period.effective_to;

    if (start.dateString > endDate) {
      continue;
    }

    const end = toDateOnly(endDate);
    for (let month = 1; ; month += 1) {
      const anniversary = addOneMonthClamped(start, month);
      const anniversaryDate = new Date(
        Date.UTC(anniversary.year, anniversary.monthIndex, anniversary.day)
      );
      const periodEnd = new Date(
        Date.UTC(end.year, end.month - 1, end.day)
      );

      if (anniversaryDate > periodEnd) {
        break;
      }

      completedMonths += 1;
    }
  }

  return completedMonths * validatedMonthlyRate;
};

export const calculateAnnualLeaveEntitlement = (
  joiningDate,
  availabilityYear,
  fullEntitlementDays = 14
) => {
  const joining = toDateOnly(joiningDate);
  const year = validateAvailabilityYear(availabilityYear);
  const fullDays = validateConfiguredLeaveDays(
    fullEntitlementDays,
    14,
    "PERMANENT_ANNUAL_LEAVE_DAYS"
  );
  const round = (value) => Math.round(value * 100) / 100;
  const proratedByQuarter = {
    q1: fullDays,
    q2: round((fullDays * 10) / 14),
    q3: round((fullDays * 7) / 14),
    q4: round((fullDays * 4) / 14),
  };

  if (year <= joining.year) {
    return 0;
  }

  const earnedYear = year - 1;
  if (joining.year < earnedYear) {
    return fullDays;
  }

  if (joining.month <= 3) return proratedByQuarter.q1;
  if (joining.month <= 6) return proratedByQuarter.q2;
  if (joining.month <= 9) return proratedByQuarter.q3;
  return proratedByQuarter.q4;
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

export const calculateEmploymentBasedLeaveAllocation = (
  joiningDateOrOptions,
  employmentHistory,
  targetYear,
  leaveTypes,
  evaluationDate,
  probationCasualMonthlyRate
) => {
  const options =
    joiningDateOrOptions &&
    typeof joiningDateOrOptions === "object" &&
    !Array.isArray(joiningDateOrOptions)
      ? joiningDateOrOptions
      : null;

  const joiningDate = validateJoiningDate(
    options?.joiningDate ?? options?.joining_date ?? joiningDateOrOptions
  );
  const history =
    options?.employmentHistory ?? options?.employment_history ?? employmentHistory;
  const year = validateAvailabilityYear(
    options?.targetYear ?? options?.target_leave_year ?? targetYear
  );
  const configs =
    options?.leaveTypes ?? options?.leave_types ?? leaveTypes;
  const evaluatedAt =
    options?.evaluationDate ?? options?.evaluation_date ?? evaluationDate;
  const probationMonthlyRate = validateProbationCasualMonthlyRate(
    options?.probationCasualMonthlyRate ??
    options?.probation_casual_monthly_rate ??
    probationCasualMonthlyRate
  );
  const configuredPermanentAnnualDays = validateConfiguredLeaveDays(
    options?.permanentAnnualLeaveDays ??
      options?.permanent_annual_leave_days ??
      process.env.PERMANENT_ANNUAL_LEAVE_DAYS,
    14,
    "PERMANENT_ANNUAL_LEAVE_DAYS"
  );
  const configuredPermanentCasualDays = validateConfiguredLeaveDays(
    options?.permanentCasualLeaveDays ??
      options?.permanent_casual_leave_days ??
      process.env.PERMANENT_CASUAL_LEAVE_DAYS,
    7,
    "PERMANENT_CASUAL_LEAVE_DAYS"
  );
  const configuredPermanentMedicalDays = validateConfiguredLeaveDays(
    options?.permanentMedicalLeaveDays ??
      options?.permanent_medical_leave_days ??
      process.env.PERMANENT_MEDICAL_LEAVE_DAYS,
    7,
    "PERMANENT_MEDICAL_LEAVE_DAYS"
  );

  if (!Array.isArray(history) || history.length === 0) {
    throw new Error("Employment history is required");
  }

  if (!Array.isArray(configs)) {
    throw new Error("Leave type configurations must be provided as an array");
  }

  const processedHistory = processEmployeeEmploymentHistory(history);
  const permanentBaseDate =
    processedHistory.permanentLeaveCalculationBaseDate;

  const targetStart = `${year}-01-01`;
  const targetEnd = `${year}-12-31`;
  const evaluatedDateString =
    evaluatedAt === undefined
      ? getSriLankaCalendarDate()
      : toDateOnly(evaluatedAt).dateString;

  const effectiveEvaluationDate =
    evaluatedDateString < targetStart
      ? null
      : evaluatedDateString > targetEnd
        ? targetEnd
        : evaluatedDateString;

  let probationCasualLeave = 0;

  if (
    processedHistory.probationPeriods.length > 0 &&
    effectiveEvaluationDate !== null
  ) {
    const targetStartDate = toDateOnly(targetStart);
    const startUtc = new Date(
      Date.UTC(targetStartDate.year, targetStartDate.month - 1, targetStartDate.day)
    );
    startUtc.setUTCDate(startUtc.getUTCDate() - 1);
    const dayBeforeTargetYear = startUtc.toISOString().slice(0, 10);

    const entitlementThroughEvaluation =
      calculateProbationCasualLeaveEntitlement(
        processedHistory.probationPeriods,
        effectiveEvaluationDate,
        probationMonthlyRate
      );
    const entitlementBeforeTargetYear =
      calculateProbationCasualLeaveEntitlement(
        processedHistory.probationPeriods,
        dayBeforeTargetYear,
        probationMonthlyRate
      );

    probationCasualLeave =
      entitlementThroughEvaluation - entitlementBeforeTargetYear;
  }

  const isPermanentInTargetYear =
    permanentBaseDate !== null && permanentBaseDate <= targetEnd;

  const allocationByCode = {
    ANNUAL: 0,
    CASUAL: 0,
    MEDICAL: 0,
    NO_PAY: 0,
  };

  const probationCasualAllocation = probationCasualLeave;
  let permanentCasualAllocation = 0;

  for (const leaveType of configs) {
    if (leaveType?.is_active === false) {
      continue;
    }

    const code = normalizeLeaveTypeCode(leaveType.leave_type_code);
    if (code === "ANNUAL") {
      allocationByCode.ANNUAL = isPermanentInTargetYear
        ? calculateAnnualLeaveFromPermanentDate(
          permanentBaseDate,
          year,
          configuredPermanentAnnualDays
        )
        : 0;
    } else if (code === "CASUAL") {
      permanentCasualAllocation = isPermanentInTargetYear
        ? calculateProratedPermanentLeave(
          configuredPermanentCasualDays,
          permanentBaseDate,
          year
        )
        : 0;
      allocationByCode.CASUAL = isPermanentInTargetYear
        ? permanentCasualAllocation
        : probationCasualAllocation;
    } else if (code === "MEDICAL") {
      allocationByCode.MEDICAL = isPermanentInTargetYear
        ? calculateProratedPermanentLeave(
          configuredPermanentMedicalDays,
          permanentBaseDate,
          year
        )
        : 0;
    } else if (code === "NO_PAY") {
      allocationByCode.NO_PAY = 0;
    }
  }

  const allocations = configs
    .filter((leaveType) => leaveType?.is_active !== false)
    .map((leaveType) => {
      const code = normalizeLeaveTypeCode(leaveType.leave_type_code);
      return {
        ...(leaveType.leave_type_id !== undefined
          ? { leave_type_id: leaveType.leave_type_id }
          : {}),
        leave_type_code: code,
        allocated_days: allocationByCode[code],
        probation_allocated_days:
          code === "CASUAL" ? probationCasualAllocation : 0,
        permanent_allocated_days:
          code === "CASUAL" ? permanentCasualAllocation : 0,
      };
    });

  return {
    joining_date: joiningDate,
    target_leave_year: year,
    permanent_leave_calculation_base_date: permanentBaseDate,
    probation_casual_leave: probationCasualAllocation,
    permanent_casual_leave: permanentCasualAllocation,
    annual_leave: allocationByCode.ANNUAL,
    casual_leave: allocationByCode.CASUAL,
    medical_leave: allocationByCode.MEDICAL,
    no_pay_leave: allocationByCode.NO_PAY,
    allocations,
  };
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
