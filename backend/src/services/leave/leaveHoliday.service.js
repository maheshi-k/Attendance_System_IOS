import sql from "mssql";

export const normalizeDate = (value) => {
  if (!value) {
    throw new Error("Start date and end date are required");
  }

  let dateString;

  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new Error("Invalid date");
    }

    dateString = value.toISOString().slice(0, 10);
  } else {
    dateString = String(value).slice(0, 10);
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateString)) {
    throw new Error("Invalid date format");
  }

  const [year, month, day] = dateString.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new Error("Invalid date");
  }

  return dateString;
};

export const calculateWorkingDays = (
  startDate,
  endDate,
  holidayDates = new Set()
) => {
  const startString = normalizeDate(startDate);
  const endString = normalizeDate(endDate);
  const holidays =
    holidayDates instanceof Set ? holidayDates : new Set(holidayDates);

  const start = new Date(`${startString}T00:00:00.000Z`);
  const end = new Date(`${endString}T00:00:00.000Z`);

  if (start > end) {
    throw new Error("Invalid leave date range");
  }

  let totalDays = 0;
  const currentDate = new Date(start);

  while (currentDate <= end) {
    const day = currentDate.getUTCDay();
    const dateString = currentDate.toISOString().slice(0, 10);

    if (day !== 0 && day !== 6 && !holidays.has(dateString)) {
      totalDays++;
    }

    currentDate.setUTCDate(currentDate.getUTCDate() + 1);
  }

  return totalDays;
};

export const getActiveHolidayDates = async (
  startDate,
  endDate,
  transaction = null
) => {
  const request = transaction
    ? new sql.Request(transaction)
    : new sql.Request();

  request.input("start_date", sql.Date, startDate);
  request.input("end_date", sql.Date, endDate);

  const result = await request.query(`
    SELECT DISTINCT
      CONVERT(VARCHAR(10), holiday_date, 23) AS holiday_date
    FROM LEAVE_HolidayCalendar
    WHERE is_active = 1
      AND holiday_date >= @start_date
      AND holiday_date <= @end_date
    ORDER BY holiday_date;
  `);

  return new Set(result.recordset.map((row) => row.holiday_date));
};
