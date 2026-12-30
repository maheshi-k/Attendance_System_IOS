import assert from "node:assert/strict";
import test from "node:test";
import sql from "mssql";

import {
  calculateApprovalWorkingDays,
  calculatePendingWorkingDaysForYear,
  calculateWorkingDays,
  getWorkingDaysByYear,
  approveLeaveRequest,
  createLeaveRequest,
  deleteLeaveRequest,
  rejectLeaveRequest,
  updateLeaveRequest,
} from "./leaveRequest.service.js";
import {
  addPendingDaysToBalance,
  getLeaveBalancesWithPendingDays,
  getPendingDaysForYear,
} from "./leavePending.service.js";
import {
  getActiveHolidayDates,
  normalizeDate,
} from "./leaveHoliday.service.js";
import { getEmployeeLeaveBalances } from "./leaveBalance.service.js";
import { getMyLeaveSummary } from "./leaveManage.service.js";
import { createLeaveRequestSchema } from "../../validators/leaveRequest.validator.js";

const withMockedSql = async (state, callback) => {
  const originalRequest = sql.Request;
  const originalTransaction = sql.Transaction;

  class MockTransaction {
    async begin() {
      state.snapshot = {
        request: { ...state.request },
        history: [...state.history],
      };
    }

    async commit() {
      state.committed = true;
    }

    async rollback() {
      state.rolledBack = true;
      state.request = state.snapshot.request;
      state.history = state.snapshot.history;
    }
  }

  class MockRequest {
    constructor() {
      this.inputs = {};
    }

    input(name, _type, value) {
      this.inputs[name] = value;
      return this;
    }

    async query(query) {
      if (query.includes("FROM LEAVE_Request lr WITH (UPDLOCK, HOLDLOCK)")) {
        state.lockedWithRequiredHints = true;
        return {
          recordset: state.request
            ? [
                {
                  leave_request_id: state.request.leave_request_id,
                  emp_id: state.request.emp_id,
                  status: state.request.status,
                  supervisor_id: state.request.supervisor_id,
                },
              ]
            : [],
        };
      }

      if (query.includes("UPDATE LEAVE_Request")) {
        state.updateRequiresPendingStatus = query.includes(
          "AND status = 'Pending'"
        );
        state.requestUpdates++;

        if (state.request?.status !== "Pending") {
          return { recordset: [] };
        }

        state.request = {
          ...state.request,
          status: "Rejected",
          action_by: this.inputs.action_by,
          action_at: "2026-12-11T00:00:00.000Z",
          comment: this.inputs.comment,
        };

        return { recordset: [{ ...state.request }] };
      }

      if (query.includes("INSERT INTO LEAVE_RequestHistory")) {
        if (state.failHistoryInsert) {
          throw new Error("History insert failed");
        }

        state.history.push({
          leave_request_id: this.inputs.leave_request_id,
          action: this.inputs.action,
          action_by: this.inputs.action_by,
          comments: this.inputs.comments,
        });
        return { recordset: [] };
      }

      if (query.includes("UPDATE LEAVE_EmployeeBalance")) {
        state.balanceUpdates++;
        return { recordset: [] };
      }

      throw new Error(`Unexpected SQL in rejection test: ${query}`);
    }
  }

  sql.Request = MockRequest;
  sql.Transaction = MockTransaction;

  try {
    await callback();
  } finally {
    sql.Request = originalRequest;
    sql.Transaction = originalTransaction;
  }
};

const createRejectionState = (status = "Pending") => ({
  request: {
    leave_request_id: 42,
    emp_id: 100,
    status,
    supervisor_id: 200,
  },
  history: [],
  requestUpdates: 0,
  balanceUpdates: 0,
  committed: false,
  rolledBack: false,
  failHistoryInsert: false,
});

const createDeletionState = (status = "Pending") => ({
  request: {
    leave_request_id: 42,
    emp_id: 100,
    status,
    is_active: true,
    leave_type_id: 4,
    start_date: "2026-12-31",
    end_date: "2027-01-02",
    duration_mode: "date_range",
    day_type: null,
    half_day_period: null,
    total_days: 2,
    reason: "Personal matter",
    action_by: null,
    action_at: null,
    comment: null,
    created_at: "2026-12-01T00:00:00.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
  },
  requestSoftDeleted: 0,
  committed: false,
  rolledBack: false,
});

const withDeleteSqlMock = async (state, callback) => {
  const originalRequest = sql.Request;
  const originalTransaction = sql.Transaction;

  class MockTransaction {
    async begin() {}
    async commit() {
      state.committed = true;
    }
    async rollback() {
      state.rolledBack = true;
    }
  }

  class MockRequest {
    constructor() {
      this.inputs = {};
    }

    input(name, _type, value) {
      this.inputs[name] = value;
      return this;
    }

    async query(query) {
      if (query.includes("FROM LEAVE_Request lr WITH (UPDLOCK, HOLDLOCK)")) {
        return {
          recordset: state.request ? [state.request] : [],
        };
      }

      if (query.includes("UPDATE LEAVE_Request")) {
        if (state.request?.status !== "Pending" || !state.request?.is_active) {
          return { rowsAffected: [0], recordset: [] };
        }

        state.requestSoftDeleted++;
        state.request = {
          ...state.request,
          is_active: false,
        };
        return { rowsAffected: [1], recordset: [] };
      }

      throw new Error(`Unexpected SQL in deletion test: ${query}`);
    }
  }

  sql.Request = MockRequest;
  sql.Transaction = MockTransaction;

  try {
    await callback();
  } finally {
    sql.Request = originalRequest;
    sql.Transaction = originalTransaction;
  }
};

