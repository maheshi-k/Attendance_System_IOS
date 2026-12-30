
import sql from "mssql";

import {
  calculateLeaveAllocation,
  calculateEmploymentBasedLeaveAllocation,
  validateJoiningDate,
  validateAvailabilityYear,
  validateMedicalMaxDays,
  validateProbationCasualMonthlyRate,
} from "./leaveAllocation.service.js";

const SUPPORTED_LEAVE_TYPES = ["ANNUAL", "CASUAL", "MEDICAL"];
const SUPPORTED_EMPLOYMENT_TYPES = new Set(["Probation", "Permanent"]);

const getProbationCasualMonthlyRate = () =>
  validateProbationCasualMonthlyRate(
    process.env.PROBATION_CASUAL_LEAVE_PER_MONTH
  );

// Start a real SQL Server transaction.
const createSqlTransaction = async () => {
  const transaction = new sql.Transaction();

  await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);

  return {
    transaction,
    commit: () => transaction.commit(),
    rollback: () => transaction.rollback(),
  };
};

// Retrieve active employees.
const getActiveEmployees = async (transaction, targetYear) => {
  const result = await new sql.Request(transaction)
    .input("targetYear", sql.Int, targetYear)
    .query(`
      SELECT
        emp_id,
        CONVERT(VARCHAR(10), joining_date, 23) AS joining_date
      FROM EMP_Emp
      WHERE is_active = 1
        AND joining_date IS NOT NULL
        AND joining_date < DATEFROMPARTS(@targetYear + 1, 1, 1);
    `);

  return result.recordset;
};

const getActiveEmployeeEmploymentHistories = async (
  transaction,
  targetYear
) => {
  const result = await new sql.Request(transaction)
    .input("targetYear", sql.Int, targetYear)
    .query(`
      SELECT
        h.emp_id,
        h.employment_type,
        CONVERT(VARCHAR(10), h.effective_from, 23) AS effective_from,
        CONVERT(VARCHAR(10), h.effective_to, 23) AS effective_to
      FROM EMP_DesignationHistory h
      INNER JOIN EMP_Emp e
        ON h.emp_id = e.emp_id
      WHERE e.is_active = 1
        AND e.joining_date IS NOT NULL
        AND e.joining_date < DATEFROMPARTS(@targetYear + 1, 1, 1);
    `);

  return result.recordset;
};

// Retrieve supported active leave types.
const getActiveLeaveTypes = async (transaction) => {
  const result = await new sql.Request(transaction).query(`
    SELECT
      leave_type_id,
      leave_type_code,
      max_days
    FROM LEAVE_LeaveType
    WHERE is_active = 1
      AND leave_type_code IN ('ANNUAL', 'CASUAL', 'MEDICAL');
  `);

  return result.recordset;
};

// Insert a balance only when one does not already exist.
const insertBalanceIfMissing = async (
  transaction,
  employeeId,
  leaveTypeId,
  targetYear,
  allocatedDays,
) => {
  const result = await new sql.Request(transaction)
    .input("empId", sql.Int, employeeId)
    .input("leaveTypeId", sql.Int, leaveTypeId)
    .input("leaveYear", sql.Int, targetYear)
    .input("allocatedDays", sql.Decimal(5, 2), allocatedDays)
    .query(`
      IF NOT EXISTS (
        SELECT 1
        FROM LEAVE_EmployeeBalance WITH (UPDLOCK, HOLDLOCK)
        WHERE emp_id = @empId
          AND leave_type_id = @leaveTypeId
          AND leave_year = @leaveYear
      )
      BEGIN
        INSERT INTO LEAVE_EmployeeBalance (
          emp_id,
          leave_type_id,
          leave_year,
          allocated_days,
          carried_forward_days,
          used_days
        )
        VALUES (
          @empId,
          @leaveTypeId,
          @leaveYear,
          @allocatedDays,
          0,
          0
        );

        SELECT 1 AS inserted;
      END
      ELSE
      BEGIN
        SELECT 0 AS inserted;
      END;
    `);

  return result.recordset[0]?.inserted === 1;
};

/**
 * Generate annual leave balances for all active employees.
 *
 * Existing balances are preserved.
 * Existing used_days values are never reset.
 * Employees on probation are included.
 *
 * The optional dependencies argument allows isolated testing
 * without connecting to the real database.
 */
