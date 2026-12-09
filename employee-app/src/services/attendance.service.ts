import type {
  SelfAttendance,
  ManualAttendanceResponse,
  AttendanceCheckResponse,
} from "../types/attendance.types";

import { authFetch } from "../utils/authFetch";

// Get employee attendance
export const getSelfAttendance = async (): Promise<SelfAttendance> => {
  const response = await authFetch(
    `${import.meta.env.VITE_BASE_URL ?? "/api"}/attendance/self`,
  );

  const result = (await response.json()) as {
    data?: SelfAttendance;
    message?: string;
  };

  if (!response.ok || !result.data) {
    throw new Error(result.message ?? "Unable to load attendance");
  }

  return result.data;
};

// Format local date and time
function formatLocalYYYYMMDDHHmmss(date = new Date()) {
  const pad = (num: number) => String(num).padStart(2, "0");

  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const min = pad(date.getMinutes());
  const ss = pad(date.getSeconds());

  return `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss}`;
}

export const getManualAttendanceTime = () => {
  const now = new Date();
  const client_datetime = formatLocalYYYYMMDDHHmmss(now);

  const [client_date, client_time] = client_datetime.split(" ");

  return {
    client_date,
    client_time,
    client_datetime,
  };
};

// Manual attendance
export const addManualAttendance = async ({
  client_date,
  client_time,
}: {
  client_date: string;
  client_time: string;
}) => {
  const response = await authFetch(
    `${import.meta.env.VITE_BASE_URL ?? "/api"}/attendance/manual/add`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        att_date: client_date,
        attendance_time: client_time,
      }),
    },
  );

  const result = (await response.json()) as {
    data?: ManualAttendanceResponse;
    message?: string;
  };

  if (!response.ok || !result.data) {
    throw new Error(result.message ?? "Unable to mark attendance");
  }

  return {
    data: result.data,
    client_time,
  };
};

// QR attendance
export const checkAttendance = async (qr_token: string) => {
  const now = new Date();
  const client_datetime = formatLocalYYYYMMDDHHmmss(now);

  const [client_date, client_time] = client_datetime.split(" ");

  const response = await authFetch(
    `${import.meta.env.VITE_BASE_URL ?? "/api"}/attendance/check`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        qr_token,
        client_date,
        client_time,
        client_datetime,
      }),
    },
  );

  const result = (await response.json()) as {
    success?: boolean;
    data?: AttendanceCheckResponse;
    message?: string;
  };

  if (!response.ok || !result.data) {
    throw new Error(result.message ?? "Unable to mark attendance");
  }

  return {
    data: result.data,
    client_time,
  };
};

export type ManualAttendancePayload = {
  att_date: string;
  attendance_time: string;
};
