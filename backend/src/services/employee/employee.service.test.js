import assert from "node:assert/strict";
import test from "node:test";
import bcrypt from "bcryptjs";
import sql from "mssql";

import {
  createEmployee,
  getSriLankaCalendarYear,
  UpdateEmployeeByID,
} from "./employee.service.js";
import {
  createEmployeeSchema,
  updateEmployeeSchema,
} from "../../validators/employee.validator.js";

const createEmployeeData = (overrides = {}) => ({
  emp_code: "EMP001",
  first_name: "Test",
  last_name: "Employee",
  email_1: "test@example.com",
  email_2: null,
  password: "secret123",
  nic: "123456789V",
  gender: "Male",
  address: "Test Address",
  role_id: 1,
  supervisor_id: null,
  profile_photo: null,
  employment_status: "Active",
  mobile_no_1: "0712345678",
  mobile_no_2: null,
  joining_date: "2026-08-15",
  designation: "Developer",
  is_present: true,
  effective_to: null,
  designation_history: undefined,
  ...overrides,
});

const createEmployeeState = (overrides = {}) => ({
  empId: 100,
  employeeInsertFails: false,
  employeeUpdateFails: false,
  historyInsertFails: false,
  historyDeleteCount: 0,
  historyUpdateInputs: [],
  currentHistoryRows: [],
  balanceInsertFails: false,
  leaveTypes: [
    { leave_type_id: 1, leave_type_code: "ANNUAL", max_days: 14, is_active: true },
    { leave_type_id: 2, leave_type_code: "CASUAL", max_days: 7, is_active: true },
    { leave_type_id: 3, leave_type_code: "MEDICAL", max_days: 10, is_active: true },
    { leave_type_id: 4, leave_type_code: "NO_PAY", max_days: 0, is_active: true },
  ],
  existingBalances: new Map(),
  employeeInputs: null,
  historyInputs: [],
  balanceInputs: [],
  queries: [],
  executors: [],
  committed: false,
  rolledBack: false,
  isolationLevel: null,
  beginCalls: 0,
  ...overrides,
});

