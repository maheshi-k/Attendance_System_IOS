import sql from "mssql";
import bcrypt from "bcryptjs";
import { generateInitialLeaveBalances } from "../leave/leaveAllocation.service.js";
import { calculateEmploymentBasedLeaveAllocation } from "../leave/leaveAllocation.service.js";
import { validateJoiningDate } from "../leave/leaveAllocation.service.js";
import { validateMedicalMaxDays } from "../leave/leaveAllocation.service.js";
import { validateProbationCasualMonthlyRate } from "../leave/leaveAllocation.service.js";
import { validateEmploymentHistory } from "./employmentHistoryValidation.util.js";

export const getSriLankaCalendarYear = (timestamp = new Date()) => {
  const date = timestamp instanceof Date ? timestamp : new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    throw new Error("Invalid reference timestamp");
  }

  const yearParts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Colombo",
    year: "numeric",
  }).formatToParts(date);
  const year = Number(
    yearParts.find((part) => part.type === "year")?.value
  );

  if (!Number.isInteger(year)) {
    throw new Error("Unable to determine Sri Lanka calendar year");
  }

  return year;
};

const getProbationCasualMonthlyRate = () =>
  validateProbationCasualMonthlyRate(
    process.env.PROBATION_CASUAL_LEAVE_PER_MONTH
  );

const resolveEffectiveTo = (history) => {
  if (history.is_present) {
    return null;
  }
  if (history.effective_to) {
    return validateJoiningDate(String(history.effective_to));
  }
  return new Date().toISOString().slice(0, 10);
};

const normalizeHistoriesForPersistence = (histories) =>
  histories.map((history) => ({
    ...history,
    employment_type: history.employment_type ?? null,
    effective_from: validateJoiningDate(String(history.effective_from)),
    effective_to: resolveEffectiveTo(history),
  }));

const profilePhotoDataUrl = (photo) => {
  if (!photo) {
    return null;
  }

  const buffer = Buffer.isBuffer(photo)
    ? photo
    : Buffer.from(photo.data || photo);
  let mimeType = "image/jpeg";

  if (buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    mimeType = "image/png";
  } else if (buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP") {
    mimeType = "image/webp";
  }

  return `data:${mimeType};base64,${buffer.toString("base64")}`;
};

export const getAllEmployees = async () => {
  const result = await sql.query(`
    SELECT
      e.emp_id,
      e.emp_code,
      e.first_name,
      e.last_name,
      e.email_1,
      e.role_id,
      r.role_name,
      e.supervisor_id,
      e.profile_photo,
      e.employment_status,
      e.mobile_no_1,
      e.mobile_no_2,
      e.nic,
      e.designation,
      e.email_2,
      e.gender,
      e.address,
      e.joining_date,
      latest_employment.employment_type,
      e.is_active,
      e.created_at,
      e.updated_at
    FROM EMP_Emp e
    LEFT JOIN ROLE_Role r
      ON e.role_id = r.role_id
    OUTER APPLY (
      SELECT TOP 1 dh.employment_type
      FROM EMP_DesignationHistory dh
      WHERE dh.emp_id = e.emp_id
      ORDER BY
        CASE WHEN dh.effective_to IS NULL THEN 0 ELSE 1 END,
        dh.effective_from DESC,
        dh.designation_history_id DESC
    ) latest_employment
    WHERE e.is_active = 1
    ORDER BY e.emp_id DESC;
  `);

  return result.recordset.map((employee) => ({
    ...employee,
    profile_photo: profilePhotoDataUrl(employee.profile_photo),
  }));
};