const createLeaveFlowState = (overrides = {}) => ({
  employee: { emp_id: 100, is_active: true },
  leaveType: {
    leave_type_id: 4,
    leave_type_name: "No Pay Leave",
    leave_type_code: "NO_PAY",
    max_days: 0,
    is_paid: false,
    carry_forward: false,
    carry_forward_days: null,
    is_active: true,
  },
  request: {
    leave_request_id: 42,
    emp_id: 100,
    leave_type_id: 4,
    start_date: "2026-12-31",
    end_date: "2027-01-04",
    status: "Pending",
    is_active: true,
    supervisor_id: 200,
  },
  balance: null,
  holidays: [],
  queries: [],
  balanceLookups: 0,
  balanceUpdates: 0,
  historyActions: [],
  requestUpdates: 0,
  insertedRequest: false,
  overlappingRequests: [],
  committed: false,
  rolledBack: false,
  balanceLookupEmpIds: [],
  expectedBalanceLookupEmpId: null,
  ...overrides,
});

const withLeaveFlowSqlMock = async (state, callback) => {
  const originalRequest = sql.Request;
  const originalTransaction = sql.Transaction;

  class MockTransaction {
    async begin() {}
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

      if (query.includes("FROM LEAVE_HolidayCalendar")) {
        return {
          recordset: state.holidays.map((holiday_date) => ({ holiday_date })),
        };
      }

      if (
        query.includes("FROM EMP_Emp e") &&
        query.includes("supervisor.email_1 AS supervisor_email")
      ) {
        return { recordset: [state.employee] };
      }

      if (query.includes("FROM LEAVE_LeaveType") && query.includes("leave_type_code")) {
        return { recordset: [state.leaveType] };
      }

      if (
        query.includes("FROM LEAVE_Request lr") &&
        query.includes("lt.leave_type_code")
      ) {
        return {
          recordset: [
            {
              leave_request_id: state.request.leave_request_id,
              emp_id: state.request.emp_id,
              leave_type_id: state.request.leave_type_id,
              start_date: state.request.start_date,
              end_date: state.request.end_date,
              status: state.request.status,
              leave_type_name: state.leaveType.leave_type_name,
              leave_type_code: state.leaveType.leave_type_code,
              max_days: state.leaveType.max_days,
              is_paid: state.leaveType.is_paid,
            },
          ],
        };
      }

      if (query.includes("FROM LEAVE_EmployeeBalance WITH (UPDLOCK, HOLDLOCK)")) {
        state.balanceLookups++;
        state.balanceLookupEmpIds.push(this.inputs.emp_id);

        if (
          state.expectedBalanceLookupEmpId !== null &&
          this.inputs.emp_id !== state.expectedBalanceLookupEmpId
        ) {
          return {
            recordset: [],
          };
        }

        return {
          recordset: state.balance ? [state.balance] : [],
        };
      }

      if (
        query.includes("FROM LEAVE_Request lr WITH (UPDLOCK, HOLDLOCK)")
      ) {
        return {
          recordset: state.request
            ? [
                {
                  leave_request_id: state.request.leave_request_id,
                  emp_id: state.request.emp_id,
                  leave_type_id: state.request.leave_type_id,
                  start_date: state.request.start_date,
                  end_date: state.request.end_date,
                  total_days: state.request.total_days,
                  status: state.request.status,
                  is_active: state.request.is_active,
                  supervisor_id: state.request.supervisor_id,
                },
              ]
            : [],
        };
      }

      if (query.includes("status IN ('Pending', 'Approved')")) {
        return {
          recordset: state.overlappingRequests.filter((leaveRequest) => {
            const overlapsRange =
              leaveRequest.start_date <= this.inputs.end_date &&
              leaveRequest.end_date >= this.inputs.start_date;
            const sameEmployee = leaveRequest.emp_id === this.inputs.emp_id;
            const isNotExcluded =
              this.inputs.exclude_leave_request_id == null ||
              leaveRequest.leave_request_id !==
                this.inputs.exclude_leave_request_id;
            return overlapsRange && sameEmployee && isNotExcluded;
          }),
        };
      }

      if (
        query.includes("FROM LEAVE_Request") &&
        query.includes("status = 'Pending'")
      ) {
        return { recordset: [] };
      }

      if (query.includes("INSERT INTO LEAVE_RequestHistory")) {
        let action = this.inputs.action;
        if (!action && query.includes("Submitted")) {
          action = "Submitted";
        } else if (!action && query.includes("Edited")) {
          action = "Edited";
        } else if (!action && query.includes("Approved")) {
          action = "Approved";
        }
        state.historyActions.push(action);
        return { recordset: [] };
      }

      if (query.includes("INSERT INTO LEAVE_Request")) {
        state.insertedRequest = true;
        return {
          recordset: [
            {
              leave_request_id: 42,
              emp_id: this.inputs.emp_id,
              leave_type_id: this.inputs.leave_type_id,
              start_date: this.inputs.start_date,
              end_date: this.inputs.end_date,
              total_days: this.inputs.total_days,
              reason: this.inputs.reason,
              status: "Pending",
            },
          ],
        };
      }

      if (
        query.includes("UPDATE LEAVE_Request") &&
        query.includes("OUTPUT")
      ) {
        state.requestUpdates++;
        if (state.request.status !== "Pending") {
          return { recordset: [] };
        }
        const isApproveFlow = query.includes("status = 'Approved'");
        state.request = {
          ...state.request,
          status: isApproveFlow ? "Approved" : "Pending",
          action_by: this.inputs.action_by,
        };
        return { recordset: [{ ...state.request }] };
      }

      if (query.includes("UPDATE LEAVE_EmployeeBalance")) {
        state.balanceUpdates++;
        return { rowsAffected: [1], recordset: [] };
      }

      throw new Error(`Unexpected SQL in leave flow test: ${query}`);
    }
  }

  sql.Request = MockRequest;
  sql.Transaction = MockTransaction;

  try {
    await callback();
  } finally {
    sql.Request = originalRequest;
    sql.Transaction = originalTransaction;
  }
};

