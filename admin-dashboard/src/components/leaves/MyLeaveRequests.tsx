import { CalendarCheck2, ClipboardList, Clock3, FilePlus2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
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

function MyLeaveRequests() {
  const [leaveHistory, setLeaveHistory] = useState<LeaveRequest[]>([]);
  const [isLeaveFormOpen, setIsLeaveFormOpen] = useState(false);
  const [summary, setSummary] = useState<MyLeaveSummary | null>(null);

  const loadLeaveData = useCallback(async () => {
    try {
      const [requests, summaryData] = await Promise.all([
        getMyLeaveHistory(),
        getMyLeaveSummary(),
      ]);

      console.log("MY LEAVE SUMMARY API:", summaryData);
      console.log("MY EMPLOYEE ID:", requests[0]?.emp_id);

      setLeaveHistory(requests);
      setSummary(summaryData);
    } catch (error) {
      console.error("Failed to load leave data:", error);
    }
  }, []);

  useEffect(() => {
    void loadLeaveData();
  }, [loadLeaveData]);

  // Dynamically generate a card for each leave type
  const balanceCards = (summary?.balances ?? []).map((balance) => ({
    key: `leave-${balance.leave_type_id}`,
    label: balance.leave_type_name,
    value: balance.available_days,
    unit: "Days Left",
    detail: `${balance.allocated_days + balance.carried_forward_days} allocated · ${balance.used_days} used · ${balance.pending_days} pending`,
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
          onClose={() => setIsLeaveFormOpen(false)}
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
          {/* Recent Leave History */}
          <div className="rounded-[18px] border border-[#dfe7db] bg-[#f4f5f2] p-5 shadow-[0_0_0_1px_rgba(191,201,182,0.18)]">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h3 className="text-[22px] font-semibold tracking-[-0.04em] text-[#1a1d1a]">
                Recent Leave History
              </h3>

              <button
                type="button"
                className="text-[15px] font-semibold text-[#4d7a39]"
              >
                View All →
              </button>
            </div>

            <div className="overflow-hidden rounded-[12px] border border-[#dfe7db]">
              <table className="min-w-full border-collapse bg-[#f9faf7] text-left text-[12px]">
                <thead>
                  <tr className="bg-[#eef4ea] text-[11px] font-bold uppercase tracking-[0.12em] text-[#5d6858]">
                    <th className="px-4 py-3">Leave Type</th>
                    <th className="px-4 py-3">Start Date</th>
                    <th className="px-4 py-3">End Date</th>
                    <th className="px-4 py-3">Total Days</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Action</th>
                  </tr>
                </thead>

                <tbody>
                  {leaveHistory.map((row) => (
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
                        {formatDate(row.end_date)}
                      </td>

                      <td className="px-4 py-4 text-[#4d5852]">
                        {row.total_days}
                      </td>

                      <td className="px-4 py-4">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${statusClass(row.status)}`}
                        >
                          {row.status}
                        </span>
                      </td>

                      <td className="px-4 py-4">
                        <button
                          type="button"
                          aria-label={`View ${row.leave_type_name} leave request details`}
                          className="text-base text-[#5a6756]"
                        >
                          •
                        </button>
                      </td>
                    </tr>
                  ))}

                  {leaveHistory.length === 0 && (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-4 py-8 text-center text-sm text-[#718078]"
                      >
                        No leave requests found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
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
