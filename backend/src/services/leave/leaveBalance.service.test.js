import assert from "node:assert/strict";
import test from "node:test";
import sql from "mssql";

import {
  getAllEmployeesLeaveBalances,
} from "./leaveBalance.service.js";

const withMockedSql = async (state, callback) => {
  const originalRequest = sql.Request;

  class MockRequest {
    constructor() {
      this.inputs = {};
    }

    input(name, _type, value) {
      this.inputs[name] = value;
      return this;
    }

    async query(query) {
      if (query.includes("FROM EMP_Emp e")) {
        return { recordset: state.employees };
      }

      if (query.includes("FROM LEAVE_LeaveType")) {
        return { recordset: state.leaveTypes };
      }

      if (
        query.includes("FROM LEAVE_EmployeeBalance") &&
        !query.includes("JOIN")
      ) {
        return { recordset: state.balances };
      }

      if (query.includes("FROM LEAVE_Request") && query.includes("Pending")) {
        return { recordset: state.pendingRequests };
      }

      if (query.includes("FROM LEAVE_Request") && query.includes("Approved")) {
        return { recordset: state.approvedRequests };
      }

      if (query.includes("FROM EMP_DesignationHistory")) {
        return { recordset: state.histories };
      }

      if (query.includes("FROM LEAVE_HolidayCalendar")) {
        return { recordset: [] };
      }

      throw new Error(`Unexpected SQL in leave balance test: ${query}`);
    }
  }

  sql.Request = MockRequest;
  try {
    await callback();
  } finally {
    sql.Request = originalRequest;
  }
};

test("returns policy-correct allocations and approved usage for probation employees", async () => {
  const state = {
    employees: [
      {
        emp_id: 17,
        emp_code: "EMP020",
        first_name: "Kanishka",
        last_name: "Sandaruwan",
        joining_date: "2026-01-15T00:00:00.000Z",
        employment_status: "Probation",
      },
    ],
    leaveTypes: [
      {
        leave_type_id: 1,
        leave_type_name: "Annual Leave",
        leave_type_code: "ANNUAL",
        is_paid: true,
        max_days: 14,
        carry_forward: false,
        max_carry_forward_days: null,
      },
      {
        leave_type_id: 2,
        leave_type_name: "Casual Leave",
        leave_type_code: "CASUAL",
        is_paid: true,
        max_days: 7,
        carry_forward: false,
        max_carry_forward_days: null,
      },
      {
        leave_type_id: 3,
        leave_type_name: "Medical Leave",
        leave_type_code: "MEDICAL",
        is_paid: true,
        max_days: 14,
        carry_forward: false,
        max_carry_forward_days: null,
      },
      {
        leave_type_id: 4,
        leave_type_name: "No Pay Leave",
        leave_type_code: "NO_PAY",
        is_paid: false,
        max_days: 30,
        carry_forward: false,
        max_carry_forward_days: null,
      },
    ],
    balances: [
      {
        leave_balance_id: 1,
        emp_id: 17,
        leave_type_id: 1,
        leave_year: 2026,
        allocated_days: 14,
        carried_forward_days: 0,
        used_days: 0,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:00:00.000Z",
      },
      {
        leave_balance_id: 2,
        emp_id: 17,
        leave_type_id: 2,
        leave_year: 2026,
        allocated_days: 7,
        carried_forward_days: 0,
        used_days: 0,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:00:00.000Z",
      },
      {
        leave_balance_id: 3,
        emp_id: 17,
        leave_type_id: 3,
        leave_year: 2026,
        allocated_days: 14,
        carried_forward_days: 0,
        used_days: 0,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:00:00.000Z",
      },
    ],
    approvedRequests: [
      {
        emp_id: 17,
        leave_type_id: 2,
        start_date: "2026-03-02",
        end_date: "2026-03-03",
        status: "Approved",
      },
    ],
    pendingRequests: [
      {
        emp_id: 17,
        leave_type_id: 2,
        start_date: "2026-03-04",
        end_date: "2026-03-04",
        status: "Pending",
      },
    ],
    histories: [
      {
        emp_id: 17,
        employment_type: "Probation",
        effective_from: "2026-01-15",
        effective_to: null,
      },
    ],
  };

  await withMockedSql(state, async () => {
    const result = await getAllEmployeesLeaveBalances(2026);
    const employee = result.employees[0];
    const balances = employee.balances;

    const annual = balances.find((balance) => balance.leave_type_id === 1);
    const casual = balances.find((balance) => balance.leave_type_id === 2);
    const medical = balances.find((balance) => balance.leave_type_id === 3);

    assert.equal(employee.employment_type, "Probation");
    assert.equal(Number(annual.allocated_days), 0);
    assert.equal(Number(casual.allocated_days), 5.5);
    assert.equal(Number(casual.used_days), 2);
    assert.equal(Number(casual.pending_days), 1);
    assert.equal(Number(casual.remaining_balance), 3.5);
    assert.equal(Number(casual.available_days), 2.5);
    assert.equal(Number(medical.allocated_days), 0);
    assert.equal(
      balances.some((balance) => balance.leave_type_id === 4),
      false
    );
  });
});

