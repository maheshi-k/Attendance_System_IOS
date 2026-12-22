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
