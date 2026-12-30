import {
  getDesignationHistory,
  changeDesignation,
} from "../services/designation/designation.service.js";

const isDesignationValidationError = (error) =>
  error?.code === "EMPLOYMENT_HISTORY_OVERLAP" ||
  String(error?.message ?? "").startsWith("Invalid employment history") ||
  String(error?.message ?? "").startsWith("Invalid employment type at employment history") ||
  String(error?.message ?? "").startsWith("Employment history effective_to precedes effective_from") ||
  String(error?.message ?? "").startsWith("Employment history periods overlap");

export const getEmployeeDesignationHistory = async (req, res) => {
  try {
    const { id } = req.params;

    const history = await getDesignationHistory(id);

    res.status(200).json({
      success: true,
      data: history,
    });
  } catch (error) {
    console.error(
      "Error fetching designation history:",
      error
    );

    res.status(500).json({
      success: false,
      message: "Failed to fetch designation history",
    });
  }
};

export const updateEmployeeDesignation = async (req, res) => {
  try {
    const { id } = req.params;

    const {
      designation,
      employment_type,
      effective_from,
    } = req.body;

    if (
      !designation ||
      !effective_from ||
      !["Probation", "Permanent"].includes(employment_type)
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Designation, employment type, and effective date are required",
      });
    }

    const employee = await changeDesignation(
      id,
      designation,
      employment_type,
      effective_from
    );

    res.status(200).json({
      success: true,
      message: "Designation updated successfully",
      data: employee,
    });
  } catch (error) {
    console.error(
      "Error updating designation:",
      error
    );
    if (isDesignationValidationError(error)) {
      return res.status(400).json({
        success: false,
        message: error.message,
        code: error.code ?? "EMPLOYMENT_HISTORY_VALIDATION_FAILED",
      });
    }

    return res.status(500).json({
      success: false,
      message: error.message || "Failed to update designation",
    });
  }
};