const withBalanceSqlMock = async (state, callback) => {
  const originalRequest = sql.Request;

  class MockRequest {
    constructor(executor) {
      this.executor = executor;
      this.inputs = {};
      state.executors.push(executor ?? null);
    }

    input(name, _type, value) {
      this.inputs[name] = value;
      return this;
    }

    async query(query) {
      state.queries.push(query);

      if (query.includes("FROM LEAVE_HolidayCalendar")) {
        return { recordset: state.holidays };
      }

      if (query.includes("FROM EMP_Emp e")) {
        return { recordset: state.employees };
      }

      if (query.includes("FROM LEAVE_LeaveType")) {
        return { recordset: state.leaveTypes };
      }

      if (query.includes("FROM LEAVE_EmployeeBalance")) {
        const activeOnly = query.includes("lt.is_active = 1");
        const sourceRows = query.includes("leave_balance_id")
          ? state.employeeBalances
          : state.balances;
        const rows = sourceRows
          .filter((balance) => !activeOnly || balance.is_active)
          .map(({ is_active, ...balance }) => balance);

        if (query.includes("-- Individual leave balances")) {
          return {
            recordsets: [
              rows,
              [{ approved_requests: 3, pending_requests: 2 }],
            ],
          };
        }

        return { recordset: rows };
      }

      if (query.includes("FROM EMP_DesignationHistory")) {
        return { recordset: state.designationHistory };
      }

      if (query.includes("FROM LEAVE_Request")) {
        if (query.includes("COUNT(CASE WHEN status = 'Approved' THEN 1 END)")) {
          return {
            recordset: [{ approved_requests: 3, pending_requests: 2 }],
          };
        }

        state.yearRanges.push({
          year_start: this.inputs.year_start,
          year_end: this.inputs.year_end,
        });
        const requestedStatus = query.includes("status = 'Approved'")
          ? "Approved"
          : "Pending";
        state.pendingStatusFilterUsed = requestedStatus === "Pending";
        const rows = state.requests.filter((leaveRequest) => {
          const overlapsYear =
            leaveRequest.start_date < this.inputs.year_end &&
            leaveRequest.end_date >= this.inputs.year_start;
          const isNotExcluded =
            this.inputs.exclude_request_id == null ||
            leaveRequest.leave_request_id !==
              this.inputs.exclude_request_id;

          return (
            leaveRequest.emp_id === this.inputs.emp_id &&
            (this.inputs.leave_type_id == null ||
              leaveRequest.leave_type_id === this.inputs.leave_type_id) &&
            leaveRequest.status === requestedStatus &&
            overlapsYear &&
            isNotExcluded
          );
        });

        return { recordset: rows };
      }

      throw new Error(`Unexpected SQL in balance test: ${query}`);
    }
  }

  sql.Request = MockRequest;

  try {
    await callback();
  } finally {
    sql.Request = originalRequest;
  }
};

const withHolidaySqlMock = async (holidayRows, callback) => {
  const originalRequest = sql.Request;
  const state = { query: "", inputs: {}, executor: null };

  class MockRequest {
    constructor(executor) {
      state.executor = executor ?? null;
    }

    input(name, _type, value) {
      state.inputs[name] = value;
      return this;
    }

    async query(query) {
      state.query = query;
      const activeOnly = query.includes("is_active = 1");
      const distinctDates = query.includes("SELECT DISTINCT");
      let rows = holidayRows.filter((row) => {
        const inRange =
          row.holiday_date >= state.inputs.start_date &&
          row.holiday_date <= state.inputs.end_date;

        return inRange && (!activeOnly || row.is_active);
      });

      if (distinctDates) {
        rows = [
          ...new Map(rows.map((row) => [row.holiday_date, row])).values(),
        ];
      }

      return {
        recordset: rows.map(({ holiday_date }) => ({ holiday_date })),
      };
    }
  }

  sql.Request = MockRequest;

  try {
    await callback(state);
  } finally {
    sql.Request = originalRequest;
  }
};

const createBalanceState = () => ({
  employees: [
    {
      emp_id: 12,
      emp_code: "EMP012",
      first_name: "Test",
      last_name: "User",
      joining_date: "2025-01-01",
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
      max_carry_forward_days: 0,
    },
  ],
  employeeBalances: [
    {
      leave_balance_id: 1,
      emp_id: 12,
      leave_type_id: 1,
      leave_year: 2026,
      allocated_days: 10,
      carried_forward_days: 0,
      used_days: 3,
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    },
  ],
  designationHistory: [],
  balances: [
    {
      leave_type_id: 1,
      leave_type_name: "Annual Leave",
      leave_year: 2026,
      allocated_days: 10,
      carried_forward_days: 0,
      used_days: 3,
      is_active: true,
    },
    {
      leave_type_id: 2,
      leave_type_name: "Inactive Test Leave",
      leave_year: 2026,
      allocated_days: 5,
      carried_forward_days: 0,
      used_days: 0,
      is_active: false,
    },
  ],
  holidays: [
    { holiday_date: "2026-03-03" },
    { holiday_date: "2026-03-03" },
  ],
  requests: [
    {
      leave_request_id: 70,
      emp_id: 12,
      leave_type_id: 1,
      start_date: "2026-03-02",
      end_date: "2026-03-04",
      status: "Pending",
    },
    {
      leave_request_id: 71,
      emp_id: 12,
      leave_type_id: 1,
      start_date: "2026-03-02",
      end_date: "2026-03-04",
      status: "Approved",
    },
    {
      leave_request_id: 72,
      emp_id: 12,
      leave_type_id: 1,
      start_date: "2026-03-02",
      end_date: "2026-03-04",
      status: "Rejected",
    },
  ],
  queries: [],
  yearRanges: [],
  executors: [],
  pendingStatusFilterUsed: false,
});

