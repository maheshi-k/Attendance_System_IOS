import "dotenv/config";
import nodemailer from "nodemailer";
import { buildLeaveRequestHtml, buildLeaveRequestText } from "./Email/leaveRequestEmail.js";

const SMTP_HOST = process.env.EMAIL_HOST || "smtp-mail.outlook.com";
const SMTP_PORT = Number(process.env.EMAIL_PORT || 587);
const SMTP_SECURE = false;
const SMTP_USER = process.env.EMAIL_USER || "support@clovatel.com";
const SMTP_FROM =
  process.env.EMAIL_FROM || "Attendance System <support@clovatel.com>";

let smtpTransporter = null;
let smtpVerificationPromise = null;

const getSmtpTransporter = () => {
  if (!process.env.EMAIL_PASS) {
    throw new Error("EMAIL_PASS is not configured");
  }

  if (!smtpTransporter) {
    smtpTransporter = nodemailer.createTransport({
      host: SMTP_HOST,
      port: SMTP_PORT,
      secure: SMTP_SECURE,
      requireTLS: true,
      auth: {
        user: SMTP_USER,
        pass: process.env.EMAIL_PASS,
      },
      tls: {
        minVersion: "TLSv1.2",
      },
    });
  }

  return smtpTransporter;
};

const verifySmtpConnection = async () => {
  if (!smtpVerificationPromise) {
    smtpVerificationPromise = getSmtpTransporter()
      .verify()
      .then(() => true)
      .catch((error) => {
        smtpVerificationPromise = null;
        throw error;
      });
  }

  await smtpVerificationPromise;
};

const escapeHtml = (value = "") =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");

/**

 * @param {Object} options
 * @param {string|string[]} options.to
 * @param {string} options.subject
 * @param {string} options.html
 * @param {string} [options.text]
 */
export const sendEmail = async ({ to, subject, html, text }) => {
  try {
    if (!to) {
      throw new Error("Recipient email is required");
    }

    if (!subject) {
      throw new Error("Email subject is required");
    }

    if (!html) {
      throw new Error("Email HTML content is required");
    }

    await verifySmtpConnection();

    const mailOptions = {
      from: SMTP_FROM,
      to,
      subject,
      html,
    };

    if (text) {
      mailOptions.text = text;
    }

    const info = await getSmtpTransporter().sendMail(mailOptions);

    return {
      success: true,
      id: info.messageId,
    };
  } catch (error) {
    console.error("Email service error:", {
      message: error.message,
      code: error.code,
      command: error.command,
      responseCode: error.responseCode,
    });

    throw new Error(error.message || "Failed to send email");
  }
};

export const sendPasswordResetEmail = async ({ to, firstName, resetUrl }) => {
  const safeFirstName = escapeHtml(firstName || "there");
  const safeResetUrl = escapeHtml(resetUrl);

  return sendEmail({
    to,
    subject: "Reset your Attendance System password",
    html: `
      <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1f2937; max-width: 560px;">
        <h2>Password reset requested</h2>
        <p>Hi ${safeFirstName},</p>
        <p>Use the button below to choose a new password for your Attendance System account.</p>
        <p>
          <a href="${safeResetUrl}" style="display: inline-block; padding: 12px 20px; background: #2563eb; color: #ffffff; text-decoration: none; border-radius: 6px;">
            Reset password
          </a>
        </p>
        <p>This link expires in 30 minutes and can be used only once.</p>
        <p>If you did not request this, you can safely ignore this email.</p>
      </div>
    `,
    text: `Hi ${firstName || "there"},\n\nReset your Attendance System password here: ${resetUrl}\n\nThis link expires in 30 minutes and can be used only once. If you did not request this, you can safely ignore this email.`,
  });
};

export const sendLeaveRequestNotificationEmail = async ({
  to,
  supervisorName,
  employeeName,
  leaveTypeName,
  startDate,
  endDate,
  totalDays,
  reason,
  leaveRequestId,
}) => {
  const attendanceAppUrl = String(process.env.ATTENDANCE_APP_URL ?? "").trim();
  if (!attendanceAppUrl) {
    throw new Error("ATTENDANCE_APP_URL is not configured");
  }

  const safeSupervisorName = escapeHtml(supervisorName || "Supervisor");
  const safeEmployeeName = escapeHtml(employeeName || "Employee");
  const safeLeaveTypeName = escapeHtml(leaveTypeName || "Leave");
  const safeStartDate = escapeHtml(startDate || "");
  const safeEndDate = escapeHtml(endDate || "");
  const safeReason = escapeHtml(reason || "No reason provided");
  const safeLeaveRequestId = escapeHtml(String(leaveRequestId || ""));
  const safeTotalDays = escapeHtml(String(totalDays ?? ""));
  const safeAttendanceAppUrl = escapeHtml(attendanceAppUrl);

  return sendEmail({
  to,
  subject: `New leave request submitted by ${employeeName || "an employee"}`,
  html: buildLeaveRequestHtml({
    supervisorName: safeSupervisorName,
    employeeName: safeEmployeeName,
    leaveRequestId: safeLeaveRequestId,
    leaveTypeName: safeLeaveTypeName,
    startDate: safeStartDate,
    endDate: safeEndDate,
    totalDays: safeTotalDays,
    reason: safeReason,
    appUrl: safeAttendanceAppUrl,
  }),
  text: buildLeaveRequestText({
    supervisorName,
    employeeName,
    leaveRequestId,
    leaveTypeName,
    startDate,
    endDate,
    totalDays,
    reason,
    appUrl: attendanceAppUrl,
  }),
});
};