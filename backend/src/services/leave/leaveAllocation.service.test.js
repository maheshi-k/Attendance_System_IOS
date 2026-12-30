import assert from "node:assert/strict";
import test from "node:test";

import {
  calculateAnnualLeaveEntitlement,
  calculateCasualLeaveEntitlement,
  calculateMedicalLeaveEntitlement,
  calculateLeaveAllocation,
  calculateProbationCasualLeaveEntitlement,
  calculateEmploymentBasedLeaveAllocation,
  generateInitialLeaveBalances,
  processEmployeeEmploymentHistory,
  validateJoiningDate,
  validateAvailabilityYear,
  validateMedicalMaxDays,
} from "./leaveAllocation.service.js";

const probationHistory = (effectiveFrom, effectiveTo) => [
  {
    designation: "Developer",
    employment_type: "Probation",
    effective_from: effectiveFrom,
    effective_to: effectiveTo,
  },
];

test("probation Casual Leave accrues 0.5 day per completed month", () => {
  assert.equal(
    calculateProbationCasualLeaveEntitlement(
      probationHistory("2025-01-15", "2025-02-15"),
      "2025-02-15"
    ),
    0.5
  );
  assert.equal(
    calculateProbationCasualLeaveEntitlement(
      probationHistory("2025-01-15", "2025-04-15"),
      "2025-04-15"
    ),
    1.5
  );
  assert.equal(
    calculateProbationCasualLeaveEntitlement(
      probationHistory("2025-01-15", "2025-07-15"),
      "2025-07-15"
    ),
    3
  );
});

test("probation Casual Leave excludes incomplete months and short periods", () => {
  assert.equal(
    calculateProbationCasualLeaveEntitlement(
      probationHistory("2025-01-15", "2025-03-14"),
      "2025-03-14"
    ),
    0.5
  );
  assert.equal(
    calculateProbationCasualLeaveEntitlement(
      probationHistory("2025-01-15", "2025-02-14"),
      "2025-02-14"
    ),
    0
  );
});

test("probation Casual Leave clamps month-end anniversaries", () => {
  assert.equal(
    calculateProbationCasualLeaveEntitlement(
      probationHistory("2025-01-31", "2025-02-28"),
      "2025-02-28"
    ),
    0.5
  );
  assert.equal(
    calculateProbationCasualLeaveEntitlement(
      probationHistory("2025-01-31", "2025-03-30"),
      "2025-03-30"
    ),
    0.5
  );
  assert.equal(
    calculateProbationCasualLeaveEntitlement(
      probationHistory("2025-01-31", "2025-03-31"),
      "2025-03-31"
    ),
    1
  );
});

test("probation Casual Leave stops at the probation end date", () => {
  assert.equal(
    calculateProbationCasualLeaveEntitlement(
      probationHistory("2025-01-15", "2025-03-15"),
      "2025-12-31"
    ),
    1
  );
});

test("probation ending on Permanent confirmation does not count another month", () => {
  const history = [
    ...probationHistory("2025-10-10", "2026-04-10"),
    {
      designation: "Developer",
      employment_type: "Permanent",
      effective_from: "2026-04-10",
      effective_to: null,
    },
  ];

  assert.equal(
    calculateProbationCasualLeaveEntitlement(history, "2026-12-31"),
    3
  );
});

test("adjacent probation designation records accrue without resetting months", () => {
  const history = [
    ...probationHistory("2025-01-15", "2025-02-01"),
    {
      designation: "Senior Developer",
      employment_type: "Probation",
      effective_from: "2025-02-01",
      effective_to: "2025-03-15",
    },
  ];

  assert.equal(
    calculateProbationCasualLeaveEntitlement(history, "2025-03-15"),
    1
  );
});

test("ongoing probation accrues only through the evaluation date", () => {
  assert.equal(
    calculateProbationCasualLeaveEntitlement(
      probationHistory("2025-01-15", null),
      "2025-04-14"
    ),
    1
  );
});

test("probation Casual Leave rejects invalid dates", () => {
  assert.throws(
    () =>
      calculateProbationCasualLeaveEntitlement(
        probationHistory("2025-02-30", null),
        "2025-03-30"
      ),
    /effective_from/
  );
  assert.throws(
    () =>
      calculateProbationCasualLeaveEntitlement(
        probationHistory("2025-01-01", null),
        "2025-02-30"
      ),
    /Invalid evaluation date/
  );
});

