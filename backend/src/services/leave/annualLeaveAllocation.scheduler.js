
import cron from "node-cron";
import { generateAnnualLeaveBalances } from "./annualLeaveAllocation.service.js";

const TIME_ZONE = "Asia/Colombo";

// Get the current year in Sri Lanka.
const getSriLankaYear = () => {
  const year = new Intl.DateTimeFormat("en", {
    year: "numeric",
    timeZone: TIME_ZONE,
  }).format(new Date());

  return Number(year);
};

// Generate next year's balances.
const runAnnualLeaveAllocation = async () => {
  const targetYear = getSriLankaYear() + 1;

  try {
    console.log(
      `Starting annual leave allocation for ${targetYear}...`,
    );

    const result = await generateAnnualLeaveBalances(targetYear);

    console.log("Annual leave allocation result:", result);
  } catch (error) {
    console.error(
      `Annual leave allocation failed for ${targetYear}:`,
      error,
    );
  }
};

const shouldRunInitialAllocation = () => {
  const dateParts = new Intl.DateTimeFormat("en", {
    timeZone: TIME_ZONE,
    month: "numeric",
    day: "numeric",
  }).formatToParts(new Date());

  const month = Number(
    dateParts.find((part) => part.type === "month").value,
  );

  const day = Number(
    dateParts.find((part) => part.type === "day").value,
  );

  return month === 12 && day >= 1;
};

// Start the annual scheduler.
export const startAnnualLeaveAllocationScheduler = () => {
  cron.schedule(
    "0 0 1 12 *",
    runAnnualLeaveAllocation,
    {
      timezone: TIME_ZONE,
    },
  );

  if (shouldRunInitialAllocation()) {
  console.log("Running annual allocation catch-up on startup...");
  void runAnnualLeaveAllocation();
}

  console.log(
    "Annual leave allocation scheduler started. Runs every December 1 at midnight Sri Lanka time.",
  );
};
