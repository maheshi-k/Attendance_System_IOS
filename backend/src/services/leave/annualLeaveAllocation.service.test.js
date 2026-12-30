
import test from "node:test";
import assert from "node:assert/strict";

import {
  generateAnnualLeaveBalances,
} from "./annualLeaveAllocation.service.js";

const employees = [
  { emp_id: 1, joining_date: "2024-01-15", employment_status: "Active" },
  {
    emp_id: 2,
    joining_date: "2026-08-15",
    employment_status: "Active",
  },
  {
    emp_id: 3,
    joining_date: "2028-06-15",
    employment_status: "Active",
  },
];

const employmentHistories = [
  {
    emp_id: 1,
    employment_type: "Permanent",
    effective_from: "2024-01-15",
    effective_to: null,
  },
  {
    emp_id: 2,
    employment_type: "Probation",
    effective_from: "2026-08-15",
    effective_to: null,
  },
  {
    emp_id: 3,
    employment_type: "Probation",
    effective_from: "2028-06-15",
    effective_to: null,
  },
];

const leaveTypes = [
  { leave_type_id: 1, leave_type_code: "ANNUAL", max_days: 14 },
  { leave_type_id: 2, leave_type_code: "CASUAL", max_days: 7 },
  { leave_type_id: 3, leave_type_code: "MEDICAL", max_days: 14 },
  { leave_type_id: 4, leave_type_code: "NO_PAY", max_days: 20 },
];

const createDependencies = ({
  employees: employeeData = employees,
  employmentHistories: employmentHistoryData = employmentHistories,
  leaveTypes: leaveTypeData = leaveTypes,
  existingBalances = [],
} = {}) => {
  const insertedBalances = [];
  const existingKeys = new Set(
    existingBalances.map(
      (balance) =>
        `${balance.emp_id}-${balance.leave_type_id}-${balance.leave_year}`,
    ),
  );

  let committed = false;
  let rolledBack = false;

  return {
    insertedBalances,

    get committed() {
      return committed;
    },

    get rolledBack() {
      return rolledBack;
    },

    dependencies: {
      createTransaction: async () => ({
        transaction: { testTransaction: true },
        commit: async () => {
          committed = true;
        },
        rollback: async () => {
          rolledBack = true;
        },
      }),

      getEmployees: async () => employeeData,
      getEmploymentHistories: async () => employmentHistoryData,

      getLeaveTypes: async () => leaveTypeData,

      insertBalanceIfMissing: async (
        _transaction,
        empId,
        leaveTypeId,
        leaveYear,
        allocatedDays,
      ) => {
        const key = `${empId}-${leaveTypeId}-${leaveYear}`;

        if (existingKeys.has(key)) {
          return false;
        }

        existingKeys.add(key);

        insertedBalances.push({
          emp_id: empId,
          leave_type_id: leaveTypeId,
          leave_year: leaveYear,
          allocated_days: allocatedDays,
          carried_forward_days: 0,
          used_days: 0,
        });

        return true;
      },
    },
  };
};

test("generates balances for eligible employees", async () => {
  const mock = createDependencies();

  const result = await generateAnnualLeaveBalances(
    2027,
    null,
    mock.dependencies,
  );

  assert.equal(result.success, true);
  assert.equal(result.target_year, 2027);
  assert.equal(result.employees_processed, 2);
  assert.equal(result.inserted_count, 5);
  assert.equal(result.skipped_count, 1);
  assert.equal(mock.committed, true);
  assert.equal(mock.rolledBack, false);
});

test("calculates the correct 2027 Annual allocation", async () => {
  const mock = createDependencies();

  await generateAnnualLeaveBalances(2027, null, mock.dependencies);

  const annualBalances = mock.insertedBalances.filter(
    (balance) => balance.leave_type_id === 1,
  );

  assert.deepEqual(
    annualBalances.map((balance) => [
      balance.emp_id,
      balance.allocated_days,
    ]),
    [[1, 14]],
  );
});

test("includes employees on probation in leave allocation", async () => {
  const mock = createDependencies();

  await generateAnnualLeaveBalances(2027, null, mock.dependencies);

  const probationBalances = mock.insertedBalances.filter(
    (balance) => balance.emp_id === 2,
  );

  assert.deepEqual(
    probationBalances.map((balance) => [
      balance.leave_type_id,
      balance.allocated_days,
    ]),
    [
      [2, 6],
      [3, 0],
    ],
  );
});

