import sql from "mssql";

import {
  calculateAnnualLeaveEntitlement,
  calculateEmploymentBasedLeaveAllocation,
  calculateCasualLeaveEntitlement,
  calculateMedicalLeaveEntitlement,
  validateProbationCasualMonthlyRate,
  validateJoiningDate,
  validateMedicalMaxDays,
} from "./leaveAllocation.service.js";
import {
  getWorkingDaysByYear,
} from "./leaveRequest.service.js";

export const PREVIEW_REFERENCE_YEARS = [2026, 2027];
export const SUPPORTED_AUTOMATIC_CODES = new Set([
  "ANNUAL",
  "CASUAL",
  "MEDICAL",
]);

const getProbationCasualMonthlyRate = () =>
  validateProbationCasualMonthlyRate(
    process.env.PROBATION_CASUAL_LEAVE_PER_MONTH
  );

export const validateReferenceYears = (referenceYears) => {
  if (
    !Array.isArray(referenceYears) ||
    referenceYears.length !== 2 ||
    !referenceYears.every(Number.isInteger)
  ) {
    const error = new Error(
      "Reference years must be exactly [2026, 2027]"
    );
    error.code = "INVALID_REFERENCE_YEARS";
    throw error;
  }

  if (
    referenceYears[0] !== PREVIEW_REFERENCE_YEARS[0] ||
    referenceYears[1] !== PREVIEW_REFERENCE_YEARS[1] ||
    referenceYears[0] === referenceYears[1]
  ) {
    const error = new Error(
      "Reference years must be exactly [2026, 2027]"
    );
    error.code = "INVALID_REFERENCE_YEARS";
    throw error;
  }

  return [...referenceYears];
};

const toDecimal = (value) => {
  const number = Number(value ?? 0);
  return Number.isFinite(number) ? number : 0;
};

const normalizeDatabaseDate = (value) => {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      return null;
    }
    return value.toISOString().slice(0, 10);
  }

  if (typeof value !== "string") {
    return null;
  }

  try {
    return validateJoiningDate(value);
  } catch {
    return null;
  }
};

const normalizeRequestStatus = (status) =>
  String(status ?? "").trim().toLowerCase();

const hasInvalidOrNegativeBalanceDays = (balance) =>
  [
    balance?.allocated_days,
    balance?.carried_forward_days,
    balance?.used_days,
  ].some((value) => {
    const number = Number(value);
    return !Number.isFinite(number) || number < 0;
  });