test("counts an ordinary Monday-Friday range", () => {
  assert.equal(calculateWorkingDays("2026-03-02", "2026-03-06"), 5);
});

test("normalizes the API's ISO date-only input without a timezone shift", () => {
  const { error, value } = createLeaveRequestSchema.validate({
    leave_type_id: 1,
    start_date: "2026-03-02",
    end_date: "2026-03-02",
  });

  assert.ifError(error);
  assert.equal(value.start_date.toISOString(), "2026-03-02T00:00:00.000Z");
  assert.equal(normalizeDate(value.start_date), "2026-03-02");
});

test("excludes Saturdays and Sundays", () => {
  assert.equal(calculateWorkingDays("2026-03-07", "2026-03-08"), 0);
});

test("excludes an active Poya date loaded from the holiday calendar", async () => {
  const holidayRows = [
    {
      holiday_date: "2026-03-04",
      holiday_type: "Poya",
      is_active: true,
    },
  ];

  await withHolidaySqlMock(holidayRows, async (state) => {
    const holidays = await getActiveHolidayDates(
      "2026-03-02",
      "2026-03-06"
    );

    assert.equal(calculateWorkingDays("2026-03-02", "2026-03-06", holidays), 4);
    assert.match(state.query, /WHERE is_active = 1/);
    assert.match(state.query, /holiday_date >= @start_date/);
    assert.match(state.query, /holiday_date <= @end_date/);
  });
});

test("excludes an active Mercantile date loaded from the holiday calendar", async () => {
  const holidayRows = [
    {
      holiday_date: "2026-03-05",
      holiday_type: "Mercantile",
      is_active: true,
    },
  ];

  await withHolidaySqlMock(holidayRows, async () => {
    const holidays = await getActiveHolidayDates(
      "2026-03-02",
      "2026-03-06"
    );

    assert.equal(calculateWorkingDays("2026-03-02", "2026-03-06", holidays), 4);
  });
});

test("excludes one date with both active holiday classifications only once", async () => {
  const holidayRows = [
    {
      holiday_date: "2026-03-04",
      holiday_type: "Poya",
      is_active: true,
    },
    {
      holiday_date: "2026-03-04",
      holiday_type: "Mercantile",
      is_active: true,
    },
  ];

  await withHolidaySqlMock(holidayRows, async (state) => {
    const holidays = await getActiveHolidayDates(
      "2026-03-02",
      "2026-03-06"
    );

    assert.match(state.query, /SELECT DISTINCT/);
    assert.equal(holidays.size, 1);
    assert.equal(calculateWorkingDays("2026-03-02", "2026-03-06", holidays), 4);
  });
});

test("excludes multiple active holidays in the same date range", async () => {
  const holidayRows = [
    {
      holiday_date: "2026-03-03",
      holiday_type: "Poya",
      is_active: true,
    },
    {
      holiday_date: "2026-03-05",
      holiday_type: "Mercantile",
      is_active: true,
    },
  ];

  await withHolidaySqlMock(holidayRows, async () => {
    const holidays = await getActiveHolidayDates(
      "2026-03-02",
      "2026-03-06"
    );

    assert.equal(calculateWorkingDays("2026-03-02", "2026-03-06", holidays), 3);
  });
});

test("ignores inactive holiday records", async () => {
  const holidayRows = [
    {
      holiday_date: "2026-03-04",
      holiday_type: "Poya",
      is_active: false,
    },
  ];

  await withHolidaySqlMock(holidayRows, async (state) => {
    const holidays = await getActiveHolidayDates(
      "2026-03-02",
      "2026-03-06"
    );

    assert.match(state.query, /WHERE is_active = 1/);
    assert.equal(holidays.size, 0);
    assert.equal(calculateWorkingDays("2026-03-02", "2026-03-06", holidays), 5);
  });
});

test("excludes Mercantile holidays", () => {
  assert.equal(
    calculateWorkingDays("2026-03-02", "2026-03-06", new Set(["2026-03-03"])),
    4
  );
});

test("excludes Poya holidays", () => {
  assert.equal(
    calculateWorkingDays("2026-03-02", "2026-03-06", new Set(["2026-03-04"])),
    4
  );
});

test("does not create a replacement holiday for a Saturday holiday", () => {
  assert.equal(
    calculateWorkingDays("2026-03-06", "2026-03-09", new Set(["2026-03-07"])),
    2
  );
});

test("excludes a date with multiple holiday classifications only once", () => {
  assert.equal(
    calculateWorkingDays("2026-03-02", "2026-03-04", [
      "2026-03-03",
      "2026-03-03",
    ]),
    2
  );
});

test("counts ranges spanning two months", () => {
  assert.equal(calculateWorkingDays("2026-07-31", "2026-08-03"), 2);
});