export const generateAnnualLeaveBalances = async (
  targetYear,
  existingTransaction = null,
  dependencies = {},
) => {
  validateAvailabilityYear(targetYear);

  const createTransaction =
    dependencies.createTransaction || createSqlTransaction;

  const getEmployees =
    dependencies.getEmployees || getActiveEmployees;
  const getEmploymentHistories =
    dependencies.getEmploymentHistories ||
    getActiveEmployeeEmploymentHistories;

  const getLeaveTypes =
    dependencies.getLeaveTypes || getActiveLeaveTypes;

  const insertBalance =
    dependencies.insertBalanceIfMissing || insertBalanceIfMissing;

  let transaction;
  let commit;
  let rollback;
  let ownsTransaction = false;

  try {
    if (existingTransaction) {
      transaction = existingTransaction;
      commit = async () => {};
      rollback = async () => {};
    } else {
      const transactionContext = await createTransaction();

      transaction = transactionContext.transaction;
      commit = transactionContext.commit;
      rollback = transactionContext.rollback;
      ownsTransaction = true;
    }

    const employees = (await getEmployees(transaction, targetYear)).filter(
    (employee) => {
        const joiningDate = validateJoiningDate(employee.joining_date);

        return Number(joiningDate.slice(0, 4)) <= targetYear;
    },
    );
    const employmentHistories =
      await getEmploymentHistories(transaction, targetYear);
    const leaveTypes = await getLeaveTypes(transaction);

    if (!leaveTypes.length) {
      throw new Error(
        "No active Annual, Casual, or Medical leave types were found.",
      );
    }

    const normalizedLeaveTypes = leaveTypes.map((leaveType) => ({
        ...leaveType,
        leave_type_code: String(leaveType.leave_type_code).trim().toUpperCase(),
    }));

    const medicalTypes = normalizedLeaveTypes.filter(
      (leaveType) => leaveType.leave_type_code === "MEDICAL",
    );

    if (medicalTypes.length !== 1) {
      throw new Error(
        "Exactly one active Medical leave type must be configured.",
      );
    }

    validateMedicalMaxDays(medicalTypes[0].max_days);

    const employmentHistoryByEmployee = new Map();
    for (const history of employmentHistories) {
      const employeeId = Number(history?.emp_id);
      if (!Number.isInteger(employeeId) || employeeId <= 0) {
        continue;
      }

      if (!employmentHistoryByEmployee.has(employeeId)) {
        employmentHistoryByEmployee.set(employeeId, []);
      }

      employmentHistoryByEmployee.get(employeeId).push({
        employment_type: history.employment_type,
        effective_from: history.effective_from,
        effective_to: history.effective_to ?? null,
      });
    }

    const probationCasualMonthlyRate = getProbationCasualMonthlyRate();

    let insertedCount = 0;
    let existingCount = 0;
    let skippedCount = 0;

    for (const employee of employees) {
      const joiningDate = validateJoiningDate(employee.joining_date);
      const employeeHistory =
        employmentHistoryByEmployee.get(employee.emp_id) ?? [];
      const hasResolvableEmploymentHistory =
        employeeHistory.length > 0 &&
        employeeHistory.every(
          (history) =>
            history &&
            SUPPORTED_EMPLOYMENT_TYPES.has(
              String(history.employment_type ?? "").trim()
            )
        );

      const employmentBasedAllocationByType = hasResolvableEmploymentHistory
        ? calculateEmploymentBasedLeaveAllocation({
          joiningDate,
          employmentHistory: employeeHistory,
          targetYear,
          leaveTypes: normalizedLeaveTypes,
          evaluationDate: `${targetYear}-12-31`,
          probationCasualMonthlyRate,
        })
        : null;

      for (const leaveType of normalizedLeaveTypes) {
        const leaveTypeCode = leaveType.leave_type_code;

        if (!SUPPORTED_LEAVE_TYPES.includes(leaveTypeCode)) {
          continue;
        }

        const allocatedDays =
          employmentBasedAllocationByType == null
            ? calculateLeaveAllocation(
              joiningDate,
              leaveTypeCode,
              targetYear,
              leaveType.max_days,
            )
            : Number(
              employmentBasedAllocationByType.allocations.find(
                (allocation) =>
                  allocation.leave_type_code === leaveTypeCode
              )?.allocated_days ?? 0
            );

        // No zero-allocation Annual or Casual balance rows.
        // Medical balance rows are retained even when allocation is zero.
        if (allocatedDays <= 0 && leaveTypeCode !== "MEDICAL") {
          skippedCount++;
          continue;
        }

        const inserted = await insertBalance(
          transaction,
          employee.emp_id,
          leaveType.leave_type_id,
          targetYear,
          allocatedDays,
        );

        if (inserted) {
          insertedCount++;
        } else {
          existingCount++;
        }
      }
    }

    if (ownsTransaction) {
      await commit();
    }

    return {
      success: true,
      target_year: targetYear,
      employees_processed: employees.length,
      inserted_count: insertedCount,
      existing_count: existingCount,
      skipped_count: skippedCount,
      message: `Annual leave allocation completed for ${targetYear}.`,
    };
  } catch (error) {
    if (ownsTransaction && rollback) {
      try {
        await rollback();
      } catch (rollbackError) {
        console.error(
          "Annual leave allocation rollback failed:",
          rollbackError,
        );
      }
    }

    throw error;
  }
};
