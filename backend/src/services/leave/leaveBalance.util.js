import { calculateWorkingDays } from "./leaveHoliday.service.js";

export const NO_PAY_LEAVE_TYPE_CODE = "NO_PAY";
export const SUPPORTED_AUTOMATIC_CODES = new Set([
  "ANNUAL",
  "CASUAL",
  "MEDICAL",
]);
const SUPPORTED_EMPLOYMENT_TYPES = new Set([
  "Probation",
  "Permanent",
]);

export const normalizeDatabaseDate = (value) => {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      return null;
    }
    return value.toISOString().slice(0, 10);
  }

  if (typeof value !== "string") {
    return null;
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toISOString().slice(0, 10);
};

export const normalizeEmploymentType = (value) =>
  String(value ?? "").trim();

export const normalizeLeaveTypes = (leaveTypes) =>
  (leaveTypes ?? []).map((leaveType) => ({
    ...leaveType,
    leave_type_code:
      leaveType.leave_type_code == null
        ? null
        : String(leaveType.leave_type_code).trim().toUpperCase(),
  }));

export const groupRecordsByEmployeeAndType = (
  records,
  keyBuilder = (record) => `${record.emp_id}:${record.leave_type_id}`
) => {
  const map = new Map();
  for (const record of records ?? []) {
    const key = keyBuilder(record);
    if (!map.has(key)) {
      map.set(key, []);
    }
    map.get(key).push(record);
  }
  return map;
};

export const groupBalancesByEmployeeAndType = (balances) => {
  const map = new Map();
  for (const balance of balances ?? []) {
    map.set(`${balance.emp_id}:${balance.leave_type_id}`, balance);
  }
  return map;
};

const calculatePhaseAwareUsageByEmployeeAndType = ({
  requests,
  leaveTypesById,
  employmentHistoryByEmployee,
  leaveYear,
  holidayDates,
}) => {
  const usageByEmployeeAndType = new Map();
  const yearStart = `${leaveYear}-01-01`;
  const yearEnd = `${leaveYear}-12-31`;

  const getPermanentTransitionDate = (employeeId) => {
    const records = (employmentHistoryByEmployee.get(employeeId) ?? [])
      .map((record) => ({
        employment_type: normalizeEmploymentType(record.employment_type),
        effective_from: normalizeDatabaseDate(record.effective_from),
      }))
      .filter(
        (record) =>
          record.effective_from &&
          SUPPORTED_EMPLOYMENT_TYPES.has(record.employment_type)
      )
      .sort((left, right) =>
        left.effective_from.localeCompare(right.effective_from)
      );

    const firstPermanentInYear = records.find(
      (record) =>
        record.employment_type === "Permanent" &&
        record.effective_from >= yearStart &&
        record.effective_from <= yearEnd
    );

    if (!firstPermanentInYear) {
      return null;
    }

    const hasProbationBeforePermanent = records.some(
      (record) =>
        record.employment_type === "Probation" &&
        record.effective_from < firstPermanentInYear.effective_from
    );

    return hasProbationBeforePermanent
      ? firstPermanentInYear.effective_from
      : null;
  };

  for (const request of requests ?? []) {
    const requestStart = normalizeDatabaseDate(request.start_date);
    const requestEnd = normalizeDatabaseDate(request.end_date);
    if (!requestStart || !requestEnd || requestStart > requestEnd) {
      continue;
    }

    let overlapStart = requestStart > yearStart ? requestStart : yearStart;
    const overlapEnd = requestEnd < yearEnd ? requestEnd : yearEnd;

    if (overlapStart > overlapEnd) {
      continue;
    }

    const employeeId = Number(request.emp_id);
    const leaveTypeId = Number(request.leave_type_id);
    const leaveTypeCode = String(
      leaveTypesById.get(leaveTypeId)?.leave_type_code ?? ""
    ).toUpperCase();
    const permanentTransitionDate =
      getPermanentTransitionDate(employeeId);

    if (
      permanentTransitionDate &&
      SUPPORTED_AUTOMATIC_CODES.has(leaveTypeCode)
    ) {
      overlapStart =
        overlapStart < permanentTransitionDate
          ? permanentTransitionDate
          : overlapStart;
      if (overlapStart > overlapEnd) {
        continue;
      }
    }

    const usageDays = calculateWorkingDays(
      overlapStart,
      overlapEnd,
      holidayDates
    );

    if (usageDays <= 0) {
      continue;
    }

    const key = `${request.emp_id}:${request.leave_type_id}`;
    usageByEmployeeAndType.set(
      key,
      (usageByEmployeeAndType.get(key) ?? 0) +
        usageDays
    );
  }

  return usageByEmployeeAndType;
};

