import express from "express";

import {
  getLeaveHistoryControllerByEmpId,getMyLeaveSummary
} from "../../controllers/leaveManage.controller.js";

import { authenticateToken } from "../../middlewares/auth.middleware.js";
import { requirePermission } from "../../middlewares/permission.middleware.js";

const router = express.Router();
router.get("/leave-history",authenticateToken,requirePermission("LEAVE_HISTORY_VIEW"),getLeaveHistoryControllerByEmpId);
router.get("/summary",authenticateToken, getMyLeaveSummary);

export default router;