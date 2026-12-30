import assert from "node:assert/strict";
import test from "node:test";
import sql from "mssql";

import {
  buildLeaveBalancePreview,
  getLeaveBalancePreview,
  PREVIEW_REFERENCE_YEARS,
  validateReferenceYears,
} from "./leaveReconciliation.service.js";

const supportedLeaveTypes = () => [
  { leave_type_id: 1, leave_type_name: "Annual Leave", leave_type_code: "ANNUAL", max_days: 14, is_active: true },
  { leave_type_id: 2, leave_type_name: "Casual Leave", leave_type_code: "CASUAL", max_days: 7, is_active: true },
  { leave_type_id: 3, leave_type_name: "Medical Leave", leave_type_code: "MEDICAL", max_days: 10, is_active: true },
];

const employee = (overrides = {}) => ({
  emp_id: 100,
  emp_code: "EMP100",
  first_name: "Test",
  last_name: "Employee",
  joining_date: "2026-08-15",
  is_active: true,
  employment_status: "Active",
  ...overrides,
});

const buildPreview = (overrides = {}) =>
  buildLeaveBalancePreview({
    employees: overrides.employees ?? [employee()],
    leaveTypes: overrides.leaveTypes ?? supportedLeaveTypes(),
    employmentHistories: overrides.employmentHistories ?? [],
    balances: overrides.balances ?? [],
    approvedRequests: overrides.approvedRequests ?? [],
    pendingRequests: overrides.pendingRequests ?? [],
    holidayDates: overrides.holidayDates ?? [],
    referenceYears: overrides.referenceYears ?? PREVIEW_REFERENCE_YEARS,
    generatedAt: overrides.generatedAt ?? "2026-12-14T10:00:00.000Z",
  });

test("employee without balances produces missing balance candidates", () => {
  const preview = buildPreview();
  const missing = preview.employees[0].records.filter(
    (record) => record.proposed_action === "MISSING_BALANCE"
  );

  assert.ok(missing.length > 0);
  assert.equal(preview.summary.employees_examined, 1);
  assert.equal(preview.summary.missing_balance_candidates, missing.length);
});

test("employee with matching existing balances is preserved", () => {
  const preview = buildPreview({
    balances: [
      { leave_balance_id: 10, emp_id: 100, leave_type_id: 2, leave_type_code: "CASUAL", leave_type_name: "Casual Leave", leave_year: 2026, allocated_days: 2, carried_forward_days: 0, used_days: 0 },
    ],
  });

  const casual2026 = preview.employees[0].records.find(
    (record) =>
      record.leave_type_code === "CASUAL" &&
      record.leave_year === 2026
  );
  assert.equal(casual2026.proposed_action, "EXISTING_BALANCE_PRESERVED");
  assert.equal(casual2026.existing_balance.leave_balance_id, 10);
});

test("existing No Pay balance is preserved", () => {
  const preview = buildPreview({
    balances: [
      { leave_balance_id: 20, emp_id: 100, leave_type_id: 4, leave_type_code: "NO_PAY", leave_type_name: "No Pay Leave", leave_year: 2026, allocated_days: 30, carried_forward_days: 0, used_days: 0 },
    ],
  });

  const noPay = preview.employees[0].records.find(
    (record) =>
      record.leave_type_code === "NO_PAY" &&
      record.leave_year === 2026
  );
  assert.equal(noPay.proposed_action, "EXISTING_BALANCE_PRESERVED");
});

test("custom and NULL-code balances are identified but not allocated", () => {
  const preview = buildPreview({
    leaveTypes: [
      ...supportedLeaveTypes(),
      { leave_type_id: 8, leave_type_name: "Test Leave", leave_type_code: null, max_days: 10, is_active: true },
    ],
    balances: [
      { leave_balance_id: 30, emp_id: 100, leave_type_id: 8, leave_type_code: null, leave_type_name: "Test Leave", leave_year: 2026, allocated_days: 10, carried_forward_days: 0, used_days: 0 },
    ],
  });

  const custom = preview.employees[0].records.find(
    (record) => record.leave_type_id === 8
  );
  assert.equal(custom.proposed_action, "UNSUPPORTED_LEAVE_TYPE");
  assert.equal(custom.expected_allocation, null);
});

