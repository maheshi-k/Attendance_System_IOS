import { authFetch } from "../utils/authFetch";
import type {
  CreateLeaveRequest,
  LeaveRequest,
  LeaveType,
  MyLeaveSummary,
} from "../types/leave.types";

type ApiResponse<T> = {
  data?: T;
  message?: string;
};

const apiBase = import.meta.env.VITE_BASE_URL ?? "/api";
const leaveBasePath = `${apiBase}/leaves`;
const legacyLeaveBasePath = `${apiBase}/leave-requests`;

const fetchLeaveEndpointWithFallback = async (
  endpoint: string,
  init?: RequestInit,
) => {
  const primaryResponse = await authFetch(`${leaveBasePath}${endpoint}`, init);

  if (primaryResponse.status !== 404) {
    return primaryResponse;
  }

  return authFetch(`${legacyLeaveBasePath}${endpoint}`, init);
};

export const getAvailableLeaveTypes = async (): Promise<LeaveType[]> => {
  const response = await fetchLeaveEndpointWithFallback("/leave-types/available");
  const result = (await response.json()) as ApiResponse<LeaveType[]>;

  if (!response.ok || !result.data) {
    throw new Error(result.message ?? "Unable to load leave types");
  }

  return result.data;
};

export const getMyLeaveHistory = async (): Promise<LeaveRequest[]> => {
  const response = await fetchLeaveEndpointWithFallback(
    "/own-leave-manages/leave-history",
  );
  const result = (await response.json()) as ApiResponse<LeaveRequest[]>;

  if (!response.ok || !result.data) {
    throw new Error(result.message ?? "Unable to load leave history");
  }

  return result.data;
};

export const getMyLeaveSummary = async (): Promise<MyLeaveSummary> => {
  const response = await fetchLeaveEndpointWithFallback("/own-leave-manages/summary");
  const result = (await response.json()) as ApiResponse<MyLeaveSummary>;

  if (!response.ok || !result.data) {
    throw new Error(result.message ?? "Unable to load leave summary");
  }

  return result.data;
};

export const addLeaveRequest = async (payload: CreateLeaveRequest) => {
  const response = await fetchLeaveEndpointWithFallback("/leave-requests", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const result = (await response.json()) as ApiResponse<LeaveRequest>;

  if (!response.ok || !result.data) {
    throw new Error(result.message ?? "Unable to submit leave request");
  }

  return result.data;
};

export const updateLeaveRequest = async (
  leaveRequestId: number,
  payload: CreateLeaveRequest,
) => {
  const response = await fetchLeaveEndpointWithFallback(
    `/leave-requests/${leaveRequestId}`,
    {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
    },
  );

  const result = (await response.json()) as ApiResponse<LeaveRequest>;

  if (!response.ok || !result.data) {
    throw new Error(result.message ?? "Unable to update leave request");
  }

  return result.data;
};

export const deleteLeaveRequest = async (leaveRequestId: number) => {
  const response = await fetchLeaveEndpointWithFallback(
    `/leave-requests/${leaveRequestId}`,
    {
      method: "DELETE",
    },
  );

  const result = (await response.json()) as ApiResponse<LeaveRequest>;

  if (!response.ok) {
    throw new Error(result.message ?? "Unable to delete leave request");
  }

  return result.data;
};
