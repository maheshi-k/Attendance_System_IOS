import { FilePlus2, Pencil, RefreshCw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";
import LeaveRequestForm from "../components/leave/LeaveRequestForm";
import {
  deleteLeaveRequest,
  getMyLeaveHistory,
  getMyLeaveSummary,
} from "../services/leave.service";
import type { LeaveRequest, MyLeaveSummary } from "../types/leave.types";

const formatDate = (value: string) =>
  new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
  }).format(new Date(value));

const statusClass = (status: string) => {
  switch (status.toLowerCase()) {
    case "approved":
      return "bg-[#d8f4d8] text-[#398243]";
    case "rejected":
      return "bg-[#dfe5f5] text-[#56698f]";
    default:
      return "bg-[#ffe9c9] text-[#9c5e0b]";
  }
};

const getDurationLabel = (request: LeaveRequest) => {
  const isSingleDay =
    request.duration_mode === "single_day" ||
    request.start_date.slice(0, 10) === request.end_date.slice(0, 10);
  const isHalfDay = isSingleDay && (request.day_type === "half_day" || Number(request.total_days) === 0.5);

  if (isHalfDay) {
    if (request.half_day_period === "morning") {
      return "Half Day (Morning)";
    }

    if (request.half_day_period === "afternoon") {
      return "Half Day (Afternoon)";
    }

    return "Half Day";
  }

  if (isSingleDay) {
    return "Full Day";
  }

  return "Date Range";
};