test("splits a December-January range and excludes a January holiday", () => {
  const holidays = new Set(["2027-01-01"]);

  assert.deepEqual(
    getWorkingDaysByYear("2026-12-31", "2027-01-04", holidays),
    [
      { leave_year: 2026, total_days: 1 },
      { leave_year: 2027, total_days: 1 },
    ]
  );
});

test("pending requests use holiday-aware working days for their year overlap", () => {
  assert.equal(
    calculatePendingWorkingDaysForYear(
      [{ start_date: "2026-12-31", end_date: "2027-01-04" }],
      2027,
      new Set(["2027-01-01"])
    ),
    1
  );
});

test("creation totals and approval yearly totals use the same holiday calculation", () => {
  const holidays = new Set(["2027-01-01"]);
  const startDate = "2026-12-31";
  const endDate = "2027-01-04";
  const yearlyTotal = getWorkingDaysByYear(
    startDate,
    endDate,
    holidays
  ).reduce((total, item) => total + item.total_days, 0);

  assert.equal(
    yearlyTotal,
    calculateWorkingDays(startDate, endDate, holidays)
  );
});

test("approval recalculates the total when a holiday was added after submission", () => {
  const submittedTotal = calculateWorkingDays("2026-03-02", "2026-03-06");
  const approval = calculateApprovalWorkingDays(
    "2026-03-02",
    "2026-03-06",
    new Set(["2026-03-03"])
  );

  assert.equal(submittedTotal, 5);
  assert.equal(approval.totalDays, 4);
});

test("approval recalculates the total when a holiday was removed after submission", () => {
  const submittedTotal = calculateWorkingDays(
    "2026-03-02",
    "2026-03-06",
    new Set(["2026-03-03"])
  );
  const approval = calculateApprovalWorkingDays(
    "2026-03-02",
    "2026-03-06",
    new Set()
  );

  assert.equal(submittedTotal, 4);
  assert.equal(approval.totalDays, 5);
});

test("approval rejects a recalculated range with zero working days", () => {
  assert.throws(
    () =>
      calculateApprovalWorkingDays(
        "2026-03-02",
        "2026-03-02",
        new Set(["2026-03-02"])
      ),
    /contains no working days/
  );
});

test("approval total equals the sum of yearly balance deductions", () => {
  const approval = calculateApprovalWorkingDays(
    "2026-12-31",
    "2027-01-04",
    new Set(["2027-01-01"])
  );
  const deductionsTotal = approval.yearlyDays.reduce(
    (total, item) => total + item.total_days,
    0
  );

  assert.equal(approval.totalDays, deductionsTotal);
  assert.equal(approval.totalDays, 2);
});

test("rejects a pending request and records history in the transaction", async () => {
  const state = createRejectionState();

  await withMockedSql(state, async () => {
    const result = await rejectLeaveRequest(42, "Insufficient coverage", {
      emp_id: 200,
      role_id: 1,
    });

    assert.equal(result.status, "Rejected");
    assert.equal(result.action_by, 200);
    assert.equal(result.comment, "Insufficient coverage");
    assert.equal(state.history.length, 1);
    assert.equal(state.history[0].action, "Rejected");
    assert.equal(state.committed, true);
    assert.equal(state.rolledBack, false);
    assert.equal(state.lockedWithRequiredHints, true);
    assert.equal(state.updateRequiresPendingStatus, true);
    assert.equal(state.balanceUpdates, 0);
  });
});

test("does not reject an already approved or rejected request", async () => {
  for (const status of ["Approved", "Rejected"]) {
    const state = createRejectionState(status);

    await withMockedSql(state, async () => {
      await assert.rejects(
        rejectLeaveRequest(42, "Not applicable", {
          emp_id: 200,
          role_id: 1,
        }),
        new RegExp(`already ${status}`)
      );

      assert.equal(state.request.status, status);
      assert.equal(state.requestUpdates, 0);
      assert.equal(state.history.length, 0);
      assert.equal(state.rolledBack, true);
      assert.equal(state.committed, false);
    });
  }
});

test("prevents a supervisor from rejecting an unassigned employee request", async () => {
  const state = createRejectionState();

  await withMockedSql(state, async () => {
    await assert.rejects(
      rejectLeaveRequest(42, "Not assigned", {
        emp_id: 201,
        role_id: 2,
      }),
      /assigned to you/
    );

    assert.equal(state.request.status, "Pending");
    assert.equal(state.requestUpdates, 0);
    assert.equal(state.history.length, 0);
    assert.equal(state.rolledBack, true);
    assert.equal(state.committed, false);
  });
});

test("rolls back request rejection if history insertion fails", async () => {
  const state = createRejectionState();
  state.failHistoryInsert = true;

  await withMockedSql(state, async () => {
    await assert.rejects(
      rejectLeaveRequest(42, "Rejected", {
        emp_id: 200,
        role_id: 1,
      }),
      /History insert failed/
    );

    assert.equal(state.request.status, "Pending");
    assert.equal(state.history.length, 0);
    assert.equal(state.rolledBack, true);
    assert.equal(state.committed, false);
    assert.equal(state.balanceUpdates, 0);
  });
});

test("deletes a pending leave request owned by the employee", async () => {
  const state = createDeletionState("Pending");

  await withDeleteSqlMock(state, async () => {
    const result = await deleteLeaveRequest(42, {
      emp_id: 100,
    });

    assert.equal(result.leave_request_id, 42);
    assert.equal(state.requestSoftDeleted, 1);
    assert.equal(state.committed, true);
    assert.equal(state.rolledBack, false);
  });
});