test("overlapping probation records are rejected instead of double-counted", () => {
  const history = [
    ...probationHistory("2025-01-01", "2025-04-01"),
    {
      designation: "Senior Developer",
      employment_type: "Probation",
      effective_from: "2025-03-01",
      effective_to: "2025-05-01",
    },
  ];

  assert.throws(
    () => calculateProbationCasualLeaveEntitlement(history, "2025-05-01"),
    /periods overlap/
  );
});

test("processes probation-only employment history", () => {
  const result = processEmployeeEmploymentHistory([
    {
      designation: "Developer",
      employment_type: "Probation",
      effective_from: "2025-10-10",
      effective_to: null,
    },
  ]);

  assert.equal(result.records.length, 1);
  assert.equal(result.probationPeriods.length, 1);
  assert.equal(result.permanentPeriods.length, 0);
  assert.equal(result.permanentLeaveCalculationBaseDate, null);
});

test("processes probation followed by permanent employment at a shared boundary", () => {
  const result = processEmployeeEmploymentHistory([
    {
      designation: "Developer",
      employment_type: "Permanent",
      effective_from: "2026-10-10",
      effective_to: null,
    },
    {
      designation: "Developer",
      employment_type: "Probation",
      effective_from: "2025-10-10",
      effective_to: "2026-10-10",
    },
  ]);

  assert.deepEqual(
    result.records.map((record) => record.employment_type),
    ["Probation", "Permanent"]
  );
  assert.equal(result.permanentLeaveCalculationBaseDate, "2026-10-10");
});

test("preserves permanent periods across designation changes", () => {
  const result = processEmployeeEmploymentHistory([
    {
      designation: "Senior Developer",
      employment_type: "Permanent",
      effective_from: "2026-04-01",
      effective_to: null,
    },
    {
      designation: "Developer",
      employment_type: "Permanent",
      effective_from: "2025-01-01",
      effective_to: "2026-04-01",
    },
  ]);

  assert.deepEqual(
    result.permanentPeriods.map((record) => record.designation),
    ["Developer", "Senior Developer"]
  );
  assert.equal(result.records.length, 2);
  assert.equal(result.permanentLeaveCalculationBaseDate, "2025-01-01");
});

test("uses the first permanent period when no probation history exists", () => {
  const result = processEmployeeEmploymentHistory([
    {
      designation: "Developer",
      employment_type: "Permanent",
      effective_from: "2024-06-15",
      effective_to: null,
    },
  ]);

  assert.equal(result.probationPeriods.length, 0);
  assert.equal(result.permanentLeaveCalculationBaseDate, "2024-06-15");
});

test("treats a null effective_to date as an ongoing period", () => {
  const result = processEmployeeEmploymentHistory([
    {
      designation: "Developer",
      employment_type: "Permanent",
      effective_from: new Date("2025-01-01T00:00:00.000Z"),
      effective_to: null,
    },
  ]);

  assert.equal(result.records[0].effective_from, "2025-01-01");
  assert.equal(result.records[0].effective_to, null);
});

test("rejects invalid employment dates and reversed periods", () => {
  assert.throws(
    () =>
      processEmployeeEmploymentHistory([
        {
          designation: "Developer",
          employment_type: "Probation",
          effective_from: "2025-02-30",
          effective_to: null,
        },
      ]),
    /effective_from/
  );

  assert.throws(
    () =>
      processEmployeeEmploymentHistory([
        {
          designation: "Developer",
          employment_type: "Probation",
          effective_from: "2025-10-10",
          effective_to: "2025-10-09",
        },
      ]),
    /precedes/
  );
});

test("rejects overlapping employment periods", () => {
  assert.throws(
    () =>
      processEmployeeEmploymentHistory([
        {
          designation: "Developer",
          employment_type: "Probation",
          effective_from: "2025-10-10",
          effective_to: "2026-10-11",
        },
        {
          designation: "Developer",
          employment_type: "Permanent",
          effective_from: "2026-10-10",
          effective_to: null,
        },
      ]),
    /periods overlap/
  );
});

test("rejects missing and unsupported employment types", () => {
  const baseRecord = {
    designation: "Developer",
    effective_from: "2025-01-01",
    effective_to: null,
  };

  assert.throws(
    () => processEmployeeEmploymentHistory([baseRecord]),
    /employment type/
  );
  assert.throws(
    () =>
      processEmployeeEmploymentHistory([
        { ...baseRecord, employment_type: "Contract" },
      ]),
    /employment type/
  );
});