test("infers current probation status when employment history is closed", async () => {
  const state = {
    employees: [
      {
        emp_id: 99,
        emp_code: "EMP099",
        first_name: "Probation",
        last_name: "Employee",
        joining_date: "2026-01-15T00:00:00.000Z",
        employment_status: "Probation",
      },
    ],
    leaveTypes: [
      {
        leave_type_id: 1,
        leave_type_name: "Annual Leave",
        leave_type_code: "ANNUAL",
        is_paid: true,
        max_days: 14,
        carry_forward: false,
        max_carry_forward_days: null,
      },
      {
        leave_type_id: 2,
        leave_type_name: "Casual Leave",
        leave_type_code: "CASUAL",
        is_paid: true,
        max_days: 7,
        carry_forward: false,
        max_carry_forward_days: null,
      },
      {
        leave_type_id: 3,
        leave_type_name: "Medical Leave",
        leave_type_code: "MEDICAL",
        is_paid: true,
        max_days: 14,
        carry_forward: false,
        max_carry_forward_days: null,
      },
    ],
    balances: [],
    approvedRequests: [],
    pendingRequests: [],
    histories: [
      {
        emp_id: 99,
        employment_type: "Probation",
        effective_from: "2026-01-15",
        effective_to: "2026-06-15",
      },
    ],
  };

  await withMockedSql(state, async () => {
    const result = await getAllEmployeesLeaveBalances(2026);
    const employee = result.employees[0];
    const balances = employee.balances;

    const annual = balances.find((balance) => balance.leave_type_id === 1);
    const casual = balances.find((balance) => balance.leave_type_id === 2);
    const medical = balances.find((balance) => balance.leave_type_id === 3);

    assert.equal(employee.employment_type, "Probation");
    assert.equal(Number(annual.allocated_days), 0);
    assert.equal(Number(casual.allocated_days), 5.5);
    assert.equal(Number(medical.allocated_days), 0);
  });
});

