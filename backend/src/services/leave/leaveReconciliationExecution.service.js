
import sql from "mssql";

import {
  getLeaveBalancePreview,
} from "./leaveReconciliation.service.js";

export const getLeaveBalanceReconciliationCandidates = (preview) => {
  const missingCandidates = preview.employees.flatMap((employee) =>
    employee.records
      .filter(
        (record) => record.proposed_action === "MISSING_BALANCE",
      )
      .map((record) => ({
        candidate_type: "INSERT_MISSING_BALANCE",
        emp_id: employee.employee_id,
        leave_type_id: record.leave_type_id,
        leave_year: record.leave_year,
        allocated_days: record.expected_allocation,
      })),
  );

  const updateCandidates = preview.employees.flatMap((employee) =>
    employee.records
      .filter((record) =>
        record.proposed_action === "REVIEW_REQUIRED" &&
        record.reason ===
          "Existing allocated days differ from the expected allocation." &&
        record.existing_balance &&
        Number.isFinite(Number(record.expected_allocation)) &&
        Number(record.expected_allocation) >= 0 &&
        (!Array.isArray(record.duplicate_balances) ||
          record.duplicate_balances.length === 0) &&
        Number(record.approved_usage) <= Number(record.expected_allocation) &&
        Number(record.pending_usage) <= Number(record.expected_allocation) &&
        Number(record.existing_balance.used_days) <=
          Number(record.expected_allocation)
      )
      .map((record) => ({
        candidate_type: "UPDATE_ALLOCATION_MISMATCH",
        emp_id: employee.employee_id,
        leave_type_id: record.leave_type_id,
        leave_year: record.leave_year,
        allocated_days: record.expected_allocation,
      })),
  );

  return [...missingCandidates, ...updateCandidates];
};

export const executeLeaveBalanceReconciliation = async () => {
  const transaction = new sql.Transaction();

  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);

    // 1. Generate a fresh preview inside the transaction.
    const preview = await getLeaveBalancePreview(
      [2026, 2027],
      transaction,
    );

    // 2. Select only records marked as MISSING_BALANCE.
    const candidates =
      getLeaveBalanceReconciliationCandidates(preview);

    // 3. Validate every candidate before inserting anything.
    for (const candidate of candidates) {
      if (
        !Number.isInteger(candidate.emp_id) ||
        !Number.isInteger(candidate.leave_type_id) ||
        !Number.isInteger(candidate.leave_year) ||
        !Number.isFinite(candidate.allocated_days) ||
        candidate.allocated_days < 0
      ) {
        throw new Error(
          "Invalid leave balance reconciliation candidate.",
        );
      }
    }

    // 4. Insert missing balances without modifying existing ones.
    let insertedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;

    for (const candidate of candidates) {
      const request = new sql.Request(transaction);

      request.input("emp_id", sql.Int, candidate.emp_id);
      request.input("leave_type_id", sql.Int, candidate.leave_type_id);
      request.input("leave_year", sql.Int, candidate.leave_year);
      request.input(
        "allocated_days",
        sql.Decimal(5, 2),
        candidate.allocated_days,
      );

      if (candidate.candidate_type === "UPDATE_ALLOCATION_MISMATCH") {
        const result = await request.query(`
          UPDATE LEAVE_EmployeeBalance
          SET allocated_days = @allocated_days,
              updated_at = GETDATE()
          WHERE emp_id = @emp_id
            AND leave_type_id = @leave_type_id
            AND leave_year = @leave_year
            AND allocated_days <> @allocated_days;
        `);

        if ((result.rowsAffected?.[0] ?? 0) > 0) {
          updatedCount += 1;
        } else {
          skippedCount += 1;
        }
      } else {
        const result = await request.query(`
          IF NOT EXISTS (
            SELECT 1
            FROM LEAVE_EmployeeBalance WITH (UPDLOCK, HOLDLOCK)
            WHERE emp_id = @emp_id
              AND leave_type_id = @leave_type_id
              AND leave_year = @leave_year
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
              @emp_id,
              @leave_type_id,
              @leave_year,
              @allocated_days,
              0,
              0
            );

            SELECT CAST(1 AS BIT) AS inserted;
          END
          ELSE
          BEGIN
            SELECT CAST(0 AS BIT) AS inserted;
          END;
        `);

        if (result.recordset[0]?.inserted) {
          insertedCount += 1;
        } else {
          skippedCount += 1;
        }
      }
    }

    // 5. Commit only after all insertions succeed.
    await transaction.commit();

    return {
      success: true,
      message: "Leave balance reconciliation completed.",
      inserted_count: insertedCount,
      updated_count: updatedCount,
      skipped_count: skippedCount,
      candidates_count: candidates.length,
    };
  } catch (error) {
    try {
      await transaction.rollback();
    } catch (rollbackError) {
      console.error(
        "Reconciliation rollback failed:",
        rollbackError,
      );
    }

    throw error;
  }
};

export const previewLeaveBalanceReconciliationExecution = async ({
  createTransaction = () => new sql.Transaction(),
  getPreview = getLeaveBalancePreview,
} = {}) => {
  const transaction = createTransaction();

  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);

    const preview = await getPreview(
      [2026, 2027],
      transaction,
    );

    const candidates =
      getLeaveBalanceReconciliationCandidates(preview);

    // Dry run: rollback instead of committing.
    await transaction.rollback();

    return {
      success: true,
      message: "Dry run completed. No database records were changed.",
      candidates_count: candidates.length,
      candidates,
    };
  } catch (error) {
    try {
      await transaction.rollback();
    } catch (rollbackError) {
      console.error(
        "Dry-run rollback failed:",
        rollbackError,
      );
    }

    throw error;
  }
};
