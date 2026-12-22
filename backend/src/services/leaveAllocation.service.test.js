import assert from "node:assert/strict";
import test from "node:test";

import {
  calculateAnnualLeaveEntitlement,
  calculateCasualLeaveEntitlement,
  calculateMedicalLeaveEntitlement,
  calculateLeaveAllocation,
  generateInitialLeaveBalances,
  validateJoiningDate,
  validateAvailabilityYear,
  validateMedicalMaxDays,
} from "./leaveAllocation.service.js";

test("validates date-only and availability values", () => {
  assert.equal(validateJoiningDate("2026-08-15"), "2026-08-15");
  assert.equal(validateAvailabilityYear(2026), 2026);

  assert.throws(() => validateJoiningDate("2026-02-30"), /Invalid joining date/);
  assert.throws(
    () => validateJoiningDate("2026-08-15T00:00:00Z"),
    /Invalid joining date format/
  );
  assert.throws(
    () => validateJoiningDate("2026-08-15T00:00:00+05:30"),
    /Invalid joining date format/
  );
  assert.throws(
    () => validateJoiningDate(new Date("2026-08-15T00:00:00Z")),
    /Invalid joining date format/
  );
  assert.throws(
    () => validateJoiningDate(null),
    /Invalid joining date format/
  );
  assert.throws(() => validateAvailabilityYear(2026.5), /Availability year/);
});

test("Annual Leave uses the employee joining quarter for availability in 2027", () => {
  assert.equal(
    calculateAnnualLeaveEntitlement("2026-03-31", 2027),
    14
  );
  assert.equal(
    calculateAnnualLeaveEntitlement("2026-04-01", 2027),
    10
  );
  assert.equal(
    calculateAnnualLeaveEntitlement("2026-07-01", 2027),
    7
  );
  assert.equal(
    calculateAnnualLeaveEntitlement("2026-12-31", 2027),
    4
  );
});

test("Annual Leave is available only after it is earned", () => {
  assert.equal(
    calculateAnnualLeaveEntitlement("2026-08-15", 2026),
    0
  );
  assert.equal(
    calculateAnnualLeaveEntitlement("2026-03-10", 2027),
    14
  );
  assert.equal(
    calculateAnnualLeaveEntitlement("2026-08-15", 2027),
    7
  );
});

test("Annual Leave provides 14 days in the second and subsequent years", () => {
  assert.equal(
    calculateAnnualLeaveEntitlement("2026-08-15", 2028),
    14
  );
  assert.equal(
    calculateAnnualLeaveEntitlement("2026-03-10", 2030),
    14
  );
});

test("future joining dates do not generate Annual Leave", () => {
  assert.equal(
    calculateAnnualLeaveEntitlement("2027-01-01", 2026),
    0
  );
});

test("Casual Leave counts completed two-month anniversaries", () => {
  assert.equal(
    calculateCasualLeaveEntitlement("2026-08-15", 2026),
    2
  );
});

test("Casual Leave is capped at seven", () => {
  assert.equal(
    calculateCasualLeaveEntitlement("2026-01-15", 2026),
    5
  );
});

test("Joining on January 1 uses completed two-month periods", () => {
  assert.equal(
    calculateCasualLeaveEntitlement("2026-01-01", 2026),
    5
  );
});

test("Casual month-end anniversaries use the last valid day", () => {
  assert.equal(
    calculateCasualLeaveEntitlement("2026-01-31", 2026),
    5
  );
  assert.equal(
    calculateCasualLeaveEntitlement("2024-01-31", 2024),
    5
  );
});

test("joining late in December produces no first-year Casual Leave", () => {
  assert.equal(
    calculateCasualLeaveEntitlement("2026-12-31", 2026),
    0
  );
  assert.equal(
    calculateCasualLeaveEntitlement("2026-12-15", 2026),
    0
  );
});

test("Casual Leave provides seven days in subsequent years", () => {
  assert.equal(
    calculateCasualLeaveEntitlement("2026-08-15", 2027),
    7
  );
  assert.equal(
    calculateCasualLeaveEntitlement("2026-12-31", 2027),
    7
  );
});

test("future joining dates do not generate Casual Leave", () => {
  assert.equal(
    calculateCasualLeaveEntitlement("2027-01-01", 2026),
    0
  );
});

test("Medical Leave uses configured max_days without proration", () => {
  assert.equal(
    calculateMedicalLeaveEntitlement("2026-08-15", 2026, "14"),
    14
  );
  assert.equal(
    calculateMedicalLeaveEntitlement("2026-12-31", 2027, "14"),
    14
  );
});

test("Medical Leave is independent from Casual Leave", () => {
  assert.equal(
    calculateLeaveAllocation("2026-08-15", "CASUAL", 2026),
    2
  );
  assert.equal(
    calculateLeaveAllocation("2026-08-15", "MEDICAL", 2026, 8),
    8
  );
});

test("Medical zero allocation is valid", () => {
  assert.equal(
    calculateMedicalLeaveEntitlement("2026-01-01", 2026, 0),
    0
  );
  assert.equal(validateMedicalMaxDays("0"), 0);
});

