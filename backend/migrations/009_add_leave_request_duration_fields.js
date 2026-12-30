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
      IF OBJECT_ID(N'dbo.LEAVE_Request', N'U') IS NULL
        THROW 51000, 'dbo.LEAVE_Request table does not exist', 1;
    `);

    await new sql.Request(transaction).query(`
      IF COL_LENGTH(N'dbo.LEAVE_Request', N'duration_mode') IS NULL
      BEGIN
        ALTER TABLE dbo.LEAVE_Request
          ADD duration_mode VARCHAR(20) NULL;
      END;
    `);

    await new sql.Request(transaction).query(`
      IF COL_LENGTH(N'dbo.LEAVE_Request', N'day_type') IS NULL
      BEGIN
        ALTER TABLE dbo.LEAVE_Request
          ADD day_type VARCHAR(20) NULL;
      END;
    `);

    await new sql.Request(transaction).query(`
      IF COL_LENGTH(N'dbo.LEAVE_Request', N'half_day_period') IS NULL
      BEGIN
        ALTER TABLE dbo.LEAVE_Request
          ADD half_day_period VARCHAR(20) NULL;
      END;
    `);

    await new sql.Request(transaction).query(`
      UPDATE dbo.LEAVE_Request
      SET duration_mode = CASE
          WHEN start_date = end_date THEN 'single_day'
          ELSE 'date_range'
        END
      WHERE duration_mode IS NULL;
    `);

    await new sql.Request(transaction).query(`
      UPDATE dbo.LEAVE_Request
      SET day_type = CASE
          WHEN total_days = 0.5 AND start_date = end_date THEN 'half_day'
          WHEN start_date = end_date THEN 'full_day'
          ELSE NULL
        END
      WHERE day_type IS NULL;
    `);

    await new sql.Request(transaction).query(`
      IF EXISTS (
        SELECT 1
        FROM sys.check_constraints
        WHERE parent_object_id = OBJECT_ID(N'dbo.LEAVE_Request', N'U')
          AND name = N'CK_LEAVE_Request_duration_mode'
      )
      BEGIN
        ALTER TABLE dbo.LEAVE_Request
          DROP CONSTRAINT CK_LEAVE_Request_duration_mode;
      END;

      ALTER TABLE dbo.LEAVE_Request
        ADD CONSTRAINT CK_LEAVE_Request_duration_mode
        CHECK (duration_mode IN ('date_range', 'single_day'));
    `);

    await new sql.Request(transaction).query(`
      IF EXISTS (
        SELECT 1
        FROM sys.check_constraints
        WHERE parent_object_id = OBJECT_ID(N'dbo.LEAVE_Request', N'U')
          AND name = N'CK_LEAVE_Request_day_type'
      )
      BEGIN
        ALTER TABLE dbo.LEAVE_Request
          DROP CONSTRAINT CK_LEAVE_Request_day_type;
      END;

      ALTER TABLE dbo.LEAVE_Request
        ADD CONSTRAINT CK_LEAVE_Request_day_type
        CHECK (day_type IS NULL OR day_type IN ('full_day', 'half_day'));
    `);

    await new sql.Request(transaction).query(`
      IF EXISTS (
        SELECT 1
        FROM sys.check_constraints
        WHERE parent_object_id = OBJECT_ID(N'dbo.LEAVE_Request', N'U')
          AND name = N'CK_LEAVE_Request_half_day_period'
      )
      BEGIN
        ALTER TABLE dbo.LEAVE_Request
          DROP CONSTRAINT CK_LEAVE_Request_half_day_period;
      END;

      ALTER TABLE dbo.LEAVE_Request
        ADD CONSTRAINT CK_LEAVE_Request_half_day_period
        CHECK (
          half_day_period IS NULL
          OR half_day_period IN ('morning', 'afternoon')
        );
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
          "Failed to roll back leave request duration migration:",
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
      console.log("Leave request duration migration completed successfully.");
    })
    .catch((error) => {
      console.error("Failed to add leave request duration fields:", error);
      process.exitCode = 1;
    });
}
