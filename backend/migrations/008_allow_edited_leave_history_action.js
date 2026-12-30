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

    const request = new sql.Request(transaction);
    await request.query(`
      IF OBJECT_ID(N'dbo.LEAVE_RequestHistory', N'U') IS NULL
        THROW 51000, 'dbo.LEAVE_RequestHistory table does not exist', 1;

      DECLARE @existingConstraintName NVARCHAR(128);
      DECLARE @existingConstraintDefinition NVARCHAR(MAX);

      SELECT TOP (1)
        @existingConstraintName = cc.name,
        @existingConstraintDefinition = cc.definition
      FROM sys.check_constraints cc
      JOIN sys.columns col
        ON col.object_id = cc.parent_object_id
      WHERE cc.parent_object_id = OBJECT_ID(N'dbo.LEAVE_RequestHistory', N'U')
        AND col.name = N'action'
        AND cc.definition LIKE N'%Submitted%'
        AND cc.definition LIKE N'%Approved%'
        AND cc.definition LIKE N'%Rejected%';

      IF @existingConstraintName IS NOT NULL
         AND @existingConstraintDefinition NOT LIKE N'%Edited%'
      BEGIN
        EXEC(
          N'ALTER TABLE dbo.LEAVE_RequestHistory DROP CONSTRAINT [' +
          @existingConstraintName +
          N'];'
        );
      END;

      IF NOT EXISTS (
        SELECT 1
        FROM sys.check_constraints
        WHERE parent_object_id = OBJECT_ID(N'dbo.LEAVE_RequestHistory', N'U')
          AND name = N'CK_LeaveHistory_Action'
          AND definition LIKE N'%Submitted%'
          AND definition LIKE N'%Edited%'
          AND definition LIKE N'%Approved%'
          AND definition LIKE N'%Rejected%'
      )
      BEGIN
        IF EXISTS (
          SELECT 1
          FROM sys.check_constraints
          WHERE parent_object_id = OBJECT_ID(N'dbo.LEAVE_RequestHistory', N'U')
            AND name = N'CK_LeaveHistory_Action'
        )
        BEGIN
          ALTER TABLE dbo.LEAVE_RequestHistory
          DROP CONSTRAINT CK_LeaveHistory_Action;
        END;

        ALTER TABLE dbo.LEAVE_RequestHistory
        ADD CONSTRAINT CK_LeaveHistory_Action
          CHECK (action IN ('Submitted', 'Edited', 'Approved', 'Rejected'));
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
          "Failed to roll back leave history action migration:",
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
  run()
    .then(() => {
      console.log("Leave history action migration completed successfully.");
    })
    .catch((error) => {
      console.error("Failed to update leave history action constraint:", error);
      process.exitCode = 1;
    });
}
