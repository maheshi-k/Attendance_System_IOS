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

    const updateRequest = new sql.Request(transaction);
    const result = await updateRequest.query(`
      IF OBJECT_ID(N'dbo.EMP_Emp', N'U') IS NULL
        THROW 51000, 'dbo.EMP_Emp table does not exist', 1;

      UPDATE dbo.EMP_Emp
      SET employment_status = 'Active'
      WHERE employment_status = 'Probation';

      SELECT @@ROWCOUNT AS updated_count;
    `);

    await transaction.commit();
    transactionStarted = false;
    return result.recordset[0]?.updated_count ?? 0;
  } catch (error) {
    migrationError = error;

    if (transactionStarted) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error(
          "Failed to roll back employee status migration:",
          rollbackError,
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
          closeError,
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
    .then((updatedCount) => {
      console.log(
        `Employee status migration completed; changed ${updatedCount} Probation status(es) to Active.`,
      );
    })
    .catch((error) => {
      console.error("Failed to migrate employee statuses:", error);
      process.exitCode = 1;
    });
}
