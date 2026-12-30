import assert from "node:assert/strict";
import test from "node:test";
import sql from "mssql";

import { changeDesignation } from "./designation.service.js";

test("designation change persists the selected employment type in history", async () => {
  const state = {
    committed: false,
    rolledBack: false,
    insertedHistory: null,
    historyUpdates: [],
    existingHistory: [
      {
        designation_history_id: 42,
        designation: "Developer",
        employment_type: "Probation",
        effective_from: "2025-01-01",
        effective_to: null,
      },
    ],
  };
  const originalTransaction = sql.Transaction;

  class MockRequest {
    constructor() {
      this.inputs = {};
    }

    input(name, _type, value) {
      this.inputs[name] = value;
      return this;
    }

    async query(query) {
      if (query.includes("SELECT emp_id") && query.includes("FROM EMP_Emp")) {
        return { recordset: [{ emp_id: 17 }] };
      }

      if (query.includes("SELECT TOP 1") && query.includes("EMP_DesignationHistory")) {
        return {
          recordset: [
            {
              designation_history_id: 42,
              designation: "Developer",
              effective_from: "2025-01-01",
            },
          ],
        };
      }

      if (
        query.includes("SELECT") &&
        query.includes("designation_history_id") &&
        query.includes("employment_type") &&
        query.includes("FROM EMP_DesignationHistory")
      ) {
        return {
          recordset: state.existingHistory.map((history) => ({
            ...history,
            effective_to:
              history.effective_to == null ? null : history.effective_to,
          })),
        };
      }

      if (query.includes("UPDATE EMP_DesignationHistory")) {
        state.historyUpdates.push({ query, inputs: { ...this.inputs } });
        return { recordset: [], rowsAffected: [1] };
      }

      if (query.includes("INSERT INTO EMP_DesignationHistory")) {
        state.insertedHistory = { query, inputs: { ...this.inputs } };
        return { recordset: [] };
      }

      if (query.includes("UPDATE EMP_Emp")) {
        return {
          recordset: [
            {
              emp_id: this.inputs.emp_id,
              designation: this.inputs.designation,
            },
          ],
        };
      }

      throw new Error(`Unexpected SQL in designation service test: ${query}`);
    }
  }

  class MockTransaction {
    async begin() {}

    request() {
      return new MockRequest();
    }

    async commit() {
      state.committed = true;
    }

    async rollback() {
      state.rolledBack = true;
    }
  }

  sql.Transaction = MockTransaction;

  try {
    await changeDesignation(17, "Senior Developer", "Permanent", "2026-11-15");

    assert.equal(state.committed, true);
    assert.equal(state.rolledBack, false);
    assert.equal(state.historyUpdates.length, 1);
    assert.equal(state.insertedHistory.inputs.emp_id, 17);
    assert.equal(state.insertedHistory.inputs.designation, "Senior Developer");
    assert.equal(state.insertedHistory.inputs.employment_type, "Permanent");
    assert.match(
      state.insertedHistory.query,
      /employment_type\s*,\s*effective_from/i
    );
  } finally {
    sql.Transaction = originalTransaction;
  }
});

test("designation change rejects overlapping employment history", async () => {
  const state = {
    committed: false,
    rolledBack: false,
    insertedHistory: null,
    historyUpdates: [],
    existingHistory: [
      {
        designation_history_id: 42,
        designation: "Developer",
        employment_type: "Probation",
        effective_from: "2025-01-01",
        effective_to: "2025-12-31",
      },
      {
        designation_history_id: 43,
        designation: "Engineer",
        employment_type: "Permanent",
        effective_from: "2025-06-01",
        effective_to: null,
      },
    ],
  };
  const originalTransaction = sql.Transaction;

  class MockRequest {
    constructor() {
      this.inputs = {};
    }

    input(name, _type, value) {
      this.inputs[name] = value;
      return this;
    }

    async query(query) {
      if (query.includes("SELECT emp_id") && query.includes("FROM EMP_Emp")) {
        return { recordset: [{ emp_id: 17 }] };
      }

      if (query.includes("SELECT TOP 1") && query.includes("EMP_DesignationHistory")) {
        return { recordset: [] };
      }

      if (
        query.includes("SELECT") &&
        query.includes("designation_history_id") &&
        query.includes("employment_type") &&
        query.includes("FROM EMP_DesignationHistory")
      ) {
        return { recordset: state.existingHistory };
      }

      if (query.includes("UPDATE EMP_DesignationHistory")) {
        state.historyUpdates.push({ query, inputs: { ...this.inputs } });
        return { recordset: [], rowsAffected: [1] };
      }

      if (query.includes("INSERT INTO EMP_DesignationHistory")) {
        state.insertedHistory = { query, inputs: { ...this.inputs } };
        return { recordset: [] };
      }

      if (query.includes("UPDATE EMP_Emp")) {
        return {
          recordset: [
            {
              emp_id: this.inputs.emp_id,
              designation: this.inputs.designation,
            },
          ],
        };
      }

      throw new Error(`Unexpected SQL in designation service test: ${query}`);
    }
  }

  class MockTransaction {
    async begin() {}

    request() {
      return new MockRequest();
    }

    async commit() {
      state.committed = true;
    }

    async rollback() {
      state.rolledBack = true;
    }
  }

  sql.Transaction = MockTransaction;

  try {
    await assert.rejects(
      changeDesignation(17, "Senior Developer", "Permanent", "2026-11-15"),
      (error) => error.code === "EMPLOYMENT_HISTORY_OVERLAP"
    );

    assert.equal(state.committed, false);
    assert.equal(state.rolledBack, true);
    assert.equal(state.insertedHistory, null);
  } finally {
    sql.Transaction = originalTransaction;
  }
});
