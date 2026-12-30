import {
  getAllLeaveTypes,
  getLeaveTypeByID,
  createLeaveType,
  updateLeaveType,
  deleteLeaveType,
} from "../services/leave/leaveType.service.js";

const isLeaveTypeCodeConflict = (error) =>
  error.code === "LEAVE_TYPE_CODE_CONFLICT" ||
  ((error.number === 2627 || error.number === 2601) &&
    String(error.message).includes("UX_LEAVE_LeaveType_leave_type_code"));

export const getLeaveTypeWriteErrorResponse = (error, operation) => {
  if (error.code === "LEAVE_TYPE_CODE_CANNOT_CLEAR") {
    return {
      status: 400,
      message: "An assigned leave type code cannot be cleared",
    };
  }

  if (isLeaveTypeCodeConflict(error)) {
    return {
      status: 409,
      message: "Leave type code already exists",
    };
  }

  return {
    status: 500,
    message:
      operation === "create"
        ? "Failed to create leave type"
        : "Failed to update leave type",
  };
};

export const getLeaveTypes = async (req, res) => {
  try {
    const leaveTypes = await getAllLeaveTypes();

    res.status(200).json({
      success: true,
      data: leaveTypes,
    });
  } catch (error) {
    console.error("Get leave types error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to get leave types",
    });
  }
};

export const getLeaveTypeById = async (req, res) => {
  try {
    const { id } = req.params;

    const leaveType = await getLeaveTypeByID(id);

    if (!leaveType) {
      return res.status(404).json({
        success: false,
        message: "Leave type not found",
      });
    }

    res.status(200).json({
      success: true,
      data: leaveType,
    });
  } catch (error) {
    console.error("Get leave type error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to get leave type",
    });
  }
};

export const createAddLeaveTypeHandler = (createService = createLeaveType) =>
  async (req, res) => {
    try {
      const leaveType = await createService(req.body);

      res.status(201).json({
        success: true,
        message: "Leave type created successfully",
        data: leaveType,
      });
    } catch (error) {
      console.error("Create leave type error:", error);
      const response = getLeaveTypeWriteErrorResponse(error, "create");
      res.status(response.status).json({
        success: false,
        message: response.message,
      });
    }
  };

export const createUpdateLeaveTypeHandler = (
  updateService = updateLeaveType
) =>
  async (req, res) => {
    try {
      const { id } = req.params;
      const leaveType = await updateService(id, req.body);

      if (!leaveType) {
        return res.status(404).json({
          success: false,
          message: "Leave type not found",
        });
      }

      res.status(200).json({
        success: true,
        message: "Leave type updated successfully",
        data: leaveType,
      });
    } catch (error) {
      console.error("Update leave type error:", error);
      const response = getLeaveTypeWriteErrorResponse(error, "update");
      res.status(response.status).json({
        success: false,
        message: response.message,
      });
    }
  };

export const addLeaveType = createAddLeaveTypeHandler();
export const updateLeaveTypeById = createUpdateLeaveTypeHandler();

export const deleteLeaveTypeById = async (req, res) => {
  try {
    const { id } = req.params;

    const deleted = await deleteLeaveType(id);

    if (!deleted) {
      return res.status(404).json({
        success: false,
        message: "Leave type not found",
      });
    }

    res.status(200).json({
      success: true,
      message: "Leave type deleted successfully",
    });
  } catch (error) {
    console.error("Delete leave type error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to delete leave type",
    });
  }
};