test("prevents deleting non-pending leave requests", async () => {
  for (const status of ["Approved", "Rejected"]) {
    const state = createDeletionState(status);

    await withDeleteSqlMock(state, async () => {
      await assert.rejects(
        deleteLeaveRequest(42, { emp_id: 100 }),
        new RegExp(`already ${status}`)
      );

      assert.equal(state.requestSoftDeleted, 0);
      assert.equal(state.committed, false);
      assert.equal(state.rolledBack, true);
    });
  }
});

test("No Pay submission succeeds without a balance row", async () => {
  const state = createLeaveFlowState();

  await withLeaveFlowSqlMock(state, async () => {
    const result = await createLeaveRequest(
      {
        leave_type_id: 4,
        start_date: "2026-12-31",
        end_date: "2027-01-04",
        reason: "Personal matter",
      },
      { emp_id: 100 }
    );

    assert.equal(result.status, "Pending");
    assert.equal(state.balanceLookups, 0);
    assert.equal(state.insertedRequest, true);
    assert.equal(state.historyActions[0], "Submitted");
    assert.equal(state.committed, true);
    assert.equal(state.rolledBack, false);
  });
});

test("admin can create leave request for another employee", async () => {
  const state = createLeaveFlowState();

  await withLeaveFlowSqlMock(state, async () => {
    const result = await createLeaveRequest(
      {
        emp_id: 205,
        leave_type_id: 4,
        start_date: "2026-12-31",
        end_date: "2027-01-04",
        reason: "Planned leave",
      },
      { emp_id: 100, role_id: 1 }
    );

    assert.equal(result.emp_id, 205);
    assert.equal(state.insertedRequest, true);
    assert.equal(state.committed, true);
  });
});

test("admin submission validates target employee balance eligibility", async () => {
  const state = createLeaveFlowState({
    leaveType: {
      leave_type_id: 1,
      leave_type_name: "Annual Leave",
      leave_type_code: "ANNUAL",
      max_days: 14,
      is_paid: true,
      carry_forward: false,
      carry_forward_days: null,
      is_active: true,
    },
    balance: {
      allocated_days: 14,
      carried_forward_days: 0,
      used_days: 0,
    },
    expectedBalanceLookupEmpId: 205,
  });

  await withLeaveFlowSqlMock(state, async () => {
    const result = await createLeaveRequest(
      {
        emp_id: 205,
        leave_type_id: 1,
        start_date: "2026-03-03",
        end_date: "2026-03-03",
        reason: "Annual entitlement check",
      },
      { emp_id: 100, role_id: 1 }
    );

    assert.equal(result.emp_id, 205);
    assert.equal(state.balanceLookups, 1);
    assert.deepEqual(state.balanceLookupEmpIds, [205]);
    assert.equal(state.insertedRequest, true);
    assert.equal(state.committed, true);
  });
});

test("non-admin cannot create leave request for another employee", async () => {
  const state = createLeaveFlowState();

  await withLeaveFlowSqlMock(state, async () => {
    await assert.rejects(
      createLeaveRequest(
        {
          emp_id: 205,
          leave_type_id: 4,
          start_date: "2026-12-31",
          end_date: "2027-01-04",
        },
        { emp_id: 100, role_id: 2 }
      ),
      /only create leave requests for yourself/
    );

    assert.equal(state.insertedRequest, false);
    assert.equal(state.committed, false);
  });
});

test("No Pay submission still rejects invalid and zero-working-day ranges", async () => {
  const invalidRangeState = createLeaveFlowState();
  await withLeaveFlowSqlMock(invalidRangeState, async () => {
    await assert.rejects(
      createLeaveRequest(
        {
          leave_type_id: 4,
          start_date: "2026-03-06",
          end_date: "2026-03-05",
        },
        { emp_id: 100 }
      ),
      /Invalid leave date range/
    );
    assert.equal(invalidRangeState.insertedRequest, false);
    assert.equal(invalidRangeState.committed, false);
  });

  const weekendState = createLeaveFlowState();
  await withLeaveFlowSqlMock(weekendState, async () => {
    await assert.rejects(
      createLeaveRequest(
        {
          leave_type_id: 4,
          start_date: "2026-03-07",
          end_date: "2026-03-08",
        },
        { emp_id: 100 }
      ),
      /contains no working days/
    );
    assert.equal(weekendState.insertedRequest, false);
  });
});

test("paid leave request is rejected when employee has zero available balance", async () => {
  const state = createLeaveFlowState({
    leaveType: {
      leave_type_id: 1,
      leave_type_name: "Annual Leave",
      leave_type_code: "ANNUAL",
      max_days: 14,
      is_paid: true,
      carry_forward: false,
      carry_forward_days: null,
      is_active: true,
    },
    balance: {
      allocated_days: 0,
      carried_forward_days: 0,
      used_days: 0,
    },
  });

  await withLeaveFlowSqlMock(state, async () => {
    await assert.rejects(
      createLeaveRequest(
        {
          leave_type_id: 1,
          start_date: "2026-03-03",
          end_date: "2026-03-03",
          reason: "Annual leave request",
        },
        { emp_id: 100, role_id: 3 }
      ),
      /Insufficient leave balance/
    );

    assert.equal(state.insertedRequest, false);
    assert.equal(state.committed, false);
    assert.equal(state.rolledBack, true);
  });
});