const withMockedEmployeeSql = async (state, callback) => {
  const originalRequest = sql.Request;
  const originalTransaction = sql.Transaction;
  const originalHash = bcrypt.hash;

  class MockTransaction {
    constructor() {
      state.transaction = this;
    }

    async begin(isolationLevel) {
      state.isolationLevel = isolationLevel;
      state.beginCalls += 1;
    }

    async commit() {
      state.committed = true;
    }

    async rollback() {
      state.rolledBack = true;
    }
  }

  class MockRequest {
    constructor(executor) {
      this.executor = executor;
      this.inputs = {};
    }

    input(name, _type, value) {
      this.inputs[name] = value;
      return this;
    }

    async query(query) {
      state.queries.push(query);
      state.executors.push(this.executor);

      if (query.includes("INSERT INTO EMP_Emp")) {
        state.employeeInputs = { ...this.inputs };
        if (state.employeeInsertFails) {
          throw new Error("Employee insert failed");
        }

        return {
          recordset: [
            {
              emp_id: state.empId,
              emp_code: this.inputs.emp_code,
              first_name: this.inputs.first_name,
              last_name: this.inputs.last_name,
              email_1: this.inputs.email_1,
              email_2: this.inputs.email_2,
              nic: this.inputs.nic,
              gender: this.inputs.gender,
              address: this.inputs.address,
              role_id: this.inputs.role_id,
              supervisor_id: this.inputs.supervisor_id,
              profile_photo: this.inputs.profile_photo,
              employment_status: this.inputs.employment_status,
              mobile_no_1: this.inputs.mobile_no_1,
              mobile_no_2: this.inputs.mobile_no_2,
              joining_date: this.inputs.joining_date,
              designation: this.inputs.designation,
              is_active: true,
              created_at: "2026-12-14T00:00:00.000Z",
              updated_at: "2026-12-14T00:00:00.000Z",
            },
          ],
        };
      }

      if (query.includes("UPDATE EMP_Emp")) {
        state.employeeUpdateInputs = { ...this.inputs };
        if (state.employeeUpdateFails) {
          throw new Error("Employee update failed");
        }

        return {
          recordset: [
            {
              emp_id: state.empId,
              profile_photo: this.inputs.profile_photo,
              employment_status: this.inputs.employment_status,
              joining_date: this.inputs.joining_date,
            },
          ],
          rowsAffected: [1],
        };
      }

      if (query.includes("SELECT TOP 1 designation_history_id")) {
        return { recordset: state.currentHistoryRows };
      }

      if (query.includes("DELETE FROM EMP_DesignationHistory")) {
        state.historyDeleteCount += 1;
        return { recordset: [], rowsAffected: [1] };
      }

      if (query.includes("UPDATE EMP_DesignationHistory")) {
        state.historyUpdateInputs.push({ ...this.inputs });
        return { recordset: [], rowsAffected: [1] };
      }

      if (query.includes("INSERT INTO EMP_DesignationHistory")) {
        state.historyInputs.push({ ...this.inputs });
        if (state.historyInsertFails) {
          throw new Error("Designation history insert failed");
        }
        return { recordset: [] };
      }

      if (
        query.includes("FROM LEAVE_LeaveType") &&
        query.includes("is_active = 1")
      ) {
        return { recordset: state.leaveTypes };
      }

      if (query.includes("INSERT INTO LEAVE_EmployeeBalance")) {
        if (state.balanceInsertFails) {
          throw new Error("Balance insert failed");
        }

        const key = [
          this.inputs.emp_id,
          this.inputs.leave_type_id,
          this.inputs.leave_year,
        ].join(":");
        state.balanceInputs.push({
          emp_id: this.inputs.emp_id,
          leave_type_id: this.inputs.leave_type_id,
          leave_year: this.inputs.leave_year,
          allocated_days: this.inputs.allocated_days,
        });

        if (!state.existingBalances.has(key)) {
          state.existingBalances.set(key, {
            allocated_days: Number(this.inputs.allocated_days),
            carried_forward_days: 0,
            used_days: 0,
          });
          state.insertedBalanceCount =
            (state.insertedBalanceCount ?? 0) + 1;
        }
        return { recordset: [], rowsAffected: [1] };
      }

      throw new Error(`Unexpected SQL in employee test: ${query}`);
    }
  }

  sql.Request = MockRequest;
  sql.Transaction = MockTransaction;
  bcrypt.hash = async (password) => `hashed:${password}`;

  try {
    await callback();
  } finally {
    sql.Request = originalRequest;
    sql.Transaction = originalTransaction;
    bcrypt.hash = originalHash;
  }
};

test("Sri Lanka calendar year is independently calculated across the New Year boundary", () => {
  assert.equal(
    getSriLankaCalendarYear("2025-12-31T18:29:59.999Z"),
    2025
  );
  assert.equal(
    getSriLankaCalendarYear("2025-12-31T18:30:00.000Z"),
    2026
  );
  assert.throws(
    () => getSriLankaCalendarYear("not-a-timestamp"),
    /Invalid reference timestamp/
  );
});

test("employee creation accepts only strict date-only joining dates", () => {
  const schemaData = { ...createEmployeeData() };
  delete schemaData.profile_photo;

  const valid = createEmployeeSchema.validate({
    ...schemaData,
  });
  assert.ifError(valid.error);
  assert.equal(valid.value.joining_date, "2026-08-15");

  for (const invalidJoiningDate of [
    "2026-08-15T00:00:00Z",
    "2026-08-15T00:00:00+05:30",
    "2026-02-30",
  ]) {
    const invalidSchemaData = { ...createEmployeeData() };
    delete invalidSchemaData.profile_photo;
    const invalid = createEmployeeSchema.validate({
      ...invalidSchemaData,
      joining_date: invalidJoiningDate,
    });
    assert.ok(invalid.error, `${invalidJoiningDate} should be rejected`);
  }
});

test("employment history validation accepts both types and legacy NULL, but rejects other values", () => {
  const history = {
    designation: "Developer",
    employment_type: "Probation",
    effective_from: "2026-08-15",
    effective_to: null,
    is_present: true,
  };
  const createData = { ...createEmployeeData() };
  delete createData.profile_photo;

  const validCreate = createEmployeeSchema.validate({
    ...createData,
    designation_history: JSON.stringify([history]),
  });
  assert.ifError(validCreate.error);

  const validPermanent = createEmployeeSchema.validate({
    ...createData,
    designation_history: JSON.stringify([
      { ...history, employment_type: "Permanent" },
    ]),
  });
  assert.ifError(validPermanent.error);

  const updateData = { ...createData };
  delete updateData.emp_code;
  const validLegacyNull = updateEmployeeSchema.validate({
    ...updateData,
    designation_history: JSON.stringify([
      { ...history, employment_type: null },
    ]),
  });
  assert.ifError(validLegacyNull.error);

  const invalidType = createEmployeeSchema.validate({
    ...createData,
    designation_history: JSON.stringify([
      { ...history, employment_type: "Full-Time" },
    ]),
  });
  assert.ok(invalidType.error);

  const missingType = createEmployeeSchema.validate({
    ...createData,
    designation_history: JSON.stringify([
      Object.fromEntries(
        Object.entries(history).filter(([key]) => key !== "employment_type")
      ),
    ]),
  });
  assert.ok(missingType.error);
});