export const createEmployee = async (employeeData) => {
  const {
    emp_code,
    first_name,
    last_name,
    email_1,
    email_2,
    password,
    nic,
    gender,
    address,
    role_id,
    supervisor_id,
    profile_photo,
    employment_status,
    employment_type,
    mobile_no_1,
    mobile_no_2,
    joining_date,
    designation,
    is_present,
    effective_to,
    designation_history,
  } = employeeData;

  const normalizedJoiningDate = validateJoiningDate(joining_date);

  // Hash password
  const passwordHash = await bcrypt.hash(password, 10);
  const transaction = new sql.Transaction();
  let transactionStarted = false;

  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    transactionStarted = true;

    const employeeRequest = new sql.Request(transaction);

    employeeRequest.input("emp_code", sql.VarChar(20), emp_code);
    employeeRequest.input("first_name", sql.VarChar(50), first_name);
    employeeRequest.input("last_name", sql.VarChar(50), last_name);
    employeeRequest.input("email_1", sql.VarChar(100), email_1);
    employeeRequest.input("email_2", sql.VarChar(100), email_2 || null);
    employeeRequest.input("password_hash", sql.VarChar(255), passwordHash);
    employeeRequest.input("nic", sql.VarChar(20), nic);
    employeeRequest.input("gender", sql.VarChar(20), gender);
    employeeRequest.input("address", sql.VarChar(255), address || null);
    employeeRequest.input("role_id", sql.Int, role_id);
    employeeRequest.input("supervisor_id", sql.Int, supervisor_id || null);

    employeeRequest.input(
      "profile_photo",
      sql.VarBinary(sql.MAX),
      profile_photo || null
    );

    employeeRequest.input(
      "employment_status",
      sql.VarChar(30),
      employment_status || "Active"
    );

    employeeRequest.input("mobile_no_1", sql.VarChar(20), mobile_no_1);
    employeeRequest.input("mobile_no_2", sql.VarChar(20), mobile_no_2 || null);
    employeeRequest.input("joining_date", sql.Date, normalizedJoiningDate);
    employeeRequest.input("designation", sql.VarChar(100), designation);

    // 1. Create employee
    const result = await employeeRequest.query(`
      INSERT INTO EMP_Emp (
        emp_code,
        first_name,
        last_name,
        email_1,
        email_2,
        password_hash,
        nic,
        gender,
        address,
        role_id,
        supervisor_id,
        profile_photo,
        employment_status,
        mobile_no_1,
        mobile_no_2,
        joining_date,
        designation
      )
      OUTPUT
        INSERTED.emp_id,
        INSERTED.emp_code,
        INSERTED.first_name,
        INSERTED.last_name,
        INSERTED.email_1,
        INSERTED.email_2,
        INSERTED.nic,
        INSERTED.gender,
        INSERTED.address,
        INSERTED.role_id,
        INSERTED.supervisor_id,
        INSERTED.profile_photo,
        INSERTED.employment_status,
        INSERTED.mobile_no_1,
        INSERTED.mobile_no_2,
        INSERTED.joining_date,
        INSERTED.designation,
        INSERTED.is_active,
        INSERTED.created_at,
        INSERTED.updated_at
      VALUES (
        @emp_code,
        @first_name,
        @last_name,
        @email_1,
        @email_2,
        @password_hash,
        @nic,
        @gender,
        @address,
        @role_id,
        @supervisor_id,
        @profile_photo,
        @employment_status,
        @mobile_no_1,
        @mobile_no_2,
        @joining_date,
        @designation
      )
    `);

    const employee = result.recordset[0];
    if (!employee?.emp_id) {
      throw new Error("Employee creation did not return an employee ID");
    }

    // 2. Add initial designation to designation history
    const histories = designation_history?.length
      ? designation_history
      : [{
          designation,
          employment_type: employment_type || null,
          effective_from: normalizedJoiningDate,
          is_present,
          effective_to,
        }];
    const normalizedHistories = normalizeHistoriesForPersistence(histories);
    validateEmploymentHistory(normalizedHistories, {
      allowNullEmploymentType: true,
    });

    for (const history of normalizedHistories) {
      const historyRequest = new sql.Request(transaction);
      historyRequest.input("emp_id", sql.Int, employee.emp_id);
      historyRequest.input("designation", sql.VarChar(100), history.designation);
      historyRequest.input(
        "employment_type",
        sql.VarChar(20),
        history.employment_type ?? null
      );
      historyRequest.input("effective_from", sql.Date, history.effective_from);
      historyRequest.input(
        "effective_to",
        sql.Date,
        history.effective_to,
      );
      await historyRequest.query(`
        INSERT INTO EMP_DesignationHistory (
          emp_id, designation, employment_type, effective_from, effective_to
        )
        VALUES (
          @emp_id,
          @designation,
          @employment_type,
          @effective_from,
          @effective_to
        )
      `);
    }

    // 3. Retrieve active supported leave types
    const leaveTypeRequest = new sql.Request(transaction);
    const leaveTypeResult = await leaveTypeRequest.query(`
      SELECT
        leave_type_id,
        leave_type_code,
        max_days,
        is_active
      FROM LEAVE_LeaveType
      WHERE is_active = 1
        AND UPPER(LTRIM(RTRIM(leave_type_code))) IN (
          'ANNUAL',
          'CASUAL',
          'MEDICAL',
          'NO_PAY'
        )
    `);

    const referenceYear = getSriLankaCalendarYear();
    const supportedLeaveTypeCodes = new Set([
      "ANNUAL",
      "CASUAL",
      "MEDICAL",
      "NO_PAY",
    ]);
    const supportedLeaveTypes = leaveTypeResult.recordset
      .filter((leaveType) =>
        (leaveType.is_active === true ||
          leaveType.is_active === 1 ||
          leaveType.is_active === undefined) &&
        supportedLeaveTypeCodes.has(
          String(leaveType.leave_type_code ?? "")
            .trim()
            .toUpperCase()
        )
      )
      .map((leaveType) => ({
        ...leaveType,
        leave_type_code: String(leaveType.leave_type_code)
          .trim()
          .toUpperCase(),
      }));

    const medicalLeaveTypes = supportedLeaveTypes.filter(
      (leaveType) => leaveType.leave_type_code === "MEDICAL"
    );

    if (medicalLeaveTypes.length !== 1) {
      const error = new Error(
        medicalLeaveTypes.length === 0
        ? "Medical Leave requires exactly one active leave type configuration"
        : "Medical Leave configuration must contain exactly one active leave type"
      );
      error.code =
        medicalLeaveTypes.length === 0
        ? "MEDICAL_LEAVE_CONFIGURATION_REQUIRED"
        : "MEDICAL_LEAVE_CONFIGURATION_CONFLICT";
      throw error;
    }

    validateMedicalMaxDays(medicalLeaveTypes[0].max_days);

    const hasResolvableEmploymentHistory = normalizedHistories.every(
      (history) =>
        history &&
        (history.employment_type === "Probation" ||
          history.employment_type === "Permanent")
    );
    const probationCasualMonthlyRate = getProbationCasualMonthlyRate();

    const balances = hasResolvableEmploymentHistory
      ? [referenceYear, referenceYear + 1]
        .flatMap((targetLeaveYear) =>
          calculateEmploymentBasedLeaveAllocation({
            joiningDate: normalizedJoiningDate,
            employmentHistory: normalizedHistories,
            targetYear: targetLeaveYear,
            leaveTypes: supportedLeaveTypes,
            evaluationDate: `${targetLeaveYear}-12-31`,
            probationCasualMonthlyRate,
          }).allocations
            .filter((allocation) => {
              if (allocation.leave_type_code === "NO_PAY") {
                return false;
              }
              if (allocation.leave_type_code === "MEDICAL") {
                return true;
              }
              return allocation.allocated_days > 0;
            })
            .map((allocation) => ({
              leave_type_id: allocation.leave_type_id,
              leave_type_code: allocation.leave_type_code,
              leave_year: targetLeaveYear,
              allocated_days: allocation.allocated_days,
            }))
        )
      : generateInitialLeaveBalances(
        normalizedJoiningDate,
        referenceYear,
        supportedLeaveTypes
      );

    // 4. Insert only missing initial balances
    for (const balance of balances) {
      const balanceRequest = new sql.Request(transaction);
      balanceRequest.input("emp_id", sql.Int, employee.emp_id);
      balanceRequest.input(
        "leave_type_id",
        sql.Int,
        balance.leave_type_id
      );
      balanceRequest.input("leave_year", sql.Int, balance.leave_year);
      balanceRequest.input(
        "allocated_days",
        sql.Decimal(5, 2),
        balance.allocated_days
      );

      await balanceRequest.query(`
        IF NOT EXISTS (
        SELECT 1
        FROM LEAVE_EmployeeBalance WITH (UPDLOCK, HOLDLOCK)
        WHERE emp_id = @emp_id
          AND leave_type_id = @leave_type_id
          AND leave_year = @leave_year
      )
        BEGIN
          INSERT INTO LEAVE_EmployeeBalance (
            emp_id,
            leave_type_id,
            leave_year,
            allocated_days,
            carried_forward_days,
            used_days
          )
          VALUES (
            @emp_id,
            @leave_type_id,
            @leave_year,
            @allocated_days,
            0,
            0
          );
        END;
      `);
    }

    await transaction.commit();

    return {
      ...employee,
      profile_photo: profilePhotoDataUrl(employee.profile_photo),
    };
  } catch (error) {
    if (transactionStarted) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error("Employee creation rollback failed:", rollbackError);
      }
    }

    throw error;
  }
};