const getDuplicateEmployeeIds = (employees) => {
  const counts = new Map();
  for (const employee of employees ?? []) {
    const id = Number(employee?.emp_id);
    if (Number.isInteger(id) && id > 0) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return new Set(
    [...counts.entries()]
      .filter(([, count]) => count > 1)
      .map(([id]) => id)
  );
};

const getDuplicateBalances = (balances) => {
  const groups = new Map();
  for (const balance of balances ?? []) {
    const key = [
      Number(balance.emp_id),
      Number(balance.leave_type_id),
      Number(balance.leave_year),
    ].join(":");
    if (!groups.has(key)) {
      groups.set(key, []);
    }
    groups.get(key).push(balance);
  }
  return groups;
};

const normalizeRequestForConflict = (request) => {
  const startDate = normalizeDatabaseDate(request.start_date);
  const endDate = normalizeDatabaseDate(request.end_date);
  return JSON.stringify({
    status: normalizeRequestStatus(request.status),
    emp_id: Number(request.emp_id),
    leave_type_id: Number(request.leave_type_id),
    start_date: startDate,
    end_date: endDate,
    total_days: Number(request.total_days),
  });
};

const deduplicateRequests = (requests) => {
  const accepted = [];
  const conflictingIds = new Map();
  const seen = new Map();

  for (const request of requests ?? []) {
    const requestId =
      request.leave_request_id == null
        ? null
        : String(request.leave_request_id);

    if (requestId === null) {
      if (
        normalizeRequestStatus(request.status) === "approved" ||
        normalizeRequestStatus(request.status) === "pending"
      ) {
        accepted.push(request);
      }
      continue;
    }

    if (!seen.has(requestId)) {
      seen.set(requestId, {
        request,
        normalized: normalizeRequestForConflict(request),
      });
      if (
        normalizeRequestStatus(request.status) === "approved" ||
        normalizeRequestStatus(request.status) === "pending"
      ) {
        accepted.push(request);
      }
      continue;
    }

    const previous = seen.get(requestId);
    if (previous.normalized !== normalizeRequestForConflict(request)) {
      conflictingIds.set(requestId, true);
    }
  }

  return { accepted, conflictingIds };
};

const splitApprovedRequestByYear = (
  request,
  referenceYears,
  holidayDates
) => {
  const daysByYear = {};
  const reliableByYear = {};
  for (const year of referenceYears) {
    daysByYear[year] = 0;
    reliableByYear[year] = false;
  }
  const affectedByYear = [];

  try {
    const startDate = normalizeDatabaseDate(request.start_date);
    const endDate = normalizeDatabaseDate(request.end_date);
    if (!startDate || !endDate) {
      return {
        daysByYear,
        reliableByYear,
        affectedByYear,
        reliable: false,
        reason: "Approved request has an invalid start or end date.",
      };
    }

    const requestedDays = Number(request.total_days);
    if (!Number.isFinite(requestedDays) || requestedDays < 0) {
      return {
        daysByYear,
        reliableByYear,
        affectedByYear,
        reliable: false,
        reason: "Approved request has invalid total_days.",
      };
    }

    const yearlyDays = getWorkingDaysByYear(
      startDate,
      endDate,
      holidayDates
    );
    const affectedYearItems = yearlyDays.filter((item) =>
      referenceYears.includes(item.leave_year)
    );

    if (affectedYearItems.length === 0) {
      return {
        daysByYear,
        reliableByYear,
        affectedByYear,
        reliable: true,
        reason: null,
      };
    }

    if (affectedYearItems.length === 1) {
      const item = affectedYearItems[0];
      affectedByYear.push(item.leave_year);
      const isReliableHalfDay =
        requestedDays === 0.5 &&
        item.total_days === 1;

      if (
        referenceYears.includes(item.leave_year) &&
        (requestedDays === item.total_days || isReliableHalfDay)
      ) {
        daysByYear[item.leave_year] = requestedDays;
        reliableByYear[item.leave_year] = true;

        return {
          daysByYear,
          reliableByYear,
          affectedByYear,
          reliable: true,
          reason: null,
        };
      }

      return {
        daysByYear,
        reliableByYear,
        affectedByYear,
        reliable: false,
        reason:
          "Approved request total_days differs from holiday-aware working days.",
      };
    }

    const workingDayTotal = affectedYearItems.reduce(
      (total, item) => total + item.total_days,
      0
    );

    if (
      requestedDays === workingDayTotal &&
      affectedYearItems.every((item) => item.total_days > 0)
    ) {
      for (const item of affectedYearItems) {
        affectedByYear.push(item.leave_year);
        daysByYear[item.leave_year] = item.total_days;
        reliableByYear[item.leave_year] = true;
      }

      return {
        daysByYear,
        reliableByYear,
        affectedByYear,
        reliable: true,
        reason: null,
      };
    }

    return {
      daysByYear,
      reliableByYear,
      affectedByYear: affectedYearItems
        .map((item) => item.leave_year),
      reliable: false,
      reason:
        "Cross-year approved request could not be reconciled reliably.",
    };
  } catch (error) {
    return {
      daysByYear,
      reliableByYear,
      affectedByYear,
      reliable: false,
      reason: `Approved request could not be reconciled: ${error.message}`,
    };
  }
};

const getPendingUsageForRequest = (
  request,
  referenceYears,
  holidaySet
) => {
  const overlapStart = normalizeDatabaseDate(request.start_date);
  const overlapEnd = normalizeDatabaseDate(request.end_date);
  if (!overlapStart || !overlapEnd) {
    return {
      daysByYear: {},
      reliableByYear: {},
      affectedByYear: [...referenceYears],
      reliable: false,
      reason: "Pending request has an invalid start or end date.",
    };
  }

  let yearlyDays;
  try {
    yearlyDays = getWorkingDaysByYear(
      overlapStart,
      overlapEnd,
      holidaySet
    );
  } catch (error) {
    return {
      daysByYear: {},
      reliableByYear: {},
      affectedByYear: [...referenceYears],
      reliable: false,
      reason: `Pending request could not be reconciled: ${error.message}`,
    };
  }

  const affectedYearItems = yearlyDays.filter((item) =>
    referenceYears.includes(item.leave_year)
  );
  const affectedByYear = affectedYearItems.map(
    (item) => item.leave_year
  );
  const fullWorkingDayTotal = yearlyDays.reduce(
    (total, item) => total + item.total_days,
    0
  );
  const daysByYear = {};
  const reliableByYear = {};

  for (const year of referenceYears) {
    daysByYear[year] = 0;
    reliableByYear[year] = false;
  }

  if (affectedYearItems.length === 0) {
    return {
      daysByYear,
      reliableByYear,
      affectedByYear,
      reliable: true,
      reason: null,
    };
  }

  if (request.total_days == null || request.total_days === "") {
    return {
      daysByYear,
      reliableByYear,
      affectedByYear,
      reliable: false,
      reason: "Pending request is missing total_days.",
    };
  }

  const requestedDays = Number(request.total_days);
  if (!Number.isFinite(requestedDays) || requestedDays < 0) {
    return {
      daysByYear,
      reliableByYear,
      affectedByYear,
      reliable: false,
      reason: "Pending request has invalid total_days.",
    };
  }

  if (
    requestedDays === 0.5 &&
    affectedYearItems.length === 1 &&
    affectedYearItems[0].total_days === 1 &&
    fullWorkingDayTotal === 1
  ) {
    daysByYear[affectedYearItems[0].leave_year] = 0.5;
    reliableByYear[affectedYearItems[0].leave_year] = true;
    return {
      daysByYear,
      reliableByYear,
      affectedByYear,
      reliable: true,
      reason: null,
    };
  }

  if (
    requestedDays === fullWorkingDayTotal &&
    affectedYearItems.every((item) => item.total_days >= 0)
  ) {
    for (const item of affectedYearItems) {
      daysByYear[item.leave_year] = item.total_days;
      reliableByYear[item.leave_year] = true;
    }
    return {
      daysByYear,
      reliableByYear,
      affectedByYear,
      reliable: true,
      reason: null,
    };
  }

  return {
    daysByYear,
    reliableByYear,
    affectedByYear,
    reliable: false,
    reason:
      "Pending request total_days differs from holiday-aware working days.",
  };
};

const resetSummary = (summary) => {
  summary.employees_examined = 0;
  summary.missing_balance_candidates = 0;
  summary.existing_balances_preserved = 0;
  summary.records_requiring_review = 0;
  summary.invalid_employee_records = 0;
  summary.unsupported_leave_types = 0;
  summary.not_eligible_records = 0;
};

const countSummaryAction = (summary, action) => {
  if (action === "MISSING_BALANCE") {
    summary.missing_balance_candidates += 1;
  } else if (action === "EXISTING_BALANCE_PRESERVED") {
    summary.existing_balances_preserved += 1;
  } else if (action === "REVIEW_REQUIRED") {
    summary.records_requiring_review += 1;
  } else if (action === "INVALID_EMPLOYEE_DATA") {
    summary.invalid_employee_records += 1;
  } else if (action === "UNSUPPORTED_LEAVE_TYPE") {
    summary.unsupported_leave_types += 1;
  } else if (action === "NOT_ELIGIBLE") {
    summary.not_eligible_records += 1;
  }
};

const balanceMatchesKey = (balance, employeeId, leaveTypeId, year) =>
  Number(balance.emp_id) === employeeId &&
  Number(balance.leave_type_id) === leaveTypeId &&
  Number(balance.leave_year) === year;

const existingBalanceShape = (balance) => ({
  leave_balance_id: balance.leave_balance_id,
  allocated_days: toDecimal(balance.allocated_days),
  carried_forward_days: toDecimal(balance.carried_forward_days),
  used_days: toDecimal(balance.used_days),
});

export const buildLeaveBalancePreview = ({
  employees,
  leaveTypes,
  employmentHistories,
  balances,
  approvedRequests,
  pendingRequests,
  holidayDates,
  referenceYears = PREVIEW_REFERENCE_YEARS,
  generatedAt = new Date().toISOString(),
}) => {
  const years = validateReferenceYears(referenceYears);
  const holidaySet =
    holidayDates instanceof Set ? holidayDates : new Set(holidayDates ?? []);

  const employeeList = employees ?? [];
  const employmentHistoryList = employmentHistories ?? [];
  const balanceList = balances ?? [];
  const leaveTypeList = leaveTypes ?? [];
  const duplicateEmployeeIds = getDuplicateEmployeeIds(employeeList);
  const duplicateBalanceGroups = getDuplicateBalances(balanceList);

  const activeLeaveTypes = leaveTypeList.filter(
    (leaveType) =>
      leaveType.is_active === true ||
      leaveType.is_active === 1 ||
      leaveType.is_active === undefined
  );

  const supportedTypesByCode = new Map();
  for (const leaveType of activeLeaveTypes) {
    const code = String(leaveType.leave_type_code ?? "")
      .trim()
      .toUpperCase();
    if (SUPPORTED_AUTOMATIC_CODES.has(code)) {
      if (!supportedTypesByCode.has(code)) {
        supportedTypesByCode.set(code, []);
      }
      supportedTypesByCode.get(code).push(leaveType);
    }
  }

  const summary = {
    employees_examined: employeeList.length,
    missing_balance_candidates: 0,
    existing_balances_preserved: 0,
    records_requiring_review: 0,
    invalid_employee_records: 0,
    unsupported_leave_types: 0,
    not_eligible_records: 0,
  };

  const leaveTypeDetails = leaveTypeList.map((leaveType) => ({
    leave_type_id: leaveType.leave_type_id,
    leave_type_name: leaveType.leave_type_name,
    leave_type_code:
      leaveType.leave_type_code == null
        ? null
        : String(leaveType.leave_type_code).trim().toUpperCase(),
    max_days:
      leaveType.max_days == null ? null : Number(leaveType.max_days),
    is_active: Boolean(
      leaveType.is_active === true || leaveType.is_active === 1
    ),
  }));

  const allRequests = [
    ...(approvedRequests ?? []).map((request) => ({
      ...request,
      status: request.status ?? "Approved",
    })),
    ...(pendingRequests ?? []).map((request) => ({
      ...request,
      status: request.status ?? "Pending",
    })),
  ];
  const deduplicated = deduplicateRequests(allRequests);
  const employeeRows = [];
  const processedEmployeeIds = new Set();
  const employmentHistoryByEmployee = new Map();

  for (const history of employmentHistoryList) {
    const employeeId = Number(history?.emp_id);
    if (!Number.isInteger(employeeId) || employeeId <= 0) {
      continue;
    }

    if (!employmentHistoryByEmployee.has(employeeId)) {
      employmentHistoryByEmployee.set(employeeId, []);
    }

    employmentHistoryByEmployee.get(employeeId).push({
      designation: history.designation,
      employment_type: history.employment_type,
      effective_from: history.effective_from,
      effective_to: history.effective_to ?? null,
    });
  }

  for (const employee of employeeList) {
    const employeeId = Number(employee.emp_id);
    if (processedEmployeeIds.has(employeeId)) {
      continue;
    }
    processedEmployeeIds.add(employeeId);
    const joiningDate = normalizeDatabaseDate(employee.joining_date);
    const isActive =
      employee.is_active === true ||
      employee.is_active === 1 ||
      employee.is_active === "1";

    let joiningValid = true;
    let joiningError = null;
    if (!joiningDate) {
      joiningValid = false;
      joiningError = "Employee has a missing or invalid joining date.";
    } else {
      try {
        validateJoiningDate(joiningDate);
      } catch (error) {
        joiningValid = false;
        joiningError = error.message;
      }
    }

    const records = [];
    const employeeEmploymentHistory =
      employmentHistoryByEmployee.get(employeeId) ?? [];
    const hasResolvableEmploymentHistory =
      employeeEmploymentHistory.length > 0 &&
      employeeEmploymentHistory.every(
        (history) =>
          history &&
          (history.employment_type === "Probation" ||
            history.employment_type === "Permanent")
      );
    const expectedAllocationsByYearAndCode = new Map();
    const expectedAllocationErrorsByYear = new Map();

    if (joiningValid && hasResolvableEmploymentHistory) {
      for (const year of years) {
        try {
          const allocation =
            calculateEmploymentBasedLeaveAllocation({
              joiningDate,
              employmentHistory: employeeEmploymentHistory,
              targetYear: year,
              leaveTypes: activeLeaveTypes,
              evaluationDate: `${year}-12-31`,
              probationCasualMonthlyRate:
                getProbationCasualMonthlyRate(),
            });

          expectedAllocationsByYearAndCode.set(`${year}:ANNUAL`, toDecimal(allocation.annual_leave));
          expectedAllocationsByYearAndCode.set(`${year}:CASUAL`, toDecimal(allocation.casual_leave));
          expectedAllocationsByYearAndCode.set(`${year}:MEDICAL`, toDecimal(allocation.medical_leave));
        } catch (error) {
          expectedAllocationErrorsByYear.set(
            year,
            `Employment-history allocation failed: ${error.message}`
          );
        }
      }
    }
    const approvedUsageByKey = new Map();
    const pendingUsageByKey = new Map();
    const approvedReliabilityByKey = new Map();
    const pendingReliabilityByKey = new Map();
    const conflictingRequestKeys = new Set();

    for (const request of deduplicated.accepted) {
      if (normalizeRequestStatus(request.status) !== "approved") {
        continue;
      }
      if (Number(request.emp_id) !== employeeId) {
        continue;
      }

      const requestId =
        request.leave_request_id == null
          ? null
          : String(request.leave_request_id);
      if (
        requestId !== null &&
        deduplicated.conflictingIds.has(requestId)
      ) {
        for (const year of years) {
          const key = `${Number(request.leave_type_id)}:${year}`;
          conflictingRequestKeys.add(key);
          approvedReliabilityByKey.set(
            key,
            "Duplicate approved request ID contains conflicting data."
          );
        }
        continue;
      }

      const split = splitApprovedRequestByYear(
        request,
        years,
        holidaySet
      );

      for (const year of years) {
        const key = `${Number(request.leave_type_id)}:${year}`;
        approvedUsageByKey.set(
          key,
          (approvedUsageByKey.get(key) ?? 0) +
            toDecimal(split.daysByYear[year])
        );
        if (
          split.affectedByYear.includes(year) &&
          !split.reliableByYear[year]
        ) {
          approvedReliabilityByKey.set(
            key,
            split.reason ?? "Approved usage could not be reconciled reliably."
          );
        }
      }
    }

    for (const request of deduplicated.accepted) {
      if (normalizeRequestStatus(request.status) !== "pending") {
        continue;
      }
      if (Number(request.emp_id) !== employeeId) {
        continue;
      }

      const requestId =
        request.leave_request_id == null
          ? null
          : String(request.leave_request_id);
      if (
        requestId !== null &&
        deduplicated.conflictingIds.has(requestId)
      ) {
        for (const year of years) {
          const key = `${Number(request.leave_type_id)}:${year}`;
          conflictingRequestKeys.add(key);
          pendingReliabilityByKey.set(
            key,
            "Duplicate pending request ID contains conflicting data."
          );
        }
        continue;
      }

      for (const year of years) {
        const key = `${Number(request.leave_type_id)}:${year}`;
        const overlap = getPendingUsageForRequest(
          request,
          years,
          holidaySet
        );
        pendingUsageByKey.set(
          key,
          (pendingUsageByKey.get(key) ?? 0) +
            toDecimal(overlap.daysByYear[year])
        );
        if (
          overlap.affectedByYear.includes(year) &&
          !overlap.reliableByYear[year]
        ) {
          pendingReliabilityByKey.set(
            key,
            overlap.reason ??
              "Pending usage could not be reconciled reliably."
          );
        }
      }
    }

    for (const code of ["ANNUAL", "CASUAL", "MEDICAL"]) {
      const typeRows = supportedTypesByCode.get(code) ?? [];

      for (const year of years) {
        let leaveType = typeRows.length === 1 ? typeRows[0] : null;
        let expectedAllocation = null;
        let action = "MISSING_BALANCE";
        let reason = null;

        if (typeRows.length === 0) {
          action = "REVIEW_REQUIRED";
          reason = `No active ${code} leave-type configuration was found.`;
        } else if (typeRows.length > 1) {
          action = "REVIEW_REQUIRED";
          reason = `Duplicate active ${code} leave-type configurations were found.`;
          const existingDuplicateCodeBalances = balanceList.filter(
            (balance) =>
              Number(balance.emp_id) === employeeId &&
              Number(balance.leave_year) === year &&
              (
                String(balance.leave_type_code ?? "")
                  .trim()
                  .toUpperCase() === code ||
                typeRows.some(
                  (typeRow) =>
                    Number(typeRow.leave_type_id) ===
                    Number(balance.leave_type_id)
                )
              )
          );
          if (existingDuplicateCodeBalances.length > 0) {
            continue;
          }
        } else if (!joiningValid) {
          action = "INVALID_EMPLOYEE_DATA";
          reason = joiningError;
        } else if (!isActive) {
          action = "REVIEW_REQUIRED";
          reason = "Inactive employee requires review before future allocation.";
        } else if (duplicateEmployeeIds.has(employeeId)) {
          action = "REVIEW_REQUIRED";
          reason = "Duplicate employee ID records require review.";
        } else if (expectedAllocationErrorsByYear.has(year)) {
          action = "REVIEW_REQUIRED";
          reason = expectedAllocationErrorsByYear.get(year);
        } else {
          try {
            const employmentBasedKey = `${year}:${code}`;
            if (
              hasResolvableEmploymentHistory &&
              expectedAllocationsByYearAndCode.has(employmentBasedKey)
            ) {
              expectedAllocation =
                expectedAllocationsByYearAndCode.get(employmentBasedKey);
            } else {
              if (code === "MEDICAL") {
                validateMedicalMaxDays(leaveType.max_days);
                expectedAllocation = calculateMedicalLeaveEntitlement(
                  joiningDate,
                  year,
                  leaveType.max_days
                );
              } else if (code === "ANNUAL") {
                expectedAllocation = calculateAnnualLeaveEntitlement(
                  joiningDate,
                  year
                );
              } else {
                expectedAllocation = calculateCasualLeaveEntitlement(
                  joiningDate,
                  year
                );
              }
            }

            const joiningYear = Number(joiningDate.slice(0, 4));
            if (
              joiningYear > year ||
              (code !== "MEDICAL" && expectedAllocation === 0)
            ) {
              action = "NOT_ELIGIBLE";
              reason =
                joiningYear > year
                  ? "Employee joins after the leave-year reference."
                  : "No entitlement is expected for this employee and leave year.";
            }
          } catch (error) {
            action = "REVIEW_REQUIRED";
            reason = `Allocation calculation failed: ${error.message}`;
          }
        }

        const leaveTypeId = leaveType?.leave_type_id ?? null;
        const matchingBalances =
          leaveTypeId == null
            ? []
            : balanceList.filter((balance) =>
                balanceMatchesKey(
                  balance,
                  employeeId,
                  leaveTypeId,
                  year
                )
              );

        const key = `${leaveTypeId}:${year}`;
        const approvedUsageDays = leaveTypeId == null
          ? 0
          : (approvedUsageByKey.get(key) ?? 0);
        const pendingUsageDays = leaveTypeId == null
          ? 0
          : (pendingUsageByKey.get(key) ?? 0);

        if (
          action !== "INVALID_EMPLOYEE_DATA" &&
          action !== "NOT_ELIGIBLE" &&
          action !== "REVIEW_REQUIRED"
        ) {
          if (matchingBalances.length > 1) {
            action = "REVIEW_REQUIRED";
            reason =
              "Duplicate employee/type/year balance records require review.";
          } else if (matchingBalances.length === 1) {
            const existing = matchingBalances[0];
            if (hasInvalidOrNegativeBalanceDays(existing)) {
              action = "REVIEW_REQUIRED";
              reason =
                "Existing balance contains invalid or negative day values.";
            } else if (
              toDecimal(existing.allocated_days) !==
              toDecimal(expectedAllocation)
            ) {
              action = "REVIEW_REQUIRED";
              reason =
                "Existing allocated days differ from the expected allocation.";
            } else if (
              Math.abs(
                toDecimal(existing.used_days) -
                approvedUsageDays
              ) > 0.01
            ) {
              action = "REVIEW_REQUIRED";
              reason =
                "Existing used days differ from approved leave usage.";
            } else {
              action = "EXISTING_BALANCE_PRESERVED";
              reason =
                "Existing balance matches expected allocation and approved usage.";
            }
          } else if (approvedUsageDays > 0) {
            action = "REVIEW_REQUIRED";
            reason =
              "Approved leave exists but the corresponding balance record is missing.";
          } else if (pendingUsageDays > expectedAllocation) {
            action = "REVIEW_REQUIRED";
            reason =
              "Pending leave usage exceeds the expected allocation.";
          } else {
            action = "MISSING_BALANCE";
            reason =
              "No existing balance record was found and no allocation conflict was detected.";
          }
        }

        if (
          leaveTypeId != null &&
          approvedReliabilityByKey.has(key)
        ) {
          action = "REVIEW_REQUIRED";
          reason = approvedReliabilityByKey.get(key);
        }
        if (
          leaveTypeId != null &&
          pendingReliabilityByKey.has(key)
        ) {
          action = "REVIEW_REQUIRED";
          reason = pendingReliabilityByKey.get(key);
        }
        if (
          leaveTypeId != null &&
          conflictingRequestKeys.has(key)
        ) {
          action = "REVIEW_REQUIRED";
          reason =
            "Duplicate request ID contains conflicting approved or pending data.";
        }

        const duplicateKey =
          leaveTypeId == null
            ? null
            : `${employeeId}:${leaveTypeId}:${year}`;
        const duplicateBalances =
          duplicateKey == null
            ? []
            : duplicateBalanceGroups.get(duplicateKey) ?? [];

        if (duplicateBalances.length > 1) {
          action = "REVIEW_REQUIRED";
          reason =
            "Duplicate employee/type/year balance records require review.";
        }

        const record = {
          leave_year: year,
          leave_type_id: leaveTypeId,
          leave_type_name: leaveType?.leave_type_name ?? code,
          leave_type_code: code,
          existing_balance:
            matchingBalances.length === 1
              ? existingBalanceShape(matchingBalances[0])
              : null,
          duplicate_balances:
            matchingBalances.length > 1
              ? matchingBalances.map(existingBalanceShape)
              : [],
          expected_allocation:
            expectedAllocation == null ? null : toDecimal(expectedAllocation),
          approved_usage: approvedUsageDays,
          pending_usage: pendingUsageDays,
          proposed_action: action,
          reason,
        };
        records.push(record);
      }
    }

    const employeeExistingBalances = balanceList.filter(
      (balance) => Number(balance.emp_id) === employeeId
    );

    for (const existing of employeeExistingBalances) {
      const code = String(existing.leave_type_code ?? "")
        .trim()
        .toUpperCase();

      if (code === "ANNUAL" || code === "CASUAL" || code === "MEDICAL") {
        const matchingActiveType = activeLeaveTypes.find(
          (leaveType) =>
            Number(leaveType.leave_type_id) ===
              Number(existing.leave_type_id) &&
            String(leaveType.leave_type_code ?? "")
              .trim()
              .toUpperCase() === code
        );
        const duplicateActiveConfig =
          (supportedTypesByCode.get(code)?.length ?? 0) > 1;
        if (matchingActiveType && !duplicateActiveConfig) {
          continue;
        }
      }

      for (const year of years) {
        if (Number(existing.leave_year) !== year) {
          continue;
        }

        let action = "UNSUPPORTED_LEAVE_TYPE";
        let reason =
          "Existing custom or NULL-code leave balance must be preserved.";

        if (code === "NO_PAY") {
          action = "EXISTING_BALANCE_PRESERVED";
          reason = "Existing No Pay balance must be preserved.";
        } else if (
          code === "ANNUAL" ||
          code === "CASUAL" ||
          code === "MEDICAL"
        ) {
          action = "REVIEW_REQUIRED";
          reason =
            "Existing supported balance is visible because its leave-type configuration is inactive or duplicated.";
        }

        const key = `${Number(existing.leave_type_id)}:${year}`;
        const approvedUsageDays = approvedUsageByKey.get(key) ?? 0;
        const pendingUsageDays = pendingUsageByKey.get(key) ?? 0;

        if (
          code !== "NO_PAY" &&
          Math.abs(
            toDecimal(existing.used_days) -
            approvedUsageDays
          ) > 0.01
        ) {
          action = "REVIEW_REQUIRED";
          reason =
            "Existing leave balance usage differs from approved leave usage.";
        }

        const duplicateKey =
          `${employeeId}:${Number(existing.leave_type_id)}:${year}`;
        const duplicateBalances =
          duplicateBalanceGroups.get(duplicateKey) ?? [];
        if (duplicateBalances.length > 1) {
          action = "REVIEW_REQUIRED";
          reason =
            "Duplicate employee/type/year balance records require review.";
        }

        if (
          approvedReliabilityByKey.has(key) ||
          pendingReliabilityByKey.has(key) ||
          conflictingRequestKeys.has(key)
        ) {
          action = "REVIEW_REQUIRED";
          reason =
            approvedReliabilityByKey.get(key) ??
            pendingReliabilityByKey.get(key) ??
            "Duplicate request ID contains conflicting approved or pending data.";
        }

        const record = {
          leave_year: year,
          leave_type_id: existing.leave_type_id,
          leave_type_name: existing.leave_type_name,
          leave_type_code: code || null,
          existing_balance: existingBalanceShape(existing),
          duplicate_balances:
            duplicateBalances.length > 1
              ? duplicateBalances.map(existingBalanceShape)
              : [],
          expected_allocation: null,
          approved_usage: approvedUsageDays,
          pending_usage: pendingUsageDays,
          proposed_action: action,
          reason,
        };
        records.push(record);
      }
    }

    employeeRows.push({
      employee_id: employeeId,
      employee_name: [employee.first_name, employee.last_name]
        .filter(Boolean)
        .join(" "),
      employee_code: employee.emp_code ?? null,
      joining_date: joiningDate,
      is_active: isActive,
      employment_status: employee.employment_status ?? null,
      records,
    });
  }

  resetSummary(summary);
  summary.employees_examined = processedEmployeeIds.size;
  for (const employeeRow of employeeRows) {
    for (const record of employeeRow.records) {
      countSummaryAction(summary, record.proposed_action);
    }
  }

  return {
    generated_timestamp: generatedAt,
    reference_years: [...years],
    summary,
    leave_types: leaveTypeDetails,
    employees: employeeRows,
  };
};

export const getLeaveBalancePreview = async (
  referenceYears = PREVIEW_REFERENCE_YEARS,
  transaction = null
) => {
  const years = validateReferenceYears(referenceYears);

  const employeesRequest = new sql.Request(transaction);
  const employeesResult = await employeesRequest.query(`
    SELECT
      emp_id,
      emp_code,
      first_name,
      last_name,
      joining_date,
      is_active,
      employment_status
    FROM EMP_Emp
  `);

  const leaveTypesRequest = new sql.Request(transaction);
  const leaveTypesResult = await leaveTypesRequest.query(`
    SELECT
      leave_type_id,
      leave_type_name,
      leave_type_code,
      max_days,
      is_active
    FROM LEAVE_LeaveType
  `);

  const balancesRequest = new sql.Request(transaction);
  balancesRequest.input("year_1", sql.Int, years[0]);
  balancesRequest.input("year_2", sql.Int, years[1]);
  const balancesResult = await balancesRequest.query(`
    SELECT
      b.leave_balance_id,
      b.emp_id,
      b.leave_type_id,
      lt.leave_type_name,
      lt.leave_type_code,
      b.leave_year,
      b.allocated_days,
      b.carried_forward_days,
      b.used_days
    FROM LEAVE_EmployeeBalance b
    INNER JOIN LEAVE_LeaveType lt
      ON lt.leave_type_id = b.leave_type_id
    WHERE b.leave_year IN (@year_1, @year_2)
  `);

  const approvedRequest = new sql.Request(transaction);
  approvedRequest.input("year_1", sql.Int, years[0]);
  approvedRequest.input("year_2", sql.Int, years[1]);
  const approvedResult = await approvedRequest.query(`
    SELECT
      lr.leave_request_id,
      lr.emp_id,
      lr.leave_type_id,
      lr.start_date,
      lr.end_date,
      lr.total_days,
      lr.status
    FROM LEAVE_Request lr
    WHERE lr.status = 'Approved'
      AND lr.start_date < DATEFROMPARTS(@year_2 + 1, 1, 1)
      AND lr.end_date >= DATEFROMPARTS(@year_1, 1, 1)
  `);

  const pendingRequest = new sql.Request(transaction);
  pendingRequest.input("year_1", sql.Int, years[0]);
  pendingRequest.input("year_2", sql.Int, years[1]);
  const pendingResult = await pendingRequest.query(`
    SELECT
      lr.leave_request_id,
      lr.emp_id,
      lr.leave_type_id,
      lr.start_date,
      lr.end_date,
      lr.total_days,
      lr.status
    FROM LEAVE_Request lr
    WHERE lr.status = 'Pending'
      AND lr.start_date < DATEFROMPARTS(@year_2 + 1, 1, 1)
      AND lr.end_date >= DATEFROMPARTS(@year_1, 1, 1)
  `);

  const holidayRequest = new sql.Request(transaction);
  holidayRequest.input("year_1", sql.Int, years[0]);
  holidayRequest.input("year_2", sql.Int, years[1]);
  const holidayResult = await holidayRequest.query(`
    SELECT DISTINCT
      CONVERT(VARCHAR(10), holiday_date, 23) AS holiday_date
    FROM LEAVE_HolidayCalendar
    WHERE is_active = 1
      AND holiday_date >= DATEFROMPARTS(@year_1, 1, 1)
      AND holiday_date <= DATEFROMPARTS(@year_2, 12, 31)
  `);

  const employmentHistoryRequest = new sql.Request(transaction);
  const employmentHistoryResult =
    await employmentHistoryRequest.query(`
      SELECT
        emp_id,
        designation,
        employment_type,
        CONVERT(VARCHAR(10), effective_from, 23) AS effective_from,
        CONVERT(VARCHAR(10), effective_to, 23) AS effective_to
      FROM EMP_DesignationHistory
    `);

  return buildLeaveBalancePreview({
    employees: employeesResult.recordset,
    leaveTypes: leaveTypesResult.recordset,
    employmentHistories: employmentHistoryResult.recordset,
    balances: balancesResult.recordset,
    approvedRequests: approvedResult.recordset,
    pendingRequests: pendingResult.recordset,
    holidayDates: holidayResult.recordset.map(
      (row) => row.holiday_date
    ),
    referenceYears: years,
  });
};
