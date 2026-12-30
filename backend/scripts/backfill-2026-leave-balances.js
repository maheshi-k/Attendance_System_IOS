import dotenv from "dotenv";
import { connectDB } from "../src/config/db.js";
import { generateAnnualLeaveBalances } from "../src/services/leave/annualLeaveAllocation.service.js";

dotenv.config();

const run = async () => {
  try {
    await connectDB();

    console.log("Starting 2026 leave balance backfill...");

    const result = await generateAnnualLeaveBalances(2026);

    console.log("Backfill completed:");
    console.table(result);
  } catch (error) {
    console.error("Backfill failed:", error);
    process.exitCode = 1;
  }
};

run();