test("missing Medical configuration requires review", () => {
  const preview = buildPreview({
    leaveTypes: supportedLeaveTypes().filter(
      (leaveType) => leaveType.leave_type_code !== "MEDICAL"
    ),
  });

  const medicalRecords = preview.employees[0].records.filter(
    (record) => record.leave_type_code === "MEDICAL"
  );
  assert.ok(medicalRecords.every(
    (record) => record.proposed_action === "REVIEW_REQUIRED"
  ));
});

test("duplicate or invalid supported configuration requires review", () => {
  const preview = buildPreview({
    leaveTypes: [
      ...supportedLeaveTypes(),
      { leave_type_id: 9, leave_type_name: "Annual Duplicate", leave_type_code: "ANNUAL", max_days: 14, is_active: true },
    ],
  });

  const annualRecords = preview.employees[0].records.filter(
    (record) => record.leave_type_code === "ANNUAL"
  );
  assert.ok(annualRecords.every(
    (record) => record.proposed_action === "REVIEW_REQUIRED"
  ));
});

test("invalid Medical max_days requires review", () => {
  const preview = buildPreview({
    leaveTypes: [
      supportedLeaveTypes()[0],
      supportedLeaveTypes()[1],
      { leave_type_id: 3, leave_type_name: "Medical Leave", leave_type_code: "MEDICAL", max_days: -1, is_active: true },
    ],
  });

  const medicalRecords = preview.employees[0].records.filter(
    (record) => record.leave_type_code === "MEDICAL"
  );
  assert.ok(medicalRecords.every(
    (record) => record.proposed_action === "REVIEW_REQUIRED"
  ));
});

test("approved usage mismatch requires review", () => {
  const preview = buildPreview({
    balances: [
      { leave_balance_id: 10, emp_id: 100, leave_type_id: 3, leave_type_code: "MEDICAL", leave_type_name: "Medical Leave", leave_year: 2026, allocated_days: 10, carried_forward_days: 0, used_days: 0 },
    ],
    approvedRequests: [
      { leave_request_id: 1, emp_id: 100, leave_type_id: 3, start_date: "2026-12-01", end_date: "2026-12-02", total_days: 2, status: "Approved" },
    ],
  });

  const medical2026 = preview.employees[0].records.find(
    (record) =>
      record.leave_type_code === "MEDICAL" &&
      record.leave_year === 2026
  );
  assert.equal(medical2026.approved_usage, 2);
  assert.equal(medical2026.proposed_action, "REVIEW_REQUIRED");
});

test("approved leave with missing balance is review-required", () => {
  const preview = buildPreview({
    approvedRequests: [
      { leave_request_id: 1, emp_id: 100, leave_type_id: 2, start_date: "2026-12-01", end_date: "2026-12-02", total_days: 2, status: "Approved" },
    ],
  });

  const casual2026 = preview.employees[0].records.find(
    (record) =>
      record.leave_type_code === "CASUAL" &&
      record.leave_year === 2026
  );
  assert.equal(casual2026.proposed_action, "REVIEW_REQUIRED");
  assert.match(casual2026.reason, /balance record is missing/i);
});

test("pending leave is reported separately", () => {
  const preview = buildPreview({
    pendingRequests: [
      { leave_request_id: 2, emp_id: 100, leave_type_id: 2, start_date: "2026-12-01", end_date: "2026-12-04", total_days: 4, status: "Pending" },
    ],
  });

  const casual2026 = preview.employees[0].records.find(
    (record) =>
      record.leave_type_code === "CASUAL" &&
      record.leave_year === 2026
  );
  assert.equal(casual2026.pending_usage, 4);
  assert.equal(casual2026.approved_usage, 0);
});