export const getEmployeeByID = async(emp_id) => {
  const result = await sql.query(`SELECT * FROM EMP_Emp WHERE emp_id = ${emp_id} `);

  const employee = result.recordset[0];

  return employee
    ? {
        ...employee,
        profile_photo: profilePhotoDataUrl(employee.profile_photo),
      }
    : employee;
}

export const getEmployeesBySupervisorID = async(supervisor_id) => {
  const result = await sql.query(`SELECT * FROM EMP_Emp WHERE supervisor_id = ${supervisor_id} `);

  return result.recordset.map((employee) => ({
    ...employee,
    profile_photo: profilePhotoDataUrl(employee.profile_photo),
  }));
}

export const UpdateEmployeeByID = async (emp_id, employeeData) => {
  const {
    first_name,
    last_name,
    email_1,
    email_2,
    password,
    role_id,
    supervisor_id,
    profile_photo,
    employment_status,
    employment_type,
    mobile_no_1,
    mobile_no_2,
    nic,
    gender,
    address,
    joining_date,
    designation,
    is_present = true,
    effective_to,
    designation_history,
  } = employeeData;

  const passwordHash = password ? await bcrypt.hash(password, 10) : null;
  const transaction = new sql.Transaction();
  let transactionStarted = false;

  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    transactionStarted = true;

    const request = new sql.Request(transaction);
    request.input("emp_id", sql.Int, emp_id);
    request.input("first_name", sql.VarChar(50), first_name);
    request.input("last_name", sql.VarChar(50), last_name);
    request.input("email_1", sql.VarChar(100), email_1);
    request.input("email_2", sql.VarChar(100), email_2 || null);
    request.input("password_hash", sql.VarChar(255), passwordHash);
    request.input("role_id", sql.Int, role_id);
    request.input("supervisor_id", sql.Int, supervisor_id || null);
    request.input("profile_photo", sql.VarBinary(sql.MAX), profile_photo || null);
    request.input("employment_status", sql.VarChar(30), employment_status);
    request.input("mobile_no_1", sql.VarChar(20), mobile_no_1);
    request.input("mobile_no_2", sql.VarChar(20), mobile_no_2 || null);
    request.input("designation", sql.VarChar(100), designation);
    request.input("nic", sql.VarChar(20), nic);
    request.input("gender", sql.VarChar(20), gender);
    request.input("address", sql.VarChar(255), address || null);
    request.input("joining_date", sql.Date, joining_date);

    const result = await request.query(`
      UPDATE EMP_Emp
      SET
        first_name = @first_name,
        last_name = @last_name,
        email_1 = @email_1,
        email_2 = @email_2,
        password_hash = COALESCE(@password_hash, password_hash),
        role_id = @role_id,
        supervisor_id = @supervisor_id,
        profile_photo = COALESCE(@profile_photo, profile_photo),
        employment_status = @employment_status,
        mobile_no_1 = @mobile_no_1,
        mobile_no_2 = @mobile_no_2,
        designation = @designation,
        nic = @nic,
        gender = @gender,
        address = @address,
        joining_date = @joining_date,
        updated_at = GETDATE()
      OUTPUT
        INSERTED.emp_id,
        INSERTED.emp_code,
        INSERTED.first_name,
        INSERTED.last_name,
        INSERTED.email_1,
        INSERTED.email_2,
        INSERTED.role_id,
        INSERTED.supervisor_id,
        INSERTED.profile_photo,
        INSERTED.employment_status,
        INSERTED.mobile_no_1,
        INSERTED.mobile_no_2,
        INSERTED.designation,
        INSERTED.nic,
        INSERTED.gender,
        INSERTED.address,
        INSERTED.joining_date,
        INSERTED.is_active,
        INSERTED.created_at,
        INSERTED.updated_at
      WHERE emp_id = @emp_id
    `);

    const employee = result.recordset[0];
    if (!employee) {
      await transaction.rollback();
      transactionStarted = false;
      return employee;
    }

    const currentHistoryRequest = new sql.Request(transaction);
    currentHistoryRequest.input("emp_id", sql.Int, emp_id);
    currentHistoryRequest.input("designation", sql.VarChar(100), designation);
    const currentHistory = await currentHistoryRequest.query(`
      SELECT TOP 1 designation_history_id
      FROM EMP_DesignationHistory
      WHERE emp_id = @emp_id AND designation = @designation
      ORDER BY effective_from DESC
    `);

    if (designation_history?.length) {
      const normalizedHistories =
        normalizeHistoriesForPersistence(designation_history);
      validateEmploymentHistory(normalizedHistories, {
        allowNullEmploymentType: true,
      });

      const deleteHistoryRequest = new sql.Request(transaction);
      deleteHistoryRequest.input("emp_id", sql.Int, emp_id);
      await deleteHistoryRequest.query(`
        DELETE FROM EMP_DesignationHistory
        WHERE emp_id = @emp_id
      `);

      for (const history of normalizedHistories) {
        const historyRequest = new sql.Request(transaction);
        historyRequest.input("emp_id", sql.Int, emp_id);
        historyRequest.input("designation", sql.VarChar(100), history.designation);
        historyRequest.input(
          "employment_type",
          sql.VarChar(20),
          history.employment_type ?? null
        );
        historyRequest.input("effective_from", sql.Date, history.effective_from);
        historyRequest.input(
          "effective_to",
          sql.Date,
          history.effective_to,
        );
        await historyRequest.query(`
          INSERT INTO EMP_DesignationHistory (
            emp_id, designation, employment_type, effective_from, effective_to
          )
          VALUES (
            @emp_id,
            @designation,
            @employment_type,
            @effective_from,
            @effective_to
          )
        `);
      }
    } else if (currentHistory.recordset[0]) {
      const historyRequest = new sql.Request(transaction);
      historyRequest.input(
        "designation_history_id",
        sql.Int,
        currentHistory.recordset[0].designation_history_id,
      );
      historyRequest.input(
        "effective_to",
        sql.Date,
        is_present ? null : effective_to || new Date(),
      );
      await historyRequest.query(`
        UPDATE EMP_DesignationHistory
        SET effective_to = @effective_to, updated_at = GETDATE()
        WHERE designation_history_id = @designation_history_id
      `);
    } else {
      const closeRequest = new sql.Request(transaction);
      closeRequest.input("emp_id", sql.Int, emp_id);
      await closeRequest.query(`
        UPDATE EMP_DesignationHistory
        SET effective_to = COALESCE(effective_to, CAST(GETDATE() AS DATE)),
            updated_at = GETDATE()
        WHERE emp_id = @emp_id AND effective_to IS NULL
      `);

      const historyRequest = new sql.Request(transaction);
      historyRequest.input("emp_id", sql.Int, emp_id);
      historyRequest.input("designation", sql.VarChar(100), designation);
      historyRequest.input("employment_type", sql.VarChar(20), employment_type || null);
      historyRequest.input("effective_from", sql.Date, joining_date);
      historyRequest.input(
        "effective_to",
        sql.Date,
        is_present ? null : effective_to || new Date(),
      );
      await historyRequest.query(`
        INSERT INTO EMP_DesignationHistory (
          emp_id, designation, employment_type, effective_from, effective_to
        )
        VALUES (
          @emp_id,
          @designation,
          @employment_type,
          @effective_from,
          @effective_to
        )
      `);
    }

    await transaction.commit();
    transactionStarted = false;

    return {
      ...employee,
      profile_photo: profilePhotoDataUrl(employee.profile_photo),
    };
  } catch (error) {
    if (transactionStarted) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error("Employee update rollback failed:", rollbackError);
      }
    }

    throw error;
  }
};

