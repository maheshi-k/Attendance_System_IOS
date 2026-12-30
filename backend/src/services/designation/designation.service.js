import sql from "mssql";
import { validateJoiningDate } from "../leave/leaveAllocation.service.js";
import { validateEmploymentHistory } from "../employee/employmentHistoryValidation.util.js";

const dayBefore = (dateString) => {
  const date = new Date(`${dateString}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
};

export const getDesignationHistory = async (emp_id) => {
  const result = await sql.query`
    SELECT
      designation_history_id,
      emp_id,
      designation,
      employment_type,
      effective_from,
      effective_to,
      created_at,
      updated_at
    FROM EMP_DesignationHistory
    WHERE emp_id = ${emp_id}
    ORDER BY effective_from DESC;
  `;

  return result.recordset;
};

export const changeDesignation = async (
  emp_id,
  designation,
  employment_type,
  effective_from
) => {
  const normalizedEffectiveFrom = validateJoiningDate(String(effective_from));
  const transaction = new sql.Transaction();

  try {
    await transaction.begin();

    // 1. Check employee
    const employeeResult = await transaction.request()
      .input("emp_id", sql.Int, emp_id)
      .query(`
        SELECT emp_id
        FROM EMP_Emp
        WHERE emp_id = @emp_id
      `);

    if (employeeResult.recordset.length === 0) {
      throw new Error("Employee not found");
    }

    // 2. Find current designation
    const currentResult = await transaction.request()
      .input("emp_id", sql.Int, emp_id)
      .query(`
        SELECT TOP 1
          designation_history_id,
          designation,
          effective_from
        FROM EMP_DesignationHistory
        WHERE emp_id = @emp_id
          AND effective_to IS NULL
        ORDER BY effective_from DESC
      `);

    const current = currentResult.recordset[0];
    const existingHistoryResult = await transaction.request()
      .input("emp_id", sql.Int, emp_id)
      .query(`
        SELECT
          designation_history_id,
          designation,
          employment_type,
          CONVERT(VARCHAR(10), effective_from, 23) AS effective_from,
          CONVERT(VARCHAR(10), effective_to, 23) AS effective_to
        FROM EMP_DesignationHistory
        WHERE emp_id = @emp_id
        ORDER BY effective_from, designation_history_id
      `);

    const candidateHistory = existingHistoryResult.recordset.map((history) => {
      if (
        current &&
        history.designation_history_id === current.designation_history_id
      ) {
        return {
          ...history,
          effective_to: dayBefore(normalizedEffectiveFrom),
        };
      }
      return history;
    });

    candidateHistory.push({
      designation,
      employment_type,
      effective_from: normalizedEffectiveFrom,
      effective_to: null,
    });

    validateEmploymentHistory(candidateHistory);

    // 3. Close current designation
    if (current) {
      await transaction.request()
        .input(
          "designation_history_id",
          sql.Int,
          current.designation_history_id
        )
        .input(
          "effective_to",
          sql.Date,
          dayBefore(normalizedEffectiveFrom)
        )
        .query(`
          UPDATE EMP_DesignationHistory
          SET
            effective_to = @effective_to,
            updated_at = GETDATE()
          WHERE designation_history_id = @designation_history_id
        `);
    }

    // 4. Create new designation history
    await transaction.request()
      .input("emp_id", sql.Int, emp_id)
      .input("designation", sql.VarChar(100), designation)
      .input("employment_type", sql.VarChar(20), employment_type)
      .input("effective_from", sql.Date, normalizedEffectiveFrom)
      .query(`
        INSERT INTO EMP_DesignationHistory (
          emp_id,
          designation,
          employment_type,
          effective_from
        )
        VALUES (
          @emp_id,
          @designation,
          @employment_type,
          @effective_from
        )
      `);

    // 5. Update current designation in EMP_Emp
    const updatedEmployee = await transaction.request()
      .input("emp_id", sql.Int, emp_id)
      .input("designation", sql.VarChar(100), designation)
      .query(`
        UPDATE EMP_Emp
        SET
          designation = @designation,
          updated_at = GETDATE()
        OUTPUT
          INSERTED.emp_id,
          INSERTED.emp_code,
          INSERTED.designation,
          INSERTED.updated_at
        WHERE emp_id = @emp_id
      `);

    await transaction.commit();

    return updatedEmployee.recordset[0];

  } catch (error) {
    await transaction.rollback();
    throw error;
  }
};