export const calculateApprovedUsageByEmployeeAndType = ({
  approvedRequests,
  leaveTypesById,
  employmentHistoryByEmployee,
  leaveYear,
  holidayDates,
}) =>
  calculatePhaseAwareUsageByEmployeeAndType({
    requests: approvedRequests,
    leaveTypesById,
    employmentHistoryByEmployee,
    leaveYear,
    holidayDates,
  });

export const calculatePendingUsageByEmployeeAndType = ({
  pendingRequests,
  leaveTypesById,
  employmentHistoryByEmployee,
  leaveYear,
  holidayDates,
}) =>
  calculatePhaseAwareUsageByEmployeeAndType({
    requests: pendingRequests,
    leaveTypesById,
    employmentHistoryByEmployee,
    leaveYear,
    holidayDates,
  });

export const buildEmploymentHistoryByEmployee = (histories) => {
  const historyByEmployee = new Map();

  for (const history of histories ?? []) {
    const employeeId = Number(history.emp_id);
    if (!Number.isInteger(employeeId) || employeeId <= 0) {
      continue;
    }
    if (!historyByEmployee.has(employeeId)) {
      historyByEmployee.set(employeeId, []);
    }

    historyByEmployee.get(employeeId).push({
      employment_type: history.employment_type,
      effective_from: history.effective_from,
      effective_to: history.effective_to ?? null,
    });
  }

  return historyByEmployee;
};

const inferCurrentEmploymentType = ({
  employmentStatus,
  normalizedHistories,
}) => {
  const status = normalizeEmploymentType(employmentStatus);
  if (status === "Probation") {
    return "Probation";
  }
  if (status === "Permanent") {
    return "Permanent";
  }

  return null;
};

export const resolveEmploymentHistoryForAllocation = ({
  joiningDate,
  employmentStatus,
  histories,
}) => {
  if (!joiningDate) {
    return [];
  }

  const normalized = (histories ?? [])
    .map((history) => ({
      employment_type: normalizeEmploymentType(history.employment_type),
      effective_from: normalizeDatabaseDate(history.effective_from),
      effective_to:
        history.effective_to == null
          ? null
          : normalizeDatabaseDate(history.effective_to),
    }))
    .filter(
      (history) =>
        history.effective_from &&
        SUPPORTED_EMPLOYMENT_TYPES.has(history.employment_type)
    )
    .sort((left, right) =>
      left.effective_from.localeCompare(right.effective_from)
    );

  if (normalized.length === 0) {
    const inferredEmploymentType = inferCurrentEmploymentType({
      employmentStatus,
      normalizedHistories: normalized,
    });
    if (inferredEmploymentType === null) {
      return [];
    }

    return [
      {
        employment_type: inferredEmploymentType,
        effective_from: joiningDate,
        effective_to: null,
      },
    ];
  }

  if (normalized.some((history) => history.effective_to === null)) {
    return normalized;
  }

  const last = normalized[normalized.length - 1];
  const inferredEmploymentType = inferCurrentEmploymentType({
    employmentStatus,
    normalizedHistories: normalized,
  });
  if (inferredEmploymentType === null) {
    return normalized;
  }

  normalized.push({
    employment_type: inferredEmploymentType,
    effective_from: last.effective_to ?? joiningDate,
    effective_to: null,
  });

  return normalized;
};

export const resolveEmploymentTypeForDisplay = ({
  employmentStatus,
  histories,
}) => {
  const normalized = (histories ?? [])
    .map((history) => ({
      employment_type: normalizeEmploymentType(history.employment_type),
      effective_from: normalizeDatabaseDate(history.effective_from),
      effective_to:
        history.effective_to == null
          ? null
          : normalizeDatabaseDate(history.effective_to),
    }))
    .filter(
      (history) =>
        history.effective_from &&
        SUPPORTED_EMPLOYMENT_TYPES.has(history.employment_type)
    )
    .sort((left, right) =>
      right.effective_from.localeCompare(left.effective_from)
    );

  if (normalized.length > 0) {
    const openRecord = normalized.find(
      (history) => history.effective_to === null
    );
    if (openRecord) {
      return openRecord.employment_type;
    }

    return normalized[0].employment_type;
  }

  const status = normalizeEmploymentType(employmentStatus);
  if (status === "Probation" || status === "Permanent") {
    return status;
  }

  return null;
};

export const getVisibleLeaveTypes = (leaveTypes) =>
  (leaveTypes ?? []).filter(
    (leaveType) => leaveType.leave_type_code !== NO_PAY_LEAVE_TYPE_CODE
  );
