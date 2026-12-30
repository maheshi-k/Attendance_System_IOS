import {
  getAllLeaveRequests,
  getLeaveRequestByID,
  getLeaveRequestsByEmployeeID,
  getCurrentMonthLeaveSummary,
  getEmployeesOnLeaveToday,
  createLeaveRequest,
  updateLeaveRequest,
  deleteLeaveRequest,
  approveLeaveRequest,
  rejectLeaveRequest,
  getSupervisedEmployees,
} from "../services/leave/leaveRequest.service.js";

export const getLeaveRequests = async (req, res) => {
  try {
    const leaveRequests = await getAllLeaveRequests(req.user);

    res.status(200).json({
      success: true,
      data: leaveRequests,
    });
  } catch (error) {
    console.error("Get leave requests error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to get leave requests",
    });
  }
};

export const getLeaveRequestById = async (req, res) => {
  try {
    const { id } = req.params;

    const leaveRequest = await getLeaveRequestByID(id, req.user);

    if (!leaveRequest) {
      return res.status(404).json({
        success: false,
        message: "Leave request not found",
      });
    }

    res.status(200).json({
      success: true,
      data: leaveRequest,
    });
  } catch (error) {
    console.error("Get leave request error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to get leave request",
    });
  }
};

export const getLeaveRequestsByEmployee = async (req, res) => {
  try {
    const { employeeId } = req.params;
    const leaveRequests = await getLeaveRequestsByEmployeeID(employeeId, req.user);

    res.status(200).json({
      success: true,
      data: leaveRequests,
    });
  } catch (error) {
    console.error("Get employee leave requests error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to get employee leave requests",
    });
  }
};

export const getCurrentMonthLeaveSummaryController = async (req, res) => {
  try {
    const employeeId = req.query.employeeId
      ? Number(req.query.employeeId)
      : null;

    if (employeeId !== null && !Number.isInteger(employeeId)) {
      return res.status(400).json({
        success: false,
        message: "employeeId must be a valid integer",
      });
    }

    const summary = await getCurrentMonthLeaveSummary(req.user, employeeId);

    res.status(200).json({
      success: true,
      data: summary,
    });
  } catch (error) {
    console.error("Get current month leave summary error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to get current month leave summary",
    });
  }
};

export const getEmployeesOnLeaveTodayController = async (req, res) => {
  try {
    const employeeId = req.query.employeeId
      ? Number(req.query.employeeId)
      : null;

    if (employeeId !== null && !Number.isInteger(employeeId)) {
      return res.status(400).json({
        success: false,
        message: "employeeId must be a valid integer",
      });
    }

    const employees = await getEmployeesOnLeaveToday(req.user, employeeId);

    res.status(200).json({
      success: true,
      data: employees,
    });
  } catch (error) {
    console.error("Get employees on leave today error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to get employees on leave today",
    });
  }
};

export const addLeaveRequest = async (req, res) => {
  try {
    const leaveRequest = await createLeaveRequest(
      req.body,
      req.user
    );

    res.status(201).json({
      success: true,
      message: "Leave request submitted successfully",
      data: leaveRequest,
    });
  } catch (error) {
    console.error("Create leave request error:", error);

    res.status(400).json({
      success: false,
      message: error.message || "Failed to create leave request",
    });
  }
};

export const editLeaveRequest = async (req, res) => {
  try {
    const { id } = req.params;

    const leaveRequest = await updateLeaveRequest(
      id,
      req.body,
      req.user
    );

    res.status(200).json({
      success: true,
      message: "Leave request updated successfully",
      data: leaveRequest,
    });
  } catch (error) {
    console.error("Update leave request error:", error);

    res.status(400).json({
      success: false,
      message: error.message || "Failed to update leave request",
    });
  }
};

export const removeLeaveRequest = async (req, res) => {
  try {
    const { id } = req.params;

    const leaveRequest = await deleteLeaveRequest(id, req.user);

    res.status(200).json({
      success: true,
      message: "Leave request deleted successfully",
      data: leaveRequest,
    });
  } catch (error) {
    console.error("Delete leave request error:", error);

    res.status(400).json({
      success: false,
      message: error.message || "Failed to delete leave request",
    });
  }
};

export const approveLeave = async (req, res) => {
  try {
    const { id } = req.params;

    const leaveRequest = await approveLeaveRequest(
      id,
      req.user
    );

    res.status(200).json({
      success: true,
      message: "Leave request approved successfully",
      data: leaveRequest,
    });
  } catch (error) {
    console.error("Approve leave error:", error);

    res.status(400).json({
      success: false,
      message: error.message || "Failed to approve leave request",
    });
  }
};

export const rejectLeave = async (req, res) => {
  try {
    const { id } = req.params;
    const { comment } = req.body;

    if (!comment) {
      return res.status(400).json({
        success: false,
        message: "Comment is required",
      });
    }

    const leaveRequest = await rejectLeaveRequest(
      id,
      comment,
      req.user
    );

    res.status(200).json({
      success: true,
      message: "Leave request rejected successfully",
      data: leaveRequest,
    });
  } catch (error) {
    console.error("Reject leave error:", error);

    res.status(400).json({
      success: false,
      message: error.message || "Failed to reject leave request",
    });
  }
};

export const getSupervisedEmployeesController = async (req, res) => {
  try{
    const employees = await getSupervisedEmployees(req.user);
    res.status(200).json({
      success: true,
      data: employees,
    });
  }catch(error){
    console.error("Error fetching supervised employees:", error);
    res.status(500).json({
      success: false,
      message: "Failed to get supervised employees",
    });
  }
}

