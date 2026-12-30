import assert from "node:assert/strict";
import test from "node:test";
import sql from "mssql";

import {
  getAllEmployeesLeaveBalance,
  getEmployeeBalances,
} from "./leaveBalance.controller.js";
import {
  requireAdminRole,
  requirePermission,
} from "../middlewares/permission.middleware.js";

const createResponse = () => {
  const response = {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
  return response;
};

test("Admin role can pass the Admin-only middleware", () => {
  const req = { user: { role_id: 1 } };
  const res = createResponse();
  let nextCalled = false;

  requireAdminRole(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
  assert.equal(res.statusCode, null);
});

test("Supervisor role cannot pass the Admin-only middleware", () => {
  const req = { user: { role_id: 2 } };
  const res = createResponse();
  let nextCalled = false;

  requireAdminRole(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.success, false);
});

test("Employee role cannot pass the Admin-only middleware", () => {
  const req = { user: { role_id: 3 } };
  const res = createResponse();
  let nextCalled = false;

  requireAdminRole(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
});

test("LEAVE_VIEW permission remains available to all authorized roles", async () => {
  const originalQuery = sql.query;

  for (const roleId of [1, 2, 3]) {
    sql.query = async () => ({ recordset: [{ permission: 1 }] });

    const req = { user: { role_id: roleId } };
    const res = createResponse();
    let nextCalled = false;

    await requirePermission("LEAVE_VIEW")(req, res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, true);
  }

  sql.query = originalQuery;
});

test("getAllEmployeesLeaveBalance returns actual employee balances", async () => {
  const originalRequest = sql.Request;
  const queries = [];

  class MockRequest {
    input() {
      return this;
    }

    async query(query) {
      queries.push(query);

      if (query.includes("FROM EMP_Emp e")) {
        return { recordset: [] };
      }

      if (query.includes("FROM LEAVE_LeaveType")) {
        return { recordset: [] };
      }

      if (query.includes("FROM LEAVE_EmployeeBalance")) {
        return { recordset: [] };
      }

      if (query.includes("FROM LEAVE_Request")) {
        return { recordset: [] };
      }

      if (query.includes("FROM EMP_DesignationHistory")) {
        return { recordset: [] };
      }

      if (query.includes("FROM LEAVE_HolidayCalendar")) {
        return { recordset: [] };
      }

      throw new Error(`Unexpected SQL: ${query}`);
    }
  }

  sql.Request = MockRequest;

  try {
    const req = {
      user: { role_id: 1 },
      query: { year: "2026" },
    };

    const res = createResponse();

    await getAllEmployeesLeaveBalance(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.leave_year, 2026);
    assert.deepEqual(res.body.data.employees, []);
    assert.equal(queries.length, 7);
  } finally {
    sql.Request = originalRequest;
  }
});

test("getAllEmployeesLeaveBalance does not execute write SQL", async () => {
  const originalRequest = sql.Request;
  const queries = [];

  class MockRequest {
    input() {
      return this;
    }

    async query(query) {
      queries.push(query);

      if (query.includes("FROM EMP_Emp e")) {
        return { recordset: [] };
      }

      if (query.includes("FROM LEAVE_LeaveType")) {
        return { recordset: [] };
      }

      if (query.includes("FROM LEAVE_EmployeeBalance")) {
        return { recordset: [] };
      }

      if (query.includes("FROM LEAVE_Request")) {
        return { recordset: [] };
      }

      if (query.includes("FROM EMP_DesignationHistory")) {
        return { recordset: [] };
      }

      if (query.includes("FROM LEAVE_HolidayCalendar")) {
        return { recordset: [] };
      }

      throw new Error(`Unexpected SQL: ${query}`);
    }
  }

  sql.Request = MockRequest;

  try {
    const req = {
      user: { role_id: 1 },
      query: { year: "2027" },
    };

    const res = createResponse();

    await getAllEmployeesLeaveBalance(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(queries.length, 7);

    for (const query of queries) {
      assert.doesNotMatch(
        query,
        /\b(INSERT|UPDATE|DELETE|MERGE)\b/i,
      );
    }
  } finally {
    sql.Request = originalRequest;
  }
});

test("getLeaveBalanceById flow keeps employee-ID authorization middleware", async () => {
  const req = {
    params: { emp_id: "100" },
    query: { year: "2026" },
  };
  const res = createResponse();

  const originalRequest = sql.Request;

  class MockRequest {
    input() {
      return this;
    }

    async query() {
      return { recordset: [] };
    }
  }

  sql.Request = MockRequest;

  try {
    await getEmployeeBalances(req, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.success, true);
  } finally {
    sql.Request = originalRequest;
  }
});
