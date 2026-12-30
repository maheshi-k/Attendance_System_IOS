import {
  getEmployeeLeaveBalances,
  getAllEmployeesLeaveBalances,
} from "../services/leave/leaveBalance.service.js";
import { getLeaveBalancePreview } from "../services/leave/leaveReconciliation.service.js";
import {
  previewLeaveBalanceReconciliationExecution,
  executeLeaveBalanceReconciliation,
} from "../services/leave/leaveReconciliationExecution.service.js";
import { generateAnnualLeaveBalances } from "../services/leave/annualLeaveAllocation.service.js";

export const getEmployeeBalances = async (req, res) => {
  try {
    const { emp_id } = req.params;

    const leave_year = req.query.year
      ? Number(req.query.year)
      : new Date().getFullYear();

    if (!Number.isInteger(leave_year) || leave_year < 2000) {
      return res.status(400).json({
        success: false,
        message: "Invalid leave year",
      });
    }

    const balances = await getEmployeeLeaveBalances(
      emp_id,
      leave_year
    );

    res.status(200).json({
      success: true,
      data: balances,
    });
  } catch (error) {
    console.error("Get leave balances error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to get employee leave balances",
    });
  }
};

export const getAllEmployeesLeaveBalance = async (req, res) => {
  try {
    const leave_year = req.query.year
      ? Number(req.query.year)
      : new Date().getFullYear();

    const balances = await getAllEmployeesLeaveBalances(leave_year);

    return res.status(200).json({
      success: true,
      data: balances,
    });
  } catch (error) {
    console.error("Error fetching all employees' leave balances:", error);

    return res.status(500).json({
      success: false,
      message: error.message || "Failed to fetch leave balances",
    });
  }
};

export const previewLeaveBalanceReconciliation = async (req, res) => {
  try {
    const result =
      await previewLeaveBalanceReconciliationExecution();

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    console.error(
      "Error previewing leave balance reconciliation:",
      error,
    );

    return res.status(500).json({
      success: false,
      message: "Failed to preview leave balance reconciliation.",
    });
  }
};

export const runLeaveBalanceReconciliation = async (req, res) => {
  try {
    const result =
      await executeLeaveBalanceReconciliation();

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    console.error(
      "Error executing leave balance reconciliation:",
      error,
    );

    return res.status(500).json({
      success: false,
      message: "Failed to execute leave balance reconciliation.",
    });
  }
};

export const generateNextYearLeaveBalances = async (req, res) => {
  try {
    const currentYear = Number(
      new Intl.DateTimeFormat("en", {
        year: "numeric",
        timeZone: "Asia/Colombo",
      }).format(new Date()),
    );

    const targetYear = currentYear + 1;

    const result = await generateAnnualLeaveBalances(targetYear);

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    console.error("Error generating next year's leave balances:", error);

    return res.status(500).json({
      success: false,
      message: error.message || "Failed to generate next year's leave balances",
    });
  }
};