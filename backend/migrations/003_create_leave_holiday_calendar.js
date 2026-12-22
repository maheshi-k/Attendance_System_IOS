import dotenv from "dotenv";
import sql from "mssql";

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
  try {
    const pool = await sql.connect(dbConfig);

    await pool.request().query(`
      IF OBJECT_ID(N'LEAVE_HolidayCalendar', N'U') IS NULL
      BEGIN
        CREATE TABLE LEAVE_HolidayCalendar (
          holiday_id INT IDENTITY(1,1) NOT NULL
            CONSTRAINT PK_LEAVE_HolidayCalendar PRIMARY KEY,
          holiday_date DATE NOT NULL,
          holiday_name VARCHAR(150) NOT NULL,
          holiday_type VARCHAR(20) NOT NULL,
          is_active BIT NOT NULL
            CONSTRAINT DF_LEAVE_HolidayCalendar_is_active DEFAULT (1),
          created_at DATETIME2 NOT NULL
            CONSTRAINT DF_LEAVE_HolidayCalendar_created_at DEFAULT SYSDATETIME(),
          updated_at DATETIME2 NOT NULL
            CONSTRAINT DF_LEAVE_HolidayCalendar_updated_at DEFAULT SYSDATETIME(),
          CONSTRAINT CK_LEAVE_HolidayCalendar_holiday_type
            CHECK (holiday_type IN ('Mercantile', 'Poya')),
          CONSTRAINT UQ_LEAVE_HolidayCalendar_date_type
            UNIQUE (holiday_date, holiday_type)
        );
      END;
    `);

    console.log("Leave holiday calendar table is ready.");
  } finally {
    await sql.close();
  }
};

run().catch((error) => {
  console.error("Failed to create leave holiday calendar table:", error);
  process.exitCode = 1;
});