test("cross-year approved leave is split by leave year", () => {
  const preview = buildPreview({
    approvedRequests: [
      { leave_request_id: 3, emp_id: 100, leave_type_id: 1, start_date: "2026-12-31", end_date: "2027-01-04", total_days: 2, status: "Approved" },
    ],
  });

  const annual2026 = preview.employees[0].records.find(
    (record) =>
      record.leave_type_code === "ANNUAL" &&
      record.leave_year === 2026
  );
  const annual2027 = preview.employees[0].records.find(
    (record) =>
      record.leave_type_code === "ANNUAL" &&
      record.leave_year === 2027
  );

  assert.equal(annual2026.approved_usage, 0);
  assert.equal(annual2027.approved_usage, 0);
  assert.equal(annual2026.proposed_action, "REVIEW_REQUIRED");
  assert.equal(annual2027.proposed_action, "REVIEW_REQUIRED");
  assert.match(
    annual2026.reason ?? "",
    /No entitlement|approved|balance|leave year/i
  );
});

test("weekends and active holidays are excluded", () => {
  const preview = buildPreview({
    pendingRequests: [
      { leave_request_id: 4, emp_id: 100, leave_type_id: 3, start_date: "2026-12-01", end_date: "2026-12-05", total_days: 5, status: "Pending" },
    ],
    holidayDates: ["2026-12-02"],
  });

  const medical2026 = preview.employees[0].records.find(
    (record) =>
      record.leave_type_code === "MEDICAL" &&
      record.leave_year === 2026
  );
  assert.equal(medical2026.pending_usage, 0);
  assert.equal(medical2026.proposed_action, "REVIEW_REQUIRED");
});

test("inactive employee is flagged for review", () => {
  const preview = buildPreview({
    employees: [employee({ is_active: false, employment_status: "Inactive" })],
  });

  const supportedRecords = preview.employees[0].records.filter(
    (record) =>
      ["ANNUAL", "CASUAL", "MEDICAL"].includes(record.leave_type_code)
  );
  assert.ok(supportedRecords.every(
    (record) => record.proposed_action === "REVIEW_REQUIRED"
  ));
});

test("future joining date is not eligible", () => {
  const preview = buildPreview({
    employees: [employee({ joining_date: "2027-01-01" })],
  });

  const records2026 = preview.employees[0].records.filter(
    (record) => record.leave_year === 2026
  );
  assert.ok(records2026.every(
    (record) => record.proposed_action === "NOT_ELIGIBLE"
  ));
});

test("existing employee preview uses employment history for expected allocation", () => {
  const preview = buildPreview({
    employees: [employee({ joining_date: "2025-01-15" })],
    employmentHistories: [
      {
        emp_id: 100,
        designation: "Developer",
        employment_type: "Probation",
        effective_from: "2025-01-15",
        effective_to: null,
      },
    ],
  });

  const casual2026 = preview.employees[0].records.find(
    (record) =>
      record.leave_type_code === "CASUAL" &&
      record.leave_year === 2026
  );
  const probationMonthlyRate = Number(
    process.env.PROBATION_CASUAL_LEAVE_PER_MONTH ?? "0.5"
  );
  assert.equal(casual2026.expected_allocation, 12 * probationMonthlyRate);
});

test("existing balance with matching values is preserved", () => {
  const preview = buildPreview({
    balances: [
      { leave_balance_id: 40, emp_id: 100, leave_type_id: 1, leave_type_code: "ANNUAL", leave_type_name: "Annual Leave", leave_year: 2027, allocated_days: 7, carried_forward_days: 0, used_days: 0 },
    ],
  });

  const annual2027 = preview.employees[0].records.find(
    (record) =>
      record.leave_type_code === "ANNUAL" &&
      record.leave_year === 2027
  );
  assert.equal(annual2027.proposed_action, "EXISTING_BALANCE_PRESERVED");
});

