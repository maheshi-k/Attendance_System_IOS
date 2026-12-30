import assert from "node:assert/strict";
import test from "node:test";
import sql from "mssql";

import {
  createLeaveType,
  updateLeaveType,
} from "./leaveType.service.js";
import {
  createAddLeaveTypeHandler,
  createUpdateLeaveTypeHandler,
  getLeaveTypeWriteErrorResponse,
} from "../../controllers/leaveType.controller.js";
import {
  mapKnownLeaveTypeCode,
  planKnownLeaveTypeCodeBackfill,
} from "./leaveTypeCode.js";
import {
  createLeaveTypeSchema,
  updateLeaveTypeSchema,
} from "../../validators/leaveType.validator.js";

const withLeaveTypeSqlMock = async (state, callback) => {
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
      state.queries.push({ query, inputs: { ...this.inputs } });

      if (query.includes("SELECT TOP (1) leave_type_id")) {
        const duplicate = state.existingCodes.find(
          (existing) =>
            existing.leave_type_code === this.inputs.leave_type_code &&
            (this.inputs.exclude_leave_type_id == null ||
              existing.leave_type_id !== this.inputs.exclude_leave_type_id)
        );

        return { recordset: duplicate ? [duplicate] : [] };
      }

      if (query.includes("SELECT leave_type_code")) {
        const leaveType =
          state.currentLeaveType?.leave_type_id === this.inputs.leave_type_id
            ? state.currentLeaveType
            : null;

        return {
          recordset: leaveType
            ? [{ leave_type_code: leaveType.leave_type_code }]
            : [],
        };
      }

      if (query.includes("INSERT INTO LEAVE_LeaveType")) {
        state.inserted = {
          leave_type_id: 15,
          leave_type_name: this.inputs.leave_type_name,
          leave_type_code: this.inputs.leave_type_code,
          description: this.inputs.description,
          max_days: this.inputs.max_days,
          is_paid: this.inputs.is_paid,
          carry_forward: this.inputs.carry_forward,
          carry_forward_days: this.inputs.carry_forward_days,
          is_active: this.inputs.is_active,
        };
        return { recordset: [state.inserted] };
      }

      if (query.includes("UPDATE LEAVE_LeaveType")) {
        const current = state.currentLeaveType;
        if (
          this.inputs.update_leave_type_code &&
          this.inputs.leave_type_code == null &&
          current.leave_type_code != null
        ) {
          return { recordset: [] };
        }

        const updated = {
          ...current,
          leave_type_name: this.inputs.leave_type_name,
          description: this.inputs.description,
          max_days: this.inputs.max_days,
          is_paid: this.inputs.is_paid,
          carry_forward: this.inputs.carry_forward,
          carry_forward_days: this.inputs.carry_forward_days,
        };

        if (this.inputs.update_leave_type_code) {
          updated.leave_type_code = this.inputs.leave_type_code;
        }

        state.currentLeaveType = updated;
        state.updateInputs = { ...this.inputs };
        return { recordset: [updated] };
      }

      throw new Error(`Unexpected SQL in leave type test: ${query}`);
    }
  }

  sql.Request = MockRequest;
  try {
    await callback();
  } finally {
    sql.Request = originalRequest;
  }
};

const createLeaveTypeData = (overrides = {}) => ({
  leave_type_name: "Annual Leave",
  leave_type_code: "ANNUAL",
  description: "Annual entitlement",
  max_days: 14,
  is_paid: true,
  carry_forward: false,
  carry_forward_days: null,
  ...overrides,
});

