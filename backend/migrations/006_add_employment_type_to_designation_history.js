import dotenv from "dotenv";
import sql from "mssql";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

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

const run = async () => {
  let transaction;
  let transactionStarted = false;
  let migrationError = null;

  try {
    const pool = await sql.connect(dbConfig);
    transaction = new sql.Transaction(pool);
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    transactionStarted = true;

    const tableRequest = new sql.Request(transaction);
    await tableRequest.query(`
      IF OBJECT_ID(N'dbo.EMP_DesignationHistory', N'U') IS NULL
        THROW 51000, 'dbo.EMP_DesignationHistory table does not exist', 1;
    `);

    const columnRequest = new sql.Request(transaction);
    await columnRequest.query(`
      IF COL_LENGTH(N'dbo.EMP_DesignationHistory', N'employment_type') IS NULL
      BEGIN
        ALTER TABLE dbo.EMP_DesignationHistory
          ADD employment_type VARCHAR(20) NULL;
      END;
    `);

    const constraintRequest = new sql.Request(transaction);
    await constraintRequest.query(`
      IF NOT EXISTS (
        SELECT 1
        FROM sys.check_constraints
        WHERE parent_object_id =
          OBJECT_ID(N'dbo.EMP_DesignationHistory', N'U')
          AND name = N'CK_EMP_DesignationHistory_employment_type'
      )
      BEGIN
        ALTER TABLE dbo.EMP_DesignationHistory
          ADD CONSTRAINT CK_EMP_DesignationHistory_employment_type
          CHECK (
            employment_type IS NULL
            OR employment_type IN ('Probation', 'Permanent')
          );
      END;
    `);

    await transaction.commit();
    transactionStarted = false;
  } catch (error) {
    migrationError = error;

    if (transactionStarted) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error(
          "Failed to roll back employment type migration:",
          rollbackError
        );
      }
    }

    throw error;
  } finally {
    try {
      await sql.close();
    } catch (closeError) {
      if (migrationError) {
        console.error(
          "Failed to close SQL connection after migration error:",
          closeError
        );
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
  run().catch((error) => {
    console.error(
      "Failed to add employment_type to dbo.EMP_DesignationHistory:",
      error
    );
    process.exitCode = 1;
  });
}
