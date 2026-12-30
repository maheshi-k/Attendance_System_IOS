import dotenv from "dotenv";
import app from "./src/app.js";
import { connectDB } from "./src/config/db.js";
import {
  startAnnualLeaveAllocationScheduler,
} from "./src/services/leave/annualLeaveAllocation.scheduler.js";

dotenv.config();

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  try {
    await connectDB();

    startAnnualLeaveAllocationScheduler();
    
    app.listen(PORT, () => {
      console.log(`🚀 Server running on port ${PORT}`);
    });
  } catch (error) {
    console.error("❌ Server could not start because database connection failed.");
    process.exit(1);
  }
};

startServer();