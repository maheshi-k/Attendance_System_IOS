import assert from "node:assert/strict";
import test from "node:test";

import {
  validateLeaveTypeCodeColumn,
  validateLeaveTypeCodeIndex,
} from "./005_add_leave_type_code.js";

test("accepts the required nullable VARCHAR(30) column", () => {
  assert.doesNotThrow(() =>
    validateLeaveTypeCodeColumn({
      data_type: "varchar",
      max_length: 30,
      is_nullable: true,
    })
  );
});

test("rejects a missing or incompatible leave_type_code column", () => {
  const invalidColumns = [
    null,
    { data_type: "nvarchar", max_length: 30, is_nullable: true },
    { data_type: "varchar", max_length: 20, is_nullable: true },
    { data_type: "varchar", max_length: 30, is_nullable: false },
  ];

  for (const column of invalidColumns) {
    assert.throws(
      () => validateLeaveTypeCodeColumn(column),
      /must be VARCHAR\(30\) NULL/
    );
  }
});

test("accepts the intended unique filtered code index", () => {
  assert.doesNotThrow(() =>
    validateLeaveTypeCodeIndex({
      is_unique: true,
      has_filter: true,
      filter_definition: "([leave_type_code] IS NOT NULL)",
      is_disabled: false,
      is_hypothetical: false,
      key_column_count: 1,
      key_column_name: "leave_type_code",
      included_column_count: 0,
      is_descending_key: false,
    })
  );
});

test("rejects an index with an incorrect definition", () => {
  const validIndex = {
    is_unique: true,
    has_filter: true,
    filter_definition: "([leave_type_code] IS NOT NULL)",
    is_disabled: false,
    is_hypothetical: false,
    key_column_count: 1,
    key_column_name: "leave_type_code",
    included_column_count: 0,
    is_descending_key: false,
  };
  const invalidIndexes = [
    null,
    { ...validIndex, is_unique: false },
    { ...validIndex, has_filter: false },
    { ...validIndex, filter_definition: "([leave_type_code] IS NULL)" },
    { ...validIndex, key_column_count: 2 },
    { ...validIndex, key_column_name: "leave_type_name" },
    { ...validIndex, included_column_count: 1 },
    { ...validIndex, is_disabled: true },
    { ...validIndex, is_hypothetical: true },
  ];

  for (const index of invalidIndexes) {
    assert.throws(
      () => validateLeaveTypeCodeIndex(index),
      /exists with an incorrect definition/
    );
  }
});
