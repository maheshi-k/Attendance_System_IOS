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

const poyaHolidays = [
  ["2026-01-03", "Duruthu Full Moon Poya Day"],
  ["2026-02-01", "Navam Full Moon Poya Day"],
  ["2026-03-02", "Medin Full Moon Poya Day"],
  ["2026-04-01", "Bak Full Moon Poya Day"],
  ["2026-05-01", "Vesak Full Moon Poya Day"],
  ["2026-05-30", "Adhi Poson Full Moon Poya Day"],
  ["2026-06-29", "Poson Full Moon Poya Day"],
  ["2026-07-29", "Esala Full Moon Poya Day"],
  ["2026-08-27", "Nikini Full Moon Poya Day"],
  ["2026-09-26", "Binara Full Moon Poya Day"],
  ["2026-10-25", "Vap Full Moon Poya Day"],
  ["2026-11-24", "Il Full Moon Poya Day"],
  ["2026-12-23", "Unduvap Full Moon Poya Day"],
  ["2027-01-22", "Duruthu Full Moon Poya Day"],
  ["2027-02-20", "Navam Full Moon Poya Day"],
  ["2027-03-22", "Medin Full Moon Poya Day"],
  ["2027-04-20", "Bak Full Moon Poya Day"],
  ["2027-05-19", "Vesak Full Moon Poya Day"],
  ["2027-06-18", "Poson Full Moon Poya Day"],
  ["2027-07-18", "Esala Full Moon Poya Day"],
  ["2027-08-16", "Nikini Full Moon Poya Day"],
  ["2027-09-15", "Binara Full Moon Poya Day"],
  ["2027-10-15", "Vap Full Moon Poya Day"],
  ["2027-11-13", "Il Full Moon Poya Day"],
  ["2027-12-13", "Unduvap Full Moon Poya Day"],
];

const additionalMercantileHolidays = [
  ["2026-01-15", "Tamil Thai Pongal Day"],
  ["2026-02-04", "Independence Day"],
  ["2026-04-13", "Day Prior to Sinhala and Tamil New Year Day"],
  ["2026-04-14", "Sinhala and Tamil New Year Day"],
  ["2026-05-01", "May Day (International Workers' Day)"],
  ["2026-05-02", "Day Following Vesak Full Moon Poya Day"],
  ["2026-08-26", "Milad-Un-Nabi"],
  ["2026-12-25", "Christmas Day"],
  ["2027-01-15", "Tamil Thai Pongal Day"],
  ["2027-02-04", "Independence Day"],
  ["2027-04-13", "Day Prior to Sinhala and Tamil New Year Day"],
  ["2027-04-14", "Sinhala and Tamil New Year Day"],
  ["2027-05-01", "May Day"],
  ["2027-05-20", "Day Following Vesak Full Moon Poya Day"],
  ["2027-08-15", "Milad-Un-Nabi"],
  ["2027-12-25", "Christmas Day"],
];

const holidayRecords = [
  ...poyaHolidays.map(([holiday_date, holiday_name]) => ({
    holiday_date,
    holiday_name,
    holiday_type: "Poya",
  })),
  ...additionalMercantileHolidays.map(([holiday_date, holiday_name]) => ({
    holiday_date,
    holiday_name,
    holiday_type: "Mercantile",
  })),
];

const holidayRecordKeys = new Set();
for (const record of holidayRecords) {
  const key = JSON.stringify([record.holiday_date, record.holiday_type]);
  if (holidayRecordKeys.has(key)) {
    throw new Error(
      `Duplicate holiday seed record: ${record.holiday_date} (${record.holiday_type})`
    );
  }
  holidayRecordKeys.add(key);
}

const run = async () => {
  try {
    const pool = await sql.connect(dbConfig);
    const transaction = new sql.Transaction(pool);
    let transactionStarted = false;

    try {
      await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
      transactionStarted = true;

      const request = new sql.Request(transaction);
      const valueRows = holidayRecords.map((record, index) => {
        request.input(`holiday_date_${index}`, sql.Date, record.holiday_date);
        request.input(
          `holiday_name_${index}`,
          sql.VarChar(150),
          record.holiday_name
        );
        request.input(
          `holiday_type_${index}`,
          sql.VarChar(20),
          record.holiday_type
        );

        return `(
          @holiday_date_${index},
          @holiday_name_${index},
          @holiday_type_${index}
        )`;
      });

      await request.query(`
        INSERT INTO LEAVE_HolidayCalendar (
          holiday_date,
          holiday_name,
          holiday_type
        )
        SELECT
          seed.holiday_date,
          seed.holiday_name,
          seed.holiday_type
        FROM (VALUES
          ${valueRows.join(",")}
        ) AS seed (holiday_date, holiday_name, holiday_type)
        WHERE NOT EXISTS (
          SELECT 1
          FROM LEAVE_HolidayCalendar existing WITH (UPDLOCK, HOLDLOCK)
          WHERE existing.holiday_date = seed.holiday_date
            AND existing.holiday_type = seed.holiday_type
        );
      `);

      await transaction.commit();
      transactionStarted = false;
      console.log("Leave holiday calendar seed completed.");
    } catch (error) {
      if (transactionStarted) {
        try {
          await transaction.rollback();
        } catch (rollbackError) {
          console.error("Failed to roll back leave holiday seed:", rollbackError);
        }
      }

      throw error;
    }
  } finally {
    await sql.close();
  }
};

run().catch((error) => {
  console.error("Failed to seed leave holiday calendar:", error);
  process.exitCode = 1;
});
