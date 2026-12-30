import {
  CalendarCheck2,
  ClipboardList,
  Clock3,
  FilePlus2,
  Pencil,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "react-toastify";
import {
  deleteLeaveRequest,
  getMyLeaveHistory,
  getMyLeaveSummary,
} from "../../services/leave.service";
import type { LeaveRequest, MyLeaveSummary } from "../../types/leaves";
import LeaveRequestForm from "./LeaveRequestForm";

const statusClass = (status: string) => {
  switch (status.toLowerCase()) {
    case "approved":
      return "bg-[#d8f4d8] text-[#398243]";
    case "rejected":
      return "bg-[#dfe5f5] text-[#56698f]";
    default:
      return "bg-[#ffd9d6] text-[#b84d49]";
  }
};

const formatDate = (value: string) =>
  new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
  }).format(new Date(value));

const formatLeaveDays = (days: number) => {
  const numericDays = Number(days);

  if (!Number.isFinite(numericDays)) {
    return "0";
  }

  const roundedToHalfDay = Math.round(numericDays * 2) / 2;

  if (Number.isInteger(roundedToHalfDay)) {
    return String(roundedToHalfDay);
  }

  return roundedToHalfDay.toFixed(1);
};

const getDurationState = (request: LeaveRequest) => {
  const isSingleDayByMode = request.duration_mode === "single_day";
  const isSingleDayByDate =
    request.start_date?.slice(0, 10) === request.end_date?.slice(0, 10);
  const isSingleDay = isSingleDayByMode || isSingleDayByDate;

  const isHalfDayByType = request.day_type === "half_day";
  const isHalfDayByTotal = Number(request.total_days) === 0.5;
  const isHalfDay = isSingleDay && (isHalfDayByType || isHalfDayByTotal);

  return {
    isSingleDay,
    isHalfDay,
    halfDayPeriod: request.half_day_period,
  };
};

const formatDurationLabel = (request: LeaveRequest) => {
  const { isSingleDay, isHalfDay, halfDayPeriod } = getDurationState(request);

  if (isHalfDay) {
    if (halfDayPeriod === "morning") {
      return "Half Day (Morning)";
    }

    if (halfDayPeriod === "afternoon") {
      return "Half Day (Afternoon)";
    }

    return "Half Day";
  }

  if (isSingleDay) {
    return "Full Day";
  }

  return "Date Range";
};

const durationClass = (request: LeaveRequest) => {
  const { isSingleDay, isHalfDay } = getDurationState(request);

  if (isHalfDay) {
    return "bg-[#fef1cb] text-[#915f1e]";
  }

  if (isSingleDay) {
    return "bg-[#d5f1dc] text-[#297445]";
  }

  return "bg-[#e6eaef] text-[#465466]";
};