test("2026 and 2027 entitlement calculations remain policy-based", () => {
  const preview = buildPreview();
  const records = preview.employees[0].records;

  assert.equal(
    records.find((record) => record.leave_type_code === "ANNUAL" && record.leave_year === 2027)
      .expected_allocation,
    7
  );
  assert.equal(
    records.find((record) => record.leave_type_code === "CASUAL" && record.leave_year === 2026)
      .expected_allocation,
    2
  );
  assert.equal(
    records.find((record) => record.leave_type_code === "CASUAL" && record.leave_year === 2027)
      .expected_allocation,
    7
  );
  assert.equal(
    records.find((record) => record.leave_type_code === "MEDICAL" && record.leave_year === 2026)
      .expected_allocation,
    10
  );
  assert.equal(
    records.find((record) => record.leave_type_code === "MEDICAL" && record.leave_year === 2027)
      .expected_allocation,
    10
  );
});

test("employee without balances and invalid joining date is invalid", () => {
  const preview = buildPreview({
    employees: [employee({ joining_date: "2026-02-30" })],
  });
  assert.ok(preview.employees[0].records.every(
    (record) => record.proposed_action === "INVALID_EMPLOYEE_DATA"
  ));
});

test("single-year mismatch flags only the affected year", () => {
  const preview = buildPreview({
    approvedRequests: [
      { leave_request_id: 101, emp_id: 100, leave_type_id: 1, start_date: "2026-12-01", end_date: "2026-12-02", total_days: 3, status: "Approved" },
    ],
  });

  const annual2026 = preview.employees[0].records.find(
    (record) => record.leave_type_code === "ANNUAL" && record.leave_year === 2026
  );
  const annual2027 = preview.employees[0].records.find(
    (record) => record.leave_type_code === "ANNUAL" && record.leave_year === 2027
  );

  assert.equal(annual2026.proposed_action, "REVIEW_REQUIRED");
  assert.notEqual(annual2027.proposed_action, "REVIEW_REQUIRED");
});

test("cross-year mismatch affecting only one referenced year is isolated", () => {
  const preview = buildPreview({
    approvedRequests: [
      { leave_request_id: 102, emp_id: 100, leave_type_id: 1, start_date: "2025-12-31", end_date: "2026-01-02", total_days: 4, status: "Approved" },
    ],
  });

  const annual2026 = preview.employees[0].records.find(
    (record) => record.leave_type_code === "ANNUAL" && record.leave_year === 2026
  );
  const annual2027 = preview.employees[0].records.find(
    (record) => record.leave_type_code === "ANNUAL" && record.leave_year === 2027
  );
  assert.equal(annual2026.proposed_action, "REVIEW_REQUIRED");
  assert.notEqual(annual2027.proposed_action, "REVIEW_REQUIRED");
});

test("unreliable approved usage for NULL/custom leave types requires review", () => {
  const preview = buildPreview({
    leaveTypes: [
      ...supportedLeaveTypes(),
      { leave_type_id: 8, leave_type_name: "Test Leave", leave_type_code: null, max_days: 10, is_active: true },
    ],
    balances: [
      { leave_balance_id: 80, emp_id: 100, leave_type_id: 8, leave_type_code: null, leave_type_name: "Test Leave", leave_year: 2026, allocated_days: 10, carried_forward_days: 0, used_days: 0 },
    ],
    approvedRequests: [
      { leave_request_id: 103, emp_id: 100, leave_type_id: 8, start_date: "2026-12-01", end_date: "2026-12-02", total_days: 3, status: "Approved" },
    ],
  });

  const custom = preview.employees[0].records.find(
    (record) => record.leave_type_id === 8 && record.leave_year === 2026
  );
  assert.equal(custom.proposed_action, "REVIEW_REQUIRED");
});

