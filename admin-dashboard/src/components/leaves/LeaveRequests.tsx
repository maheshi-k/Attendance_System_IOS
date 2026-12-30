import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Ban,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleCheckBig,
  CircleX,
  Clock3,
  Eye,
  Plus,
  RefreshCw,
  TextSearch,
  X,
} from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { toast } from "react-toastify";
import { getStoredEmployee } from "../../auth/authStorage";
import { getEmployeesByStatus } from "../../services/employee.service";
import {
  approveLeaveRequest,
  getCurrentMonthLeaveSummary,
  getEmployeesOnLeaveToday,
  getLeaveRequests,
  getLeaveRequestsByEmployeeId,
  rejectLeaveRequest,
} from "../../services/leave.service";
import type { LeaveSummary } from "../../services/leave.service";
import type { EmployeeRecord } from "../../types/employee";
import type { LeaveRequest } from "../../types/leaves";
import LeaveRequestForm from "./LeaveRequestForm";

const createSummaryCards = (summary: LeaveSummary) => [
  {
    label: "Total Leave Requests",
    value: summary.total,
    note: "Upcoming",
    accent: "text-[#495c3b]",
    badge: "bg-[#f1f6eb]",
    icon: TextSearch,
    iconClass: "text-[#3d5b2b]",
  },
  {
    label: "Pending Approval",
    value: summary.pending,
    note: "Requires action",
    accent: "text-[#495c3b]",
    badge: "bg-[#f4f4f4]",
    icon: Clock3,
    iconClass: "text-[#d08c2e]",
  },
  {
    label: "Approved Leaves",
    value: summary.approved,
    note: "Processed",
    accent: "text-[#2b5d2d]",
    badge: "bg-[#edf7ee]",
    icon: CircleCheckBig,
    iconClass: "text-[#2b8b50]",
  },
  {
    label: "Rejected Leaves",
    value: summary.rejected,
    note: "Needs review",
    accent: "text-[#8f4d4d]",
    badge: "bg-[#f5ebee]",
    icon: CircleX,
    iconClass: "text-[#ba4d4d]",
  },
];

// const actionButtons = [
//   {
//     label: "Approve Requests",
//     icon: CalendarCheck2,
//     tone: "bg-[#f4f2f0] text-[#1f2d1a]",
//   },
//   {
//     label: "Leave Calendar",
//     icon: FileText,
//     tone: "bg-[#f4f2f0] text-[#1f2d1a]",
//   },
//   {
//     label: "Export Report",
//     icon: Download,
//     tone: "bg-[#f4f2f0] text-[#1f2d1a]",
//   },
// ];