test("does not extend closed probation when status is Active", async () => {
  const state = {
    employees: [
      {
        emp_id: 17,
        emp_code: "EMP020",
        first_name: "Kanishka",
        last_name: "Sandaruwan",
        joining_date: "2024-07-01T00:00:00.000Z",
        employment_status: "Active",
      },
    ],
    leaveTypes: [
      {
        leave_type_id: 1,
        leave_type_name: "Annual Leave",
        leave_type_code: "ANNUAL",
        is_paid: true,
        max_days: 14,
        carry_forward: false,
        max_carry_forward_days: null,
      },
      {
        leave_type_id: 2,
        leave_type_name: "Casual Leave",
        leave_type_code: "CASUAL",
        is_paid: true,
        max_days: 7,
        carry_forward: false,
        max_carry_forward_days: null,
      },
      {
        leave_type_id: 3,
        leave_type_name: "Medical Leave",
        leave_type_code: "MEDICAL",
        is_paid: true,
        max_days: 14,
        carry_forward: false,
        max_carry_forward_days: null,
      },
    ],
    balances: [],
    approvedRequests: [],
    pendingRequests: [],
    histories: [
      {
        emp_id: 17,
        employment_type: "Probation",
        effective_from: "2024-07-01",
        effective_to: "2025-03-31",
      },
    ],
  };

  await withMockedSql(state, async () => {
    const result = await getAllEmployeesLeaveBalances(2026);
    const employee = result.employees[0];
    const balances = employee.balances;

    const annual = balances.find((balance) => balance.leave_type_id === 1);
    const casual = balances.find((balance) => balance.leave_type_id === 2);
    const medical = balances.find((balance) => balance.leave_type_id === 3);

    assert.equal(employee.employment_type, "Probation");
    assert.equal(Number(annual.allocated_days), 0);
    assert.equal(Number(casual.allocated_days), 0);
    assert.equal(Number(medical.allocated_days), 0);
  });
});

test("ignores probation-period usage after same-year permanent transition", async () => {
  const state = {
    employees: [
      {
        emp_id: 50,
        emp_code: "EMP050",
        first_name: "Employee",
        last_name: "One",
        joining_date: "2025-03-01T00:00:00.000Z",
        employment_status: "Permanent",
      },
    ],
    leaveTypes: [
      {
        leave_type_id: 1,
        leave_type_name: "Annual Leave",
        leave_type_code: "ANNUAL",
        is_paid: true,
        max_days: 14,
        carry_forward: false,
        max_carry_forward_days: null,
      },
      {
        leave_type_id: 2,
        leave_type_name: "Casual Leave",
        leave_type_code: "CASUAL",
        is_paid: true,
        max_days: 7,
        carry_forward: false,
        max_carry_forward_days: null,
      },
      {
        leave_type_id: 3,
        leave_type_name: "Medical Leave",
        leave_type_code: "MEDICAL",
        is_paid: true,
        max_days: 14,
        carry_forward: false,
        max_carry_forward_days: null,
      },
    ],
    balances: [],
    approvedRequests: [
      {
        emp_id: 50,
        leave_type_id: 2,
        start_date: "2026-02-10",
        end_date: "2026-02-12",
        status: "Approved",
      },
      {
        emp_id: 50,
        leave_type_id: 2,
        start_date: "2026-03-10",
        end_date: "2026-03-11",
        status: "Approved",
      },
    ],
    pendingRequests: [
      {
        emp_id: 50,
        leave_type_id: 2,
        start_date: "2026-02-16",
        end_date: "2026-02-16",
        status: "Pending",
      },
      {
        emp_id: 50,
        leave_type_id: 2,
        start_date: "2026-03-16",
        end_date: "2026-03-16",
        status: "Pending",
      },
    ],
    histories: [
      {
        emp_id: 50,
        employment_type: "Probation",
        effective_from: "2025-03-01",
        effective_to: "2026-03-01",
      },
      {
        emp_id: 50,
        employment_type: "Permanent",
        effective_from: "2026-03-02",
        effective_to: null,
      },
    ],
  };

  await withMockedSql(state, async () => {
    const result = await getAllEmployeesLeaveBalances(2026);
    const balances = result.employees[0].balances;
    const casual = balances.find((balance) => balance.leave_type_id === 2);

    assert.equal(Number(casual.allocated_days), 5.25);
    assert.equal(Number(casual.used_days), 2);
    assert.equal(Number(casual.pending_days), 1);
    assert.equal(Number(casual.available_days), 2.25);
  });
});
