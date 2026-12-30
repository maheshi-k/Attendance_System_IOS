import api from "../api/axios";
import type {
  LeaveRequest,
  LeaveType,
  SupervisedEmployee,
  MyLeaveSummary,
  AllEmployeeLeaveBalancesResponse,
  AnnualLeaveAllocationResponse,
} from "../types/leaves";

export type CreateLeaveRequest = {
  emp_id?: number;
  leave_type_id: number;
  duration_mode?: "date_range" | "single_day";
  start_date?: string;
  end_date?: string;
  date?: string;
  day_type?: "full_day" | "half_day";
  half_day_period?: "morning" | "afternoon";
  reason?: string;
};

export type CreateLeaveTypeRequest = {
  leave_type_name: string;
  leave_type_code: string | null;
  description?: string;
  max_days: number;
  is_paid: boolean;
  carry_forward: boolean;
  carry_forward_days: number | null;
  is_active: boolean;
};

export type LeaveSummary = {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
};

export type UpdateLeaveTypeRequest = {
  leave_type_name: string;
  leave_type_code: string | null;
  description?: string;
  max_days: number;
  is_paid: boolean;
  carry_forward: boolean;
  carry_forward_days: number | null;
};

export const getLeaveTypes = async (): Promise<LeaveType[]> => {
  const response = await api.get("/leaves/leave-types");

  return response.data.data;
};

export const getAvailableLeaveTypes = async (): Promise<LeaveType[]> => {
  const response = await api.get("/leaves/leave-types/available");
  return response.data.data;
};

export const addLeaveRequest = async (leaveRequest: CreateLeaveRequest) => {
  const response = await api.post("/leaves/leave-requests", leaveRequest);

  return response.data.data;
};

export const updateLeaveRequest = async (
  leaveRequestId: number,
  leaveRequest: CreateLeaveRequest,
) => {
  const response = await api.patch(
    `/leaves/leave-requests/${leaveRequestId}`,
    leaveRequest,
  );

  return response.data.data;
};

export const deleteLeaveRequest = async (leaveRequestId: number) => {
  const response = await api.delete(`/leaves/leave-requests/${leaveRequestId}`);

  return response.data.data;
};

export const approveLeaveRequest = async (leaveRequestId: number) => {
  const response = await api.patch(
    `/leaves/leave-requests/${leaveRequestId}/approve`,
  );

  return response.data.data;
};

export const rejectLeaveRequest = async (
  leaveRequestId: number,
  comment: string,
) => {
  const response = await api.patch(
    `/leaves/leave-requests/${leaveRequestId}/reject`,
    {
      comment,
    },
  );

  return response.data.data;
};

export const createLeaveType = async (payload: CreateLeaveTypeRequest) => {
  const response = await api.post("/leaves/leave-types", payload);
  return response.data.data;
};

export const getLeaveRequests = async (): Promise<LeaveRequest[]> => {
  const response = await api.get("/leaves/leave-requests");

  return response.data.data;
};

export const getLeaveRequestById = async (
  id: number,
): Promise<LeaveRequest[]> => {
  const response = await api.get(`/leaves/leave-requests/${id}`);
  console.log("getbyId:", response.data);
  return response.data.data;
};

export const getLeaveRequestsByEmployeeId = async (
  employeeId: number,
): Promise<LeaveRequest[]> => {
  const response = await api.get(
    `/leaves/leave-requests/employee/${employeeId}`,
  );

  return response.data.data;
};

export const getCurrentMonthLeaveSummary = async (
  employeeId?: number,
): Promise<LeaveSummary> => {
  const response = await api.get("/leaves/leave-requests/monthly-summary", {
    params: employeeId === undefined ? undefined : { employeeId },
  });

  return response.data.data;
};

export const getEmployeesOnLeaveToday = async (
  employeeId?: number,
): Promise<LeaveRequest[]> => {
  const response = await api.get("/leaves/leave-requests/on-leave-today", {
    params: employeeId === undefined ? undefined : { employeeId },
  });

  return response.data.data;
};

export const getMyLeaveHistory = async (): Promise<LeaveRequest[]> => {
  const response = await api.get("/leaves/own-leave-manages/leave-history");

  return response.data.data;
};

export const getSupervisedEmployees = async (): Promise<
  SupervisedEmployee[]
> => {
  const response = await api.get("/leaves/supervised/employees");

  return response.data.data;
};

export const updateLeaveType = async (
  leave_type_id: number,
  leaveTypeData: UpdateLeaveTypeRequest,
) => {
  const response = await api.put(
    `/leaves/leave-types/${leave_type_id}`,
    leaveTypeData,
  );

  return response.data.data;
};

export const deleteLeaveType = async (leave_type_id: number) => {
  const response = await api.delete(`/leaves/leave-types/${leave_type_id}`);

  return response.data.data;
};

export const getMyLeaveSummary = async (): Promise<MyLeaveSummary> => {
  const response = await api.get("/leaves/own-leave-manages/summary");
  return response.data.data;
};

// export const getLeaveBalancePreview =
//   async (): Promise<LeaveBalancePreviewResponse> => {
//     const response = await api.get("/leaves/leave-balances/preview");
//     return response.data.data;
//   };

// export const previewLeaveBalanceReconciliationExecution =
//   async (): Promise<LeaveBalanceReconciliationExecutionPreviewResponse> => {
//     const response = await api.get(
//       "/leaves/leave-balances/reconciliation/preview-execution",
//     );
//     return response.data.data;
//   };

export const getAllEmployeesLeaveBalances = async (
  year: number,
): Promise<AllEmployeeLeaveBalancesResponse> => {
  const response = await api.get("/leaves/leave-balances", {
    params: { year },
  });

  return response.data.data;
};

export const generateNextYearLeaveBalances =
  async (): Promise<AnnualLeaveAllocationResponse> => {
    const response = await api.post(
      "/leaves/leave-balances/generate-next-year",
    );

    return response.data.data;
  };
