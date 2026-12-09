import api from "../api/axios";
import type {
  LeaveRequest,
  LeaveType,
  SupervisedEmployee,
} from "../types/leaves";

export type CreateLeaveRequest = {
  leave_type_id: number;
  start_date: string;
  end_date: string;
  reason?: string;
};

export type LeaveSummary = {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
};

export const getLeaveTypes = async (): Promise<LeaveType[]> => {
  const response = await api.get("/leaves/leave-types");

  return response.data.data;
};

export const addLeaveRequest = async (leaveRequest: CreateLeaveRequest) => {
  const response = await api.post("/leaves/leave-requests", leaveRequest);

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
