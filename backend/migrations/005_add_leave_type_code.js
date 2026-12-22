import dotenv from "dotenv";
import sql from "mssql";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { planKnownLeaveTypeCodeBackfill } from "../src/services/leaveTypeCode.js";

dotenv.config();

const dbConfig = {
  server: process.env.DB_SERVER,
  port: Number(process.env.DB_PORT),
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  options: {
    encrypt: false,
    trustServerCertificate: true,
  },
};

export const validateLeaveTypeCodeColumn = (column) => {
  if (
    !column ||
    String(column.data_type).toLowerCase() !== "varchar" ||
    Number(column.max_length) !== 30 ||
    (column.is_nullable !== true && Number(column.is_nullable) !== 1)
  ) {
    throw new Error(
      "LEAVE_LeaveType.leave_type_code must be VARCHAR(30) NULL; existing column was not changed"
    );
  }
};

const normalizeFilterDefinition = (filterDefinition) =>
  String(filterDefinition ?? "")
    .replace(/[\s()[\]]/g, "")
    .toUpperCase();

export const validateLeaveTypeCodeIndex = (index) => {
  if (
    !index ||
    (index.is_unique !== true && Number(index.is_unique) !== 1) ||
    (index.has_filter !== true && Number(index.has_filter) !== 1) ||
    (index.is_disabled === true || Number(index.is_disabled) === 1) ||
    (index.is_hypothetical === true || Number(index.is_hypothetical) === 1) ||
    Number(index.key_column_count) !== 1 ||
    index.key_column_name !== "leave_type_code" ||
    Number(index.included_column_count) !== 0 ||
    (index.is_descending_key === true || Number(index.is_descending_key) === 1) ||
    normalizeFilterDefinition(index.filter_definition) !==
      "LEAVE_TYPE_CODEISNOTNULL"
  ) {
    throw new Error(
      "UX_LEAVE_LeaveType_leave_type_code exists with an incorrect definition; it was not changed"
    );
  }
};

const getLeaveTypeCodeColumn = async (transaction) => {
  const request = new sql.Request(transaction);
  const result = await request.query(`
    SELECT
      types.name AS data_type,
      columns.max_length,
      columns.is_nullable
    FROM sys.columns AS columns
    INNER JOIN sys.types AS types
      ON columns.user_type_id = types.user_type_id
    WHERE columns.object_id = OBJECT_ID(N'LEAVE_LeaveType', N'U')
      AND columns.name = N'leave_type_code';
  `);

  return result.recordset[0] ?? null;
};

const getLeaveTypeCodeIndex = async (transaction) => {
  const request = new sql.Request(transaction);
  const result = await request.query(`
    SELECT
      indexes.is_unique,
      indexes.has_filter,
      indexes.filter_definition,
      indexes.is_disabled,
      indexes.is_hypothetical,
      COUNT(CASE WHEN index_columns.key_ordinal > 0 THEN 1 END)
        AS key_column_count,
      MAX(CASE
        WHEN index_columns.key_ordinal = 1 THEN columns.name
      END) AS key_column_name,
      COUNT(CASE WHEN index_columns.is_included_column = 1 THEN 1 END)
        AS included_column_count,
      MAX(CASE
        WHEN index_columns.key_ordinal = 1
          THEN CONVERT(INT, index_columns.is_descending_key)
      END) AS is_descending_key
    FROM sys.indexes AS indexes
    LEFT JOIN sys.index_columns AS index_columns
      ON indexes.object_id = index_columns.object_id
      AND indexes.index_id = index_columns.index_id
    LEFT JOIN sys.columns AS columns
      ON index_columns.object_id = columns.object_id
      AND index_columns.column_id = columns.column_id
    WHERE indexes.object_id = OBJECT_ID(N'LEAVE_LeaveType', N'U')
      AND indexes.name = N'UX_LEAVE_LeaveType_leave_type_code'
    GROUP BY
      indexes.is_unique,
      indexes.has_filter,
      indexes.filter_definition,
      indexes.is_disabled,
      indexes.is_hypothetical;
  `);

  return result.recordset[0] ?? null;
};

const run = async () => {
  let transaction;
  let transactionStarted = false;
  let migrationError = null;

  try {
    const pool = await sql.connect(dbConfig);
    transaction = new sql.Transaction(pool);
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    transactionStarted = true;

    const schemaRequest = new sql.Request(transaction);
    await schemaRequest.query(`
      IF OBJECT_ID(N'LEAVE_LeaveType', N'U') IS NULL
        THROW 51000, 'LEAVE_LeaveType table does not exist', 1;

      IF COL_LENGTH(N'LEAVE_LeaveType', N'leave_type_code') IS NULL
      BEGIN
        ALTER TABLE LEAVE_LeaveType
          ADD leave_type_code VARCHAR(30) NULL;
      END;
    `);

    validateLeaveTypeCodeColumn(await getLeaveTypeCodeColumn(transaction));

    const selectRequest = new sql.Request(transaction);
    const result = await selectRequest.query(`
      SELECT leave_type_id, leave_type_name, leave_type_code
      FROM LEAVE_LeaveType WITH (UPDLOCK, HOLDLOCK);
    `);
    const assignments = planKnownLeaveTypeCodeBackfill(result.recordset);

    let leaveTypeCodeIndex = await getLeaveTypeCodeIndex(transaction);
    if (!leaveTypeCodeIndex) {
      const createIndexRequest = new sql.Request(transaction);
      await createIndexRequest.query(`
        CREATE UNIQUE INDEX UX_LEAVE_LeaveType_leave_type_code
          ON LEAVE_LeaveType (leave_type_code)
          WHERE leave_type_code IS NOT NULL;
      `);
      leaveTypeCodeIndex = await getLeaveTypeCodeIndex(transaction);
    }
    validateLeaveTypeCodeIndex(leaveTypeCodeIndex);

    for (const assignment of assignments) {
      const updateRequest = new sql.Request(transaction);
      updateRequest.input(
        "leave_type_id",
        sql.Int,
        assignment.leave_type_id
      );
      updateRequest.input(
        "leave_type_code",
        sql.VarChar(30),
        assignment.leave_type_code
      );

      const updateResult = await updateRequest.query(`
        UPDATE LEAVE_LeaveType
        SET leave_type_code = @leave_type_code
        WHERE leave_type_id = @leave_type_id
          AND leave_type_code IS NULL;
      `);

      if (updateResult.rowsAffected[0] !== 1) {
        throw new Error(
          `Could not backfill leave type code for leave_type_id ${assignment.leave_type_id}`
        );
      }
    }

    await transaction.commit();
    transactionStarted = false;
    return assignments.length;
  } catch (error) {
    migrationError = error;
    if (transactionStarted) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error("Failed to roll back leave type code migration:", rollbackError);
      }
    }

    throw error;
  } finally {
    try {
      await sql.close();
    } catch (closeError) {
      if (migrationError) {
        console.error("Failed to close SQL connection after migration error:", closeError);
      } else {
        throw closeError;
      }
    }
  }
};

const isDirectExecution =
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (isDirectExecution) {
  run()
    .then((mappedCount) => {
      console.log(
        `Leave type code migration completed; mapped ${mappedCount} known leave type(s).`
      );
    })
    .catch((error) => {
      console.error("Failed to add leave type codes:", error);
      process.exitCode = 1;
    });
}
