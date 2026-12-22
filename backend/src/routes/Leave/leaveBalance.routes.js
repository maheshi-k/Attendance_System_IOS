import express from "express";

import {
  getAllEmployeesLeaveBalance,
  getEmployeeBalances,
  previewLeaveBalanceReconciliation,
  generateNextYearLeaveBalances,
} from "../../controllers/leaveBalance.controller.js";

import { authenticateToken } from "../../middlewares/auth.middleware.js";
import {
  requirePermission,
  requireAdminRole,
} from "../../middlewares/permission.middleware.js";

const router = express.Router();

router.get("/preview", authenticateToken, requireAdminRole, getAllEmployeesLeaveBalance);
router.get("/", authenticateToken, requireAdminRole, getAllEmployeesLeaveBalance);
router.post("/generate-next-year",authenticateToken, requireAdminRole, generateNextYearLeaveBalances);
router.get("/reconciliation/preview-execution", authenticateToken, requireAdminRole, previewLeaveBalanceReconciliation);
router.get("/:emp_id",authenticateToken,requirePermission("LEAVE_VIEW"),getEmployeeBalances);

export default router;