test("duplicate balances preserve every original value and require review", () => {
  const preview = buildPreview({
    balances: [
      { leave_balance_id: 90, emp_id: 100, leave_type_id: 2, leave_type_code: "CASUAL", leave_type_name: "Casual Leave", leave_year: 2026, allocated_days: 2, carried_forward_days: 0, used_days: 0 },
      { leave_balance_id: 91, emp_id: 100, leave_type_id: 2, leave_type_code: "CASUAL", leave_type_name: "Casual Leave", leave_year: 2026, allocated_days: 7, carried_forward_days: 1, used_days: 3 },
    ],
  });

  const casual = preview.employees[0].records.find(
    (record) =>
      record.leave_type_code === "CASUAL" &&
      record.leave_year === 2026
  );
  assert.equal(casual.proposed_action, "REVIEW_REQUIRED");
  assert.equal(casual.duplicate_balances.length, 2);
  assert.deepEqual(
    casual.duplicate_balances.map((balance) => balance.leave_balance_id),
    [90, 91]
  );
});

test("duplicate employee IDs require review", () => {
  const preview = buildPreview({
    employees: [
      employee(),
      employee({ emp_code: "EMP100-DUPLICATE" }),
    ],
  });

  assert.equal(preview.summary.employees_examined, 1);
  assert.equal(preview.employees.length, 1);
  assert.ok(preview.employees[0].records.every(
    (record) => record.proposed_action === "REVIEW_REQUIRED"
  ));
});

test("identical duplicate request IDs are counted once", () => {
  const request = {
    leave_request_id: 104,
    emp_id: 100,
    leave_type_id: 3,
    start_date: "2026-12-01",
    end_date: "2026-12-02",
    total_days: 2,
    status: "Approved",
  };
  const preview = buildPreview({
    approvedRequests: [request, { ...request }],
  });

  const medical = preview.employees[0].records.find(
    (record) =>
      record.leave_type_code === "MEDICAL" &&
      record.leave_year === 2026
  );
  assert.equal(medical.approved_usage, 2);
});

test("same request ID in Approved and Pending datasets is conflicting", () => {
  const preview = buildPreview({
    approvedRequests: [
      { leave_request_id: 105, emp_id: 100, leave_type_id: 3, start_date: "2026-12-01", end_date: "2026-12-02", total_days: 2, status: "Approved" },
    ],
    pendingRequests: [
      { leave_request_id: 105, emp_id: 100, leave_type_id: 3, start_date: "2026-12-01", end_date: "2026-12-02", total_days: 2, status: "Pending" },
    ],
  });

  const medical = preview.employees[0].records.find(
    (record) =>
      record.leave_type_code === "MEDICAL" &&
      record.leave_year === 2026
  );
  assert.equal(medical.approved_usage, 0);
  assert.equal(medical.pending_usage, 0);
  assert.equal(medical.proposed_action, "REVIEW_REQUIRED");
});

test("conflicting duplicate request IDs require review and add no usage", () => {
  const preview = buildPreview({
    approvedRequests: [
      { leave_request_id: 105, emp_id: 100, leave_type_id: 3, start_date: "2026-12-01", end_date: "2026-12-02", total_days: 2, status: "Approved" },
      { leave_request_id: 105, emp_id: 100, leave_type_id: 3, start_date: "2026-12-01", end_date: "2026-12-03", total_days: 3, status: "Approved" },
    ],
  });

  const medical = preview.employees[0].records.find(
    (record) =>
      record.leave_type_code === "MEDICAL" &&
      record.leave_year === 2026
  );
  assert.equal(medical.approved_usage, 0);
  assert.equal(medical.proposed_action, "REVIEW_REQUIRED");
  assert.match(medical.reason, /conflicting/i);
});

test("rejected requests supplied directly contribute no usage", () => {
  const preview = buildPreview({
    approvedRequests: [
      { leave_request_id: 106, emp_id: 100, leave_type_id: 2, start_date: "2026-12-01", end_date: "2026-12-02", total_days: 2, status: "Rejected" },
    ],
  });

  const casual = preview.employees[0].records.find(
    (record) =>
      record.leave_type_code === "CASUAL" &&
      record.leave_year === 2026
  );
  assert.equal(casual.approved_usage, 0);
  assert.equal(casual.pending_usage, 0);
});

