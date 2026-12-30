import { CalendarDays, Save, X } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { toast } from "react-toastify";
import {
  addLeaveRequest,
  getAvailableLeaveTypes,
  updateLeaveRequest,
} from "../../services/leave.service";
import type {
  LeaveType,
  LeaveRequest,
  MyLeaveBalance,
} from "../../types/leaves";

type LeaveRequestFormProps = {
  onClose: () => void;
  onSaved: () => void;
  editRequest?: LeaveRequest | null;
  targetEmployeeId?: number | null;
  targetEmployeeName?: string;
  leaveBalances?: MyLeaveBalance[];
};

function LeaveRequestForm({
  onClose,
  onSaved,
  editRequest = null,
  targetEmployeeId = null,
  targetEmployeeName,
  leaveBalances = [],
}: LeaveRequestFormProps) {
  const [leaveTypes, setLeaveTypes] = useState<LeaveType[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const isSingleDayRequest = useMemo(() => {
    if (!editRequest) return false;

    if (editRequest.duration_mode) {
      return editRequest.duration_mode === "single_day";
    }

    return (
      editRequest.start_date?.slice(0, 10) ===
      editRequest.end_date?.slice(0, 10)
    );
  }, [editRequest]);

  const isHalfDayRequest = useMemo(() => {
    if (!editRequest) return false;

    if (editRequest.day_type) {
      return editRequest.day_type === "half_day";
    }

    return Number(editRequest.total_days) === 0.5;
  }, [editRequest]);

  const [durationMode, setDurationMode] = useState<"date_range" | "single_day">(
    isSingleDayRequest ? "single_day" : "date_range",
  );
  const [selectedLeaveTypeId, setSelectedLeaveTypeId] = useState(
    editRequest ? String(editRequest.leave_type_id) : "",
  );
  const [dayType, setDayType] = useState<"full_day" | "half_day">(
    isHalfDayRequest ? "half_day" : "full_day",
  );
  const [halfDayPeriod, setHalfDayPeriod] = useState<"morning" | "afternoon">(
    editRequest?.half_day_period === "afternoon" ? "afternoon" : "morning",
  );

  const toDateInputValue = (date: Date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  };

  const todayDateValue = useMemo(() => toDateInputValue(new Date()), []);

  const maxSelectableDateValue = useMemo(() => {
    const date = new Date();
    date.setMonth(date.getMonth() + 2);
    return toDateInputValue(date);
  }, []);

  useEffect(() => {
    getAvailableLeaveTypes()
      .then(setLeaveTypes)
      .catch(() => toast.error("Failed to load leave types"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    setSelectedLeaveTypeId(
      editRequest ? String(editRequest.leave_type_id) : "",
    );
  }, [editRequest]);

  const startDateDefaultValue = editRequest?.start_date?.slice(0, 10) ?? "";
  const endDateDefaultValue = editRequest?.end_date?.slice(0, 10) ?? "";
  const singleDateDefaultValue = startDateDefaultValue;
  const reasonDefaultValue = editRequest?.reason ?? "";

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);

    const leaveTypeId = Number(selectedLeaveTypeId);
    if (!Number.isInteger(leaveTypeId) || leaveTypeId <= 0) {
      toast.error("Please select a leave type");
      return;
    }

    const selectedBalance = leaveBalances.find(
      (balance) => Number(balance.leave_type_id) === leaveTypeId,
    );

    if (selectedBalance) {
      const availableDays = Number(selectedBalance.available_days ?? 0);
      const minimumRequestedDays =
        durationMode === "single_day" && dayType === "half_day" ? 0.5 : 1;

      if (availableDays < minimumRequestedDays) {
        toast.error(
          `${selectedBalance.leave_type_name} has no sufficient available balance for this request.`,
        );
        return;
      }
    }

    const reason = String(form.get("reason") || "");
    const dateRangeStartDate = String(form.get("start_date") || "");
    const dateRangeEndDate = String(form.get("end_date") || "");
    const singleDate = String(form.get("date") || "");

    const isWithinAllowedWindow = (dateValue: string) =>
      dateValue >= todayDateValue && dateValue <= maxSelectableDateValue;

    if (durationMode === "date_range") {
      if (!dateRangeStartDate || !dateRangeEndDate) {
        toast.error("Please select both start and end dates");
        return;
      }

      if (dateRangeEndDate < dateRangeStartDate) {
        toast.error("End date must be the same as or after start date");
        return;
      }

      if (
        !isWithinAllowedWindow(dateRangeStartDate) ||
        !isWithinAllowedWindow(dateRangeEndDate)
      ) {
        toast.error(
          "Leave can only be requested from today up to 2 months ahead",
        );
        return;
      }
    } else {
      if (!singleDate) {
        toast.error("Please select a date");
        return;
      }

      if (!isWithinAllowedWindow(singleDate)) {
        toast.error(
          "Leave can only be requested from today up to 2 months ahead",
        );
        return;
      }
    }

    const payload =
      durationMode === "date_range"
        ? {
            ...(targetEmployeeId ? { emp_id: targetEmployeeId } : {}),
            leave_type_id: leaveTypeId,
            duration_mode: "date_range" as const,
            start_date: dateRangeStartDate,
            end_date: dateRangeEndDate,
            reason,
          }
        : {
            ...(targetEmployeeId ? { emp_id: targetEmployeeId } : {}),
            leave_type_id: leaveTypeId,
            duration_mode: "single_day" as const,
            date: singleDate,
            start_date: singleDate,
            end_date: singleDate,
            day_type: dayType,
            half_day_period: dayType === "half_day" ? halfDayPeriod : undefined,
            reason,
          };

    try {
      setSaving(true);

      if (editRequest) {
        await updateLeaveRequest(editRequest.leave_request_id, payload);
        toast.success("Leave request updated successfully");
      } else {
        await addLeaveRequest(payload);
        toast.success("Leave request submitted successfully");
      }

      onSaved();
      onClose();
    } catch (error) {
      console.error("Failed to save leave request:", error);
      const errorMessage =
        typeof error === "object" &&
        error !== null &&
        "response" in error &&
        typeof (error as { response?: { data?: { message?: unknown } } })
          .response?.data?.message === "string"
          ? (
              error as {
                response?: {
                  data?: {
                    message?: string;
                  };
                };
              }
            ).response?.data?.message
          : null;

      toast.error(
        errorMessage ??
          (editRequest
            ? "Failed to update leave request"
            : "Failed to submit leave request"),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/20 p-4 backdrop-blur-[2px]">
      <button
        type="button"
        aria-label="Close leave request form"
        className="absolute inset-0 cursor-default"
        onClick={onClose}
      />

      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="leave-request-form-title"
        className="relative flex max-h-[90vh] w-full max-w-3xl flex-col overflow-y-auto rounded-2xl border border-[var(--border-muted)] bg-[var(--surface-primary)] p-6 shadow-xl"
      >
        <div className="mb-6 flex items-center justify-between gap-3">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[1px] text-[var(--secondary-muted)]">
              Leave Management
            </p>
            <h1
              id="leave-request-form-title"
              className="text-xl font-semibold text-[var(--text-primary-green)]"
            >
              {editRequest
                ? "Edit Leave Request"
                : targetEmployeeName
                  ? `Request Leave for ${targetEmployeeName}`
                  : "Request Leave"}
            </h1>
          </div>

          <button
            type="button"
            aria-label="Close leave request form"
            title="Close"
            onClick={onClose}
            className="rounded-lg p-2 text-[var(--text-primary-light)] transition hover:bg-[var(--secondary-soft)]"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-6">
          <fieldset className="rounded-2xl border border-[var(--border-muted)] bg-[var(--surface-primary)] p-5">
            <legend className="sr-only">Leave request fields</legend>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <label className="text-sm font-medium text-[var(--text-primary-light)]">
                Leave Type
                <select
                  required
                  name="leave_type_id"
                  disabled={loading}
                  value={selectedLeaveTypeId}
                  onChange={(event) =>
                    setSelectedLeaveTypeId(event.target.value)
                  }
                  className="mt-1.5 h-10 w-full rounded-lg bg-[var(--surface-input)] px-3 text-sm text-[var(--text-primary-dark)] outline-none focus:ring-2 focus:ring-[var(--secondary-focus)]"
                >
                  <option value="">
                    {loading ? "Loading leave types..." : "Select leave type"}
                  </option>
                  {leaveTypes.map((leaveType) => (
                    <option
                      key={leaveType.leave_type_id}
                      value={leaveType.leave_type_id}
                    >
                      {leaveType.leave_type_name}
                    </option>
                  ))}
                </select>
              </label>

              <div className="text-sm font-medium text-[var(--text-primary-light)]">
                Duration
                <div className="mt-1.5 flex flex-wrap gap-2">
                  <label className="flex items-center gap-2 rounded-lg border border-[var(--border-muted)] px-3 py-2 text-sm">
                    <input
                      type="radio"
                      name="duration_mode"
                      value="date_range"
                      checked={durationMode === "date_range"}
                      onChange={() => setDurationMode("date_range")}
                      className="h-4 w-4 accent-[var(--secondary-action)]"
                    />
                    Date Range
                  </label>
                  <label className="flex items-center gap-2 rounded-lg border border-[var(--border-muted)] px-3 py-2 text-sm">
                    <input
                      type="radio"
                      name="duration_mode"
                      value="single_day"
                      checked={durationMode === "single_day"}
                      onChange={() => setDurationMode("single_day")}
                      className="h-4 w-4 accent-[var(--secondary-action)]"
                    />
                    Half Day / Full Day
                  </label>
                </div>
              </div>

              {durationMode === "date_range" ? (
                <>
                  <label className="text-sm font-medium text-[var(--text-primary-light)]">
                    Start Date
                    <div className="relative mt-1.5">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--icon-muted)]">
                        <CalendarDays size={15} />
                      </span>
                      <input
                        required
                        type="date"
                        name="start_date"
                        defaultValue={startDateDefaultValue}
                        min={todayDateValue}
                        max={maxSelectableDateValue}
                        className="h-10 w-full rounded-lg bg-[var(--surface-input)] pl-9 pr-3 text-sm text-[var(--text-primary-dark)] outline-none focus:ring-2 focus:ring-[var(--secondary-focus)]"
                      />
                    </div>
                  </label>

                  <label className="text-sm font-medium text-[var(--text-primary-light)]">
                    End Date
                    <div className="relative mt-1.5">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--icon-muted)]">
                        <CalendarDays size={15} />
                      </span>
                      <input
                        required
                        type="date"
                        name="end_date"
                        defaultValue={endDateDefaultValue}
                        min={todayDateValue}
                        max={maxSelectableDateValue}
                        className="h-10 w-full rounded-lg bg-[var(--surface-input)] pl-9 pr-3 text-sm text-[var(--text-primary-dark)] outline-none focus:ring-2 focus:ring-[var(--secondary-focus)]"
                      />
                    </div>
                  </label>
                </>
              ) : (
                <>
                  <label className="text-sm font-medium text-[var(--text-primary-light)]">
                    Date
                    <div className="relative mt-1.5">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--icon-muted)]">
                        <CalendarDays size={15} />
                      </span>
                      <input
                        required
                        type="date"
                        name="date"
                        defaultValue={singleDateDefaultValue}
                        min={todayDateValue}
                        max={maxSelectableDateValue}
                        className="h-10 w-full rounded-lg bg-[var(--surface-input)] pl-9 pr-3 text-sm text-[var(--text-primary-dark)] outline-none focus:ring-2 focus:ring-[var(--secondary-focus)]"
                      />
                    </div>
                  </label>

                  <div className="text-sm font-medium text-[var(--text-primary-light)]">
                    Day Type
                    <div className="mt-1.5 flex flex-wrap gap-2">
                      <label className="flex items-center gap-2 rounded-lg border border-[var(--border-muted)] px-3 py-2 text-sm">
                        <input
                          type="radio"
                          name="day_type"
                          value="full_day"
                          checked={dayType === "full_day"}
                          onChange={() => setDayType("full_day")}
                          className="h-4 w-4 accent-[var(--secondary-action)]"
                        />
                        Full Day (1 day)
                      </label>
                      <label className="flex items-center gap-2 rounded-lg border border-[var(--border-muted)] px-3 py-2 text-sm">
                        <input
                          type="radio"
                          name="day_type"
                          value="half_day"
                          checked={dayType === "half_day"}
                          onChange={() => setDayType("half_day")}
                          className="h-4 w-4 accent-[var(--secondary-action)]"
                        />
                        Half Day (0.5 day)
                      </label>
                    </div>
                  </div>

                  {dayType === "half_day" && (
                    <div className="md:col-span-2 text-sm font-medium text-[var(--text-primary-light)]">
                      Which Half
                      <div className="mt-1.5 flex flex-wrap gap-2">
                        <label className="flex items-center gap-2 rounded-lg border border-[var(--border-muted)] px-3 py-2 text-sm">
                          <input
                            type="radio"
                            name="half_day_period"
                            value="morning"
                            checked={halfDayPeriod === "morning"}
                            onChange={() => setHalfDayPeriod("morning")}
                            className="h-4 w-4 accent-[var(--secondary-action)]"
                          />
                          Morning
                        </label>
                        <label className="flex items-center gap-2 rounded-lg border border-[var(--border-muted)] px-3 py-2 text-sm">
                          <input
                            type="radio"
                            name="half_day_period"
                            value="afternoon"
                            checked={halfDayPeriod === "afternoon"}
                            onChange={() => setHalfDayPeriod("afternoon")}
                            className="h-4 w-4 accent-[var(--secondary-action)]"
                          />
                          Afternoon
                        </label>
                      </div>
                    </div>
                  )}
                </>
              )}

              <label className="md:col-span-2 text-sm font-medium text-[var(--text-primary-light)]">
                Reason
                <textarea
                  name="reason"
                  defaultValue={reasonDefaultValue}
                  placeholder="Add a reason for your leave request"
                  className="mt-1.5 h-24 w-full rounded-lg bg-[var(--surface-input)] px-3 py-2 text-sm text-[var(--text-primary-dark)] outline-none focus:ring-2 focus:ring-[var(--secondary-focus)]"
                />
              </label>
            </div>
          </fieldset>

          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={onClose}
              className="text-sm font-semibold text-[var(--text-primary-light)]"
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={saving || loading}
              className="flex items-center gap-2 rounded-lg bg-[var(--secondary-action)] px-6 py-2.5 text-sm font-bold text-[var(--text-primary-green)] shadow-[0_10px_15px_-3px_var(--secondary-soft)] transition hover:bg-[var(--secondary-action-hover)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Save size={15} />
              {saving
                ? "Saving..."
                : editRequest
                  ? "Update Request"
                  : "Submit Request"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

export default LeaveRequestForm;
