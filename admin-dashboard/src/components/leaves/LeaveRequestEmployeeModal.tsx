import { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { getStoredEmployee } from "../../auth/authStorage";
import {
  getEmployeesByStatus,
  getEmployeesBySupervisorID,
} from "../../services/employee.service";
import type { EmployeeRecord } from "../../types/employee";

export type LeaveRequestSelection =
  | {
      type: "employee";
      employeeId: number;
    }
  | {
      type: "all";
    };

type LeaveRequestEmployeeModalProps = {
  onClose: () => void;
};

function LeaveRequestEmployeeModal({
  onClose,
}: LeaveRequestEmployeeModalProps) {
  const navigate = useNavigate();
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [selection, setSelection] = useState<LeaveRequestSelection | null>(
    null,
  );
  //   const [search, setSearch] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const currentEmployee = useMemo(
    () => getStoredEmployee<Pick<EmployeeRecord, "emp_id" | "role_id">>(),
    [],
  );
  const isAdmin = currentEmployee?.role_id === 1;

  useEffect(() => {
    const loadEmployees = async () => {
      if (!currentEmployee || ![1, 2].includes(currentEmployee.role_id)) {
        setError("Unable to identify the logged-in employee.");
        setIsLoading(false);
        return;
      }

      try {
        let response;

        if (currentEmployee.role_id === 1) {
          response = await getEmployeesByStatus("Active");
        } else {
          response = await getEmployeesBySupervisorID(currentEmployee.emp_id);
        }

        setEmployees(response.data);
      } catch (loadError) {
        console.error(
          "Failed to load employees for leave requests:",
          loadError,
        );
        setError("Failed to load employees. Please try again.");
      } finally {
        setIsLoading(false);
      }
    };

    loadEmployees();
  }, [currentEmployee]);

  const handleContinue = () => {
    if (!selection) {
      return;
    }

    if (selection.type === "all") {
      navigate("/leaves/requests?scope=all");
    } else {
      navigate(`/leaves/requests?employeeId=${selection.employeeId}`);
    }

    onClose();
  };

  const handleCancel = () => {
    onClose();
    navigate("/dashboard");
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-[2px]">
      <button
        type="button"
        aria-label="Close Request Management"
        className="absolute inset-0 cursor-default"
        onClick={onClose}
      />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="leave-request-selector-title"
        className="relative flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[var(--border-muted)] bg-[var(--surface-primary)] shadow-xl"
      >
        <div className="flex items-center justify-between border-b border-[var(--border-muted)] px-6 py-5">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[1px] text-[var(--secondary-muted)]">
              Select Employee
            </p>
            <h1
              id="leave-request-selector-title"
              className="text-xl font-semibold text-[var(--text-primary-green)]"
            >
              Request Management
            </h1>
          </div>
          <button
            type="button"
            aria-label="Close Request Management"
            title="Close"
            onClick={onClose}
            className="rounded-lg p-2 text-[var(--text-primary-light)] transition hover:bg-[var(--secondary-soft)]"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-6">
          {isLoading ? (
            <p className="py-8 text-center text-sm text-[var(--text-primary-light)]">
              Loading employees...
            </p>
          ) : error ? (
            <p className="py-8 text-center text-sm text-red-600">{error}</p>
          ) : (
            <div>
              <label
                htmlFor="leave-request-employee"
                className="mb-2 block text-sm font-semibold text-[var(--text-primary-light)]"
              >
                Select Employee
              </label>

              <select
                id="leave-request-employee"
                value={
                  selection?.type === "all"
                    ? "all"
                    : selection?.type === "employee"
                      ? String(selection.employeeId)
                      : ""
                }
                onChange={(event) => {
                  const value = event.target.value;

                  if (value === "all") {
                    setSelection({ type: "all" });
                  } else if (value) {
                    setSelection({
                      type: "employee",
                      employeeId: Number(value),
                    });
                  } else {
                    setSelection(null);
                  }
                }}
                disabled={isLoading || !!error}
                className="h-11 w-full rounded-lg border border-[var(--border-muted)] bg-[var(--surface-input)] px-3 text-sm text-[var(--text-primary-dark)] outline-none focus:ring-2 focus:ring-[var(--secondary-focus)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <option value="" disabled>
                  Select an employee
                </option>

                {isAdmin && <option value="all">All Employees</option>}

                {employees.map((employee) => (
                  <option key={employee.emp_id} value={employee.emp_id}>
                    {employee.first_name} {employee.last_name} (
                    {employee.emp_code})
                  </option>
                ))}
              </select>

              {!employees.length && !isLoading && !error && (
                <p className="mt-2 text-sm text-[var(--text-primary-light)]">
                  No relevant employees found.
                </p>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-4 border-t border-[var(--border-muted)] px-6 py-4">
          <button
            type="button"
            onClick={handleCancel}
            className="text-sm font-semibold text-[var(--text-primary-light)]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!selection || isLoading}
            onClick={handleContinue}
            className="rounded-lg bg-[var(--secondary-action)] px-6 py-2.5 text-sm font-bold text-[var(--text-primary-green)] shadow-[0_10px_15px_-3px_var(--secondary-soft)] transition hover:bg-[var(--secondary-action-hover)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            Continue
          </button>
        </div>
      </section>
    </div>
  );
}

export default LeaveRequestEmployeeModal;