test("canonical joining date is used for SQL and designation history", async () => {
  const state = createEmployeeState();

  await withMockedEmployeeSql(state, async () => {
    await createEmployee(createEmployeeData({ joining_date: "2026-08-15" }));

    assert.equal(state.employeeInputs.joining_date, "2026-08-15");
    assert.equal(state.historyInputs[0].effective_from, "2026-08-15");
  });
});

test("employee creation stores employment types separately from employee status", async () => {
  const state = createEmployeeState();
  const joiningDate = "2026-08-15";

  await withMockedEmployeeSql(state, async () => {
    await createEmployee(
      createEmployeeData({
        joining_date: joiningDate,
        employment_status: "Active",
        designation_history: [
          {
            designation: "Developer",
            employment_type: "Probation",
            effective_from: joiningDate,
            effective_to: "2026-11-14",
            is_present: false,
          },
          {
            designation: "Developer",
            employment_type: "Permanent",
            effective_from: "2026-11-15",
            effective_to: null,
            is_present: true,
          },
        ],
      })
    );

    assert.equal(state.employeeInputs.employment_status, "Active");
    assert.equal(state.employeeInputs.joining_date, joiningDate);
    assert.deepEqual(
      state.historyInputs.map((history) => history.employment_type),
      ["Probation", "Permanent"]
    );
    assert.equal(state.historyInputs[0].effective_from, joiningDate);
    assert.equal(state.historyInputs[1].effective_from, "2026-11-15");
  });
});

test("employee create and update accept only the supported employment statuses", () => {
  const createData = createEmployeeData();
  const validCreateData = { ...createData };
  delete validCreateData.profile_photo;
  const { emp_code, password, ...updateData } = validCreateData;

  for (const status of ["Active", "On Leave", "Terminated"]) {
    assert.equal(
      createEmployeeSchema.validate({
        ...validCreateData,
        employment_status: status,
      }).error,
      undefined,
    );
    assert.equal(
      updateEmployeeSchema.validate({
        ...updateData,
        employment_status: status,
      }).error,
      undefined,
    );
  }

  assert.ok(
    createEmployeeSchema.validate({
      ...validCreateData,
      employment_status: "Probation",
    }).error,
  );
  assert.ok(
    updateEmployeeSchema.validate({
      ...updateData,
      employment_status: "Probation",
    }).error,
  );
});

test("employee update preserves submitted history types and legacy NULL atomically", async () => {
  const state = createEmployeeState();
  const joiningDate = "2026-08-15";

  await withMockedEmployeeSql(state, async () => {
    const employee = await UpdateEmployeeByID(
      state.empId,
      createEmployeeData({
        joining_date: joiningDate,
        employment_status: "On Leave",
        designation_history: [
          {
            designation: "Developer",
            employment_type: null,
            effective_from: joiningDate,
            effective_to: "2026-11-14",
            is_present: false,
          },
          {
            designation: "Senior Developer",
            employment_type: "Permanent",
            effective_from: "2026-11-15",
            effective_to: null,
            is_present: true,
          },
        ],
      })
    );

    assert.equal(employee.emp_id, state.empId);
    assert.equal(state.employeeUpdateInputs.employment_status, "On Leave");
    assert.equal(state.employeeUpdateInputs.joining_date, joiningDate);
    assert.equal(state.historyDeleteCount, 1);
    assert.deepEqual(
      state.historyInputs.map((history) => history.employment_type),
      [null, "Permanent"]
    );
    assert.equal(state.committed, true);
    assert.equal(state.rolledBack, false);
    assert.equal(state.isolationLevel, sql.ISOLATION_LEVEL.SERIALIZABLE);
    assert.ok(
      state.executors.every((executor) => executor === state.transaction)
    );
  });
});

