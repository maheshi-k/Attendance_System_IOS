declare const __OFFICE_CONFIG__: {
  startHour: number;
  startMinute: number;
  closeHour: number;
  closeMinute: number;
};

export const OFFICE_START_HOUR = __OFFICE_CONFIG__.startHour;
export const OFFICE_START_MINUTE = __OFFICE_CONFIG__.startMinute;

export const OFFICE_CLOSE_HOUR = __OFFICE_CONFIG__.closeHour;
export const OFFICE_CLOSE_MINUTE = __OFFICE_CONFIG__.closeMinute;
