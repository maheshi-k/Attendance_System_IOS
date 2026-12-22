"use client";

import {
  CalendarCheck2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Search,
  Trash2,
  RefreshCw,
} from "lucide-react";
import { getLeaveTypes, deleteLeaveType } from "../../services/leave.service";
import { useState, useEffect } from "react";
import type { LeaveType } from "../../types/leaves";
import LeaveTypeForm from "./LeaveTypeForm";
import { toast } from "react-toastify";

const formatMaxDays = (days: number) =>
  `${Number(days)} ${Number(days) === 1 ? "Day" : "Days"}`;

const formatCarryForward = (
  carryForward: boolean,
  carryForwardDays: number | null,
) => {
  if (!carryForward) return "No";

  return carryForwardDays != null ? `Yes (Max ${carryForwardDays})` : "Yes";
};

function LeaveTypes() {
  const [leaveTypes, setLeaveTypes] = useState<LeaveType[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("active");
  const [paymentFilter, setPaymentFilter] = useState("all");
  const [isLeaveTypeFormOpen, setIsLeaveTypeFormOpen] = useState(false);
  const [selectedLeaveType, setSelectedLeaveType] = useState<LeaveType | null>(
    null,
  );

  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 5;

  useEffect(() => {
    let isMounted = true;

    const fetchLeaveTypes = async () => {
      try {
        setIsLoading(true);
        setError("");

        const response = await getLeaveTypes();

        if (isMounted) {
          setLeaveTypes(response);
        }
      } catch (error) {
        console.error("Error fetching leave types:", error);

        if (isMounted) {
          setError("Failed to load leave types. Please try again.");
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    };

    fetchLeaveTypes();

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, statusFilter, paymentFilter]);

  const refreshLeaveTypes = async () => {
    try {
      const response = await getLeaveTypes();
      setLeaveTypes(response);
    } catch (error) {
      console.error("Failed to refresh leave types:", error);
      toast.error("Failed to refresh leave types.");
    }
  };

  const handleRefresh = async () => {
    setIsRefreshing(true);
    setStatusFilter("active");
    setPaymentFilter("all");
    try {
      await refreshLeaveTypes();
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleEditLeaveType = (leaveType: LeaveType) => {
    setSelectedLeaveType(leaveType);
    setIsLeaveTypeFormOpen(true);
  };

  const performDeleteLeaveType = async (leaveType: LeaveType) => {
    setDeletingId(leaveType.leave_type_id);

    try {
      await deleteLeaveType(leaveType.leave_type_id);

      toast.success(`"${leaveType.leave_type_name}" marked as inactive.`);

      await refreshLeaveTypes();
    } catch (error) {
      console.error("Failed to deactivate leave type:", error);
      toast.error("Failed to deactivate leave type.");
    } finally {
      setDeletingId(null);
    }
  };

  const handleDeleteLeaveType = (leaveType: LeaveType) => {
    if (!leaveType.is_active) return;

    toast(
      ({ closeToast }) => (
        <div className="space-y-3">
          <p className="text-sm font-semibold text-gray-800">
            Deactivate "{leaveType.leave_type_name}"?
          </p>

          <p className="text-xs text-gray-600">
            This leave type will remain in the system with Inactive status.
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
                void performDeleteLeaveType(leaveType);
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

  const filteredLeaveTypes = leaveTypes.filter((leaveType) => {
    const matchesSearchTerm =
      leaveType.leave_type_name
        .toLowerCase()
        .includes(searchTerm.toLowerCase()) ||
      (leaveType.leave_type_code ?? "")
        .toLowerCase()
        .includes(searchTerm.toLowerCase());

    const matchesStatusFilter =
      statusFilter === "all" ||
      (statusFilter === "active" && leaveType.is_active) ||
      (statusFilter === "inactive" && !leaveType.is_active);

    const matchesPaymentTypeFilter =
      paymentFilter === "all" ||
      (paymentFilter === "paid" && leaveType.is_paid) ||
      (paymentFilter === "unpaid" && !leaveType.is_paid);

    return matchesSearchTerm && matchesStatusFilter && matchesPaymentTypeFilter;
  });

  const totalLeaveTypes = leaveTypes.length;
  const paidLeaveTypes = leaveTypes.filter((leave) => leave.is_paid).length;
  const unpaidLeaveTypes = leaveTypes.filter((leave) => !leave.is_paid).length;
  const activeLeaveTypes = leaveTypes.filter((leave) => leave.is_active).length;

  const totalItems = filteredLeaveTypes.length;
  const totalPages = Math.ceil(totalItems / itemsPerPage);

  const startIndex = (currentPage - 1) * itemsPerPage;
  const endIndex = Math.min(startIndex + itemsPerPage, totalItems);

  const paginatedLeaveTypes = filteredLeaveTypes.slice(startIndex, endIndex);

  useEffect(() => {
    if (currentPage > Math.max(totalPages, 1)) {
      setCurrentPage(Math.max(totalPages, 1));
    }
  }, [currentPage, totalPages]);

  const summaryCards = [
    {
      label: "Active Leave Types",
      value: activeLeaveTypes.toString().padStart(2, "0"),
      note: "Currently available",
      tone: "bg-[#edf4ea]",
      icon: "✓",
      iconBg: "bg-[#dfeee0] text-[#3f7d3a]",
    },
    {
      label: "Total Leave Types",
      value: totalLeaveTypes.toString().padStart(2, "0"),
      note: "Configured",
      tone: "bg-[#f7f9f6]",
      icon: "✓",
      iconBg: "bg-[#edf4ea] text-[#6e9a56]",
    },
    {
      label: "Paid Leave Types",
      value: paidLeaveTypes.toString().padStart(2, "0"),
      note: "Full salary",
      tone: "bg-[#f7f9f6]",
      icon: "◌",
      iconBg: "bg-[#edf4ea] text-[#6e9a56]",
    },
    {
      label: "Unpaid Leave Types",
      value: unpaidLeaveTypes.toString().padStart(2, "0"),
      note: "No salary",
      tone: "bg-[#f7f9f6]",
      icon: "◍",
      iconBg: "bg-[#f9f0f0] text-[#b65d5d]",
    },
  ];

  return (
    <section className="flex min-h-full flex-col gap-6 overflow-y-auto bg-[#f6f7f4] p-8">
      <div className="flex items-center justify-between gap-4 bg-[#f5f7f4] p-3">
        <div className="flex items-center gap-3">
          <h1 className="text-[20px] font-semibold tracking-[-0.04em] text-[#1f241f]">
            Leave Types
          </h1>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {summaryCards.map((card) => (
          <div
            key={card.label}
            className={`rounded-[14px] border border-[#dfe7db] p-4 ${card.tone}`}
          >
            <div className="flex items-center justify-between gap-3">
              <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#5f6857]">
                {card.label}
              </span>
              <span
                className={`flex h-8 w-8 items-center justify-center rounded-full ${card.iconBg}`}
              >
                {card.icon}
              </span>
            </div>
            <div className="mt-5 text-[28px] font-semibold tracking-[-0.06em] text-[#1f241f]">
              {card.value}
            </div>
            <div className="mt-2 flex items-center gap-2 text-[12px] text-[#4d5f4b]">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#73b569]" />
              <span>{card.note}</span>
            </div>
          </div>
        ))}
      </div>

      <div className="rounded-[18px] border border-[#dfe7db] bg-[#f4f5f2] p-5 shadow-[0_0_0_1px_rgba(191,201,182,0.18)]">
        <div className="mb-4 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full max-w-[420px]">
            <Search
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[#666d66]"
              size={16}
              strokeWidth={2}
            />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search by name or code..."
              className="h-11 w-full rounded-[12px] border border-[#dfe1dc] bg-[#f0f3ed] pl-10 pr-10 text-sm text-[#1f241f] outline-none placeholder:text-[#7a7f7a]"
            />

            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#858b83] hover:text-[#1f241f]"
                aria-label="Clear search"
              >
                ×
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <button
                type="button"
                onClick={handleRefresh}
                disabled={isRefreshing || isLoading}
                title="Refresh leave types"
                aria-label="Refresh leave types"
                className="rounded-lg border border-[var(--border-muted)] p-2.5 text-[var(--text-primary-light)] transition hover:bg-[var(--secondary-soft)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RefreshCw
                  size={17}
                  className={isRefreshing ? "animate-spin" : ""}
                />
              </button>
            </div>
            <div className="relative">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-11 appearance-none rounded-[12px] border border-[#dfe1dc] bg-[#f3f4f1] py-2 pl-9 pr-9 text-sm text-[#3b433a] outline-none cursor-pointer"
              >
                <option value="all">All Status</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>

              <Circle
                size={14}
                strokeWidth={2}
                className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none text-[#666d66]"
              />

              <ChevronRight
                size={14}
                className="absolute right-3 top-1/2 -translate-y-1/2 rotate-90 pointer-events-none text-[#666d66]"
              />
            </div>
            <div className="relative">
              <select
                value={paymentFilter}
                onChange={(e) => setPaymentFilter(e.target.value)}
                className="h-11 appearance-none rounded-[12px] border border-[#dfe1dc] bg-[#f3f4f1] py-2 pl-9 pr-9 text-sm text-[#3b433a] outline-none cursor-pointer"
              >
                <option value="all">All Payment Types</option>
                <option value="paid">Paid</option>
                <option value="unpaid">Unpaid</option>
              </select>

              <CalendarCheck2
                size={14}
                strokeWidth={2}
                className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none text-[#666d66]"
              />

              <ChevronRight
                size={14}
                className="absolute right-3 top-1/2 -translate-y-1/2 rotate-90 pointer-events-none text-[#666d66]"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedLeaveType(null);
                setIsLeaveTypeFormOpen(true);
              }}
              className="flex items-center gap-2 rounded-[12px] bg-[var(--button-soft)] px-4 py-2.5 text-sm font-semibold text-white shadow-[0_8px_16px_rgba(96,150,70,0.24)] transition hover:bg-[#5f8e4d]"
            >
              <span className="text-lg leading-none">+</span>
              Add Leave Type
            </button>
          </div>
        </div>

        <div className="overflow-hidden rounded-[12px] border border-[#dfe7db] bg-[#f7f8f5]">
          {isLoading ? (
            <div className="flex items-center justify-center py-16">
              <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#dfe7db] border-t-[#709c58]" />
              <span className="ml-3 text-sm text-[#586159]">
                Loading leave types...
              </span>
            </div>
          ) : error ? (
            <div className="py-12 text-center text-sm text-red-500">
              {error}
            </div>
          ) : (
            <table className="min-w-full border-collapse text-left text-[12px]">
              <thead>
                <tr className="bg-[#edf3eb] text-[11px] font-bold uppercase tracking-[0.12em] text-[#5d6858]">
                  <th className="px-4 py-3">Leave Type</th>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Maximum Days</th>
                  <th className="px-4 py-3">Paid / Unpaid</th>
                  <th className="px-4 py-3">Carry Forward</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredLeaveTypes.length > 0 ? (
                  paginatedLeaveTypes.map((leaveType) => (
                    <tr
                      key={leaveType.leave_type_id}
                      className="border-t border-[#e3e7e0] text-sm text-[#1d231d]"
                    >
                      <td className="px-4 py-4">
                        <div className="flex items-center gap-3">
                          <span
                            className={`flex h-8 w-8 items-center justify-center rounded-full ${
                              leaveType.is_paid
                                ? "bg-[#eef7ef] text-[#6f9b5d]"
                                : "bg-[#f9ebeb] text-[#b65d5d]"
                            }`}
                          >
                            {leaveType.is_paid ? "✓" : "○"}
                          </span>
                          <span className="font-semibold">
                            {leaveType.leave_type_name}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-4 font-medium text-[#4f5850]">
                        {leaveType.leave_type_code ?? "—"}
                      </td>
                      <td className="px-4 py-4 font-medium text-[#4f5850]">
                        {formatMaxDays(leaveType.max_days)}
                      </td>
                      <td className="px-4 py-4">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${
                            leaveType.is_paid
                              ? "bg-[#e7f3e4] text-[#3d7f4a]"
                              : "bg-[#f9ebeb] text-[#b04f4f]"
                          }`}
                        >
                          {leaveType.is_paid ? "PAID" : "UNPAID"}
                        </span>
                      </td>
                      <td className="px-4 py-4 font-medium text-[#4f5850]">
                        {formatCarryForward(
                          leaveType.carry_forward,
                          leaveType.carry_forward_days,
                        )}
                      </td>
                      <td className="px-4 py-4">
                        <span
                          className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ${
                            leaveType.is_active
                              ? "bg-green-50 text-green-700"
                              : "bg-gray-100 text-gray-500"
                          }`}
                        >
                          {leaveType.is_active ? "Active" : "Inactive"}
                        </span>
                      </td>
                      <td className="px-4 py-4">
                        <div className="flex items-center gap-2 text-[#4f5850]">
                          {/* Edit */}
                          <button
                            type="button"
                            onClick={() => handleEditLeaveType(leaveType)}
                            className="rounded-full p-1.5 hover:bg-[#eef1ed]"
                            aria-label={`Edit ${leaveType.leave_type_name}`}
                            title="Edit"
                          >
                            <CalendarCheck2 size={14} strokeWidth={2} />
                          </button>

                          {/* Delete */}
                          <button
                            type="button"
                            onClick={() => handleDeleteLeaveType(leaveType)}
                            disabled={
                              !leaveType.is_active ||
                              deletingId === leaveType.leave_type_id
                            }
                            className="rounded-full p-1.5 text-red-500 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                            aria-label={`Delete ${leaveType.leave_type_name}`}
                            title={
                              leaveType.is_active
                                ? "Deactivate"
                                : "Already inactive"
                            }
                          >
                            <Trash2 size={14} strokeWidth={2} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-4 py-12 text-center text-sm text-[#858b83]"
                    >
                      {leaveTypes.length === 0
                        ? "No leave types available."
                        : "No matching leave types found."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>

        <div className="mt-5 flex flex-col gap-3 border-t border-[#dfe7db] pt-4 text-sm text-[#586159] md:flex-row md:items-center md:justify-between">
          <span>
            Showing {totalItems > 0 ? startIndex + 1 : 0}-{endIndex} of{" "}
            {totalItems} types
          </span>

          <div className="flex items-center gap-2">
            {/* Previous */}
            <button
              type="button"
              onClick={() => setCurrentPage((prev) => Math.max(prev - 1, 1))}
              disabled={currentPage === 1}
              aria-label="Previous page"
              className="flex h-8 w-8 items-center justify-center rounded-[10px] border border-[#dfe1dc] bg-white text-[#495a44] transition hover:bg-[#eef1ed] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronLeft size={15} strokeWidth={2} />
            </button>

            {/* Page numbers */}
            {Array.from({ length: totalPages }, (_, index) => index + 1).map(
              (page) => (
                <button
                  key={page}
                  type="button"
                  onClick={() => setCurrentPage(page)}
                  aria-label={`Page ${page}`}
                  aria-current={currentPage === page ? "page" : undefined}
                  className={`flex h-8 w-8 items-center justify-center rounded-[10px] transition ${
                    currentPage === page
                      ? "bg-[#709c58] text-white"
                      : "border border-[#dfe1dc] bg-white text-[#495a44] hover:bg-[#eef1ed]"
                  }`}
                >
                  {page}
                </button>
              ),
            )}

            {/* Next */}
            <button
              type="button"
              onClick={() =>
                setCurrentPage((prev) => Math.min(prev + 1, totalPages))
              }
              disabled={currentPage >= totalPages || totalPages === 0}
              aria-label="Next page"
              className="flex h-8 w-8 items-center justify-center rounded-[10px] border border-[#dfe1dc] bg-white text-[#495a44] transition hover:bg-[#eef1ed] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronRight size={15} strokeWidth={2} />
            </button>
          </div>
        </div>
      </div>

      {isLeaveTypeFormOpen && (
        <LeaveTypeForm
          leaveType={selectedLeaveType}
          onClose={() => {
            setIsLeaveTypeFormOpen(false);
            setSelectedLeaveType(null);
          }}
          onSaved={refreshLeaveTypes}
        />
      )}
    </section>
  );
}

export default LeaveTypes;