test("employee update fallback inserts the supplied employment type without changing joining date", async () => {
  const state = createEmployeeState();
  const joiningDate = "2026-08-15";

  await withMockedEmployeeSql(state, async () => {
    await UpdateEmployeeByID(
      state.empId,
      createEmployeeData({
        joining_date: joiningDate,
        employment_type: "Permanent",
        designation_history: undefined,
      })
    );

    assert.equal(state.historyInputs.length, 1);
    assert.equal(state.historyInputs[0].employment_type, "Permanent");
    assert.equal(state.historyInputs[0].effective_from, joiningDate);
    assert.equal(state.employeeUpdateInputs.joining_date, joiningDate);
    assert.equal(state.committed, true);
  });
});

test("employee update rolls back if history replacement insert fails", async () => {
  const state = createEmployeeState({ historyInsertFails: true });

  await withMockedEmployeeSql(state, async () => {
    await assert.rejects(
      UpdateEmployeeByID(
        state.empId,
        createEmployeeData({
          designation_history: [
            {
              designation: "Developer",
              employment_type: "Probation",
              effective_from: "2026-08-15",
              effective_to: null,
              is_present: true,
            },
          ],
        })
      ),
      /Designation history insert failed/
    );

    assert.equal(state.historyDeleteCount, 1);
    assert.equal(state.committed, false);
    assert.equal(state.rolledBack, true);
  });
});

test("direct service calls reject invalid joining dates before starting a transaction", async () => {
  for (const invalidJoiningDate of [
    "2026-08-15T00:00:00Z",
    "2026-08-15T00:00:00+05:30",
    "2026-02-30",
    new Date("2026-08-15T00:00:00Z"),
    null,
  ]) {
    const state = createEmployeeState();

    await withMockedEmployeeSql(state, async () => {
      await assert.rejects(
        createEmployee(createEmployeeData({ joining_date: invalidJoiningDate })),
        /Invalid joining date/
      );

      assert.equal(state.beginCalls, 0);
      assert.equal(state.queries.length, 0);
      assert.equal(state.committed, false);
      assert.equal(state.rolledBack, false);
    });
  }
});

test("employee, history, leave types, and balances use one SERIALIZABLE transaction", async () => {
  const state = createEmployeeState();

  await withMockedEmployeeSql(state, async () => {
    const employee = await createEmployee(createEmployeeData());

    assert.equal(employee.emp_id, 100);
    assert.equal(state.committed, true);
    assert.equal(state.rolledBack, false);
    assert.equal(state.isolationLevel, sql.ISOLATION_LEVEL.SERIALIZABLE);
    assert.ok(state.transaction);
    assert.ok(state.executors.length >= 3);
    assert.ok(state.executors.every((executor) => executor === state.transaction));

    assert.equal(state.employeeInputs.password_hash, "hashed:secret123");
    assert.equal(state.historyInputs.length, 1);
    assert.equal(state.historyInputs[0].emp_id, 100);

    const leaveTypeQuery = state.queries.find((query) =>
      query.includes("FROM LEAVE_LeaveType")
    );
    assert.match(leaveTypeQuery, /is_active = 1/);
    assert.match(leaveTypeQuery, /'ANNUAL'/);
    assert.match(leaveTypeQuery, /'CASUAL'/);
    assert.match(leaveTypeQuery, /'MEDICAL'/);
    assert.match(leaveTypeQuery, /'NO_PAY'/);

    assert.equal(
      state.balanceInputs.some((balance) => balance.leave_type_id === 4),
      false
    );
  });
});

test("employee ID is used for every generated balance", async () => {
  const state = createEmployeeState();

  await withMockedEmployeeSql(state, async () => {
    await createEmployee(createEmployeeData());

    assert.ok(state.balanceInputs.length > 0);
    assert.ok(
      state.balanceInputs.every((balance) => balance.emp_id === state.empId)
    );
  });
});

