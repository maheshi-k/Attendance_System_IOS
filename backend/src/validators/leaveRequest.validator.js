import Joi from "joi";

export const createLeaveRequestSchema = Joi.object({
  emp_id: Joi.number()
    .integer()
    .positive()
    .optional(),

  duration_mode: Joi.string()
    .valid("date_range", "single_day")
    .default("date_range"),

  leave_type_id: Joi.number()
    .integer()
    .positive()
    .required(),

  start_date: Joi.date()
    .iso()
    .when("duration_mode", {
      is: "date_range",
      then: Joi.required(),
      otherwise: Joi.optional(),
    }),

  end_date: Joi.date()
    .iso()
    .when("duration_mode", {
      is: "date_range",
      then: Joi.date().iso().min(Joi.ref("start_date")).required(),
      otherwise: Joi.optional(),
    }),

  date: Joi.date()
    .iso()
    .when("duration_mode", {
      is: "single_day",
      then: Joi.required(),
      otherwise: Joi.optional(),
    }),

  day_type: Joi.string()
    .valid("full_day", "half_day")
    .when("duration_mode", {
      is: "single_day",
      then: Joi.required(),
      otherwise: Joi.optional(),
    }),

  half_day_period: Joi.string()
    .valid("morning", "afternoon")
    .when("day_type", {
      is: "half_day",
      then: Joi.required(),
      otherwise: Joi.optional(),
    }),

  reason: Joi.string()
    .trim()
    .max(500)
    .allow("", null),
});