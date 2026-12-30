import express from "express";

import {
  getLeaveRequests,
  getLeaveRequestById,
  getLeaveRequestsByEmployee,
  getCurrentMonthLeaveSummaryController,
  getEmployeesOnLeaveTodayController,
  addLeaveRequest,
  editLeaveRequest,
  removeLeaveRequest,
  approveLeave,
  rejectLeave,
  getSupervisedEmployeesController
} from "../../controllers/leaveRequest.controller.js";

import { createLeaveRequestSchema } from "../../validators/leaveRequest.validator.js";

import { validate } from "../../middlewares/error.middleware.js";
import { authenticateToken } from "../../middlewares/auth.middleware.js";
import { requirePermission } from "../../middlewares/permission.middleware.js";

const router = express.Router();

router.get("/supervised-employees", authenticateToken, requirePermission("LEAVE_VIEW"), getSupervisedEmployeesController);
router.get("/monthly-summary", authenticateToken, requirePermission("LEAVE_VIEW"), getCurrentMonthLeaveSummaryController);
router.get("/on-leave-today", authenticateToken, requirePermission("LEAVE_VIEW"), getEmployeesOnLeaveTodayController);
router.get("/",authenticateToken,requirePermission("LEAVE_VIEW"),getLeaveRequests);
router.get("/employee/:employeeId",authenticateToken,requirePermission("LEAVE_VIEW"),getLeaveRequestsByEmployee);
router.get("/:id",authenticateToken,requirePermission("LEAVE_VIEW"),getLeaveRequestById);
router.post("/",authenticateToken,requirePermission("LEAVE_APPLY"),validate(createLeaveRequestSchema),addLeaveRequest);
router.patch("/:id",authenticateToken,requirePermission("LEAVE_APPLY"),validate(createLeaveRequestSchema),editLeaveRequest);
router.delete("/:id",authenticateToken,requirePermission("LEAVE_APPLY"),removeLeaveRequest);
router.patch("/:id/approve",authenticateToken,requirePermission("LEAVE_APPROVE"),approveLeave);
router.patch("/:id/reject",authenticateToken,requirePermission("LEAVE_REJECT"),rejectLeave);

export default router;