const createMockResponse = () => ({
  statusCode: null,
  body: null,
  status(statusCode) {
    this.statusCode = statusCode;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

test("maps the four known leave types case-insensitively after trimming", () => {
  const leaveTypes = [
    { leave_type_id: 1, leave_type_name: " Annual Leave ", leave_type_code: null },
    { leave_type_id: 2, leave_type_name: "casual leave", leave_type_code: null },
    { leave_type_id: 3, leave_type_name: "MEDICAL LEAVE", leave_type_code: null },
    { leave_type_id: 4, leave_type_name: "No Pay Leave", leave_type_code: null },
  ];

  assert.deepEqual(planKnownLeaveTypeCodeBackfill(leaveTypes), [
    { leave_type_id: 1, leave_type_code: "ANNUAL" },
    { leave_type_id: 2, leave_type_code: "CASUAL" },
    { leave_type_id: 3, leave_type_code: "MEDICAL" },
    { leave_type_id: 4, leave_type_code: "NO_PAY" },
  ]);
});

test("leaves unknown leave type names unmapped", () => {
  assert.equal(mapKnownLeaveTypeCode("Special Leave"), null);
  assert.deepEqual(
    planKnownLeaveTypeCodeBackfill([
      {
        leave_type_id: 9,
        leave_type_name: "Special Leave",
        leave_type_code: null,
      },
    ]),
    []
  );
});

test("preserves existing codes and does not mutate other leave type fields", () => {
  const leaveTypes = [
    {
      leave_type_id: 1,
      leave_type_name: "Annual Leave",
      leave_type_code: "CUSTOM_ANNUAL",
      max_days: 12,
      carry_forward: true,
      is_paid: false,
      is_active: false,
    },
    {
      leave_type_id: 2,
      leave_type_name: "Casual Leave",
      leave_type_code: null,
      max_days: 7,
      carry_forward: false,
      is_paid: true,
      is_active: true,
    },
  ];
  const original = structuredClone(leaveTypes);

  assert.deepEqual(planKnownLeaveTypeCodeBackfill(leaveTypes), [
    { leave_type_id: 2, leave_type_code: "CASUAL" },
  ]);
  assert.deepEqual(leaveTypes, original);
});

test("fails the backfill if multiple leave types map to the same code", () => {
  assert.throws(
    () =>
      planKnownLeaveTypeCodeBackfill([
        {
          leave_type_id: 1,
          leave_type_name: "Annual Leave",
          leave_type_code: null,
        },
        {
          leave_type_id: 2,
          leave_type_name: " annual leave ",
          leave_type_code: null,
        },
      ]),
    /Multiple leave types map to code ANNUAL/
  );
});

test("rejects duplicate codes when creating a leave type", async () => {
  const state = {
    existingCodes: [{ leave_type_id: 1, leave_type_code: "ANNUAL" }],
    queries: [],
  };

  await withLeaveTypeSqlMock(state, async () => {
    await assert.rejects(
      createLeaveType(createLeaveTypeData()),
      (error) => error.code === "LEAVE_TYPE_CODE_CONFLICT"
    );
  });

  assert.equal(
    state.queries.some(({ query }) =>
      query.includes("INSERT INTO LEAVE_LeaveType")
    ),
    false
  );
});

test("rejects invalid codes in create and update validation", () => {
  const invalidCreate = createLeaveTypeSchema.validate(
    createLeaveTypeData({ leave_type_code: "annual" })
  );
  const invalidUpdate = updateLeaveTypeSchema.validate(
    createLeaveTypeData({ leave_type_code: "ANNUAL-LEAVE" })
  );

  assert.ok(invalidCreate.error);
  assert.ok(invalidUpdate.error);
});

test("disallows carry forward in leave type validation", () => {
  const invalidCreate = createLeaveTypeSchema.validate(
    createLeaveTypeData({
      carry_forward: true,
      carry_forward_days: 2,
    })
  );
  const invalidUpdate = updateLeaveTypeSchema.validate(
    createLeaveTypeData({
      carry_forward: true,
      carry_forward_days: 2,
    })
  );

  assert.ok(invalidCreate.error);
  assert.ok(invalidUpdate.error);
});

test("create leave type respects explicit active status", async () => {
  const state = {
    existingCodes: [],
    queries: [],
  };

  await withLeaveTypeSqlMock(state, async () => {
    const created = await createLeaveType(
      createLeaveTypeData({ is_active: false })
    );

    assert.equal(created.is_active, false);
  });
});

test("editing a name without a code leaves the existing code unchanged", async () => {
  const state = {
    existingCodes: [],
    queries: [],
    currentLeaveType: {
      leave_type_id: 1,
      leave_type_name: "Annual Leave",
      leave_type_code: "ANNUAL",
      max_days: 14,
      is_paid: true,
      carry_forward: false,
      carry_forward_days: null,
    },
  };
  const { leave_type_code: _leave_type_code, ...renameData } =
    createLeaveTypeData({ leave_type_name: "Annual Leave - Updated" });

  await withLeaveTypeSqlMock(state, async () => {
    const updated = await updateLeaveType(1, renameData);

    assert.equal(updated.leave_type_name, "Annual Leave - Updated");
    assert.equal(updated.leave_type_code, "ANNUAL");
  });

  assert.equal(state.updateInputs.update_leave_type_code, false);
  assert.match(
    state.queries.find(({ query }) => query.includes("UPDATE LEAVE_LeaveType"))
      .query,
    /ELSE leave_type_code/
  );
});

for (const emptyCode of ["", null]) {
  test(`prevents clearing an existing code with ${JSON.stringify(emptyCode)}`, async () => {
    const state = {
      existingCodes: [],
      queries: [],
      currentLeaveType: {
        leave_type_id: 1,
        leave_type_name: "Annual Leave",
        leave_type_code: "ANNUAL",
      },
    };

    await withLeaveTypeSqlMock(state, async () => {
      await assert.rejects(
        updateLeaveType(
          1,
          createLeaveTypeData({ leave_type_code: emptyCode })
        ),
        (error) => error.code === "LEAVE_TYPE_CODE_CANNOT_CLEAR"
      );
    });

    assert.equal(
      state.queries.some(({ query }) =>
        query.includes("UPDATE LEAVE_LeaveType")
      ),
      false
    );
  });
}

test("allows an unmapped leave type to receive a code", async () => {
  const state = {
    existingCodes: [],
    queries: [],
    currentLeaveType: {
      leave_type_id: 1,
      leave_type_name: "Special Leave",
      leave_type_code: null,
    },
  };

  await withLeaveTypeSqlMock(state, async () => {
    const updated = await updateLeaveType(
      1,
      createLeaveTypeData({
        leave_type_name: "Special Leave",
        leave_type_code: "SPECIAL",
      })
    );

    assert.equal(updated.leave_type_code, "SPECIAL");
  });
});

test("does not allow changing a code to one already assigned elsewhere", async () => {
  const state = {
    existingCodes: [{ leave_type_id: 2, leave_type_code: "CASUAL" }],
    queries: [],
    currentLeaveType: {
      leave_type_id: 1,
      leave_type_name: "Annual Leave",
      leave_type_code: "ANNUAL",
    },
  };

  await withLeaveTypeSqlMock(state, async () => {
    await assert.rejects(
      updateLeaveType(
        1,
        createLeaveTypeData({
          leave_type_code: "CASUAL",
          leave_type_name: "Annual Leave",
        })
      ),
      (error) => error.code === "LEAVE_TYPE_CODE_CONFLICT"
    );
  });

  assert.equal(
    state.queries.some(({ query }) =>
      query.includes("UPDATE LEAVE_LeaveType")
    ),
    false
  );
});

test("maps duplicate-key errors for the code index to HTTP 409", () => {
  for (const number of [2601, 2627]) {
    assert.deepEqual(
      getLeaveTypeWriteErrorResponse(
        {
          number,
          message:
            "Cannot insert duplicate key for index UX_LEAVE_LeaveType_leave_type_code",
        },
        "create"
      ),
      {
        status: 409,
        message: "Leave type code already exists",
      }
    );
  }
});

test("returns a validation response when an assigned code is explicitly cleared", () => {
  assert.deepEqual(
    getLeaveTypeWriteErrorResponse(
      {
        code: "LEAVE_TYPE_CODE_CANNOT_CLEAR",
        message: "An assigned leave type code cannot be cleared",
      },
      "update"
    ),
    {
      status: 400,
      message: "An assigned leave type code cannot be cleared",
    }
  );
});

test("does not map unrelated database errors to leave-type-code conflicts", () => {
  assert.deepEqual(
    getLeaveTypeWriteErrorResponse(
      {
        number: 547,
        message: "The INSERT statement conflicted with a constraint",
      },
      "create"
    ),
    {
      status: 500,
      message: "Failed to create leave type",
    }
  );

  assert.deepEqual(
    getLeaveTypeWriteErrorResponse(
      {
        number: 2601,
        message: "Duplicate key for index UX_OTHER_TABLE",
      },
      "update"
    ),
    {
      status: 500,
      message: "Failed to update leave type",
    }
  );
});

test("addLeaveType returns HTTP 409 for a service code conflict", async (t) => {
  t.mock.method(console, "error", () => {});
  const handler = createAddLeaveTypeHandler(async () => {
    const error = new Error("Leave type code is already assigned");
    error.code = "LEAVE_TYPE_CODE_CONFLICT";
    throw error;
  });
  const response = createMockResponse();

  await handler({ body: createLeaveTypeData() }, response);

  assert.equal(response.statusCode, 409);
  assert.deepEqual(response.body, {
    success: false,
    message: "Leave type code already exists",
  });
});

test("updateLeaveTypeById returns HTTP 400 when the service rejects code clearing", async (t) => {
  t.mock.method(console, "error", () => {});
  const handler = createUpdateLeaveTypeHandler(async () => {
    const error = new Error("An assigned leave type code cannot be cleared");
    error.code = "LEAVE_TYPE_CODE_CANNOT_CLEAR";
    throw error;
  });
  const response = createMockResponse();

  await handler({ params: { id: "1" }, body: {} }, response);

  assert.equal(response.statusCode, 400);
  assert.deepEqual(response.body, {
    success: false,
    message: "An assigned leave type code cannot be cleared",
  });
});

test("addLeaveType maps the named SQL Server code-index duplicate to HTTP 409", async (t) => {
  t.mock.method(console, "error", () => {});
  const handler = createAddLeaveTypeHandler(async () => {
    const error = new Error(
      "Cannot insert duplicate key for index UX_LEAVE_LeaveType_leave_type_code"
    );
    error.number = 2601;
    throw error;
  });
  const response = createMockResponse();

  await handler({ body: createLeaveTypeData() }, response);

  assert.equal(response.statusCode, 409);
  assert.deepEqual(response.body, {
    success: false,
    message: "Leave type code already exists",
  });
});

test("unrelated controller database errors retain generic HTTP 500 handling", async (t) => {
  t.mock.method(console, "error", () => {});
  const handler = createAddLeaveTypeHandler(async () => {
    const error = new Error("Database unavailable");
    error.number = 4060;
    throw error;
  });
  const response = createMockResponse();

  await handler({ body: createLeaveTypeData() }, response);

  assert.equal(response.statusCode, 500);
  assert.deepEqual(response.body, {
    success: false,
    message: "Failed to create leave type",
  });
});
