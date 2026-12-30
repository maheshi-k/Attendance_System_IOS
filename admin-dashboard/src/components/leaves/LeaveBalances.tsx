"use client";

import { Fragment, useEffect, useState } from "react";
import { ChevronDown, ChevronRight, RefreshCw } from "lucide-react";

import {
  getAllEmployeesLeaveBalances,
  generateNextYearLeaveBalances,
} from "../../services/leave.service";

import type { AllEmployeeLeaveBalancesResponse } from "../../types/leaves";

function LeaveBalances() {
  const [balances, setBalances] =
    useState<AllEmployeeLeaveBalancesResponse | null>(null);

  const [searchTerm, setSearchTerm] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [yearFilter, setYearFilter] = useState<number>(
    new Date().getFullYear(),
  );

  const [expandedEmployees, setExpandedEmployees] = useState<number[]>([]);

  const [isGenerating, setIsGenerating] = useState(false);
  const [generationMessage, setGenerationMessage] = useState("");
  const [generationError, setGenerationError] = useState("");

  const [showGenerationConfirmation, setShowGenerationConfirmation] =
    useState(false);

  // Fetch actual employee leave balances for the selected year.
  const fetchBalances = async (year: number) => {
    try {
      setError("");

      const response = await getAllEmployeesLeaveBalances(year);
      setBalances(response);
    } catch (error) {
      console.error("Error fetching employee leave balances:", error);
      setError("Failed to load employee leave balances. Please try again.");
    }
  };

  // Load balances whenever the selected year changes.
  useEffect(() => {
    const loadBalances = async () => {
      setIsLoading(true);

      try {
        await fetchBalances(yearFilter);
      } finally {
        setIsLoading(false);
      }
    };

    void loadBalances();
  }, [yearFilter]);

  const handleRefresh = async () => {
    setIsRefreshing(true);

    try {
      await fetchBalances(yearFilter);
    } finally {
      setIsRefreshing(false);
    }
    window.location.reload();
  };

  const handleGenerateNextYear = async () => {
    setShowGenerationConfirmation(false);
    setIsGenerating(true);
    setGenerationMessage("");
    setGenerationError("");

    try {
      const result = await generateNextYearLeaveBalances();

      setGenerationMessage(
        `${result.message} Employees processed: ${result.employees_processed}. New balances created: ${result.inserted_count}. Existing balances preserved: ${result.existing_count}.`,
      );

      setYearFilter(result.target_year);

      // Refresh the actual balances after generation.
      await fetchBalances(result.target_year);
    } catch (error) {
      console.error("Error generating annual leave balances:", error);

      setGenerationError(
        "Failed to generate next year's leave balances. Please try again.",
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const toggleEmployee = (employeeId: number) => {
    setExpandedEmployees((previous) =>
      previous.includes(employeeId)
        ? previous.filter((id) => id !== employeeId)
        : [...previous, employeeId],
    );
  };

  // Search employees by name, employee code, or leave type.
  const filteredEmployees = balances
    ? balances.employees.filter((employee) => {
        const search = searchTerm.trim().toLowerCase();

        const employeeName =
          `${employee.first_name} ${employee.last_name}`.trim();

        return (
          employeeName.toLowerCase().includes(search) ||
          employee.emp_code.toLowerCase().includes(search) ||
          employee.balances.some((balance) =>
            balance.leave_type_name.toLowerCase().includes(search),
          )
        );
      })
    : [];

  const employeesWithBalances =
    balances?.employees.filter((employee) => employee.balances.length > 0)
      .length ?? 0;

  const totalBalanceRecords =
    balances?.employees.reduce(
      (total, employee) => total + employee.balances.length,
      0,
    ) ?? 0;

  const formatDays = (days: number) => {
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

  const currentYear = new Date().getFullYear();

  return (
    <section className="flex min-h-full flex-col gap-6 overflow-y-auto bg-[#f6f7f4] p-8">
      {/* Header */}
      <div className="flex flex-col gap-4 bg-[#f5f7f4] p-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[20px] font-semibold tracking-[-0.04em] text-[#1f241f]">
            Employee Leave Balances
          </h1>

          <p className="mt-1 text-sm text-[#586159]">
            View employee leave allocations, usage, pending requests, and
            available balances.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setShowGenerationConfirmation(true)}
            disabled={isGenerating || isLoading}
            className="rounded-lg bg-[#709c58] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#5e8749] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isGenerating ? "Generating..." : "Generate Next Year's Balances"}
          </button>

          <button
            type="button"
            onClick={handleRefresh}
            disabled={isRefreshing || isLoading || isGenerating}
            title="Refresh balances"
            aria-label="Refresh balances"
            className="rounded-lg border border-[var(--border-muted)] p-2.5 text-[var(--text-primary-light)] transition hover:bg-[var(--secondary-soft)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw
              size={17}
              className={isRefreshing ? "animate-spin" : ""}
            />
          </button>
        </div>
      </div>

      {/* Generation Confirmation Toast */}
      {showGenerationConfirmation && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="generation-confirmation-title"
          className="fixed right-6 top-6 z-50 w-[calc(100%-3rem)] max-w-md rounded-[16px] border border-[#dfe7db] bg-white p-5 shadow-xl"
        >
          <h3
            id="generation-confirmation-title"
            className="text-base font-semibold text-[#1f241f]"
          >
            Confirm Annual Leave Generation
          </h3>

          <p className="mt-2 text-sm leading-6 text-[#586159]">
            Are you sure you want to generate leave balances for{" "}
            <strong>
              {(() => {
                const yearStr = new Intl.DateTimeFormat("en", {
                  year: "numeric",
                  timeZone: "Asia/Colombo",
                }).format(new Date());
                const yearNum = parseInt(yearStr, 10);
                return yearNum + 1;
              })()}
            </strong>
            ?
            <br />
            Existing leave balances will be preserved. Only missing records will
            be created for eligible active employees.
          </p>

          <div className="mt-5 flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setShowGenerationConfirmation(false)}
              className="rounded-lg border border-[#dfe1dc] px-4 py-2 text-sm font-medium text-[#586159] transition hover:bg-[#f4f5f2]"
            >
              Cancel
            </button>

            <button
              type="button"
              onClick={handleGenerateNextYear}
              disabled={isGenerating}
              className="rounded-lg bg-[#709c58] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#5e8749] disabled:cursor-not-allowed disabled:opacity-50"
            >
              Confirm & Generate
            </button>
          </div>
        </div>
      )}
      {generationMessage && (
        <div
          role="status"
          className="rounded-[12px] border border-[#cfe2c8] bg-[#edf6e9] px-4 py-3 text-sm text-[#3f7135]"
        >
          {generationMessage}
        </div>
      )}

      {generationError && (
        <div
          role="alert"
          className="rounded-[12px] border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600"
        >
          {generationError}
        </div>
      )}

      {/* Loading */}
      {isLoading ? (
        <div className="flex items-center justify-center py-16">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#dfe7db] border-t-[#709c58]" />

          <span className="ml-3 text-sm text-[#586159]">
            Loading employee leave balances...
          </span>
        </div>
      ) : error ? (
        <div className="py-12 text-center text-sm text-red-500">{error}</div>
      ) : balances ? (
        <div className="flex flex-col gap-6">
          {/* Summary Cards */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {[
              {
                label: "Total Employees",
                value: balances.employees.length,
                note: `Active employees in ${yearFilter}`,
                icon: "👥",
                iconBg: "bg-[#edf4ea] text-[#6e9a56]",
                tone: "bg-[#f7f9f6]",
              },
              {
                label: "Employees With Balances",
                value: employeesWithBalances,
                note: "Employees with allocated leave records",
                icon: "✓",
                iconBg: "bg-[#dfeee0] text-[#3f7d3a]",
                tone: "bg-[#edf4ea]",
              },
              {
                label: "Leave Balance Records",
                value: totalBalanceRecords,
                note: "Annual, Casual, and Medical records",
                icon: "📋",
                iconBg: "bg-[#edf4ea] text-[#6e9a56]",
                tone: "bg-[#f7f9f6]",
              },
            ].map((card) => (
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
                  {card.value.toString().padStart(2, "0")}
                </div>

                <div className="mt-2 flex items-center gap-2 text-[12px] text-[#4d5f4b]">
                  <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#73b569]" />
                  <span>{card.note}</span>
                </div>
              </div>
            ))}
          </div>

          {/* Employee Balances */}
          <div className="rounded-[18px] border border-[#dfe7db] bg-[#f4f5f2] p-5 shadow-[0_0_0_1px_rgba(191,201,182,0.18)]">
            {/* Heading and Filters */}
            <div className="mb-4 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <h2 className="text-base font-semibold text-[#1f241f]">
                  Employee Leave Records
                </h2>

                <p className="mt-1 text-xs text-[#586159]">
                  Expand an employee to view their individual leave balances.
                </p>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row">
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search employee..."
                  className="h-11 w-full rounded-[12px] border border-[#dfe1dc] bg-[#f0f3ed] px-4 text-sm text-[#1f241f] outline-none placeholder:text-[#7a7f7a] sm:w-[260px]"
                />

                <select
                  value={yearFilter}
                  onChange={(e) => {
                    setYearFilter(Number(e.target.value));
                    setExpandedEmployees([]);
                    setGenerationMessage("");
                    setGenerationError("");
                  }}
                  className="h-11 rounded-[12px] border border-[#dfe1dc] bg-[#f3f4f1] px-4 text-sm text-[#3b433a] outline-none"
                >
                  {[currentYear, currentYear + 1].map((year) => (
                    <option key={year} value={year}>
                      {year}{" "}
                      {year === currentYear ? "(Current Year)" : "(Next Year)"}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <p className="mb-3 text-xs text-[#586159]">
              Showing {filteredEmployees.length} of {balances.employees.length}{" "}
              employees
            </p>

            {/* Employee Table */}
            <div className="overflow-x-auto rounded-[12px] border border-[#dfe7db] bg-[#f7f8f5]">
              <table className="min-w-[800px] w-full border-collapse text-left text-[12px]">
                <thead>
                  <tr className="bg-[#edf3eb] text-[11px] font-bold uppercase tracking-[0.12em] text-[#5d6858]">
                    <th className="w-12 px-4 py-3"></th>
                    <th className="px-4 py-3">Employee</th>
                    <th className="px-4 py-3">Joining Date</th>
                    <th className="px-4 py-3">Employment Status</th>
                    <th className="px-4 py-3">Employment Type</th>
                    <th className="px-4 py-3">Leave Records</th>
                  </tr>
                </thead>

                <tbody>
                  {filteredEmployees.length > 0 ? (
                    filteredEmployees.map((employee) => {
                      const isExpanded = expandedEmployees.includes(
                        employee.emp_id,
                      );

                      const employeeName =
                        `${employee.first_name} ${employee.last_name}`.trim();

                      return (
                        <Fragment key={employee.emp_id}>
                          {/* Employee Summary Row */}
                          <tr
                            onClick={() => toggleEmployee(employee.emp_id)}
                            className="cursor-pointer border-t border-[#e3e7e0] text-sm text-[#1d231d] transition hover:bg-[#edf3eb]"
                          >
                            <td className="px-4 py-4">
                              {isExpanded ? (
                                <ChevronDown
                                  size={17}
                                  className="text-[#71816d]"
                                />
                              ) : (
                                <ChevronRight
                                  size={17}
                                  className="text-[#71816d]"
                                />
                              )}
                            </td>

                            <td className="px-4 py-4">
                              <div className="font-semibold">
                                {employeeName || "—"}
                              </div>

                              <div className="mt-1 text-xs text-[#858b83]">
                                {employee.emp_code}
                              </div>
                            </td>

                            <td className="px-4 py-4 text-[#4f5850]">
                              {employee.joining_date
                                ? employee.joining_date.slice(0, 10)
                                : "—"}
                            </td>

                            <td className="px-4 py-4 text-[#4f5850]">
                              {employee.employment_status || "—"}
                            </td>

                            <td className="px-4 py-4 text-[#4f5850]">
                              {employee.employment_type || "—"}
                            </td>

                            <td className="px-4 py-4 text-[#4f5850]">
                              {employee.balances.length}
                            </td>
                          </tr>

                          {/* Expanded Leave Balances */}
                          {isExpanded && (
                            <tr>
                              <td colSpan={6} className="bg-[#f0f3ed] p-4">
                                {employee.balances.length > 0 ? (
                                  <div className="overflow-x-auto rounded-[10px] border border-[#dfe7db] bg-[#fafbf9]">
                                    <table className="w-full min-w-[750px] border-collapse text-left text-[12px]">
                                      <thead>
                                        <tr className="bg-[#edf3eb] text-[10px] font-bold uppercase tracking-[0.12em] text-[#5d6858]">
                                          <th className="px-4 py-3">
                                            Leave Type
                                          </th>
                                          <th className="px-4 py-3">
                                            Allocated
                                          </th>
                                          <th className="px-4 py-3">Used</th>
                                          <th className="px-4 py-3">Pending</th>
                                          <th className="px-4 py-3">
                                            Available
                                          </th>
                                        </tr>
                                      </thead>

                                      <tbody>
                                        {employee.balances.map((balance) => (
                                          <tr
                                            key={balance.leave_balance_id}
                                            className="border-t border-[#e3e7e0] text-[#4f5850]"
                                          >
                                            <td className="px-4 py-3 font-semibold text-[#1f241f]">
                                              {balance.leave_type_name}
                                            </td>

                                            <td className="px-4 py-3">
                                              {formatDays(
                                                balance.allocated_days,
                                              )}{" "}
                                              Days
                                            </td>

                                            <td className="px-4 py-3">
                                              {formatDays(balance.used_days)}{" "}
                                              Days
                                            </td>

                                            <td className="px-4 py-3">
                                              {formatDays(balance.pending_days)}{" "}
                                              Days
                                            </td>

                                            <td className="px-4 py-3 font-semibold text-[#4d7c3d]">
                                              {formatDays(
                                                Math.max(
                                                  0,
                                                  Number(
                                                    balance.available_days ?? 0,
                                                  ),
                                                ),
                                              )}{" "}
                                              Days
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                ) : (
                                  <p className="rounded-[10px] border border-[#dfe7db] bg-[#fafbf9] px-4 py-8 text-center text-sm text-[#858b83]">
                                    No leave balances are available for this
                                    employee in {yearFilter}.
                                  </p>
                                )}
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })
                  ) : (
                    <tr>
                      <td
                        colSpan={5}
                        className="px-4 py-12 text-center text-sm text-[#858b83]"
                      >
                        No matching employee records found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}

export default LeaveBalances;