test("correct Annual, Casual, and Medical allocations are generated", async () => {
  const state = createEmployeeState();
  const referenceYear = getSriLankaCalendarYear();
  const joiningDate = `${referenceYear}-08-15`;

  await withMockedEmployeeSql(state, async () => {
    await createEmployee(createEmployeeData({ joining_date: joiningDate }));

    const annualRows = state.balanceInputs.filter(
      (balance) => balance.leave_type_id === 1
    );
    const casualRows = state.balanceInputs.filter(
      (balance) => balance.leave_type_id === 2
    );
    const medicalRows = state.balanceInputs.filter(
      (balance) => balance.leave_type_id === 3
    );

    assert.deepEqual(
      annualRows.map((row) => [row.leave_year, Number(row.allocated_days)]),
      [[referenceYear + 1, 7]]
    );
    assert.deepEqual(
      casualRows.map((row) => [row.leave_year, Number(row.allocated_days)]),
      [
        [referenceYear, 2],
        [referenceYear + 1, 7],
      ]
    );
    assert.deepEqual(
      medicalRows.map((row) => [row.leave_year, Number(row.allocated_days)]),
      [
        [referenceYear, 10],
        [referenceYear + 1, 10],
      ]
    );
  });
});

test("employment-history based balances apply probation then permanent policy", async () => {
  const state = createEmployeeState();
  const referenceYear = getSriLankaCalendarYear();
  const joiningDate = `${referenceYear}-01-15`;
  const probationEndDate = `${referenceYear}-04-15`;

  await withMockedEmployeeSql(state, async () => {
    await createEmployee(
      createEmployeeData({
        joining_date: joiningDate,
        designation_history: [
          {
            designation: "Developer",
            employment_type: "Probation",
            effective_from: joiningDate,
            effective_to: probationEndDate,
            is_present: false,
          },
          {
            designation: "Developer",
            employment_type: "Permanent",
            effective_from: probationEndDate,
            effective_to: null,
            is_present: true,
          },
        ],
      })
    );

    const annualRows = state.balanceInputs.filter(
      (balance) => balance.leave_type_id === 1
    );
    const casualRows = state.balanceInputs.filter(
      (balance) => balance.leave_type_id === 2
    );
    const medicalRows = state.balanceInputs.filter(
      (balance) => balance.leave_type_id === 3
    );

    const configuredPermanentAnnualDays = Number(
      process.env.PERMANENT_ANNUAL_LEAVE_DAYS ?? 14
    );
    const configuredPermanentCasualDays = Number(
      process.env.PERMANENT_CASUAL_LEAVE_DAYS ?? 7
    );
    const configuredPermanentMedicalDays = Number(
      process.env.PERMANENT_MEDICAL_LEAVE_DAYS ?? 7
    );
    const expectedCurrentYearAnnual = Math.round(
      ((configuredPermanentAnnualDays * 10) / 14) * 100
    ) / 100;
    const expectedCurrentYearProratedCasual = Math.round(
      ((configuredPermanentCasualDays / 12) * 8) * 100
    ) / 100;
    const expectedCurrentYearProratedMedical = Math.round(
      ((configuredPermanentMedicalDays / 12) * 8) * 100
    ) / 100;

    assert.deepEqual(
      annualRows.map((row) => [row.leave_year, Number(row.allocated_days)]),
      [
        [referenceYear, expectedCurrentYearAnnual],
        [referenceYear + 1, configuredPermanentAnnualDays],
      ]
    );
    assert.deepEqual(
      casualRows.map((row) => [row.leave_year, Number(row.allocated_days)]),
      [
        [referenceYear, expectedCurrentYearProratedCasual],
        [referenceYear + 1, configuredPermanentCasualDays],
      ]
    );
    assert.deepEqual(
      medicalRows.map((row) => [row.leave_year, Number(row.allocated_days)]),
      [
        [referenceYear, expectedCurrentYearProratedMedical],
        [referenceYear + 1, configuredPermanentMedicalDays],
      ]
    );
  });
});

test("probation monthly rate can be configured to one day", async () => {
  const state = createEmployeeState();
  const previousRate = process.env.PROBATION_CASUAL_LEAVE_PER_MONTH;
  const referenceYear = getSriLankaCalendarYear();
  const joiningDate = `${referenceYear}-01-15`;

  process.env.PROBATION_CASUAL_LEAVE_PER_MONTH = "1";
  try {
    await withMockedEmployeeSql(state, async () => {
      await createEmployee(
        createEmployeeData({
          joining_date: joiningDate,
          designation_history: [
            {
              designation: "Developer",
              employment_type: "Probation",
              effective_from: joiningDate,
              effective_to: null,
              is_present: true,
            },
          ],
        })
      );

      const currentYearCasual = state.balanceInputs.find(
        (balance) =>
          balance.leave_type_id === 2 &&
          balance.leave_year === referenceYear
      );
      assert.equal(Number(currentYearCasual.allocated_days), 11);
    });
  } finally {
    if (previousRate === undefined) {
      delete process.env.PROBATION_CASUAL_LEAVE_PER_MONTH;
    } else {
      process.env.PROBATION_CASUAL_LEAVE_PER_MONTH = previousRate;
    }
  }
});