test("Medical max_days is required and must be valid", () => {
  assert.throws(
    () => calculateMedicalLeaveEntitlement("2026-01-01", 2026, undefined),
    (error) => error.code === "INVALID_MEDICAL_MAX_DAYS"
  );
  assert.throws(
    () => calculateMedicalLeaveEntitlement("2026-01-01", 2026, "-1"),
    (error) => error.code === "INVALID_MEDICAL_MAX_DAYS"
  );
  assert.throws(
    () => calculateMedicalLeaveEntitlement("2026-01-01", 2026, "abc"),
    (error) => error.code === "INVALID_MEDICAL_MAX_DAYS"
  );
});

test("Medical Leave is not allocated before the joining year", () => {
  assert.equal(
    calculateMedicalLeaveEntitlement("2027-01-01", 2026, 14),
    0
  );
});

test("No Pay never generates a paid allocation", () => {
  assert.equal(
    calculateLeaveAllocation("2026-08-15", "NO_PAY", 2026),
    0
  );
});

test("unknown leave codes are rejected", () => {
  assert.throws(
    () => calculateLeaveAllocation("2026-01-01", "SPECIAL", 2026),
    (error) => error.code === "UNSUPPORTED_LEAVE_TYPE_CODE"
  );
});

test("invalid joining dates are rejected", () => {
  assert.throws(
    () => calculateAnnualLeaveEntitlement("2026-04-31", 2027),
    /Invalid joining date/
  );
  assert.throws(
    () => calculateCasualLeaveEntitlement("not-a-date", 2026),
    /Invalid joining date/
  );
});

test("initial generation covers only current and next year", () => {
  const leaveTypes = [
    { leave_type_id: 1, leave_type_code: "ANNUAL", max_days: 14, is_active: true },
    { leave_type_id: 2, leave_type_code: "CASUAL", max_days: 7, is_active: true },
    { leave_type_id: 3, leave_type_code: "MEDICAL", max_days: 10, is_active: true },
    { leave_type_id: 4, leave_type_code: "NO_PAY", max_days: 0, is_active: true },
  ];

  const rows = generateInitialLeaveBalances(
    "2026-08-15",
    2026,
    leaveTypes
  );

  assert.deepEqual(
    rows,
    [
      {
        leave_type_id: 1,
        leave_type_code: "ANNUAL",
        leave_year: 2027,
        allocated_days: 7,
      },
      {
        leave_type_id: 2,
        leave_type_code: "CASUAL",
        leave_year: 2026,
        allocated_days: 2,
      },
      {
        leave_type_id: 2,
        leave_type_code: "CASUAL",
        leave_year: 2027,
        allocated_days: 7,
      },
      {
        leave_type_id: 3,
        leave_type_code: "MEDICAL",
        leave_year: 2026,
        allocated_days: 10,
      },
      {
        leave_type_id: 3,
        leave_type_code: "MEDICAL",
        leave_year: 2027,
        allocated_days: 10,
      },
    ]
  );
});

test("initial generation does not create historical or No Pay rows", () => {
  const rows = generateInitialLeaveBalances(
    "2026-08-15",
    2026,
    [
      { leave_type_code: "ANNUAL", max_days: 14 },
      { leave_type_code: "NO_PAY", max_days: 0 },
    ]
  );

  assert.deepEqual(rows, [
    {
      leave_type_code: "ANNUAL",
      leave_year: 2027,
      allocated_days: 7,
    },
  ]);
});

test("initial generation does not allocate to a future employee", () => {
  assert.deepEqual(
    generateInitialLeaveBalances(
      "2027-01-01",
      2026,
      [
        { leave_type_code: "ANNUAL", max_days: 14 },
        { leave_type_code: "CASUAL", max_days: 7 },
        { leave_type_code: "MEDICAL", max_days: 10 },
        { leave_type_code: "NO_PAY", max_days: 0 },
      ]
    ),
    []
  );
});

test("future employee generation validates active Medical max_days first", () => {
  for (const maxDays of [undefined, null, -1, Infinity, "abc", "1.234"]) {
    assert.throws(
      () =>
        generateInitialLeaveBalances(
          "2027-01-01",
          2026,
          [{ leave_type_code: "MEDICAL", max_days: maxDays, is_active: true }]
        ),
      (error) => error.code === "INVALID_MEDICAL_MAX_DAYS"
    );
  }

  assert.deepEqual(
    generateInitialLeaveBalances(
      "2027-01-01",
      2026,
      [{ leave_type_code: "MEDICAL", max_days: 0, is_active: true }]
    ),
    []
  );
});

test("initial generation includes a zero Medical allocation", () => {
  const rows = generateInitialLeaveBalances(
    "2026-08-15",
    2026,
    [{ leave_type_code: "MEDICAL", max_days: 0 }]
  );

  assert.deepEqual(rows, [
    {
      leave_type_code: "MEDICAL",
      leave_year: 2026,
      allocated_days: 0,
    },
    {
      leave_type_code: "MEDICAL",
      leave_year: 2027,
      allocated_days: 0,
    },
  ]);
});

test("initial generation rejects inactive or unsupported leave types consistently", () => {
  assert.deepEqual(
    generateInitialLeaveBalances(
      "2026-08-15",
      2026,
      [{ leave_type_code: "SPECIAL", max_days: 5, is_active: false }]
    ),
    []
  );

  assert.throws(
    () =>
      generateInitialLeaveBalances(
        "2026-08-15",
        2026,
        [{ leave_type_code: "SPECIAL", max_days: 5, is_active: true }]
      ),
    (error) => error.code === "UNSUPPORTED_LEAVE_TYPE_CODE"
  );
});
