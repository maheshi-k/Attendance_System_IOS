
import assert from "node:assert/strict";
import test from "node:test";

import {
  getLeaveBalanceReconciliationCandidates,
  previewLeaveBalanceReconciliationExecution,
} from "./leaveReconciliationExecution.service.js";

// Test 1: Only MISSING_BALANCE records become candidates.
test("only MISSING_BALANCE records become reconciliation candidates", () => {
  const preview = {
    employees: [
      {
        employee_id: 5,
        records: [
          {
            leave_year: 2026,
            leave_type_id: 1,
            expected_allocation: 14,
            proposed_action: "MISSING_BALANCE",
          },
          {
            leave_year: 2026,
            leave_type_id: 2,
            expected_allocation: 7,
            proposed_action: "EXISTING_BALANCE_PRESERVED",
          },
          {
            leave_year: 2027,
            leave_type_id: 1,
            expected_allocation: 14,
            proposed_action: "REVIEW_REQUIRED",
          },
        ],
      },
    ],
  };

  const candidates =
    getLeaveBalanceReconciliationCandidates(preview);

  assert.equal(candidates.length, 1);

  assert.deepEqual(candidates[0], {
    candidate_type: "INSERT_MISSING_BALANCE",
    emp_id: 5,
    leave_type_id: 1,
    leave_year: 2026,
    allocated_days: 14,
  });
});

// Test 2: Candidates from multiple employees are collected.
test("candidates are collected from multiple employees", () => {
  const preview = {
    employees: [
      {
        employee_id: 5,
        records: [
          {
            leave_year: 2026,
            leave_type_id: 1,
            expected_allocation: 14,
            proposed_action: "MISSING_BALANCE",
          },
        ],
      },
      {
        employee_id: 6,
        records: [
          {
            leave_year: 2027,
            leave_type_id: 2,
            expected_allocation: 7,
            proposed_action: "MISSING_BALANCE",
          },
        ],
      },
    ],
  };

  const candidates =
    getLeaveBalanceReconciliationCandidates(preview);

  assert.equal(candidates.length, 2);

  assert.deepEqual(candidates, [
    {
      candidate_type: "INSERT_MISSING_BALANCE",
      emp_id: 5,
      leave_type_id: 1,
      leave_year: 2026,
      allocated_days: 14,
    },
    {
      candidate_type: "INSERT_MISSING_BALANCE",
      emp_id: 6,
      leave_type_id: 2,
      leave_year: 2027,
      allocated_days: 7,
    },
  ]);
});

// Test 3: Empty employee list produces no candidates.
test("empty employee list produces no candidates", () => {
  const preview = {
    employees: [],
  };

  const candidates =
    getLeaveBalanceReconciliationCandidates(preview);

  assert.deepEqual(candidates, []);
});

// Test 4: Employees without records produce no candidates.
test("employees without records produce no candidates", () => {
  const preview = {
    employees: [
      {
        employee_id: 5,
        records: [],
      },
      {
        employee_id: 6,
        records: [],
      },
    ],
  };

  const candidates =
    getLeaveBalanceReconciliationCandidates(preview);

  assert.deepEqual(candidates, []);
});

// Test 5: All non-missing actions are excluded.
test("all non-missing reconciliation actions are excluded", () => {
  const preview = {
    employees: [
      {
        employee_id: 5,
        records: [
          {
            leave_year: 2026,
            leave_type_id: 1,
            expected_allocation: 14,
            proposed_action: "EXISTING_BALANCE_PRESERVED",
          },
          {
            leave_year: 2026,
            leave_type_id: 2,
            expected_allocation: 7,
            proposed_action: "REVIEW_REQUIRED",
          },
          {
            leave_year: 2026,
            leave_type_id: 3,
            expected_allocation: null,
            proposed_action: "NOT_ELIGIBLE",
          },
          {
            leave_year: 2026,
            leave_type_id: 4,
            expected_allocation: null,
            proposed_action: "UNSUPPORTED_LEAVE_TYPE",
          },
          {
            leave_year: 2026,
            leave_type_id: 5,
            expected_allocation: null,
            proposed_action: "INVALID_EMPLOYEE_DATA",
          },
        ],
      },
    ],
  };

  const candidates =
    getLeaveBalanceReconciliationCandidates(preview);

  assert.deepEqual(candidates, []);
});