test("misconfigured annual leave code does not bypass balance validation", async () => {
  const state = createLeaveFlowState({
    leaveType: {
      leave_type_id: 1,
      leave_type_name: "Annual Leave",
      leave_type_code: "NO_PAY",
      max_days: 14,
      is_paid: true,
      carry_forward: false,
      carry_forward_days: null,
      is_active: true,
    },
    balance: {
      allocated_days: 0,
      carried_forward_days: 0,
      used_days: 0,
    },
  });

  await withLeaveFlowSqlMock(state, async () => {
    await assert.rejects(
      createLeaveRequest(
        {
          leave_type_id: 1,
          start_date: "2026-03-03",
          end_date: "2026-03-03",
          reason: "Annual leave request",
        },
        { emp_id: 100, role_id: 3 }
      ),
      /Insufficient leave balance/
    );

    assert.equal(state.insertedRequest, false);
    assert.equal(state.committed, false);
    assert.equal(state.rolledBack, true);
  });
});

test("editing a pending request records an Edited history action", async () => {
  const state = createLeaveFlowState();
  state.request.total_days = 2;

  await withLeaveFlowSqlMock(state, async () => {
    const result = await updateLeaveRequest(
      42,
      {
        leave_type_id: 4,
        start_date: "2026-12-31",
        end_date: "2027-01-04",
        reason: "Changed schedule",
      },
      { emp_id: 100 }
    );

    assert.equal(result.status, "Pending");
    assert.equal(state.requestUpdates, 1);
    assert.equal(state.historyActions.at(-1), "Edited");
    assert.equal(state.committed, true);
    assert.equal(state.rolledBack, false);
  });
});

test("create leave request rejects overlapping pending or approved dates", async () => {
  for (const status of ["Pending", "Approved"]) {
    const state = createLeaveFlowState({
      overlappingRequests: [
        {
          leave_request_id: 99,
          emp_id: 100,
          start_date: "2026-12-31",
          end_date: "2027-01-04",
          status,
        },
      ],
    });

    await withLeaveFlowSqlMock(state, async () => {
      await assert.rejects(
        createLeaveRequest(
          {
            leave_type_id: 4,
            start_date: "2026-12-31",
            end_date: "2027-01-04",
            reason: "Overlap test",
          },
          { emp_id: 100 }
        ),
        /overlapping leave request already exists/i
      );

      assert.equal(state.insertedRequest, false);
      assert.equal(state.committed, false);
      assert.equal(state.rolledBack, true);
    });
  }
});

test("update leave request rejects overlapping pending or approved dates", async () => {
  for (const status of ["Pending", "Approved"]) {
    const state = createLeaveFlowState({
      leaveType: {
        leave_type_id: 1,
        leave_type_name: "Annual Leave",
        leave_type_code: "ANNUAL",
        max_days: 14,
        is_paid: true,
        carry_forward: false,
        carry_forward_days: null,
        is_active: true,
      },
      balance: {
        allocated_days: 14,
        carried_forward_days: 0,
        used_days: 0,
      },
      overlappingRequests: [
        {
          leave_request_id: 77,
          emp_id: 100,
          start_date: "2026-12-31",
          end_date: "2027-01-04",
          status,
        },
      ],
    });

    await withLeaveFlowSqlMock(state, async () => {
      await assert.rejects(
        updateLeaveRequest(
          42,
          {
            leave_type_id: 1,
            start_date: "2026-12-31",
            end_date: "2027-01-04",
            reason: "Overlap test",
          },
          { emp_id: 100 }
        ),
        /overlapping leave request already exists/i
      );

      assert.equal(state.requestUpdates, 0);
      assert.equal(state.committed, false);
      assert.equal(state.rolledBack, true);
    });
  }
});

test("No Pay approval succeeds cross-year without balance lookup or update", async () => {
  const state = createLeaveFlowState();

  await withLeaveFlowSqlMock(state, async () => {
    const result = await approveLeaveRequest(42, {
      emp_id: 200,
      role_id: 1,
    });

    assert.equal(result.status, "Approved");
    assert.equal(state.balanceLookups, 0);
    assert.equal(state.balanceUpdates, 0);
    assert.equal(state.requestUpdates, 1);
    assert.equal(state.historyActions[0], "Approved");
    assert.equal(state.committed, true);
    assert.equal(state.rolledBack, false);
  });
});

test("No Pay approval does not bypass supervisor authorization", async () => {
  const state = createLeaveFlowState();
  state.request.supervisor_id = 201;

  await withLeaveFlowSqlMock(state, async () => {
    await assert.rejects(
      approveLeaveRequest(42, {
        emp_id: 200,
        role_id: 2,
      }),
      /assigned to you/
    );

    assert.equal(state.requestUpdates, 0);
    assert.equal(state.balanceLookups, 0);
    assert.equal(state.balanceUpdates, 0);
    assert.equal(state.committed, false);
  });
});

test("Annual, Casual, and Medical submissions retain balance validation", async (t) => {
  for (const code of ["ANNUAL", "CASUAL", "MEDICAL"]) {
    await t.test(code, async () => {
      const state = createLeaveFlowState({
        leaveType: {
          leave_type_id: 1,
          leave_type_name: `${code} Leave`,
          leave_type_code: code,
          max_days: 14,
          is_paid: true,
          carry_forward: false,
          carry_forward_days: null,
          is_active: true,
        },
        balance: {
          allocated_days: 14,
          carried_forward_days: 0,
          used_days: 0,
        },
      });

      await withLeaveFlowSqlMock(state, async () => {
        await createLeaveRequest(
          {
            leave_type_id: 1,
            start_date: "2026-12-31",
            end_date: "2027-01-04",
          },
          { emp_id: 100 }
        );

        assert.equal(state.balanceLookups, 2);
        assert.equal(state.insertedRequest, true);
      });
    });
  }
});

