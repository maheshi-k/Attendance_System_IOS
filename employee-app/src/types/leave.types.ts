export type LeaveRequest = {
  leave_request_id: number;
  emp_id: number;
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

export type CreateLeaveRequest = {
  leave_type_id: number;
  duration_mode: "date_range" | "single_day";
  start_date?: string;
  end_date?: string;
  date?: string;
  day_type?: "full_day" | "half_day";
  half_day_period?: "morning" | "afternoon";
  reason?: string;
};