test("excludes employees who joined after the target year", async () => {
  const mock = createDependencies();

  await generateAnnualLeaveBalances(2027, null, mock.dependencies);

  const futureEmployeeBalances = mock.insertedBalances.filter(
    (balance) => balance.emp_id === 3,
  );

  assert.equal(futureEmployeeBalances.length, 0);
});

test("does not generate No Pay balances", async () => {
  const mock = createDependencies();

  await generateAnnualLeaveBalances(2027, null, mock.dependencies);

  assert.equal(
    mock.insertedBalances.some((balance) => balance.leave_type_id === 4),
    false,
  );
});

test("preserves existing balances without updating them", async () => {
  const existingBalances = [
    {
      emp_id: 1,
      leave_type_id: 1,
      leave_year: 2027,
      allocated_days: 14,
      used_days: 5,
    },
  ];

  const mock = createDependencies({ existingBalances });

  const result = await generateAnnualLeaveBalances(
    2027,
    null,
    mock.dependencies,
  );

  assert.equal(result.existing_count, 1);

  assert.equal(
    mock.insertedBalances.some(
      (balance) =>
        balance.emp_id === 1 && balance.leave_type_id === 1,
    ),
    false,
  );

  assert.equal(existingBalances[0].used_days, 5);
  assert.equal(existingBalances[0].allocated_days, 14);
});

test("initializes new balances with zero used and carried-forward days", async () => {
  const mock = createDependencies();

  await generateAnnualLeaveBalances(2027, null, mock.dependencies);

  for (const balance of mock.insertedBalances) {
    assert.equal(balance.used_days, 0);
    assert.equal(balance.carried_forward_days, 0);
  }
});

test("rolls back the transaction when allocation fails", async () => {
  const mock = createDependencies({
    leaveTypes: [
      { leave_type_id: 1, leave_type_code: "ANNUAL", max_days: 14 },
    ],
  });

  await assert.rejects(
    generateAnnualLeaveBalances(2027, null, {
      ...mock.dependencies,
      getEmployees: async () => {
        throw new Error("Database read failed");
      },
    }),
    /Database read failed/,
  );

  assert.equal(mock.committed, false);
  assert.equal(mock.rolledBack, true);
});

test("rejects invalid target years", async () => {
  const mock = createDependencies();

  await assert.rejects(
    generateAnnualLeaveBalances(
      1999,
      null,
      mock.dependencies,
    ),
  );

  assert.equal(mock.committed, false);
});

test("rejects missing or duplicate Medical leave configuration", async () => {
  const mock = createDependencies({
    leaveTypes: [
      { leave_type_id: 1, leave_type_code: "ANNUAL", max_days: 14 },
      { leave_type_id: 2, leave_type_code: "CASUAL", max_days: 7 },
    ],
  });

  await assert.rejects(
    generateAnnualLeaveBalances(2027, null, mock.dependencies),
    /Exactly one active Medical leave type/,
  );

  assert.equal(mock.rolledBack, true);
});

test("rejects invalid Medical allocation configuration", async () => {
  const mock = createDependencies({
    leaveTypes: [
      { leave_type_id: 1, leave_type_code: "ANNUAL", max_days: 14 },
      { leave_type_id: 2, leave_type_code: "CASUAL", max_days: 7 },
      { leave_type_id: 3, leave_type_code: "MEDICAL", max_days: -1 },
    ],
  });

  await assert.rejects(
    generateAnnualLeaveBalances(2027, null, mock.dependencies),
  );

  assert.equal(mock.rolledBack, true);
});

test("does not commit or roll back a transaction owned by the caller", async () => {
  let insertCount = 0;

  const existingTransaction = { external: true };

  const mockDependencies = {
    getEmployees: async () => [
      { emp_id: 1, joining_date: "2024-01-15" },
    ],
    getEmploymentHistories: async () => [
      {
        emp_id: 1,
        employment_type: "Permanent",
        effective_from: "2024-01-15",
        effective_to: null,
      },
    ],

    getLeaveTypes: async () => [
      { leave_type_id: 1, leave_type_code: "ANNUAL", max_days: 14 },
      { leave_type_id: 2, leave_type_code: "CASUAL", max_days: 7 },
      { leave_type_id: 3, leave_type_code: "MEDICAL", max_days: 14 },
    ],

    insertBalanceIfMissing: async () => {
      insertCount++;
      return true;
    },
  };

  const result = await generateAnnualLeaveBalances(
    2027,
    existingTransaction,
    mockDependencies,
  );

  assert.equal(result.success, true);
  assert.equal(insertCount, 3);
});