function LeaveRequests() {
  const [searchParams] = useSearchParams();

  const scope = searchParams.get("scope");
  const employeeIdParam = searchParams.get("employeeId");

  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [leaveSummary, setLeaveSummary] = useState<LeaveSummary>({
    total: 0,
    pending: 0,
    approved: 0,
    rejected: 0,
  });
  const [employeesOnLeaveToday, setEmployeesOnLeaveToday] = useState<
    LeaveRequest[]
  >([]);
  const [isLeaveFormOpen, setIsLeaveFormOpen] = useState(false);
  const [isSelectionModalOpen, setIsSelectionModalOpen] = useState(false);
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [loadingEmployees, setLoadingEmployees] = useState(false);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<number | null>(
    null,
  );
  const [viewingRequest, setViewingRequest] = useState<LeaveRequest | null>(
    null,
  );
  const [rejectComment, setRejectComment] = useState("");
  const [actionLoading, setActionLoading] = useState<
    "approve" | "reject" | null
  >(null);
  const [isViewAll, setIsViewAll] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [searchEmployeeName, setSearchEmployeeName] = useState("");
  const [leaveTypeFilter, setLeaveTypeFilter] = useState("All");
  const [fromDateFilter, setFromDateFilter] = useState("");
  const [toDateFilter, setToDateFilter] = useState("");
  const rowsPerPage = 10;
  const employeesCarouselPageSize = 2;
  const [employeesCarouselStart, setEmployeesCarouselStart] = useState(0);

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
      const { message } = error.response.data as {
        message?: unknown;
      };

      if (typeof message === "string" && message.trim()) {
        return message;
      }
    }

    return fallbackMessage;
  };

  const currentEmployee = useMemo(
    () => getStoredEmployee<Pick<EmployeeRecord, "role_id">>(),
    [],
  );
  const isAdmin = currentEmployee?.role_id === 1;

  const loadLeaveRequests = useCallback(async () => {
    try {
      let response: LeaveRequest[];

      if (scope === "all") {
        response = await getLeaveRequests();
        setLeaveSummary(await getCurrentMonthLeaveSummary());
      } else if (employeeIdParam) {
        const employeeId = Number(employeeIdParam);

        if (Number.isNaN(employeeId)) {
          console.error("Invalid employee ID:", employeeIdParam);
          return;
        }

        response = await getLeaveRequestsByEmployeeId(employeeId);
        setLeaveSummary(await getCurrentMonthLeaveSummary(employeeId));
      } else {
        console.error("No employee selection found.");
        return;
      }

      setLeaveRequests(response);
    } catch (error) {
      console.error("Failed to load leave requests:", error);
    }
  }, [scope, employeeIdParam]);

  const loadEmployeesOnLeaveToday = useCallback(async () => {
    setEmployeesOnLeaveToday([]);

    const employeeId =
      scope === "all" || !employeeIdParam ? undefined : Number(employeeIdParam);

    if (employeeIdParam && Number.isNaN(employeeId)) {
      return;
    }

    if (scope !== "all" && employeeId === undefined) {
      return;
    }

    try {
      const onLeave = await getEmployeesOnLeaveToday(employeeId);
      setEmployeesOnLeaveToday(onLeave);
    } catch (error) {
      console.error("Failed to load employees on leave today:", error);
      setEmployeesOnLeaveToday([]);
    }
  }, [scope, employeeIdParam]);

  useEffect(() => {
    void loadLeaveRequests();
  }, [loadLeaveRequests]);

  useEffect(() => {
    void loadEmployeesOnLeaveToday();
  }, [loadEmployeesOnLeaveToday]);

  useEffect(() => {
    setEmployeesCarouselStart(0);
  }, [employeesOnLeaveToday]);

  const loadActiveEmployees = useCallback(async () => {
    if (!isAdmin) {
      return;
    }

    try {
      setLoadingEmployees(true);
      const response = await getEmployeesByStatus("Active");
      setEmployees(response.data ?? []);
    } catch (error) {
      console.error("Failed to load active employees:", error);
      toast.error("Failed to load employees.");
      setEmployees([]);
    } finally {
      setLoadingEmployees(false);
    }
  }, [isAdmin]);

  const openSelectionModal = () => {
    if (!isAdmin) {
      return;
    }

    setSelectedEmployeeId(null);
    setIsSelectionModalOpen(true);
    void loadActiveEmployees();
  };

  const selectedEmployee = employees.find(
    (employee) => employee.emp_id === selectedEmployeeId,
  );

  const handleLeaveRequestSaved = async () => {
    await Promise.all([loadLeaveRequests(), loadEmployeesOnLeaveToday()]);
  };

  const handleApproveRequest = async () => {
    if (!viewingRequest) {
      return;
    }

    try {
      setActionLoading("approve");
      await approveLeaveRequest(viewingRequest.leave_request_id);
      toast.success("Leave request approved successfully");
      setViewingRequest(null);
      setRejectComment("");
      await handleLeaveRequestSaved();
    } catch (error) {
      console.error("Failed to approve leave request:", error);
      toast.error(getErrorMessage(error, "Failed to approve leave request"));
    } finally {
      setActionLoading(null);
    }
  };

  const handleRejectRequest = async () => {
    if (!viewingRequest) {
      return;
    }

    const trimmedComment = rejectComment.trim();
    if (!trimmedComment) {
      toast.error("Comment is required to reject the request");
      return;
    }

    try {
      setActionLoading("reject");
      await rejectLeaveRequest(viewingRequest.leave_request_id, trimmedComment);
      toast.success("Leave request rejected successfully");
      setViewingRequest(null);
      setRejectComment("");
      await handleLeaveRequestSaved();
    } catch (error) {
      console.error("Failed to reject leave request:", error);
      toast.error(getErrorMessage(error, "Failed to reject leave request"));
    } finally {
      setActionLoading(null);
    }
  };

  const summaryCards = createSummaryCards(leaveSummary);
  const visibleEmployeesOnLeave = employeesOnLeaveToday.slice(
    employeesCarouselStart,
    employeesCarouselStart + employeesCarouselPageSize,
  );
  const canSlideEmployeesBackward = employeesCarouselStart > 0;
  const canSlideEmployeesForward =
    employeesCarouselStart + employeesCarouselPageSize <
    employeesOnLeaveToday.length;
  const getEmployeeName = (request: LeaveRequest) =>
    [request.first_name, request.last_name].filter(Boolean).join(" ") ||
    `Employee ${request.emp_id}`;

  const leaveTypeOptions = Array.from(
    new Set(leaveRequests.map((request) => request.leave_type_name)),
  ).sort();

  const filteredLeaveRequests = leaveRequests.filter((request) => {
    const employeeName = getEmployeeName(request);
    const matchesEmployeeName = employeeName
      .toLowerCase()
      .includes(searchEmployeeName.trim().toLowerCase());
    const matchesLeaveType =
      leaveTypeFilter === "All" || request.leave_type_name === leaveTypeFilter;
    const startDate = request.start_date.slice(0, 10);
    const matchesFromDate = !fromDateFilter || startDate >= fromDateFilter;
    const matchesToDate = !toDateFilter || startDate <= toDateFilter;

    return (
      matchesEmployeeName &&
      matchesLeaveType &&
      matchesFromDate &&
      matchesToDate
    );
  });

  const totalPages = Math.max(
    1,
    Math.ceil(filteredLeaveRequests.length / rowsPerPage),
  );
  const paginatedLeaveRequests = isViewAll
    ? filteredLeaveRequests.slice(
        (currentPage - 1) * rowsPerPage,
        currentPage * rowsPerPage,
      )
    : filteredLeaveRequests.slice(0, 5);
  const canGoPrevious = currentPage > 1;
  const canGoNext = currentPage < totalPages;
  const visiblePageNumbers = Array.from(
    { length: totalPages },
    (_, index) => index + 1,
  ).slice(Math.max(0, currentPage - 3), Math.max(5, currentPage + 2));

  useEffect(() => {
    setCurrentPage(1);
  }, [
    isViewAll,
    leaveRequests,
    searchEmployeeName,
    leaveTypeFilter,
    fromDateFilter,
    toDateFilter,
  ]);

  const resetFilters = () => {
    setSearchEmployeeName("");
    setLeaveTypeFilter("All");
    setFromDateFilter("");
    setToDateFilter("");
    setCurrentPage(1);
  };

  return (
    <section className="flex min-h-full flex-col gap-6 overflow-y-auto bg-[#f8f9f7] p-8">
      {isAdmin && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={openSelectionModal}
            className="flex items-center gap-2 rounded-xl bg-[var(--button-soft)] px-6 py-3 text-sm font-bold text-white shadow-[0_1px_1px_rgba(0,0,0,0.05)] transition hover:bg-[#315800]"
          >
            <Plus size={16} strokeWidth={2.2} />
            Request Leave for Employee
          </button>
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-[1.7fr_1fr]">
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4 xl:col-span-1">
          {summaryCards.map((card) => {
            const Icon = card.icon;

            return (
              <div
                key={card.label}
                className="flex min-h-[128px] flex-col justify-between rounded-[14px] border border-[#dfe7db] bg-[#f5f6f1] p-4 shadow-[0_0_0_1px_rgba(191,201,182,0.18)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#5d6858]">
                    {card.label}
                  </p>
                  <span
                    className={`flex h-8 w-8 items-center justify-center rounded-full ${card.badge}`}
                  >
                    <Icon
                      className={`h-4 w-4 ${card.iconClass}`}
                      strokeWidth={2.2}
                    />
                  </span>
                </div>

                <div className="mt-3 flex items-end gap-2">
                  <span className="text-[26px] font-semibold leading-none text-[#1b1d1c]">
                    {card.value}
                  </span>
                </div>

                <div className="mt-2 flex items-center gap-2 text-[12px] text-[#5a6756]">
                  <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#75b55f]" />
                  <span>{card.note}</span>
                </div>
              </div>
            );
          })}
        </div>

        <div className="rounded-[14px] border border-[#dfe7db] bg-[#f4f6f2] p-4 shadow-[0_0_0_1px_rgba(191,201,182,0.18)]">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#5d6858]">
                Employees on
              </p>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#5d6858]">
                Leave Today
              </p>
            </div>
            <span className="text-[20px] font-semibold text-[#d05f5f]">
              {employeesOnLeaveToday.length.toString().padStart(2, "0")}
            </span>
          </div>

          <div className="mt-4 max-h-28 space-y-2 overflow-y-auto">
            {employeesOnLeaveToday.length > 0 ? (
              <>
                <div className="grid gap-2 sm:grid-cols-1">
                  {visibleEmployeesOnLeave.map((employee) => (
                    <div
                      key={employee.leave_request_id}
                      className="flex items-center justify-between gap-3 rounded-[10px] bg-[#f0f2ee] px-3 py-2 text-[11px] text-[#2a3129]"
                    >
                      <span className="truncate font-semibold">
                        {employee.first_name} {employee.last_name}
                      </span>
                      <span className="shrink-0 text-[#697764]">
                        {employee.leave_type_name}
                      </span>
                    </div>
                  ))}
                </div>
                {employeesOnLeaveToday.length > employeesCarouselPageSize && (
                  <div className="mt-2 flex items-center justify-between">
                    <span className="text-[11px] text-[#697764]">
                      Showing {employeesCarouselStart + 1}-
                      {Math.min(
                        employeesCarouselStart + employeesCarouselPageSize,
                        employeesOnLeaveToday.length,
                      )}{" "}
                      of {employeesOnLeaveToday.length}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label="Previous employees on leave"
                        onClick={() =>
                          canSlideEmployeesBackward &&
                          setEmployeesCarouselStart((previous) =>
                            Math.max(previous - employeesCarouselPageSize, 0),
                          )
                        }
                        disabled={!canSlideEmployeesBackward}
                        className="rounded-md border border-[#d7ddd3] p-1 text-[#4d7a39] transition hover:bg-[#eef3eb] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <ChevronLeft size={14} />
                      </button>
                      <button
                        type="button"
                        aria-label="Next employees on leave"
                        onClick={() =>
                          canSlideEmployeesForward &&
                          setEmployeesCarouselStart((previous) =>
                            Math.min(
                              previous + employeesCarouselPageSize,
                              Math.max(
                                employeesOnLeaveToday.length -
                                  employeesCarouselPageSize,
                                0,
                              ),
                            ),
                          )
                        }
                        disabled={!canSlideEmployeesForward}
                        className="rounded-md border border-[#d7ddd3] p-1 text-[#4d7a39] transition hover:bg-[#eef3eb] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <ChevronRight size={14} />
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <p className="rounded-[10px] bg-[#f0f2ee] px-3 py-2 text-[11px] text-[#697764]">
                No employees on leave today
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="grid">
        {/* <div className="rounded-[18px] border border-[#dfe7db] bg-[#f4f5f2] p-5 shadow-[0_0_0_1px_rgba(191,201,182,0.18)]">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-[22px] font-semibold tracking-[-0.04em] text-[#1a1d1a]">
              Monthly Leave Requests
            </h2>
            <div className="flex items-center gap-2 rounded-full border border-[#d7ddd3] bg-[#f1f4f0] p-1">
              {[
                { label: "1Y", active: false },
                { label: "6M", active: true },
                { label: "Current", active: false },
              ].map((toggle) => (
                <button
                  key={toggle.label}
                  type="button"
                  className={`rounded-full px-3 py-1.5 text-[11px] font-semibold ${
                    toggle.active
                      ? "bg-[#70a65e] text-white shadow-sm"
                      : "text-[#495a44]"
                  }`}
                >
                  {toggle.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-hidden rounded-[12px] border border-[#e1e6de] bg-[#f3f4f1] p-2">
            <svg
              viewBox="0 0 760 260"
              className="h-[260px] w-full"
              role="img"
              aria-label="Monthly leave requests chart"
            >
              <defs>
                <linearGradient id="chartFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#a8c79c" stopOpacity="0.45" />
                  <stop offset="100%" stopColor="#a8c79c" stopOpacity="0.06" />
                </linearGradient>
              </defs>

              {[0, 1, 2, 3].map((line) => (
                <line
                  key={line}
                  x1="0"
                  x2="760"
                  y1={40 + line * 55}
                  y2={40 + line * 55}
                  stroke="#dfe6da"
                  strokeDasharray="4 5"
                />
              ))}

              <path
                d="M0 160 C95 120, 130 80, 180 110 S300 190, 365 140 S475 70, 520 115 S630 160, 760 90 L760 260 L0 260 Z"
                fill="url(#chartFill)"
              />

              <path
                d="M0 160 C95 120, 130 80, 180 110 S300 190, 365 140 S475 70, 520 115 S630 160, 760 90"
                fill="none"
                stroke="#6fa85f"
                strokeWidth="3"
                strokeLinecap="round"
              />

              {[
                "OCT",
                "NOV",
                "DEC",
                "JAN",
                "FEB",
                "MAR",
                "APR",
                "MAY",
                "JUN",
                "JUL",
                "AUG",
                "SEP",
              ].map((month, index) => {
                const x = 56 + index * 58;
                return (
                  <g key={month} transform={`translate(${x}, 220)`}>
                    <text
                      x="0"
                      y="0"
                      textAnchor="middle"
                      fontSize="12"
                      fill="#696f68"
                    >
                      {month}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div> */}

        <div className="rounded-[18px] border border-[#dfe7db] bg-[#f4f5f2] p-5 shadow-[0_0_0_1px_rgba(191,201,182,0.18)] overflow-x-auto lg:overflow-x-hidden">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h3 className="text-[22px] font-semibold tracking-[-0.04em] text-[#1a1d1a]">
              Recent Leave Requests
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
              <input
                type="text"
                value={searchEmployeeName}
                onChange={(event) => setSearchEmployeeName(event.target.value)}
                placeholder="Search by employee name"
                className="h-10 rounded-lg border border-[#dfe7db] bg-white px-3 text-sm text-[#303a30]"
              />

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
                title="Reset filters"
                aria-label="Reset filters"
              >
                <RefreshCw size={14} />
                Refresh
              </button>
            </div>
          )}

          <div className="overflow-x-auto rounded-[12px] border border-[#dfe7db]">
            <table className="w-full border-collapse bg-[#f9faf7] text-left text-[12px]">
              <thead>
                <tr className="bg-[#eef4ea] text-[11px] font-bold uppercase tracking-[0.12em] text-[#5d6858]">
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">Employee ID</th>
                  <th className="px-4 py-3">Leave Type</th>
                  <th className="px-4 py-3">Start Date</th>
                  <th className="px-4 py-3">End Date</th>
                  <th className="px-4 py-3">Total Days</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Action</th>
                </tr>
              </thead>
              <tbody>
                {paginatedLeaveRequests.map((request) => {
                  const employeeName = getEmployeeName(request);
                  const status = request.status.toLowerCase();
                  const statusColor =
                    status === "approved"
                      ? "bg-[#dff4df] text-[#1e8d57]"
                      : status === "rejected"
                        ? "bg-[#f7ded7] text-[#b03a2f]"
                        : "bg-[#f4d9c7] text-[#b45b1a]";

                  return (
                    <tr
                      key={request.leave_request_id}
                      className="border-t border-[#e4e7e1] text-sm text-[#1b1d1c]"
                    >
                      <td className="px-4 py-4">
                        <div className="flex items-center gap-3">
                          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#e7eae3] text-xs font-bold text-[#485850]">
                            {employeeName
                              .split(" ")
                              .map((part) => part[0])
                              .slice(0, 2)
                              .join("")}
                          </span>
                          <span className="font-medium">{employeeName}</span>
                        </div>
                      </td>
                      <td className="px-4 py-4 text-[#4d5852]">
                        {request.emp_code ?? request.emp_id}
                      </td>
                      <td className="px-4 py-4 text-[#4d5852]">
                        {request.leave_type_name}
                      </td>
                      <td className="px-4 py-4 text-[#4d5852]">
                        {new Date(request.start_date).toLocaleDateString()}
                      </td>
                      <td className="px-4 py-4 text-[#4d5852]">
                        {new Date(request.end_date).toLocaleDateString()}
                      </td>
                      <td className="px-4 py-4 text-[#4d5852]">
                        {request.total_days}
                      </td>
                      <td className="px-4 py-4">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${statusColor}`}
                        >
                          {request.status}
                        </span>
                      </td>
                      <td className="px-4 py-4">
                        <button
                          type="button"
                          aria-label={`View ${employeeName}`}
                          onClick={() => {
                            setViewingRequest(request);
                            setRejectComment("");
                          }}
                          className="rounded-md border border-[#d7ddd3] px-2 py-1 text-[11px] font-semibold text-[#4d7a39] transition hover:bg-[#eef3eb]"
                        >
                          <Eye size={15} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {!paginatedLeaveRequests.length && (
                  <tr>
                    <td
                      colSpan={8}
                      className="px-4 py-8 text-center text-[#5d6858]"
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
                {filteredLeaveRequests.length === 0
                  ? 0
                  : (currentPage - 1) * rowsPerPage + 1}{" "}
                -{" "}
                {Math.min(
                  currentPage * rowsPerPage,
                  filteredLeaveRequests.length,
                )}{" "}
                of {filteredLeaveRequests.length}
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

        {/* <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1">
          {actionButtons.map((button) => {
            const Icon = button.icon;
            return (
              <button
                key={button.label}
                type="button"
                className={`flex min-h-[90px] flex-col items-center justify-center gap-3 rounded-[14px] border border-[#dfe7db] ${button.tone} shadow-[0_0_0_1px_rgba(191,201,182,0.18)] transition hover:bg-[#eef3eb]`}
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#f0f3ee]">
                  <Icon className="h-5 w-5" strokeWidth={2.2} />
                </span>
                <span className="text-sm font-semibold text-[#1d2a1c]">
                  {button.label}
                </span>
              </button>
            );
          })}
        </div> */}
      </div>

      {isSelectionModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-[2px]">
          <button
            type="button"
            aria-label="Close employee selector"
            className="absolute inset-0 cursor-default"
            onClick={() => setIsSelectionModalOpen(false)}
          />

          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="admin-request-employee-title"
            className="relative w-full max-w-lg rounded-2xl border border-[var(--border-muted)] bg-[var(--surface-primary)] shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--border-muted)] px-6 py-5">
              <h2
                id="admin-request-employee-title"
                className="text-xl font-semibold text-[var(--text-primary-green)]"
              >
                Select Employee
              </h2>

              <button
                type="button"
                aria-label="Close employee selector"
                onClick={() => setIsSelectionModalOpen(false)}
                className="rounded-lg p-2 text-[var(--text-primary-light)] transition hover:bg-[var(--secondary-soft)]"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-4 p-6">
              <label
                htmlFor="admin-request-employee"
                className="block text-sm font-semibold text-[var(--text-primary-light)]"
              >
                Employee
              </label>

              <select
                id="admin-request-employee"
                value={selectedEmployeeId ?? ""}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  setSelectedEmployeeId(Number.isNaN(value) ? null : value);
                }}
                disabled={loadingEmployees}
                className="h-11 w-full rounded-lg border border-[var(--border-muted)] bg-[var(--surface-input)] px-3 text-sm text-[var(--text-primary-dark)] outline-none focus:ring-2 focus:ring-[var(--secondary-focus)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <option value="" disabled>
                  {loadingEmployees
                    ? "Loading employees..."
                    : "Select an employee"}
                </option>

                {employees.map((employee) => (
                  <option key={employee.emp_id} value={employee.emp_id}>
                    {employee.first_name} {employee.last_name} (
                    {employee.emp_code})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-[var(--border-muted)] px-6 py-4">
              <button
                type="button"
                onClick={() => setIsSelectionModalOpen(false)}
                className="text-sm font-semibold text-[var(--text-primary-light)]"
              >
                Cancel
              </button>

              <button
                type="button"
                disabled={!selectedEmployeeId || loadingEmployees}
                onClick={() => {
                  setIsSelectionModalOpen(false);
                  setIsLeaveFormOpen(true);
                }}
                className="rounded-lg bg-[var(--secondary-action)] px-6 py-2.5 text-sm font-bold text-[var(--text-primary-green)] shadow-[0_10px_15px_-3px_var(--secondary-soft)] transition hover:bg-[var(--secondary-action-hover)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                Continue
              </button>
            </div>
          </section>
        </div>
      )}

      {isLeaveFormOpen && selectedEmployeeId && (
        <LeaveRequestForm
          targetEmployeeId={selectedEmployeeId}
          targetEmployeeName={
            selectedEmployee
              ? `${selectedEmployee.first_name} ${selectedEmployee.last_name}`
              : undefined
          }
          onClose={() => setIsLeaveFormOpen(false)}
          onSaved={() => {
            void handleLeaveRequestSaved();
          }}
        />
      )}

      {viewingRequest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-[2px]">
          <button
            type="button"
            aria-label="Close leave request details"
            className="absolute inset-0 cursor-default"
            onClick={() => {
              setViewingRequest(null);
              setRejectComment("");
            }}
          />

          {/* Add to your lucide-react import: X, Check, Ban, Calendar */}
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="leave-request-details-title"
            className="relative max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-[#e5e7e5] bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between px-6 pb-4 pt-6">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#4d7c14]">
                  Leave Management
                </p>
                <h2
                  id="leave-request-details-title"
                  className="mt-1 text-xl font-semibold text-[#1f3d0c]"
                >
                  Leave Request Details
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close leave request details"
                onClick={() => {
                  setViewingRequest(null);
                  setRejectComment("");
                }}
                className="rounded-lg p-2 text-[#5f6360] transition hover:bg-[#f3f4f6]"
              >
                <X size={20} />
              </button>
            </div>

            <div className="mx-6 rounded-2xl border border-[#eceeec] p-5">
              <dl className="grid gap-4 md:grid-cols-2">
                {[
                  {
                    label: "Employee",
                    value:
                      [viewingRequest.first_name, viewingRequest.last_name]
                        .filter(Boolean)
                        .join(" ") || `Employee ${viewingRequest.emp_id}`,
                  },
                  {
                    label: "Employee ID",
                    value: viewingRequest.emp_code ?? viewingRequest.emp_id,
                  },
                  {
                    label: "Leave Type",
                    value: viewingRequest.leave_type_name,
                  },
                  {
                    label: "Status",
                    value: viewingRequest.status,
                    isStatus: true,
                  },
                  {
                    label: "Start Date",
                    value: new Date(
                      viewingRequest.start_date,
                    ).toLocaleDateString(),
                    isDate: true,
                  },
                  {
                    label: "End Date",
                    value: new Date(
                      viewingRequest.end_date,
                    ).toLocaleDateString(),
                    isDate: true,
                  },
                  {
                    label: "Duration",
                    value:
                      viewingRequest.duration_mode === "single_day"
                        ? "Single Day"
                        : "Date Range",
                  },
                  { label: "Total Days", value: viewingRequest.total_days },
                  {
                    label: "Reason",
                    value: viewingRequest.reason || "—",
                    isWide: true,
                  },
                ].map(({ label, value, isStatus, isDate, isWide }) => (
                  <div
                    key={label}
                    className={isWide ? "md:col-span-2" : undefined}
                  >
                    <dt className="mb-2 text-sm font-medium text-[#5f6360]">
                      {label}
                    </dt>
                    <dd
                      className={`flex min-h-[42px] items-center gap-2 rounded-lg bg-[#f3f4f6] px-3 py-2 text-sm font-semibold text-[#1f2420] ${
                        isWide ? "whitespace-pre-wrap break-words" : ""
                      }`}
                    >
                      {isDate && (
                        <Calendar size={15} className="text-[#8a9086]" />
                      )}
                      {isStatus ? (
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-bold capitalize ${
                            {
                              pending: "bg-[#fdf0cc] text-[#7a5600]",
                              approved: "bg-[#e3f0d5] text-[#2f5209]",
                              rejected: "bg-[#f8e1e1] text-[#8f2f2f]",
                            }[String(value).toLowerCase()] ??
                            "bg-[#e5e7eb] text-[#374151]"
                          }`}
                        >
                          {value}
                        </span>
                      ) : (
                        value
                      )}
                    </dd>
                  </div>
                ))}
              </dl>

              {viewingRequest.status.toLowerCase() === "pending" && (
                <div className="mt-4">
                  <label
                    htmlFor="reject-comment"
                    className="mb-2 block text-sm font-medium text-[#5f6360]"
                  >
                    Rejection Comment (required for reject)
                  </label>
                  <textarea
                    id="reject-comment"
                    value={rejectComment}
                    onChange={(event) => setRejectComment(event.target.value)}
                    placeholder="Add a comment if rejecting this request"
                    className="h-24 w-full rounded-lg bg-[#f3f4f6] px-3 py-3 text-sm text-[#1f2420] outline-none focus:ring-2 focus:ring-[#7fb24a]"
                  />
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 px-6 py-6">
              <button
                type="button"
                onClick={() => {
                  setViewingRequest(null);
                  setRejectComment("");
                }}
                className="mr-3 text-sm font-semibold text-[#5f6360] hover:text-[#1f2420]"
              >
                Close
              </button>

              {viewingRequest.status.toLowerCase() === "pending" && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleApproveRequest()}
                    disabled={actionLoading !== null}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#7fb24a] px-6 py-2.5 text-sm font-bold text-[#1e3310] shadow-md transition hover:bg-[#71a13f] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <Check size={16} />
                    {actionLoading === "approve" ? "Approving..." : "Approve"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRejectRequest()}
                    disabled={actionLoading !== null}
                    className="inline-flex items-center gap-2 rounded-lg border border-[#e3b4b4] bg-white px-6 py-2.5 text-sm font-bold text-[#a83e3e] transition hover:bg-[#fbeeee] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <Ban size={16} />
                    {actionLoading === "reject" ? "Rejecting..." : "Reject"}
                  </button>
                </>
              )}
            </div>
          </section>
        </div>
      )}
    </section>
  );
}

export default LeaveRequests;