export const updateEmployeeStatus = async (emp_id, is_active) => {
  const result = await sql.query`
    UPDATE EMP_Emp
    SET
      is_active = ${is_active},
      updated_at = GETDATE()
    OUTPUT
      INSERTED.emp_id,
      INSERTED.emp_code,
      INSERTED.first_name,
      INSERTED.last_name,
      INSERTED.email_1,
      INSERTED.email_2,
      INSERTED.role_id,
      INSERTED.profile_photo,
      INSERTED.employment_status,
      INSERTED.mobile_no_1,
      INSERTED.mobile_no_2,
      INSERTED.nic,
      INSERTED.gender,
      INSERTED.address,
      INSERTED.joining_date,
      INSERTED.designation,
      INSERTED.is_active,
      INSERTED.created_at,
      INSERTED.updated_at
    WHERE emp_id = ${emp_id}
  `;

  return result.recordset[0];
};

export const deleteEmployee = async (emp_id) => {
  const request = new sql.Request();
  request.input("emp_id", sql.Int, emp_id);

  const result = await request.query(`
    UPDATE EMP_Emp
    SET
      is_active = 0,
      updated_at = GETDATE()
    WHERE emp_id = @emp_id
  `);

  return result.rowsAffected[0] > 0;
};

export const getEmployeeByStatus = async (employment_status) => {
  const request = new sql.Request();
  const result = await request
    .input("employment_status", sql.VarChar(30), employment_status)
    .query(`
    SELECT
      e.emp_id,
      e.emp_code,
      e.first_name,
      e.last_name,
      e.email_1,
      e.email_2,
      e.role_id,
      r.role_name,
      e.supervisor_id,
      e.profile_photo,
      e.employment_status,
      e.mobile_no_1,
      e.mobile_no_2,
      e.nic,
      e.designation,
      e.gender,
      e.address,
      e.joining_date,
      latest_employment.employment_type,
      e.is_active,
      e.created_at,
      e.updated_at
    FROM EMP_Emp e
    LEFT JOIN ROLE_Role r
      ON e.role_id = r.role_id
    OUTER APPLY (
      SELECT TOP 1 dh.employment_type
      FROM EMP_DesignationHistory dh
      WHERE dh.emp_id = e.emp_id
      ORDER BY
        CASE WHEN dh.effective_to IS NULL THEN 0 ELSE 1 END,
        dh.effective_from DESC,
        dh.designation_history_id DESC
    ) latest_employment
    WHERE e.employment_status = @employment_status
      AND e.is_active = 1
  `);
  return result.recordset.map((employee) => ({
    ...employee,
    profile_photo: profilePhotoDataUrl(employee.profile_photo),
  }));
}