function LeavePage() {
  const [leaveHistory, setLeaveHistory] = useState<LeaveRequest[]>([]);
  const [summary, setSummary] = useState<MyLeaveSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [isLeaveFormOpen, setIsLeaveFormOpen] = useState(false);
  const [editingRequest, setEditingRequest] = useState<LeaveRequest | null>(null);
  const [deletingRequestId, setDeletingRequestId] = useState<number | null>(null);
  const [isViewAll, setIsViewAll] = useState(false);
  const [leaveTypeFilter, setLeaveTypeFilter] = useState("All");
  const [fromDateFilter, setFromDateFilter] = useState("");
  const [toDateFilter, setToDateFilter] = useState("");

  const loadLeaveData = useCallback(async () => {
    try {
      const [requests, summaryData] = await Promise.all([
        getMyLeaveHistory(),
        getMyLeaveSummary(),
      ]);

      setLeaveHistory(requests);
      setSummary(summaryData);
    } catch (error) {
      console.error("Failed to load leave data:", error);
      toast.error(
        error instanceof Error ? error.message : "Failed to load leave data",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLeaveData();
  }, [loadLeaveData]);

  const leaveTypeOptions = useMemo(
    () =>
      Array.from(new Set(leaveHistory.map((request) => request.leave_type_name))).sort(),
    [leaveHistory],
  );

  const filteredHistory = useMemo(
    () =>
      leaveHistory.filter((request) => {
        const requestStartDate = request.start_date.slice(0, 10);
        const matchesLeaveType =
          leaveTypeFilter === "All" || request.leave_type_name === leaveTypeFilter;
        const matchesFromDate = !fromDateFilter || requestStartDate >= fromDateFilter;
        const matchesToDate = !toDateFilter || requestStartDate <= toDateFilter;

        return matchesLeaveType && matchesFromDate && matchesToDate;
      }),
    [fromDateFilter, leaveHistory, leaveTypeFilter, toDateFilter],
  );

  const visibleHistory = isViewAll ? filteredHistory : filteredHistory.slice(0, 5);

  const handleDeleteLeaveRequest = async (leaveRequest: LeaveRequest) => {
    if (leaveRequest.status.toLowerCase() !== "pending") {
      return;
    }

    if (!window.confirm(`Delete "${leaveRequest.leave_type_name}" leave request?`)) {
      return;
    }

    try {
      setDeletingRequestId(leaveRequest.leave_request_id);
      await deleteLeaveRequest(leaveRequest.leave_request_id);
      toast.success("Leave request deleted successfully");
      await loadLeaveData();
    } catch (error) {
      console.error("Failed to delete leave request:", error);
      toast.error(
        error instanceof Error ? error.message : "Failed to delete leave request",
      );
    } finally {
      setDeletingRequestId(null);
    }
  };

  const resetFilters = () => {
    setLeaveTypeFilter("All");
    setFromDateFilter("");
    setToDateFilter("");
  };

  return (
    <div className="relative m-2 min-h-screen bg-[#f8f9fa] pb-28 text-[#191c1d]">
      <main className="mx-auto flex w-full max-w-[672px] flex-col gap-4 px-4 pb-8 pt-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.6px] text-[#625e58]">
              Leave
            </p>
            <h1 className="text-[25px] font-semibold leading-[34px]">Leave Management</h1>
          </div>

          <button
            type="button"
            onClick={() => setIsLeaveFormOpen(true)}
            className="inline-flex items-center gap-2 rounded-full bg-[#3c6a00] px-4 py-2.5 text-xs font-semibold text-white shadow-[0_6px_12px_rgba(60,106,0,0.2)]"
          >
            <FilePlus2 size={14} />
            Request
          </button>
        </div>

        {summary && (
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-[12px] border border-[#dfe7db] bg-white p-3">
              <p className="text-[11px] uppercase tracking-[0.5px] text-[#625e58]">Approved</p>
              <p className="mt-1 text-[24px] font-semibold text-[#29682e]">
                {summary.approved_requests}
              </p>
            </div>
            <div className="rounded-[12px] border border-[#dfe7db] bg-white p-3">
              <p className="text-[11px] uppercase tracking-[0.5px] text-[#625e58]">Pending</p>
              <p className="mt-1 text-[24px] font-semibold text-[#9c5e0b]">
                {summary.pending_requests}
              </p>
            </div>
          </div>
        )}

        <section className="rounded-[16px] border border-[#dfe7db] bg-white p-3">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-[18px] font-semibold text-[#191c1d]">Recent Leave History</h2>
            <button
              type="button"
              onClick={() => setIsViewAll((value) => !value)}
              className="text-xs font-semibold text-[#3c6a00]"
            >
              {isViewAll ? "Show Recent" : "View All"}
            </button>
          </div>

          {isViewAll && (
            <div className="mb-3 grid grid-cols-1 gap-2">
              <select
                value={leaveTypeFilter}
                onChange={(event) => setLeaveTypeFilter(event.target.value)}
                className="w-full rounded-lg border border-[#dfe7db] bg-white px-3 py-2.5 text-sm text-[#303a30]"
              >
                <option value="All">All Leave Types</option>
                {leaveTypeOptions.map((leaveType) => (
                  <option key={leaveType} value={leaveType}>
                    {leaveType}
                  </option>
                ))}
              </select>

              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  value={fromDateFilter}
                  onChange={(event) => setFromDateFilter(event.target.value)}
                  className="w-full rounded-lg border border-[#dfe7db] bg-white px-3 py-2.5 text-sm text-[#303a30]"
                />
                <input
                  type="date"
                  value={toDateFilter}
                  onChange={(event) => setToDateFilter(event.target.value)}
                  className="w-full rounded-lg border border-[#dfe7db] bg-white px-3 py-2.5 text-sm text-[#303a30]"
                />
              </div>

              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#dfe7db] bg-white px-3 py-2 text-sm font-semibold text-[#3c6a00]"
              >
                <RefreshCw size={14} />
                Reset Filters
              </button>
            </div>
          )}

          {loading ? (
            <div className="rounded-[12px] border border-[#e4e7df] bg-[#fafcf8] px-3 py-8 text-center text-sm text-[#625e58]">
              Loading leave history...
            </div>
          ) : visibleHistory.length === 0 ? (
            <div className="rounded-[12px] border border-[#e4e7df] bg-[#fafcf8] px-3 py-8 text-center text-sm text-[#625e58]">
              No leave requests found.
            </div>
          ) : (
            <div className="space-y-2">
              {visibleHistory.map((request) => (
                <article
                  key={request.leave_request_id}
                  className="rounded-[12px] border border-[#e4e7df] bg-[#fafcf8] p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#191c1d]">
                        {request.leave_type_name}
                      </p>
                      <p className="mt-0.5 text-xs text-[#625e58]">
                        {formatDate(request.start_date)}
                        {request.start_date.slice(0, 10) !== request.end_date.slice(0, 10)
                          ? ` - ${formatDate(request.end_date)}`
                          : ""}
                      </p>
                    </div>
                    <span
                      className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase ${statusClass(request.status)}`}
                    >
                      {request.status}
                    </span>
                  </div>

                  <div className="mt-2 flex items-center justify-between gap-2 text-xs text-[#4d5852]">
                    <span>{getDurationLabel(request)}</span>
                    <span>{request.total_days} day(s)</span>
                  </div>

                  {request.status.toLowerCase() === "pending" && (
                    <div className="mt-3 flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingRequest(request)}
                        className="inline-flex items-center gap-1 rounded-full border border-[#d7ddd3] px-3 py-1.5 text-xs font-semibold text-[#4d7a39]"
                      >
                        <Pencil size={14} />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteLeaveRequest(request)}
                        disabled={deletingRequestId === request.leave_request_id}
                        className="inline-flex items-center gap-1 rounded-full border border-[#ead8d7] px-3 py-1.5 text-xs font-semibold text-[#b84d49] disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        <Trash2 size={14} />
                        Delete
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      </main>

      {isLeaveFormOpen && (
        <LeaveRequestForm
          leaveBalances={summary?.balances ?? []}
          onClose={() => setIsLeaveFormOpen(false)}
          onSaved={loadLeaveData}
        />
      )}

      {editingRequest && (
        <LeaveRequestForm
          editRequest={editingRequest}
          leaveBalances={summary?.balances ?? []}
          onClose={() => setEditingRequest(null)}
          onSaved={loadLeaveData}
        />
      )}
    </div>
  );
}

export default LeavePage;