// Test 6: Candidate details are mapped correctly.
test("candidate details preserve employee, leave type, year and allocation", () => {
  const preview = {
    employees: [
      {
        employee_id: 16,
        records: [
          {
            leave_year: 2026,
            leave_type_id: 3,
            expected_allocation: 10,
            proposed_action: "MISSING_BALANCE",
          },
          {
            leave_year: 2027,
            leave_type_id: 3,
            expected_allocation: 10,
            proposed_action: "MISSING_BALANCE",
          },
        ],
      },
    ],
  };

  const candidates =
    getLeaveBalanceReconciliationCandidates(preview);

  assert.deepEqual(candidates, [
    {
      candidate_type: "INSERT_MISSING_BALANCE",
      emp_id: 16,
      leave_type_id: 3,
      leave_year: 2026,
      allocated_days: 10,
    },
    {
      candidate_type: "INSERT_MISSING_BALANCE",
      emp_id: 16,
      leave_type_id: 3,
      leave_year: 2027,
      allocated_days: 10,
    },
  ]);
});

test("safe allocation mismatches become update candidates", () => {
  const preview = {
    employees: [
      {
        employee_id: 9,
        records: [
          {
            leave_year: 2026,
            leave_type_id: 2,
            expected_allocation: 6,
            approved_usage: 2,
            pending_usage: 1,
            proposed_action: "REVIEW_REQUIRED",
            reason: "Existing allocated days differ from the expected allocation.",
            existing_balance: {
              leave_balance_id: 11,
              allocated_days: 7,
              carried_forward_days: 0,
              used_days: 2,
            },
            duplicate_balances: [],
          },
        ],
      },
    ],
  };

  const candidates =
    getLeaveBalanceReconciliationCandidates(preview);

  assert.deepEqual(candidates, [
    {
      candidate_type: "UPDATE_ALLOCATION_MISMATCH",
      emp_id: 9,
      leave_type_id: 2,
      leave_year: 2026,
      allocated_days: 6,
    },
  ]);
});


// Test 7: Dry run returns candidates and rolls back the transaction.
test("dry run returns candidates and rolls back without committing", async () => {
  const calls = [];

  const fakeTransaction = {
    begin: async () => calls.push("begin"),
    rollback: async () => calls.push("rollback"),
    commit: async () => calls.push("commit"),
  };

  const fakePreview = async (years, transaction) => {
    assert.deepEqual(years, [2026, 2027]);
    assert.equal(transaction, fakeTransaction);

    return {
      employees: [
        {
          employee_id: 5,
          records: [
            {
              leave_year: 2026,
              leave_type_id: 1,
              expected_allocation: 14,
              proposed_action: "MISSING_BALANCE",
            },
          ],
        },
      ],
    };
  };

  const result = await previewLeaveBalanceReconciliationExecution({
    createTransaction: () => fakeTransaction,
    getPreview: fakePreview,
  });

  assert.equal(result.success, true);
  assert.equal(result.candidates_count, 1);
  assert.equal(result.candidates[0].emp_id, 5);

  assert.deepEqual(calls, ["begin", "rollback"]);
});

// Test 8: Dry run rolls back if preview generation fails.
test("dry run rolls back when preview generation fails", async () => {
  const calls = [];

  const fakeTransaction = {
    begin: async () => calls.push("begin"),
    rollback: async () => calls.push("rollback"),
    commit: async () => calls.push("commit"),
  };

  await assert.rejects(
    previewLeaveBalanceReconciliationExecution({
      createTransaction: () => fakeTransaction,
      getPreview: async () => {
        throw new Error("Preview generation failed.");
      },
    }),
    {
      message: "Preview generation failed.",
    },
  );

  assert.deepEqual(calls, ["begin", "rollback"]);
});
