import { Save, X } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { toast } from "react-toastify";
import {
  addLeaveRequest,
  getAvailableLeaveTypes,
  updateLeaveRequest,
} from "../../services/leave.service";
import type {
  CreateLeaveRequest,
  LeaveRequest,
  LeaveType,
  MyLeaveBalance,
} from "../../types/leave.types";

type LeaveRequestFormProps = {
  onClose: () => void;
  onSaved: () => void;
  editRequest?: LeaveRequest | null;
  leaveBalances: MyLeaveBalance[];
};

function toDateInputValue(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function LeaveRequestForm({
  onClose,
  onSaved,
  editRequest = null,
  leaveBalances,
}: LeaveRequestFormProps) {
  const [leaveTypes, setLeaveTypes] = useState<LeaveType[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const isSingleDayRequest = useMemo(() => {
    if (!editRequest) {
      return false;
    }

    if (editRequest.duration_mode) {
      return editRequest.duration_mode === "single_day";
    }

    return editRequest.start_date?.slice(0, 10) === editRequest.end_date?.slice(0, 10);
  }, [editRequest]);

  const isHalfDayRequest = useMemo(() => {
    if (!editRequest) {
      return false;
    }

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

  const todayDateValue = useMemo(() => toDateInputValue(new Date()), []);
  const maxSelectableDateValue = useMemo(() => {
    const date = new Date();
    date.setMonth(date.getMonth() + 2);
    return toDateInputValue(date);
  }, []);

  const startDateDefaultValue = editRequest?.start_date?.slice(0, 10) ?? "";
  const endDateDefaultValue = editRequest?.end_date?.slice(0, 10) ?? "";
  const singleDateDefaultValue = startDateDefaultValue;
  const reasonDefaultValue = editRequest?.reason ?? "";

  useEffect(() => {
    getAvailableLeaveTypes()
      .then(setLeaveTypes)
      .catch((error) => {
        console.error("Failed to load leave types:", error);
        toast.error("Failed to load leave types");
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    setSelectedLeaveTypeId(editRequest ? String(editRequest.leave_type_id) : "");
  }, [editRequest]);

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
        toast.error("Leave can only be requested from today up to 2 months ahead");
        return;
      }
    } else {
      if (!singleDate) {
        toast.error("Please select a date");
        return;
      }

      if (!isWithinAllowedWindow(singleDate)) {
        toast.error("Leave can only be requested from today up to 2 months ahead");
        return;
      }
    }

    const payload: CreateLeaveRequest =
      durationMode === "date_range"
        ? {
            leave_type_id: leaveTypeId,
            duration_mode: "date_range",
            start_date: dateRangeStartDate,
            end_date: dateRangeEndDate,
            reason,
          }
        : {
            leave_type_id: leaveTypeId,
            duration_mode: "single_day",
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
      toast.error(
        error instanceof Error
          ? error.message
          : editRequest
            ? "Failed to update leave request"
            : "Failed to submit leave request",
      );
    } finally {
      setSaving(false);
    }
  };

  const optionClass = (isSelected: boolean) =>
    `flex items-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-medium transition ${
      isSelected
        ? "border-[#7cb342] bg-[#f7fbef] text-[#1f241f]"
        : "border-[#dfe5dc] bg-white text-[#2b3034]"
    }`;

  const inputClass =
    "mt-1.5 h-11 w-full rounded-xl border border-[#e7ebef] bg-[#f3f5f8] px-3.5 text-sm text-[#232a31] outline-none focus:border-[#7cb342]";

  return (
    <div className="fixed inset-0 z-50 bg-black/45">
      <button
        type="button"
        aria-label="Close leave request form"
        className="absolute inset-0 h-full w-full cursor-default"
        onClick={onClose}
      />

      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="leave-request-form-title"
        className="relative mx-auto my-4 flex max-h-[90vh] w-[calc(100%-24px)] max-w-[640px] flex-col overflow-hidden rounded-2xl border border-[#dce6d0] bg-white shadow-2xl"
      >
        <header className="shrink-0 border-b border-[#e9ede3] px-5 py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2
                id="leave-request-form-title"
                className="text-[20px] font-semibold leading-7 text-[#3d6f08]"
              >
                {editRequest ? "Edit Leave Request" : "New Leave Request"}
              </h2>
              <p className="mt-0.5 text-sm text-[#6b7280]">
                Submit your leave details for supervisor review
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-2 text-[#6b7280] transition hover:bg-[#f3f5f8]"
              aria-label="Close leave request form"
            >
              <X size={18} />
            </button>
          </div>
        </header>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
            <section className="space-y-3">
              <div className="border-b border-[#edf1ea] pb-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6f7a68]">
                  01 · Leave Details
                </p>
              </div>

              <label className="block text-[13px] font-medium text-[#646b72]">
                Leave Type
                <select
                  required
                  name="leave_type_id"
                  disabled={loading}
                  value={selectedLeaveTypeId}
                  onChange={(event) => setSelectedLeaveTypeId(event.target.value)}
                  className={inputClass}
                >
                  <option value="">
                    {loading ? "Loading leave types..." : "Select leave type"}
                  </option>
                  {leaveTypes.map((leaveType) => (
                    <option key={leaveType.leave_type_id} value={leaveType.leave_type_id}>
                      {leaveType.leave_type_name}
                    </option>
                  ))}
                </select>
              </label>

              <div className="text-[13px] font-medium text-[#646b72]">
                Duration
                <div className="mt-1.5 grid grid-cols-2 gap-2">
                  <label className={optionClass(durationMode === "date_range")}>
                    <input
                      type="radio"
                      name="duration_mode"
                      value="date_range"
                      checked={durationMode === "date_range"}
                      onChange={() => setDurationMode("date_range")}
                      className="h-4 w-4 accent-[#5f9000]"
                    />
                    Date Range
                  </label>
                  <label className={optionClass(durationMode === "single_day")}>
                    <input
                      type="radio"
                      name="duration_mode"
                      value="single_day"
                      checked={durationMode === "single_day"}
                      onChange={() => setDurationMode("single_day")}
                      className="h-4 w-4 accent-[#5f9000]"
                    />
                    Half / Full Day
                  </label>
                </div>
              </div>
            </section>

            <section className="space-y-3">
              <div className="border-b border-[#edf1ea] pb-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6f7a68]">
                  02 · Leave Period
                </p>
              </div>

              {durationMode === "date_range" ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block text-[13px] font-medium text-[#646b72]">
                    Start Date
                    <input
                      required
                      type="date"
                      name="start_date"
                      defaultValue={startDateDefaultValue}
                      min={todayDateValue}
                      max={maxSelectableDateValue}
                      className={inputClass}
                    />
                  </label>

                  <label className="block text-[13px] font-medium text-[#646b72]">
                    End Date
                    <input
                      required
                      type="date"
                      name="end_date"
                      defaultValue={endDateDefaultValue}
                      min={todayDateValue}
                      max={maxSelectableDateValue}
                      className={inputClass}
                    />
                  </label>
                </div>
              ) : (
                <div className="space-y-3">
                  <label className="block text-[13px] font-medium text-[#646b72]">
                    Date
                    <input
                      required
                      type="date"
                      name="date"
                      defaultValue={singleDateDefaultValue}
                      min={todayDateValue}
                      max={maxSelectableDateValue}
                      className={inputClass}
                    />
                  </label>

                  <div className="text-[13px] font-medium text-[#646b72]">
                    Day Type
                    <div className="mt-1.5 grid grid-cols-2 gap-2">
                      <label className={optionClass(dayType === "full_day")}>
                        <input
                          type="radio"
                          name="day_type"
                          value="full_day"
                          checked={dayType === "full_day"}
                          onChange={() => setDayType("full_day")}
                          className="h-4 w-4 accent-[#5f9000]"
                        />
                        Full (1 day)
                      </label>
                      <label className={optionClass(dayType === "half_day")}>
                        <input
                          type="radio"
                          name="day_type"
                          value="half_day"
                          checked={dayType === "half_day"}
                          onChange={() => setDayType("half_day")}
                          className="h-4 w-4 accent-[#5f9000]"
                        />
                        Half (0.5 day)
                      </label>
                    </div>
                  </div>

                  {dayType === "half_day" && (
                    <div className="text-[13px] font-medium text-[#646b72]">
                      Half Day Period
                      <div className="mt-1.5 grid grid-cols-2 gap-2">
                        <label className={optionClass(halfDayPeriod === "morning")}>
                          <input
                            type="radio"
                            name="half_day_period"
                            value="morning"
                            checked={halfDayPeriod === "morning"}
                            onChange={() => setHalfDayPeriod("morning")}
                            className="h-4 w-4 accent-[#5f9000]"
                          />
                          Morning
                        </label>
                        <label className={optionClass(halfDayPeriod === "afternoon")}>
                          <input
                            type="radio"
                            name="half_day_period"
                            value="afternoon"
                            checked={halfDayPeriod === "afternoon"}
                            onChange={() => setHalfDayPeriod("afternoon")}
                            className="h-4 w-4 accent-[#5f9000]"
                          />
                          Afternoon
                        </label>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>

            <section className="space-y-3">
              <div className="border-b border-[#edf1ea] pb-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6f7a68]">
                  03 · Additional Information
                </p>
              </div>

              <label className="block text-[13px] font-medium text-[#646b72]">
                Reason
                <textarea
                  name="reason"
                  defaultValue={reasonDefaultValue}
                  placeholder="Add a reason for your leave request"
                  rows={4}
                  className="mt-1.5 w-full resize-none rounded-xl border border-[#e7ebef] bg-[#f3f5f8] px-3.5 py-3 text-sm text-[#232a31] outline-none focus:border-[#7cb342]"
                />
              </label>
            </section>
          </div>

          <footer className="shrink-0 border-t border-[#e9ede3] bg-white px-5 py-4">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onClose}
                className="h-11 flex-1 rounded-xl border border-[#c2c9b5] bg-white px-4 text-sm font-semibold text-[#3c6a00] transition hover:bg-[#f5f8f2]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || loading}
                className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[#8bc34a] px-4 text-sm font-semibold text-[#1a2a12] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Save size={16} />
                {saving
                  ? "Saving..."
                  : editRequest
                    ? "Update Request"
                    : "Submit Request"}
              </button>
            </div>
          </footer>
        </form>
      </section>
    </div>
  );
}

export default LeaveRequestForm;