test("Annual, Casual, and Medical approvals retain balance deductions", async (t) => {
  for (const code of ["ANNUAL", "CASUAL", "MEDICAL"]) {
    await t.test(code, async () => {
      const state = createLeaveFlowState({
        leaveType: {
          leave_type_id: 1,
          leave_type_name: `${code} Leave`,
          leave_type_code: code,
          max_days: 14,
          is_paid: true,
          carry_forward: false,
          carry_forward_days: null,
          is_active: true,
        },
        request: {
          leave_request_id: 42,
          emp_id: 100,
          leave_type_id: 1,
          start_date: "2026-12-31",
          end_date: "2027-01-04",
          total_days: 2,
          status: "Pending",
          supervisor_id: 200,
        },
        balance: {
          allocated_days: 14,
          carried_forward_days: 0,
          used_days: 0,
        },
      });

      await withLeaveFlowSqlMock(state, async () => {
        await approveLeaveRequest(42, {
          emp_id: 200,
          role_id: 1,
        });

        assert.equal(state.balanceLookups, 2);
        assert.equal(state.balanceUpdates, 2);
        assert.equal(state.committed, true);
      });
    });
  }
});

test("pending requests reduce available balance but not remaining balance", () => {
  assert.deepEqual(
    addPendingDaysToBalance(
      {
        allocated_days: 10,
        carried_forward_days: 2,
        used_days: 3,
      },
      4
    ),
    {
      allocated_days: 10,
      carried_forward_days: 2,
      used_days: 3,
      pending_days: 4,
      remaining_balance: 9,
      available_days: 5,
    }
  );
});

test("approved and rejected requests do not contribute to pending days", () => {
  assert.equal(
    calculatePendingWorkingDaysForYear(
      [
        {
          start_date: "2026-03-02",
          end_date: "2026-03-02",
          status: "Pending",
        },
        {
          start_date: "2026-03-03",
          end_date: "2026-03-04",
          status: "Approved",
        },
        {
          start_date: "2026-03-05",
          end_date: "2026-03-06",
          status: "Rejected",
        },
      ],
      2026
    ),
    1
  );
});

test("cross-year pending requests contribute only working days in each year", () => {
  const pendingRequest = [
    {
      start_date: "2026-12-31",
      end_date: "2027-01-04",
      status: "Pending",
    },
  ];
  const holidays = new Set(["2027-01-01"]);

  assert.equal(
    calculatePendingWorkingDaysForYear(pendingRequest, 2026, holidays),
    1
  );
  assert.equal(
    calculatePendingWorkingDaysForYear(pendingRequest, 2027, holidays),
    1
  );
});

test("pending-day query supports transactions and excludes the approving request", async () => {
  const state = createBalanceState();
  const executor = { transaction: true };
  state.requests.push({
    leave_request_id: 73,
    emp_id: 12,
    leave_type_id: 1,
    start_date: "2026-03-05",
    end_date: "2026-03-05",
    status: "Pending",
  });

  await withBalanceSqlMock(state, async () => {
    const pendingDays = await getPendingDaysForYear({
      executor,
      emp_id: 12,
      leave_type_id: 1,
      leave_year: 2026,
      holidayDates: new Set(["2026-03-03"]),
      excludeRequestId: 70,
    });

    assert.equal(pendingDays, 1);
    assert.equal(state.executors[0], executor);
    assert.equal(state.pendingStatusFilterUsed, true);
  });
});

test("pending-day query uses the exclusive next-year boundary for numeric and string years", async (t) => {
  for (const leave_year of [2026, "2026"]) {
    await t.test(`leave_year ${JSON.stringify(leave_year)}`, async () => {
      const state = createBalanceState();

      await withBalanceSqlMock(state, async () => {
        await getPendingDaysForYear({
          emp_id: 12,
          leave_type_id: 1,
          leave_year,
          holidayDates: new Set(),
        });
      });

      assert.deepEqual(state.yearRanges, [
        { year_start: "2026-01-01", year_end: "2027-01-01" },
      ]);
    });
  }
});

test("pending-day query rejects invalid calendar years before querying", async () => {
  const state = createBalanceState();

  await withBalanceSqlMock(state, async () => {
    await assert.rejects(
      getPendingDaysForYear({
        emp_id: 12,
        leave_type_id: 1,
        leave_year: "2026x",
        holidayDates: new Set(),
      }),
      {
        name: "RangeError",
        message: "leave_year must be an integer between 1900 and 9998",
      }
    );
  });

  assert.deepEqual(state.yearRanges, []);
  assert.deepEqual(state.queries, []);
});

test("balance endpoints use the same holiday-aware pending calculation", async () => {
  const state = createBalanceState();

  await withBalanceSqlMock(state, async () => {
    const employeeBalances = await getEmployeeLeaveBalances(12, 2026);
    const summary = await getMyLeaveSummary(12, 2026);

    assert.deepEqual(
      employeeBalances.map((balance) => ({
        leave_type_id: balance.leave_type_id,
        pending_days: balance.pending_days,
        remaining_balance: balance.remaining_balance,
        available_days: balance.available_days,
      })),
      [
        {
          leave_type_id: 1,
          pending_days: 2,
          remaining_balance: 8,
          available_days: 6,
        },
      ]
    );
    assert.deepEqual(
      summary.balances.map((balance) => ({
        leave_type_id: balance.leave_type_id,
        pending_days: balance.pending_days,
      })),
      employeeBalances.map((balance) => ({
        leave_type_id: balance.leave_type_id,
        pending_days: balance.pending_days,
      }))
    );
    assert.equal(summary.approved_requests, 3);
    assert.equal(summary.pending_requests, 2);
    assert.equal(
      state.queries.some(
        (query) => query.includes("FROM LEAVE_EmployeeBalance")
      ),
      true
    );
  });
});