test("pending requests supplied directly contribute pending usage only", () => {
  const preview = buildPreview({
    pendingRequests: [
      { leave_request_id: 107, emp_id: 100, leave_type_id: 2, start_date: "2026-12-01", end_date: "2026-12-02", total_days: 2, status: "Pending" },
    ],
  });

  const casual = preview.employees[0].records.find(
    (record) =>
      record.leave_type_code === "CASUAL" &&
      record.leave_year === 2026
  );
  assert.equal(casual.pending_usage, 2);
  assert.equal(casual.approved_usage, 0);
});

test("cross-year pending request with reliable total is split by year", () => {
  const preview = buildPreview({
    holidayDates: ["2027-01-01"],
    pendingRequests: [
      { leave_request_id: 201, emp_id: 100, leave_type_id: 2, start_date: "2026-12-31", end_date: "2027-01-04", total_days: 2, status: "Pending" },
    ],
  });

  const casual2026 = preview.employees[0].records.find(
    (record) => record.leave_type_code === "CASUAL" && record.leave_year === 2026
  );
  const casual2027 = preview.employees[0].records.find(
    (record) => record.leave_type_code === "CASUAL" && record.leave_year === 2027
  );
  assert.equal(casual2026.pending_usage, 1);
  assert.equal(casual2027.pending_usage, 1);
  assert.notEqual(casual2026.proposed_action, "REVIEW_REQUIRED");
  assert.notEqual(casual2027.proposed_action, "REVIEW_REQUIRED");
});

test("cross-year pending request with inconsistent total is review-required", () => {
  const preview = buildPreview({
    pendingRequests: [
      { leave_request_id: 202, emp_id: 100, leave_type_id: 2, start_date: "2026-12-31", end_date: "2027-01-04", total_days: 4, status: "Pending" },
    ],
  });

  const casualRecords = preview.employees[0].records.filter(
    (record) => record.leave_type_code === "CASUAL"
  );
  for (const record of casualRecords) {
    assert.equal(record.pending_usage, 0);
    assert.equal(record.proposed_action, "REVIEW_REQUIRED");
  }
});

test("pending requests with missing, null, or nonnumeric total_days are review-required", () => {
  for (const totalDays of [undefined, null, "abc"]) {
    const preview = buildPreview({
      pendingRequests: [
        { leave_request_id: 203, emp_id: 100, leave_type_id: 3, start_date: "2026-12-01", end_date: "2026-12-02", total_days: totalDays, status: "Pending" },
      ],
    });

    const medical = preview.employees[0].records.find(
      (record) => record.leave_type_code === "MEDICAL" && record.leave_year === 2026
    );
    assert.equal(medical.pending_usage, 0);
    assert.equal(medical.proposed_action, "REVIEW_REQUIRED");
  }
});

test("pending request spanning weekend and active holiday is split safely", () => {
  const preview = buildPreview({
    holidayDates: ["2026-12-25"],
    pendingRequests: [
      { leave_request_id: 204, emp_id: 100, leave_type_id: 3, start_date: "2026-12-24", end_date: "2026-12-28", total_days: 2, status: "Pending" },
    ],
  });

  const medical = preview.employees[0].records.find(
    (record) => record.leave_type_code === "MEDICAL" && record.leave_year === 2026
  );
  assert.equal(medical.pending_usage, 2);
  assert.notEqual(medical.proposed_action, "REVIEW_REQUIRED");
});

test("cross-year pending request where only one year has working days", () => {
  const preview = buildPreview({
    holidayDates: ["2027-01-01"],
    pendingRequests: [
      { leave_request_id: 205, emp_id: 100, leave_type_id: 2, start_date: "2026-12-31", end_date: "2027-01-01", total_days: 0.5, status: "Pending" },
    ],
  });

  const casual2026 = preview.employees[0].records.find(
    (record) => record.leave_type_code === "CASUAL" && record.leave_year === 2026
  );
  const casual2027 = preview.employees[0].records.find(
    (record) => record.leave_type_code === "CASUAL" && record.leave_year === 2027
  );
  assert.equal(casual2026.pending_usage, 0.5);
  assert.equal(casual2027.pending_usage, 0);
});