function MyLeaveRequests() {
  const [leaveHistory, setLeaveHistory] = useState<LeaveRequest[]>([]);
  const [isLeaveFormOpen, setIsLeaveFormOpen] = useState(false);
  const [editingRequest, setEditingRequest] = useState<LeaveRequest | null>(
    null,
  );
  const [isViewAll, setIsViewAll] = useState(false);
  const [statusFilter, setStatusFilter] = useState("All");
  const [leaveTypeFilter, setLeaveTypeFilter] = useState("All");
  const [fromDateFilter, setFromDateFilter] = useState("");
  const [toDateFilter, setToDateFilter] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [deletingRequestId, setDeletingRequestId] = useState<number | null>(
    null,
  );
  const [summary, setSummary] = useState<MyLeaveSummary | null>(null);

  const rowsPerPage = 10;
  const resetFilters = () => {
    setLeaveTypeFilter("All");
    setStatusFilter("All");
    setFromDateFilter("");
    setToDateFilter("");
    setCurrentPage(1);
    void loadLeaveData();
  };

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
    }
  }, []);

  useEffect(() => {
    void loadLeaveData();
  }, [loadLeaveData]);

  useEffect(() => {
    setCurrentPage(1);
  }, [statusFilter, leaveTypeFilter, fromDateFilter, toDateFilter, isViewAll]);

  const leaveTypeOptions = Array.from(
    new Set(leaveHistory.map((request) => request.leave_type_name)),
  ).sort();

  const filteredHistory = leaveHistory.filter((request) => {
    const matchesStatus =
      statusFilter === "All" ||
      request.status.toLowerCase() === statusFilter.toLowerCase();

    const matchesLeaveType =
      leaveTypeFilter === "All" || request.leave_type_name === leaveTypeFilter;

    const startDate = request.start_date.slice(0, 10);
    const matchesFromDate = !fromDateFilter || startDate >= fromDateFilter;
    const matchesToDate = !toDateFilter || startDate <= toDateFilter;

    return (
      matchesStatus && matchesLeaveType && matchesFromDate && matchesToDate
    );
  });

  const paginatedHistory = isViewAll
    ? filteredHistory.slice(
        (currentPage - 1) * rowsPerPage,
        currentPage * rowsPerPage,
      )
    : leaveHistory.slice(0, 5);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredHistory.length / rowsPerPage),
  );

  const canGoPrevious = currentPage > 1;
  const canGoNext = currentPage < totalPages;

  const performDeleteLeaveRequest = async (leaveRequest: LeaveRequest) => {
    try {
      setDeletingRequestId(leaveRequest.leave_request_id);
      await deleteLeaveRequest(leaveRequest.leave_request_id);
      toast.success("Leave request deleted successfully");
      await loadLeaveData();
    } catch (error) {
      console.error("Failed to delete leave request:", error);
      toast.error("Failed to delete leave request");
    } finally {
      setDeletingRequestId(null);
    }
  };

  const handleDeleteLeaveRequest = (leaveRequest: LeaveRequest) => {
    if (leaveRequest.status.toLowerCase() !== "pending") {
      return;
    }

    toast(
      ({ closeToast }) => (
        <div className="space-y-3">
          <p className="text-sm font-semibold text-gray-800">
            Delete "{leaveRequest.leave_type_name}" leave request?
          </p>

          <p className="text-xs text-gray-600">
            This will hide the pending request from your leave history.
          </p>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={closeToast}
              className="rounded-md border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-100"
            >
              Cancel
            </button>

            <button
              type="button"
              onClick={() => {
                closeToast();
                void performDeleteLeaveRequest(leaveRequest);
              }}
              className="rounded-md bg-red-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-600"
            >
              Confirm
            </button>
          </div>
        </div>
      ),
      {
        autoClose: false,
        closeOnClick: false,
        draggable: false,
      },
    );
  };

  const visiblePageNumbers = Array.from(
    { length: totalPages },
    (_, index) => index + 1,
  ).slice(Math.max(0, currentPage - 3), Math.max(5, currentPage + 2));

  // Dynamically generate a card for each leave type
  const balanceCards = (summary?.balances ?? []).map((balance) => ({
    key: `leave-${balance.leave_type_id}`,
    label: balance.leave_type_name,
    value: formatLeaveDays(Math.max(0, Number(balance.available_days ?? 0))),
    unit: "Days Left",
    detail: `${formatLeaveDays(balance.allocated_days + balance.carried_forward_days)} allocated · ${formatLeaveDays(balance.used_days)} used · ${formatLeaveDays(balance.pending_days)} pending`,
    icon: CalendarCheck2,
    iconClass: "bg-[#e8f7e8] text-[#4a9654]",
    valueClass: "text-[#29682e]",
  }));

  return (
    <section className="flex min-h-full flex-col gap-8 overflow-y-auto bg-[#f8f9f7] px-6 pb-12 pt-10 md:px-8">
      <div className="flex flex-col items-start justify-between gap-4 bg-[#f5f7f4] sm:flex-row sm:items-center">
        <h1 className="text-[20px] font-semibold tracking-[-0.04em] text-[#1f241f]">
          Leave Management
        </h1>

        <button
          type="button"
          onClick={() => setIsLeaveFormOpen(true)}
          className="flex items-center gap-2 rounded-xl bg-[var(--button-soft)] px-6 py-3 text-sm font-bold text-white shadow-[0_1px_1px_rgba(0,0,0,0.05)] transition hover:bg-[#315800]"
        >
          <FilePlus2 size={16} strokeWidth={2.2} />
          Request Leave
        </button>
      </div>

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

      {/* Leave Balance and Request Summary Cards */}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,4fr)_minmax(240px,1fr)]">
        {/* LEFT SIDE */}
        <div className="flex min-w-0 flex-col gap-5">
          {/* Leave Balance Cards */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {balanceCards.map((card) => {
              const Icon = card.icon;

              return (
                <div
                  key={card.key}
                  className="flex min-h-[105px] flex-col justify-between rounded-xl border border-[#dfe7db] bg-[#f5f6f1] p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-[#41493e]">
                      {card.label}
                    </p>
                    <Icon size={16} className="shrink-0 text-[#4a9654]" />
                  </div>

                  <div>
                    <div className="flex items-end gap-2">
                      <span className="text-2xl font-bold leading-none text-[#29682e]">
                        {card.value}
                      </span>
                      <span className="pb-0.5 text-xs text-[#41493e]">
                        Days Left
                      </span>
                    </div>
                    <p className="mt-1 text-[10px] text-[#718078]">
                      {card.detail}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Recent Leave History */}
          <div className="rounded-[18px] border border-[#dfe7db] bg-[#f4f5f2] p-5 shadow-[0_0_0_1px_rgba(191,201,182,0.18)]">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h3 className="text-[22px] font-semibold tracking-[-0.04em] text-[#1a1d1a]">
                Recent Leave History
              </h3>

              <button
                type="button"
                onClick={() => setIsViewAll((value) => !value)}
                className="text-[15px] font-semibold text-[#4d7a39]"
              >
                {isViewAll ? "Show Recent →" : "View All →"}
              </button>
            </div>

            {isViewAll && (
              <div className="mb-4 grid gap-3 md:grid-cols-5">
                <select
                  value={leaveTypeFilter}
                  onChange={(event) => setLeaveTypeFilter(event.target.value)}
                  className="h-10 rounded-lg border border-[#dfe7db] bg-white px-3 text-sm text-[#303a30]"
                >
                  <option value="All">All Leave Types</option>
                  {leaveTypeOptions.map((leaveType) => (
                    <option key={leaveType} value={leaveType}>
                      {leaveType}
                    </option>
                  ))}
                </select>

                <select
                  value={statusFilter}
                  onChange={(event) => setStatusFilter(event.target.value)}
                  className="h-10 rounded-lg border border-[#dfe7db] bg-white px-3 text-sm text-[#303a30]"
                >
                  <option value="All">All Statuses</option>
                  <option value="Pending">Pending</option>
                  <option value="Approved">Approved</option>
                  <option value="Rejected">Rejected</option>
                </select>

                <input
                  type="date"
                  value={fromDateFilter}
                  onChange={(event) => setFromDateFilter(event.target.value)}
                  className="h-10 rounded-lg border border-[#dfe7db] bg-white px-3 text-sm text-[#303a30]"
                />

                <input
                  type="date"
                  value={toDateFilter}
                  onChange={(event) => setToDateFilter(event.target.value)}
                  className="h-10 rounded-lg border border-[#dfe7db] bg-white px-3 text-sm text-[#303a30]"
                />

                <button
                  type="button"
                  onClick={resetFilters}
                  className="flex h-10 items-center justify-center gap-2 rounded-lg border border-[#dfe7db] bg-white px-3 text-sm font-semibold text-[#4d7a39] transition hover:bg-[#eef3eb]"
                  title="Refresh filters"
                  aria-label="Refresh filters"
                >
                  <RefreshCw size={14} />
                  Refresh
                </button>
              </div>
            )}

            <div className="overflow-hidden rounded-[12px] border border-[#dfe7db]">
              <table className="min-w-full border-collapse bg-[#f9faf7] text-left text-[12px]">
                <thead>
                  <tr className="bg-[#eef4ea] text-[11px] font-bold uppercase tracking-[0.12em] text-[#5d6858]">
                    <th className="px-4 py-3">Leave Type</th>
                    <th className="px-4 py-3">Start Date</th>
                    <th className="px-4 py-3">End Date</th>
                    <th className="px-4 py-3">Duration</th>
                    <th className="px-4 py-3">Total Days</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-center">Action</th>
                  </tr>
                </thead>

                <tbody>
                  {paginatedHistory.map((row) => (
                    <tr
                      key={row.leave_request_id}
                      className="border-t border-[#e4e7e1] text-sm text-[#1b1d1c]"
                    >
                      <td className="px-4 py-4">
                        <div className="flex items-center gap-3">
                          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#e7eae3] text-xs font-bold text-[#485850]">
                            {row.leave_type_name
                              .split(" ")
                              .map((part) => part[0])
                              .slice(0, 2)
                              .join("")}
                          </span>

                          <span className="font-medium">
                            {row.leave_type_name}
                          </span>
                        </div>
                      </td>

                      <td className="px-4 py-4 text-[#4d5852]">
                        {formatDate(row.start_date)}
                      </td>

                      <td className="px-4 py-4 text-[#4d5852]">
                        {getDurationState(row).isSingleDay
                          ? "—"
                          : formatDate(row.end_date)}
                      </td>

                      <td className="px-4 py-4">
                        <span
                          className={`inline-flex rounded-full px-3 py-1 text-[11px] font-semibold ${durationClass(row)}`}
                        >
                          {formatDurationLabel(row)}
                        </span>
                      </td>

                      <td className="px-4 py-4 text-[#4d5852] text-center">
                        {row.total_days}
                      </td>

                      <td className="px-4 py-4">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${statusClass(row.status)}`}
                        >
                          {row.status}
                        </span>
                      </td>

                      <td className="px-4 py-4 text-center">
                        {row.status.toLowerCase() === "pending" ? (
                          <div className="flex items-center justify-center gap-2">
                            <button
                              type="button"
                              aria-label={`Edit ${row.leave_type_name} leave request`}
                              onClick={() => setEditingRequest(row)}
                              className="rounded-md border border-[#d7ddd3] px-2 py-1 text-[11px] font-semibold text-[#4d7a39] transition hover:bg-[#eef3eb]"
                            >
                              <Pencil size={15} />
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete ${row.leave_type_name} leave request`}
                              onClick={() => void handleDeleteLeaveRequest(row)}
                              disabled={
                                deletingRequestId === row.leave_request_id
                              }
                              className="rounded-md border border-[#ead8d7] px-2 py-1 text-[11px] font-semibold text-[#b84d49] transition hover:bg-[#f9eceb] disabled:cursor-not-allowed disabled:border-[#eee6e6] disabled:text-[#c3a9a8] disabled:hover:bg-transparent"
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        ) : (
                          <span className="text-[#97a39a]">—</span>
                        )}
                      </td>
                    </tr>
                  ))}

                  {paginatedHistory.length === 0 && (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-4 py-8 text-center text-sm text-[#718078]"
                      >
                        No leave requests found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {isViewAll && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[#5d6858]">
                <span>
                  Showing{" "}
                  {filteredHistory.length === 0
                    ? 0
                    : (currentPage - 1) * rowsPerPage + 1}{" "}
                  -{" "}
                  {Math.min(currentPage * rowsPerPage, filteredHistory.length)}{" "}
                  of {filteredHistory.length}
                </span>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      canGoPrevious && setCurrentPage((page) => page - 1)
                    }
                    disabled={!canGoPrevious}
                    className="rounded-md border border-[#d7ddd3] px-3 py-1.5 font-semibold text-[#4d7a39] transition hover:bg-[#eef3eb] disabled:cursor-not-allowed disabled:text-[#97a39a]"
                  >
                    Prev
                  </button>

                  {visiblePageNumbers.map((pageNumber) => (
                    <button
                      key={pageNumber}
                      type="button"
                      onClick={() => setCurrentPage(pageNumber)}
                      className={`rounded-md px-2.5 py-1.5 font-semibold transition ${
                        pageNumber === currentPage
                          ? "bg-[#4d7a39] text-white"
                          : "border border-[#d7ddd3] text-[#4d7a39] hover:bg-[#eef3eb]"
                      }`}
                    >
                      {pageNumber}
                    </button>
                  ))}

                  <button
                    type="button"
                    onClick={() =>
                      canGoNext && setCurrentPage((page) => page + 1)
                    }
                    disabled={!canGoNext}
                    className="rounded-md border border-[#d7ddd3] px-3 py-1.5 font-semibold text-[#4d7a39] transition hover:bg-[#eef3eb] disabled:cursor-not-allowed disabled:text-[#97a39a]"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT SIDE */}
        <div className="flex flex-col gap-3">
          <div className="rounded-xl border border-[#dfe7db] bg-white p-4">
            <h3 className="mb-4 text-sm font-bold text-[#303a30]">
              Request Overview
            </h3>

            <div className="flex flex-col gap-4">
              {/* Approved */}
              <div className="rounded-lg bg-[#eaf5e9] p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#398243]">
                    Approved
                  </span>
                  <ClipboardList size={16} className="text-[#398243]" />
                </div>

                <p className="mt-2 text-3xl font-bold text-[#29682e]">
                  {summary?.approved_requests ?? "—"}
                </p>
                <p className="mt-1 text-[10px] text-[#718078]">
                  Successfully approved
                </p>
              </div>

              {/* Pending */}
              <div className="rounded-lg bg-[#fff5e7] p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#a66b20]">
                    Pending
                  </span>
                  <Clock3 size={16} className="text-[#a66b20]" />
                </div>

                <p className="mt-2 text-3xl font-bold text-[#a66b20]">
                  {summary?.pending_requests ?? "—"}
                </p>
                <p className="mt-1 text-[10px] text-[#718078]">
                  Waiting for approval
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export default MyLeaveRequests;