const employmentLeaveTypes = [
  { leave_type_id: 1, leave_type_code: "ANNUAL", max_days: 14, is_active: true },
  { leave_type_id: 2, leave_type_code: "CASUAL", max_days: 7, is_active: true },
  { leave_type_id: 3, leave_type_code: "MEDICAL", max_days: 10, is_active: true },
  { leave_type_id: 4, leave_type_code: "NO_PAY", max_days: 0, is_active: true },
];

test("employment-based Probation entitlement with no completed month", () => {
  const result = calculateEmploymentBasedLeaveAllocation(
    "2025-01-20",
    probationHistory("2025-12-20", null),
    2025,
    employmentLeaveTypes,
    "2025-12-31"
  );

  assert.equal(result.annual_leave, 0);
  assert.equal(result.casual_leave, 0);
  assert.equal(result.medical_leave, 0);
  assert.equal(result.no_pay_leave, 0);
});

test("employment-based Probation entitlement with one completed month", () => {
  const result = calculateEmploymentBasedLeaveAllocation(
    "2025-01-15",
    probationHistory("2025-01-15", null),
    2025,
    employmentLeaveTypes,
    "2025-02-15"
  );

  assert.equal(result.casual_leave, 0.5);
  assert.equal(result.probation_casual_leave, 0.5);
  assert.equal(result.permanent_casual_leave, 0);
});

test("employment-based Probation entitlement with multiple completed months", () => {
  const result = calculateEmploymentBasedLeaveAllocation(
    "2025-01-15",
    probationHistory("2025-01-15", null),
    2025,
    employmentLeaveTypes,
    "2025-04-15"
  );

  assert.equal(result.casual_leave, 1.5);
});

test("employment-based Probation entitlement supports one day monthly rate", () => {
  const result = calculateEmploymentBasedLeaveAllocation({
    joiningDate: "2025-01-15",
    employmentHistory: probationHistory("2025-01-15", null),
    targetYear: 2025,
    leaveTypes: employmentLeaveTypes,
    evaluationDate: "2025-04-15",
    probationCasualMonthlyRate: 1,
  });

  assert.equal(result.casual_leave, 3);
  assert.equal(result.probation_casual_leave, 3);
});

test("employment-based Probation entitlement rejects unsupported monthly rates", () => {
  assert.throws(
    () =>
      calculateEmploymentBasedLeaveAllocation({
        joiningDate: "2025-01-15",
        employmentHistory: probationHistory("2025-01-15", null),
        targetYear: 2025,
        leaveTypes: employmentLeaveTypes,
        evaluationDate: "2025-04-15",
        probationCasualMonthlyRate: 0.75,
      }),
    (error) => error.code === "INVALID_PROBATION_CASUAL_MONTHLY_RATE"
  );
});

test("employment-based Probation entitlement spans December and January", () => {
  const result = calculateEmploymentBasedLeaveAllocation(
    "2025-10-31",
    probationHistory("2025-12-31", null),
    2026,
    employmentLeaveTypes,
    "2026-01-31"
  );

  assert.equal(result.casual_leave, 0.5);
});

test("employment-based Permanent employee receives full configured Casual entitlement", () => {
  const result = calculateEmploymentBasedLeaveAllocation(
    "2024-01-15",
    [{
    designation: "Developer",
    employment_type: "Permanent",
    effective_from: "2024-06-15",
    effective_to: null,
    }],
    2026,
    employmentLeaveTypes,
    "2026-12-31"
  );

  assert.equal(result.casual_leave, 7);
  assert.equal(result.permanent_casual_leave, 7);
  assert.equal(result.probation_casual_leave, 0);
});

test("employment-based Permanent Annual Leave uses confirmation date", () => {
  const result = calculateEmploymentBasedLeaveAllocation(
    "2024-01-15",
    [{
    designation: "Developer",
    employment_type: "Permanent",
    effective_from: "2025-08-15",
    effective_to: null,
    }],
    2026,
    employmentLeaveTypes,
    "2026-12-31"
  );

  assert.equal(result.permanent_leave_calculation_base_date, "2025-08-15");
  assert.equal(result.annual_leave, 14);
});

