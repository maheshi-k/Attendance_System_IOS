import { useState, type FormEvent } from "react";
import { toast } from "react-toastify";
import CommonForm, { type CommonFormField } from "../common/CommonForm";
import {
  createLeaveType,
  updateLeaveType,
  type CreateLeaveTypeRequest,
  type UpdateLeaveTypeRequest,
} from "../../services/leave.service";
import type { LeaveType } from "../../types/leaves";

type LeaveTypeFormProps = {
  leaveType?: LeaveType | null;
  onClose: () => void;
  onSaved: () => void;
};

function LeaveTypeForm({ leaveType, onClose, onSaved }: LeaveTypeFormProps) {
  const [saving, setSaving] = useState(false);
  const isEditMode = Boolean(leaveType);

  const getErrorMessage = (error: unknown, fallbackMessage: string) => {
    if (
      typeof error === "object" &&
      error !== null &&
      "response" in error &&
      typeof error.response === "object" &&
      error.response !== null &&
      "data" in error.response &&
      typeof error.response.data === "object" &&
      error.response.data !== null
    ) {
      const { message, errors } = error.response.data as {
        message?: unknown;
        errors?: unknown;
      };

      if (Array.isArray(errors) && errors.length > 0) {
        const firstError = errors.find((item) => typeof item === "string");
        if (typeof firstError === "string" && firstError.trim()) {
          return firstError;
        }
      }

      if (typeof message === "string" && message.trim()) {
        return message;
      }
    }

    return fallbackMessage;
  };

  const fields: CommonFormField[] = [
    {
      name: "leave_type_name",
      label: "Leave Type Name *",
      type: "text",
      required: true,
      defaultValue: leaveType?.leave_type_name ?? "",
      placeholder: "e.g. Annual Leave",
    },
    {
      name: "leave_type_code",
      label: "Leave Type Code",
      type: "text",
      defaultValue: leaveType?.leave_type_code ?? "",
      placeholder: "e.g. ANNUAL",
    },
    {
      name: "max_days",
      label: "Maximum Days *",
      type: "number",
      required: true,
      min: 1,
      step: 0.01,
      defaultValue: leaveType?.max_days ?? "",
      placeholder: "Enter maximum days",
    },
    {
      name: "description",
      label: "Description",
      type: "textarea",
      defaultValue: leaveType?.description ?? "",
      placeholder: "Enter a description (optional)",
    },
    {
      name: "is_paid",
      label: "Paid Leave",
      type: "checkbox",
      defaultValue: leaveType?.is_paid ?? true,
    },
    ...(!isEditMode
      ? [
          {
            name: "is_active",
            label: "Active",
            type: "checkbox" as const,
            defaultValue: true,
          },
        ]
      : []),
  ];

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const form = new FormData(event.currentTarget);

    const leaveTypeCode = String(form.get("leave_type_code") || "").trim();

    const payload = {
      leave_type_name: String(form.get("leave_type_name") || "").trim(),
      leave_type_code: leaveTypeCode || null,
      description: String(form.get("description") || "").trim(),
      max_days: Number(form.get("max_days")),
      is_paid: form.has("is_paid"),
      carry_forward: false,
      carry_forward_days: null,
    };

    if (!payload.leave_type_name) {
      toast.error("Please enter a leave type name");
      return;
    }

    if (leaveTypeCode && !/^[A-Z0-9_]{1,30}$/.test(leaveTypeCode)) {
      toast.error(
        "Leave type code must use uppercase letters, digits, or underscores (maximum 30 characters)",
      );
      return;
    }

    if (!Number.isFinite(payload.max_days) || payload.max_days <= 0) {
      toast.error("Maximum days must be greater than zero");
      return;
    }

    setSaving(true);

    try {
      if (leaveType) {
        await updateLeaveType(
          leaveType.leave_type_id,
          payload as UpdateLeaveTypeRequest,
        );

        toast.success("Leave type updated successfully.");
      } else {
        const createPayload: CreateLeaveTypeRequest = {
          ...payload,
          is_active: form.has("is_active"),
        };

        await createLeaveType(createPayload);

        toast.success("Leave type added successfully.");
      }

      onSaved();
      onClose();
    } catch (error) {
      console.error("Failed to save leave type:", error);
      toast.error(
        getErrorMessage(
          error,
          isEditMode
            ? "Failed to update leave type."
            : "Failed to add leave type.",
        ),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <CommonForm
      eyebrow="Leave Management"
      title={isEditMode ? "Edit Leave Type" : "Add Leave Type"}
      fields={fields}
      onSubmit={handleSubmit}
      onClose={onClose}
      submitLabel={isEditMode ? "Update Leave Type" : "Save Leave Type"}
      saving={saving}
    />
  );
}

export default LeaveTypeForm;
