import Joi from "joi";

export const employeeStatusSchema = Joi.string().valid(
  "Active",
  "On Leave",
  "Terminated",
);

const designationHistorySchema = Joi.object({
  designation: Joi.string()
    .trim()
    .max(100)
    .required(),

  employment_type: Joi.string()
    .valid("Probation", "Permanent")
    .allow(null)
    .required(),

  effective_from: Joi.date()
    .iso()
    .required(),

  effective_to: Joi.date()
    .iso()
    .allow(null)
    .optional(),

  is_present: Joi.boolean().optional(),
});

const designationHistoryJsonSchema = Joi.string().custom((value, helpers) => {
  let history;

  try {
    history = JSON.parse(value);
  } catch {
    return helpers.message({
      custom: "designation_history must be valid JSON",
    });
  }

  const { error } = Joi.array()
    .items(designationHistorySchema)
    .validate(history, { abortEarly: false });

  if (error) {
    return helpers.message({
      custom: error.details.map((detail) => detail.message).join("; "),
    });
  }

  return value;
});

export const createEmployeeSchema = Joi.object({
  emp_code: Joi.string()
    .trim()
    .max(20)
    .required(),

  first_name: Joi.string()
    .trim()
    .max(50)
    .required(),

  last_name: Joi.string()
    .trim()
    .max(50)
    .required(),

  email_1: Joi.string()
    .trim()
    .email()
    .max(100)
    .required(),

  email_2: Joi.string()
    .trim()
    .email()
    .max(100)
    .optional()
    .allow(null, ""),

  password: Joi.string()
    .min(6)
    .max(100)
    .required(),

  nic: Joi.string()
    .trim()
    .pattern(/^[0-9]{9}[vVxX]$|^[0-9]{12}$/)
    .required()
    .messages({
      "string.pattern.base":
        "NIC must be a valid Sri Lankan NIC number",
    }),

  role_id: Joi.number()
    .integer()
    .positive()
    .required(),

  supervisor_id: Joi.number()
    .integer()
    .positive()
    .allow(null, "")
    .optional(),

  employment_status: employeeStatusSchema.required(),

  employment_type: Joi.string()
    .valid("Probation", "Permanent")
    .allow(null)
    .optional(),

  mobile_no_1: Joi.string()
    .pattern(/^07\d{8}$/)
    .required()
    .messages({
      "string.pattern.base":
        "Mobile number must be a valid Sri Lankan mobile number",
    }),

  mobile_no_2: Joi.string()
    .pattern(/^07\d{8}$/)
    .optional()
    .allow(null, "")
    .messages({
      "string.pattern.base":
        "Mobile number 2 must be a valid Sri Lankan mobile number",
    }),

  gender: Joi.string()
    .valid("Male", "Female")
    .required(),

  address: Joi.string()
    .trim()
    .max(255)
    .optional()
    .allow(null, ""),

  joining_date: Joi.string()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .custom((value, helpers) => {
      const [year, month, day] = value.split("-").map(Number);
      const date = new Date(Date.UTC(year, month - 1, day));

      if (
        date.getUTCFullYear() !== year ||
        date.getUTCMonth() !== month - 1 ||
        date.getUTCDate() !== day
      ) {
        return helpers.message({
          custom: "joining_date must be a valid date in YYYY-MM-DD format",
        });
      }

      return value;
    })
    .required(),

  designation: Joi.string().required(),

  designation_history: designationHistoryJsonSchema.optional().allow(""),

  is_present: Joi.boolean().default(true),

  effective_to: Joi.date()
    .iso()
    .allow(null, "")
    .optional(),

  is_active: Joi.boolean(),
});

export const updateEmployeeSchema = Joi.object({
  first_name: Joi.string()
    .trim()
    .max(50)
    .required(),

  last_name: Joi.string()
    .trim()
    .max(50)
    .required(),

  nic: Joi.string()
    .trim()
    .pattern(/^[0-9]{9}[vVxX]$|^[0-9]{12}$/)
    .required()
    .messages({
      "string.pattern.base":
        "NIC must be a valid Sri Lankan NIC number",
    }),

  gender: Joi.string()
    .valid("Male", "Female", "Other")
    .required(),

  address: Joi.string()
    .trim()
    .max(255)
    .optional()
    .allow(null, ""),

  email_1: Joi.string()
    .trim()
    .email()
    .max(100)
    .required(),

  email_2: Joi.string()
    .trim()
    .email()
    .max(100)
    .optional()
    .allow(null, ""),

  password: Joi.string()
    .min(6)
    .max(100)
    .optional(),

  mobile_no_1: Joi.string()
    .pattern(/^07\d{8}$/)
    .required()
    .messages({
      "string.pattern.base":
        "Mobile number must be a valid Sri Lankan mobile number",
    }),

  mobile_no_2: Joi.string()
    .pattern(/^07\d{8}$/)
    .optional()
    .allow(null, "")
    .messages({
      "string.pattern.base":
        "Mobile number must be a valid Sri Lankan mobile number",
    }),

  joining_date: Joi.date()
    .iso()
    .required(),

  role_id: Joi.number()
    .integer()
    .positive()
    .required(),

  supervisor_id: Joi.number()
    .integer()
    .positive()
    .allow(null, "")
    .optional(),

  profile_photo: Joi.string()
    .trim()
    .max(500)
    .optional()
    .allow(null, ""),

  employment_status: employeeStatusSchema.required(),

  employment_type: Joi.string()
    .valid("Probation", "Permanent")
    .allow(null)
    .optional(),

  designation: Joi.string()
    .trim()
    .max(100)
    .required(),

  designation_history: designationHistoryJsonSchema.optional().allow(""),

  is_present: Joi.boolean().default(true),

  effective_to: Joi.date()
    .iso()
    .allow(null, "")
    .optional(),
});