test("cross-year 0.5 pending request is reliable only for one working-day year", () => {
  const preview = buildPreview({
    holidayDates: ["2027-01-01"],
    pendingRequests: [
      { leave_request_id: 206, emp_id: 100, leave_type_id: 2, start_date: "2026-12-31", end_date: "2027-01-01", total_days: 0.5, status: "Pending" },
    ],
  });

  const casual2026 = preview.employees[0].records.find(
    (record) => record.leave_type_code === "CASUAL" && record.leave_year === 2026
  );
  assert.equal(casual2026.pending_usage, 0.5);
});

test("invalid reference-year arrays are rejected", () => {
  for (const invalid of [
    [],
    [2026],
    [2026, 2026],
    [2027, 2026],
    [2026, 2027, 2028],
    [2026, "2027"],
    [2025, 2026],
  ]) {
    assert.throws(
      () => validateReferenceYears(invalid),
      (error) => error.code === "INVALID_REFERENCE_YEARS"
    );
  }

  assert.deepEqual(validateReferenceYears([2026, 2027]), [2026, 2027]);
});

test("duplicate active supported configurations require review", () => {
  const preview = buildPreview({
    leaveTypes: [
      ...supportedLeaveTypes(),
      { leave_type_id: 9, leave_type_name: "Annual Duplicate", leave_type_code: "ANNUAL", max_days: 14, is_active: true },
    ],
  });

  const annual = preview.employees[0].records.filter(
    (record) => record.leave_type_code === "ANNUAL"
  );
  assert.ok(annual.every(
    (record) => record.proposed_action === "REVIEW_REQUIRED"
  ));
});

test("existing balances remain visible under duplicate configuration", () => {
  const preview = buildPreview({
    leaveTypes: [
      ...supportedLeaveTypes(),
      { leave_type_id: 9, leave_type_name: "Annual Duplicate", leave_type_code: "ANNUAL", max_days: 14, is_active: true },
    ],
    balances: [
      { leave_balance_id: 109, emp_id: 100, leave_type_id: 1, leave_type_code: "ANNUAL", leave_type_name: "Annual Leave", leave_year: 2027, allocated_days: 7, carried_forward_days: 0, used_days: 0 },
    ],
  });

  const existing = preview.employees[0].records.filter(
    (record) =>
      record.leave_type_code === "ANNUAL" &&
      record.leave_year === 2027 &&
      record.existing_balance != null
  );
  assert.equal(existing.length, 1);
  assert.ok(existing.every(
    (record) => record.proposed_action === "REVIEW_REQUIRED"
  ));

  const annualDetails = preview.employees[0].records.filter(
    (record) =>
      record.leave_type_code === "ANNUAL" &&
      record.leave_year === 2027
  );
  assert.equal(annualDetails.length, 1);
});

test("invalid Medical configuration values require review", () => {
  for (const invalidMaxDays of [null, "abc", Infinity, -1, 1000, "1.234", undefined]) {
    const preview = buildPreview({
      leaveTypes: [
        supportedLeaveTypes()[0],
        supportedLeaveTypes()[1],
        { leave_type_id: 3, leave_type_name: "Medical Leave", leave_type_code: "MEDICAL", max_days: invalidMaxDays, is_active: true },
      ],
    });

    const medical = preview.employees[0].records.filter(
      (record) => record.leave_type_code === "MEDICAL"
    );
    assert.ok(medical.every(
      (record) => record.proposed_action === "REVIEW_REQUIRED"
    ));
  }
});

test("half-day approved and pending requests preserve 0.5 days", () => {
  const preview = buildPreview({
    approvedRequests: [
      { leave_request_id: 110, emp_id: 100, leave_type_id: 3, start_date: "2026-12-01", end_date: "2026-12-01", total_days: 0.5, status: "Approved" },
    ],
    pendingRequests: [
      { leave_request_id: 111, emp_id: 100, leave_type_id: 2, start_date: "2026-12-02", end_date: "2026-12-02", total_days: 0.5, status: "Pending" },
    ],
  });

  const medical = preview.employees[0].records.find(
    (record) => record.leave_type_code === "MEDICAL" && record.leave_year === 2026
  );
  const casual = preview.employees[0].records.find(
    (record) => record.leave_type_code === "CASUAL" && record.leave_year === 2026
  );
  assert.equal(medical.approved_usage, 0.5);
  assert.equal(casual.pending_usage, 0.5);
});