test("invalid probation monthly rate configuration rolls back employee creation", async () => {
  const state = createEmployeeState();
  const previousRate = process.env.PROBATION_CASUAL_LEAVE_PER_MONTH;
  process.env.PROBATION_CASUAL_LEAVE_PER_MONTH = "0.75";

  try {
    await withMockedEmployeeSql(state, async () => {
      await assert.rejects(
        createEmployee(
          createEmployeeData({
            designation_history: [
              {
                designation: "Developer",
                employment_type: "Probation",
                effective_from: "2026-08-15",
                effective_to: null,
                is_present: true,
              },
            ],
          })
        ),
        (error) => error.code === "INVALID_PROBATION_CASUAL_MONTHLY_RATE"
      );

      assert.equal(state.committed, false);
      assert.equal(state.rolledBack, true);
    });
  } finally {
    if (previousRate === undefined) {
      delete process.env.PROBATION_CASUAL_LEAVE_PER_MONTH;
    } else {
      process.env.PROBATION_CASUAL_LEAVE_PER_MONTH = previousRate;
    }
  }
});

test("unsupported custom and NULL codes do not receive allocations", async () => {
  const state = createEmployeeState({
    leaveTypes: [
      { leave_type_id: 1, leave_type_code: "ANNUAL", max_days: 14, is_active: true },
      { leave_type_id: 3, leave_type_code: "MEDICAL", max_days: 10, is_active: true },
      { leave_type_id: 8, leave_type_code: "SPECIAL", max_days: 99, is_active: true },
      { leave_type_id: 9, leave_type_code: null, max_days: 99, is_active: true },
    ],
  });

  await withMockedEmployeeSql(state, async () => {
    await createEmployee(createEmployeeData());

    assert.equal(
      state.balanceInputs.every((balance) =>
        [1, 3].includes(balance.leave_type_id)
      ),
      true
    );
  });
});

test("zero Medical allocation creates zero-valued balances", async () => {
  const state = createEmployeeState({
    leaveTypes: [
      { leave_type_id: 3, leave_type_code: "MEDICAL", max_days: 0, is_active: true },
    ],
  });

  await withMockedEmployeeSql(state, async () => {
    await createEmployee(createEmployeeData());

    assert.ok(state.balanceInputs.length >= 2);
    assert.ok(
      state.balanceInputs.every(
        (balance) => Number(balance.allocated_days) === 0
      )
    );
  });
});

test("invalid Medical configuration rolls back employee creation", async () => {
  for (const invalidMaxDays of [null, -1, Infinity, "abc", "1.234", undefined]) {
    const state = createEmployeeState({
      leaveTypes: [
        {
          leave_type_id: 3,
          leave_type_code: "MEDICAL",
          max_days: invalidMaxDays,
          is_active: true,
        },
      ],
    });

    await withMockedEmployeeSql(state, async () => {
      await assert.rejects(
        createEmployee(createEmployeeData()),
        (error) => error.code === "INVALID_MEDICAL_MAX_DAYS"
      );

      assert.equal(state.committed, false);
      assert.equal(state.rolledBack, true);
      assert.equal(state.balanceInputs.length, 0);
    });
  }
});

test("missing active Medical configuration rolls back employee creation", async () => {
  const state = createEmployeeState({
    leaveTypes: [
      { leave_type_id: 1, leave_type_code: "ANNUAL", max_days: 14, is_active: true },
      { leave_type_id: 2, leave_type_code: "CASUAL", max_days: 7, is_active: true },
    ],
  });

  await withMockedEmployeeSql(state, async () => {
    await assert.rejects(
      createEmployee(createEmployeeData()),
      (error) => error.code === "MEDICAL_LEAVE_CONFIGURATION_REQUIRED"
    );

    assert.equal(state.committed, false);
    assert.equal(state.rolledBack, true);
  });
});