export const getActiveEmployeeCount = async () => {
  const result = await sql.query(`
    SELECT COUNT(*) AS active_count
    FROM EMP_Emp
    WHERE is_active = 1
  `);

  return result.recordset[0].active_count;
};

export const getAllSupervisors = async () => {
  const result = await sql.query(`
    SELECT
    e.emp_id,
    e.emp_code,
    e.first_name,
    e.last_name,
    e.designation
FROM EMP_Emp e
INNER JOIN ROLE_Role r
    ON e.role_id = r.role_id
WHERE
    r.role_name = 'Supervisor'
    AND e.is_active = 1
ORDER BY e.first_name, e.last_name;
  `);

  return result.recordset;
};

export const getMyProfile = async (emp_id) => {
  const request = new sql.Request();

  request.input("emp_id", sql.Int, emp_id);

  try {
    const result = await request.query(`
      SELECT
        e.emp_id,
        e.emp_code,
        e.first_name,
        e.last_name,
        e.email_1,
        e.email_2,
        e.mobile_no_1,
        e.mobile_no_2,
        e.address,
        e.gender,
        e.nic,
        e.profile_photo,
        e.joining_date,
        e.employment_status,
        e.designation,
        e.role_id,
        r.role_name
      FROM EMP_Emp e
      LEFT JOIN ROLE_Role r
        ON e.role_id = r.role_id
      WHERE e.emp_id = @emp_id
    `);

    const employee = result.recordset[0];

    return employee
      ? {
          ...employee,
          profile_photo: profilePhotoDataUrl(employee.profile_photo),
        }
      : null;
  } catch (error) {
    console.error("Get my profile service error:", error);
    throw error;
  }
};