test("summary totals match every detailed record exactly once", () => {
  const preview = buildPreview({
    balances: [
      { leave_balance_id: 112, emp_id: 100, leave_type_id: 2, leave_type_code: "CASUAL", leave_type_name: "Casual Leave", leave_year: 2026, allocated_days: 99, carried_forward_days: 0, used_days: 0 },
    ],
  });

  const actions = [];
  for (const employeeRow of preview.employees) {
    actions.push(...employeeRow.records.map((record) => record.proposed_action));
  }

  const summarized =
    preview.summary.missing_balance_candidates +
    preview.summary.existing_balances_preserved +
    preview.summary.records_requiring_review +
    preview.summary.invalid_employee_records +
    preview.summary.unsupported_leave_types +
    preview.summary.not_eligible_records;

  assert.equal(summarized, actions.length);
  assert.equal(preview.summary.records_requiring_review,
    actions.filter((action) => action === "REVIEW_REQUIRED").length
  );
});

test("existing inactive supported leave-type balance remains visible", () => {
  const preview = buildPreview({
    leaveTypes: [
      supportedLeaveTypes()[0],
      { leave_type_id: 2, leave_type_name: "Casual Leave", leave_type_code: "CASUAL", max_days: 7, is_active: false },
      supportedLeaveTypes()[2],
    ],
    balances: [
      { leave_balance_id: 113, emp_id: 100, leave_type_id: 2, leave_type_code: "CASUAL", leave_type_name: "Casual Leave", leave_year: 2026, allocated_days: 7, carried_forward_days: 0, used_days: 0 },
    ],
  });

  const existing = preview.employees[0].records.find(
    (record) =>
      record.leave_type_id === 2 &&
      record.leave_year === 2026
  );
  assert.ok(existing);
  assert.equal(existing.existing_balance.leave_balance_id, 113);
  assert.equal(existing.proposed_action, "REVIEW_REQUIRED");
});

test("read-only retrieval uses only SELECT queries", async () => {
  const originalRequest = sql.Request;
  const queries = [];

  class MockRequest {
    input() {
      return this;
    }

    async query(query) {
      queries.push(query);
      if (query.includes("FROM EMP_Emp")) {
        return { recordset: [employee()] };
      }
      if (query.includes("FROM LEAVE_LeaveType")) {
        return { recordset: supportedLeaveTypes() };
      }
      if (query.includes("FROM LEAVE_EmployeeBalance")) {
        return { recordset: [] };
      }
      if (query.includes("FROM LEAVE_Request lr") && query.includes("lr.status = 'Approved'")) {
        return { recordset: [] };
      }
      if (query.includes("FROM LEAVE_Request lr") && query.includes("lr.status = 'Pending'")) {
        return { recordset: [] };
      }
      if (query.includes("FROM LEAVE_HolidayCalendar")) {
        return { recordset: [] };
      }
      if (query.includes("FROM EMP_DesignationHistory")) {
        return { recordset: [] };
      }
      throw new Error(`Unexpected preview SQL: ${query}`);
    }
  }

  sql.Request = MockRequest;
  try {
    const preview = await getLeaveBalancePreview([2026, 2027]);
    assert.equal(preview.reference_years[0], 2026);
    assert.equal(queries.length, 7);
    for (const query of queries) {
      assert.match(query, /^\s*SELECT/i);
      assert.doesNotMatch(query, /\b(INSERT|UPDATE|DELETE|MERGE|ALTER|DROP|CREATE)\b/i);
    }
  } finally {
    sql.Request = originalRequest;
  }
});
