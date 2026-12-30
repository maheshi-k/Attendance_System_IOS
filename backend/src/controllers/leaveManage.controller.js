import {
  getLeaveHistoryByEmpID,
  getMyLeaveSummary as getMyLeaveSummaryService,
} from "../services/leave/leaveManage.service.js";

export const getLeaveHistoryControllerByEmpId = async (req, res) => {
  try {
    const leaveRequests = await getLeaveHistoryByEmpID(req.user);

    res.status(200).json({
      success: true,
      data: leaveRequests,
    });
  } catch (error) {
    console.error("Get my leave history error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to get leave history",
    });
  }
};

export const getMyLeaveSummary = async (req, res) => {
  try {
    const emp_id = Number(req.user.emp_id);
    const leave_year = new Date().getFullYear();

    if (!emp_id) {
      return res.status(400).json({
        message: "Invalid employee",
      });
    }

    const summary = await getMyLeaveSummaryService(
      emp_id,
      leave_year
    );

    res.status(200).json({
      data: summary,
    });

  } catch (error) {
    console.error("Get My Leave Summary Error:", error);

    res.status(500).json({
      message: "Failed to retrieve leave summary",
    });
  }
};