test("duplicate active Medical configuration rolls back employee creation", async () => {
  const state = createEmployeeState({
    leaveTypes: [
      { leave_type_id: 3, leave_type_code: "MEDICAL", max_days: 10, is_active: true },
      { leave_type_id: 7, leave_type_code: "MEDICAL", max_days: 12, is_active: true },
    ],
  });

  await withMockedEmployeeSql(state, async () => {
    await assert.rejects(
      createEmployee(createEmployeeData()),
      (error) => error.code === "MEDICAL_LEAVE_CONFIGURATION_CONFLICT"
    );

    assert.equal(state.committed, false);
    assert.equal(state.rolledBack, true);
  });
});

test("employee insert failure rolls back", async () => {
  const state = createEmployeeState({ employeeInsertFails: true });

  await withMockedEmployeeSql(state, async () => {
    await assert.rejects(
      createEmployee(createEmployeeData()),
      /Employee insert failed/
    );

    assert.equal(state.rolledBack, true);
    assert.equal(state.committed, false);
  });
});

test("designation-history insertion failure rolls back", async () => {
  const state = createEmployeeState({ historyInsertFails: true });

  await withMockedEmployeeSql(state, async () => {
    await assert.rejects(
      createEmployee(createEmployeeData()),
      /Designation history insert failed/
    );

    assert.equal(state.rolledBack, true);
    assert.equal(state.committed, false);
  });
});

test("overlapping designation history is rejected and rolled back", async () => {
  const state = createEmployeeState();

  await withMockedEmployeeSql(state, async () => {
    await assert.rejects(
      createEmployee(
        createEmployeeData({
          designation_history: [
            {
              designation: "Developer",
              employment_type: "Probation",
              effective_from: "2026-08-15",
              effective_to: "2026-09-30",
              is_present: false,
            },
            {
              designation: "Developer",
              employment_type: "Permanent",
              effective_from: "2026-09-01",
              effective_to: null,
              is_present: true,
            },
          ],
        })
      ),
      (error) => error.code === "EMPLOYMENT_HISTORY_OVERLAP"
    );

    assert.equal(state.committed, false);
    assert.equal(state.rolledBack, true);
    assert.equal(state.historyInputs.length, 0);
  });
});

test("balance insertion failure rolls back", async () => {
  const state = createEmployeeState({ balanceInsertFails: true });

  await withMockedEmployeeSql(state, async () => {
    await assert.rejects(
      createEmployee(createEmployeeData()),
      /Balance insert failed/
    );

    assert.equal(state.rolledBack, true);
    assert.equal(state.committed, false);
  });
});

test("duplicate-safe insertion does not update existing balances", async () => {
  const state = createEmployeeState();
  const referenceYear = getSriLankaCalendarYear();
  const key = `100:2:${referenceYear}`;
  state.existingBalances.set(key, {
    allocated_days: 7,
    carried_forward_days: 2,
    used_days: 3,
  });

  await withMockedEmployeeSql(state, async () => {
    await createEmployee(createEmployeeData());

    const balanceQueries = state.queries.filter((query) =>
      query.includes("LEAVE_EmployeeBalance")
    );
    assert.ok(balanceQueries.length > 0);
    for (const query of balanceQueries) {
      assert.match(query, /IF NOT EXISTS/i);
        assert.match(
          query,
          /FROM\s+LEAVE_EmployeeBalance\s+WITH\s+\(UPDLOCK,\s*HOLDLOCK\)/i
        );
      assert.doesNotMatch(query, /UPDATE\s+LEAVE_EmployeeBalance/i);
    }

    assert.deepEqual(state.existingBalances.get(key), {
      allocated_days: 7,
      carried_forward_days: 2,
      used_days: 3,
    });

    for (const query of balanceQueries) {
      assert.match(
        query,
        /carried_forward_days\s*,?\s*\n?\s*used_days/i
      );
      assert.match(query, /@allocated_days,\s*0,\s*0\s*\n?\s*\)/);
    }
  });
});

test("returned employee and profile-photo shape remain compatible", async () => {
  const state = createEmployeeState();
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);

  await withMockedEmployeeSql(state, async () => {
    const employee = await createEmployee(
      createEmployeeData({ profile_photo: png })
    );

    assert.equal(employee.emp_id, 100);
    assert.equal(employee.emp_code, "EMP001");
    assert.match(employee.profile_photo, /^data:image\/png;base64,/);
  });
});
