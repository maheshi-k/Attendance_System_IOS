export type LeaveRequest = {
  leave_request_id: number;
  emp_id: number;
  emp_code?: string;
  first_name?: string;
  last_name?: string;
  leave_type_id: number;
  leave_type_name: string;
  start_date: string;
  end_date: string;
  duration_mode?: "date_range" | "single_day" | null;
  day_type?: "full_day" | "half_day" | null;
  half_day_period?: "morning" | "afternoon" | null;
  total_days: number;
  reason?: string | null;
  status: string;
  action_by?: number | null;
  action_by_first_name?: string | null;
  action_by_last_name?: string | null;
  action_at?: string | null;
  comment?: string | null;
  created_at: string;
  updated_at: string;
};

export type LeaveType = {
  leave_type_id: number;
  leave_type_name: string;
  leave_type_code: string | null;
  description: string | null;
  max_days: number;
  is_paid: boolean;
  carry_forward: boolean;
  carry_forward_days: number | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type SupervisedEmployee = {
  emp_id: number;
  emp_code: string;
  first_name: string;
  last_name: string;
  email_1: string;
  designation?: string;
  profile_photo?: {
    type: string;
    data: number[];
  } | null;
};

export type MyLeaveBalance = {
  leave_type_id: number;
  leave_type_name: string;
  allocated_days: number;
  carried_forward_days: number;
  used_days: number;
  pending_days: number;
  remaining_balance: number;
  available_days: number;
};

export type MyLeaveSummary = {
  leave_year: number;
  balances: MyLeaveBalance[];
  approved_requests: number;
  pending_requests: number;
};

export type LeaveBalancePreviewAction =
  | "MISSING_BALANCE"
  | "EXISTING_BALANCE_PRESERVED"
  | "REVIEW_REQUIRED"
  | "INVALID_EMPLOYEE_DATA"
  | "UNSUPPORTED_LEAVE_TYPE"
  | "NOT_ELIGIBLE";

export type LeaveBalancePreviewExistingBalance = {
  leave_balance_id: number;
  allocated_days: number;
  carried_forward_days: number;
  used_days: number;
};

export type LeaveBalancePreviewRecord = {
  leave_year: number;
  leave_type_id: number | null;
  leave_type_name: string;
  leave_type_code: string | null;
  existing_balance: LeaveBalancePreviewExistingBalance | null;
  duplicate_balances: LeaveBalancePreviewExistingBalance[];
  expected_allocation: number | null;
  approved_usage: number;
  pending_usage: number;
  proposed_action: LeaveBalancePreviewAction;
  reason: string;
};

export type LeaveBalancePreviewEmployee = {
  employee_id: number;
  employee_name: string;
  employee_code: string;
  joining_date: string;
  is_active: boolean;
  employment_status: string;
  records: LeaveBalancePreviewRecord[];
};

export type LeaveBalancePreviewLeaveType = {
  leave_type_id: number;
  leave_type_name: string;
  leave_type_code: string | null;
  max_days: number;
  is_active: boolean;
};

export type LeaveBalancePreviewSummary = {
  employees_examined: number;
  missing_balance_candidates: number;
  existing_balances_preserved: number;
  records_requiring_review: number;
  invalid_employee_records: number;
  unsupported_leave_types: number;
  not_eligible_records: number;
};

export type LeaveBalancePreviewResponse = {
  generated_timestamp: string;
  reference_years: number[];
  summary: LeaveBalancePreviewSummary;
  leave_types: LeaveBalancePreviewLeaveType[];
  employees: LeaveBalancePreviewEmployee[];
};

export type LeaveBalanceReconciliationCandidate = {
  emp_id: number;
  leave_type_id: number;
  leave_year: number;
  allocated_days: number;
};

export type LeaveBalanceReconciliationExecutionPreviewResponse = {
  success: boolean;
  message: string;
  candidates_count: number;
  candidates: LeaveBalanceReconciliationCandidate[];
};

export type EmployeeLeaveBalance = {
  leave_balance_id: number;
  leave_type_id: number;
  leave_type_name: string;
  is_paid: boolean;
  max_days: number;
  carry_forward: boolean;
  max_carry_forward_days: number | null;
  leave_year: number;
  allocated_days: number;
  carried_forward_days: number;
  used_days: number;
  pending_days: number;
  remaining_balance: number;
  available_days: number;
  created_at: string;
  updated_at: string;
};

export type EmployeeLeaveBalances = {
  emp_id: number;
  emp_code: string;
  first_name: string;
  last_name: string;
  joining_date: string;
  employment_status: string;
  employment_type: string | null;
  balances: EmployeeLeaveBalance[];
};

export type AllEmployeeLeaveBalancesResponse = {
  leave_year: number;
  employees: EmployeeLeaveBalances[];
};

export type AnnualLeaveAllocationResponse = {
  success: boolean;
  target_year: number;
  employees_processed: number;
  inserted_count: number;
  existing_count: number;
  skipped_count: number;
  message: string;
};
