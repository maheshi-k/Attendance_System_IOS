const FONT = "'Segoe UI', -apple-system, BlinkMacSystemFont, Arial, sans-serif";

const COLORS = {
  page: "#f5f5f5",
  card: "#ffffff",
  panel: "#f3f9fd",
  border: "#e0e0e0",
  text: "#242424",
  muted: "#616161",
  accent: "#416900",
};

/* ---------- HTML helpers ---------- */

const detailRow = (label, value) => `
  <tr>
    <td width="140" valign="top" style="padding:12px 0; border-bottom:1px solid ${COLORS.border}; font-family:${FONT}; font-size:14px; color:${COLORS.muted};">${label}</td>
    <td valign="top" style="padding:12px 0; border-bottom:1px solid ${COLORS.border}; font-family:${FONT}; font-size:14px; font-weight:600; color:${COLORS.text}; word-break:break-word;">${value}</td>
  </tr>`;

const dateCell = (label, value, width) => `
  <td width="${width}" valign="top" style="padding:14px 16px; font-family:${FONT};">
    <div style="font-size:12px; color:${COLORS.muted};">${label}</div>
    <div style="font-size:16px; font-weight:600; color:${COLORS.text}; padding-top:2px;">${value}</div>
  </td>`;

// Outlook desktop ignores padding and rounded corners on links, so it gets a VML button.
const actionButton = (url, label) => `
  <!--[if mso]>
  <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${url}" style="height:40px; v-text-anchor:middle; width:210px;" arcsize="10%" stroke="f" fillcolor="${COLORS.accent}">
    <w:anchorlock/>
    <center style="color:#ffffff; font-family:'Segoe UI', Arial, sans-serif; font-size:14px; font-weight:bold;">${label}</center>
  </v:roundrect>
  <![endif]-->
  <!--[if !mso]><!-->
  <a href="${url}" style="display:inline-block; background-color:${COLORS.accent}; color:#ffffff; font-family:${FONT}; font-size:14px; font-weight:600; line-height:40px; text-align:center; text-decoration:none; width:210px; border-radius:4px;">${label}</a>
  <!--<![endif]-->`;

/* ---------- HTML body (pass in escaped values only) ---------- */

export function buildLeaveRequestHtml({
  supervisorName,
  employeeName,
  leaveRequestId,
  leaveTypeName,
  startDate,
  endDate,
  totalDays,
  reason,
  appUrl,
}) {
  return `<!DOCTYPE html>
<html lang="en" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>New leave request</title>
</head>
<body style="margin:0; padding:0; background-color:${COLORS.page};">
  <div style="display:none; max-height:0; overflow:hidden; mso-hide:all;">
    ${employeeName} requested ${leaveTypeName}, ${startDate} to ${endDate}.
  </div>

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLORS.page}">
    <tr>
      <td align="center" style="padding:24px 12px;">
        <!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLORS.card}" style="max-width:600px; border:1px solid ${COLORS.border}; border-radius:8px;">

          <!-- Header -->
          <tr>
            <td style="padding:20px 32px; border-bottom:3px solid ${COLORS.accent}; font-family:${FONT}; font-size:14px; font-weight:600; color:${COLORS.accent};">
              Attendance System
            </td>
          </tr>

          <!-- Introduction -->
          <tr>
            <td style="padding:28px 32px 20px; font-family:${FONT}; color:${COLORS.text};">
              <h1 style="margin:0 0 16px; font-size:22px; line-height:30px; font-weight:600;">Leave request awaiting your review</h1>
              <p style="margin:0 0 8px; font-size:14px; line-height:22px;">Hi ${supervisorName},</p>
              <p style="margin:0; font-size:14px; line-height:22px;"><strong>${employeeName}</strong> has submitted a new leave request.</p>
            </td>
          </tr>

          <!-- Date summary -->
          <tr>
            <td style="padding:0 32px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLORS.panel}" style="border-radius:6px;">
                <tr>
                  ${dateCell("Start date", startDate, "37%")}
                  ${dateCell("End date", endDate, "37%")}
                  ${dateCell("Total days", totalDays, "26%")}
                </tr>
              </table>
            </td>
          </tr>

          <!-- Request details -->
          <tr>
            <td style="padding:8px 32px 0;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                ${detailRow("Request ID", leaveRequestId)}
                ${detailRow("Leave type", leaveTypeName)}
                ${detailRow("Reason", reason)}
              </table>
            </td>
          </tr>

          <!-- Action -->
          <tr>
            <td style="padding:24px 32px 28px; font-family:${FONT};">
              ${actionButton(appUrl, "Review leave request")}
              <p style="margin:16px 0 0; font-size:12px; line-height:18px; color:${COLORS.muted}; word-break:break-all;">
                If the button does not work, open this link:<br>
                <a href="${appUrl}" style="color:${COLORS.accent};">${appUrl}</a>
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding:16px 32px; border-top:1px solid ${COLORS.border}; font-family:${FONT}; font-size:12px; color:${COLORS.muted};">
              Please review this request in the Attendance System.
            </td>
          </tr>
        </table>
        <!--[if mso]></td></tr></table><![endif]-->
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/* ---------- Plain-text body (raw values) ---------- */

export function buildLeaveRequestText({
  supervisorName,
  employeeName,
  leaveRequestId,
  leaveTypeName,
  startDate,
  endDate,
  totalDays,
  reason,
  appUrl,
}) {
  return [
    `Hi ${supervisorName || "Supervisor"},`,
    "",
    `${employeeName || "Employee"} submitted a leave request.`,
    "",
    `Request ID: ${leaveRequestId}`,
    `Leave Type: ${leaveTypeName}`,
    `Start Date: ${startDate}`,
    `End Date: ${endDate}`,
    `Total Days: ${totalDays}`,
    `Reason: ${reason || "No reason provided"}`,
    "",
    `Review Leave Request: ${appUrl}`,
    "",
    "Please review this request in the Attendance System.",
  ].join("\n");
}