test("employment-based Permanent employee receives configured Medical entitlement", () => {
  const result = calculateEmploymentBasedLeaveAllocation(
    "2024-01-15",
    [{
    designation: "Developer",
    employment_type: "Permanent",
    effective_from: "2024-06-15",
    effective_to: null,
    }],
    2026,
    employmentLeaveTypes,
    "2026-12-31"
  );

  assert.equal(result.medical_leave, 7);
});

test("employment-based transition keeps Probation and Permanent Casual entitlements separate", () => {
  const result = calculateEmploymentBasedLeaveAllocation(
    "2025-10-10",
    [
    {
      designation: "Developer",
      employment_type: "Probation",
      effective_from: "2025-10-10",
      effective_to: "2026-04-10",
    },
    {
      designation: "Developer",
      employment_type: "Permanent",
      effective_from: "2026-04-10",
      effective_to: null,
    },
    ],
    2026,
    employmentLeaveTypes,
    "2026-12-31"
  );

  assert.equal(result.probation_casual_leave, 2);
  assert.equal(result.permanent_casual_leave, 4.67);
  assert.equal(result.casual_leave, 4.67);
  assert.equal(result.permanent_leave_calculation_base_date, "2026-04-10");
});

test("employment-based Permanent calculation ignores later designation changes", () => {
  const result = calculateEmploymentBasedLeaveAllocation(
    "2023-01-01",
    [
    {
      designation: "Developer",
      employment_type: "Permanent",
      effective_from: "2025-04-01",
      effective_to: "2026-04-01",
    },
    {
      designation: "Senior Developer",
      employment_type: "Permanent",
      effective_from: "2026-04-01",
      effective_to: null,
    },
    ],
    2026,
    employmentLeaveTypes,
    "2026-12-31"
  );

  assert.equal(result.permanent_leave_calculation_base_date, "2025-04-01");
  assert.equal(result.annual_leave, 14);
});

test("employment-based Annual Leave in permanent-start year follows quarter mapping", () => {
  const result = calculateEmploymentBasedLeaveAllocation(
    "2024-01-15",
    [{
      designation: "Developer",
      employment_type: "Permanent",
      effective_from: "2026-08-20",
      effective_to: null,
    }],
    2026,
    employmentLeaveTypes,
    "2026-12-31"
  );

  assert.equal(result.annual_leave, 7);
});

test("employment-based Casual and Medical in permanent-start year are prorated", () => {
  const result = calculateEmploymentBasedLeaveAllocation(
    "2024-01-15",
    [{
      designation: "Developer",
      employment_type: "Permanent",
      effective_from: "2026-07-01",
      effective_to: null,
    }],
    2026,
    employmentLeaveTypes,
    "2026-12-31"
  );

  assert.equal(result.casual_leave, 3.5);
  assert.equal(result.medical_leave, 3.5);
});

test("employment-based calculation rejects missing or unresolved history", () => {
  assert.throws(
    () => calculateEmploymentBasedLeaveAllocation(
    "2025-01-01",
    [],
    2026,
    employmentLeaveTypes,
    "2026-12-31"
    ),
    /Employment history is required/
  );
  assert.throws(
    () => calculateEmploymentBasedLeaveAllocation(
    "2025-01-01",
    [{
      designation: "Developer",
      employment_type: null,
      effective_from: "2025-01-01",
      effective_to: null,
    }],
    2026,
    employmentLeaveTypes,
    "2026-12-31"
    ),
    /employment type/
  );
});

test("employment-based No Pay always allocates zero", () => {
  const result = calculateEmploymentBasedLeaveAllocation(
    "2025-01-15",
    probationHistory("2025-01-15", null),
    2026,
    employmentLeaveTypes,
    "2026-12-31"
  );

  assert.equal(result.no_pay_leave, 0);
});

test("employment-based results differ for different target years", () => {
  const history = probationHistory("2025-01-15", null);
  const year2025 = calculateEmploymentBasedLeaveAllocation(
    "2025-01-15",
    history,
    2025,
    employmentLeaveTypes,
    "2025-12-31"
  );
  const year2026 = calculateEmploymentBasedLeaveAllocation(
    "2025-01-15",
    history,
    2026,
    employmentLeaveTypes,
    "2026-12-31"
  );

  assert.equal(year2025.casual_leave, 5.5);
  assert.equal(year2026.casual_leave, 6);
});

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
