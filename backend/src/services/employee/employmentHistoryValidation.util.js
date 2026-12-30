import { validateJoiningDate } from "../leave/leaveAllocation.service.js";

const VALID_EMPLOYMENT_TYPES = new Set(["Probation", "Permanent"]);

const normalizeDateValue = (value, fieldName) => {
  if (value === null) {
    return null;
  }

  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new Error(`Invalid employment history ${fieldName}`);
    }

    return value.toISOString().slice(0, 10);
  }

  try {
    return validateJoiningDate(String(value));
  } catch {
    throw new Error(`Invalid employment history ${fieldName}`);
  }
};

export const normalizeEmploymentHistory = (
  history,
  { allowNullEmploymentType = false } = {}
) => {
  if (!Array.isArray(history)) {
    throw new Error("Employment history must be an array");
  }

  return history.map((record, index) => {
    if (!record || typeof record !== "object" || Array.isArray(record)) {
      throw new Error(`Invalid employment history record at index ${index}`);
    }

    const employmentType = record.employment_type ?? null;
    if (
      employmentType !== null &&
      !VALID_EMPLOYMENT_TYPES.has(String(employmentType))
    ) {
      throw new Error(
        `Invalid employment type at employment history index ${index}`
      );
    }
    if (employmentType === null && !allowNullEmploymentType) {
      throw new Error(
        `Invalid employment type at employment history index ${index}`
      );
    }

    const effectiveFrom = normalizeDateValue(
      record.effective_from,
      `effective_from at index ${index}`
    );
    const effectiveTo = normalizeDateValue(
      record.effective_to ?? null,
      `effective_to at index ${index}`
    );

    if (effectiveTo !== null && effectiveTo < effectiveFrom) {
      throw new Error(
        `Employment history effective_to precedes effective_from at index ${index}`
      );
    }

    return {
      ...record,
      employment_type: employmentType,
      effective_from: effectiveFrom,
      effective_to: effectiveTo,
    };
  });
};

export const assertEmploymentHistoryNoOverlap = (history) => {
  const sorted = [...history].sort((left, right) =>
    left.effective_from.localeCompare(right.effective_from)
  );

  let previousPeriod = null;
  for (const record of sorted) {
    if (
      previousPeriod &&
      (previousPeriod.effective_to === null ||
        record.effective_from < previousPeriod.effective_to)
    ) {
      const error = new Error("Employment history periods overlap");
      error.code = "EMPLOYMENT_HISTORY_OVERLAP";
      throw error;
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

  return sorted;
};

export const validateEmploymentHistory = (
  history,
  options = {}
) =>
  assertEmploymentHistoryNoOverlap(
    normalizeEmploymentHistory(history, options)
  );