export const updateMyProfile = async (emp_id, profileData) => {
  const {
    first_name,
    last_name,
    email_2,
    mobile_no_1,
    mobile_no_2,
    address,
    gender,
    nic,
    profile_photo,
  } = profileData;
  const request = new sql.Request();

  request.input("emp_id", sql.Int, emp_id);
  request.input("first_name", sql.VarChar(50), first_name);
  request.input("last_name", sql.VarChar(50), last_name);
  request.input("email_2", sql.VarChar(100), email_2 || null);
  request.input("mobile_no_1", sql.VarChar(20), mobile_no_1);
  request.input("mobile_no_2", sql.VarChar(20), mobile_no_2 || null);
  request.input("address", sql.VarChar(255), address || null);
  request.input("gender", sql.VarChar(20), gender);
  request.input("nic", sql.VarChar(20), nic);
  request.input("profile_photo", sql.VarBinary(sql.MAX), profile_photo || null);

  const result = await request.query(`
    UPDATE EMP_Emp
    SET
      first_name = @first_name,
      last_name = @last_name,
      email_2 = @email_2,
      mobile_no_1 = @mobile_no_1,
      mobile_no_2 = @mobile_no_2,
      address = @address,
      gender = @gender,
      nic = @nic,
      profile_photo = COALESCE(@profile_photo, profile_photo),
      updated_at = GETDATE()
    OUTPUT
      INSERTED.emp_id,
      INSERTED.emp_code,
      INSERTED.first_name,
      INSERTED.last_name,
      INSERTED.email_1,
      INSERTED.email_2,
      INSERTED.mobile_no_1,
      INSERTED.mobile_no_2,
      INSERTED.address,
      INSERTED.gender,
      INSERTED.nic,
      INSERTED.profile_photo,
      INSERTED.joining_date,
      INSERTED.employment_status,
      INSERTED.designation,
      INSERTED.role_id,
      INSERTED.is_active,
      INSERTED.created_at,
      INSERTED.updated_at
    WHERE emp_id = @emp_id
  `);

  const employee = result.recordset[0];

  return employee ? getMyProfile(emp_id) : null;
};