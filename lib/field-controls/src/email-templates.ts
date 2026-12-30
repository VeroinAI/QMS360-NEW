import { emailRichTextToPlain, plainTextToEmailRichText, renderEmailRichText, type EmailRichDocument } from "./email-rich-text";
export type EmailRuleTemplateMode = "standard" | "lesson_learned_visual";
export type EmailRuleTemplate = {
  subjectTemplate?: string;
  bodyTemplate?: string;
  bodyRichText?: EmailRichDocument | Record<string, unknown> | null;
  reportAttachment?: string | null;
  reportAttachments?: string[];
  templateMode?: EmailRuleTemplateMode;
  includeAuditFindingTable?: boolean;
};
/** JSON from API/storage is validated before being used as a document. */
export function emailRuleBodyText(template: Pick<EmailRuleTemplate, "bodyTemplate" | "bodyRichText">) {
  return template.bodyRichText != null ? emailRichTextToPlain(template.bodyRichText) : template.bodyTemplate ?? "";
}
export const emailTemplateFields = [
  "recipient_name", "recipient_email", "actor_name", "creator_name", "system_name",
  "app_link",
  "record_reference", "record_name", "audit_name", "audit_schedule_name",
  "audit_start_date", "audit_end_date", "approval_level", "next_approval_level",
  "review_comments", "audit_area", "audit_description", "audit_finding",
  "project_name", "original_planned_audit_dates", "revised_audit_dates", "reschedule_reason",
] as const;
/** Only absolute HTTP(S) URLs can become clickable email links. */
export function normalizeEmailAppLink(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim() || value.length > 2048) return null;
  try {
    const URLConstructor = (globalThis as unknown as {
      URL?: new (value: string) => { protocol: string; hostname: string; username: string; password: string; toString(): string };
    }).URL;
    if (!URLConstructor) return null;
    const url = new URLConstructor(value.trim());
    if (!["http:", "https:"].includes(url.protocol) || !url.hostname || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}
const aliases: Record<string, string> = {
  audit_program_manager_name: "creator_name", program_manager_name: "creator_name",
  process_product_owner_name: "recipient_name", action_taker: "recipient_name",
  audit_from_date: "audit_start_date", audit_to_date: "audit_end_date",
  l1_rejection_reason: "review_comments", l2_rejection_reason: "review_comments", l3_rejection_reason: "review_comments",
};
const tokenPattern = /\{\{?\s*([^{}]+?)\s*\}?\}/g;
function fieldKey(value: string) {
  const key = value.trim().toLowerCase().replace(/[\s/]+/g, "_");
  return aliases[key] ?? key;
}
export function unknownEmailTemplateFields(template: string, allowedNames: readonly string[] = []) {
  return [...new Set([...template.matchAll(tokenPattern)].map(match => fieldKey(match[1]))
    .filter(key => !(emailTemplateFields as readonly string[]).includes(key) && !allowedNames.includes(key)))];
}
const findingEmailColumns = [
  ["projectDepartment", "Project/Department"],
  ["clauseReference", "Clause Reference"],
  ["auditArea", "Audit Area"],
  ["description", "Description"],
  ["findingType", "Finding Type"],
  ["riskLevel", "Risk Level"],
] as const;
const closingLine = /^\s*(?:(?:kind|best|warm|with)\s+regards|regards|sincerely|yours sincerely|respectfully|thank you|thanks|cheers)\b(?:\s*[,!:].*)?\s*$/i;
function findingCell(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : "—";
}
function findingLead(row: Record<string, unknown>) {
  const name = findingCell(row.auditTeamLeadName);
  const email = findingCell(row.auditTeamLeadEmail);
  if (name !== "—" && email !== "—") return `${name} (${email})`;
  return name !== "—" ? name : email;
}
function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[char]!));
}
function auditFindingEmailBlock(value: unknown) {
  if (!Array.isArray(value)) return null;
  const rows = value.filter((row): row is Record<string, unknown> => !!row && typeof row === "object" && !Array.isArray(row));
  const columns = [...findingEmailColumns, ["auditTeamLead", "Audit Team Lead"]] as const;
  const leadFor = (row: Record<string, unknown>) => findingLead(row);
  const htmlRows = rows.length ? rows.map(row => {
    const cells = [...findingEmailColumns.map(([key]) => findingCell(row[key])), leadFor(row)];
    return `<tr>${cells.map(cell => `<td style="border:1px solid #d8d4dc;padding:8px;vertical-align:top;white-space:pre-wrap;word-break:break-word">${escapeHtml(cell)}</td>`).join("")}</tr>`;
  }).join("") : `<tr><td colspan="${columns.length}" style="border:1px solid #d8d4dc;padding:8px">No findings recorded.</td></tr>`;
  const html = `<div style="margin:16px 0;font-family:Arial,sans-serif"><p style="margin:0 0 8px;font-weight:600">Audit Findings</p><table role="table" style="border-collapse:collapse;width:100%;font-size:12px"><thead><tr>${columns.map(([, label]) => `<th scope="col" style="background:#5b2d82;color:#fff;border:1px solid #5b2d82;padding:8px;text-align:left;text-transform:uppercase">${escapeHtml(label)}</th>`).join("")}</tr></thead><tbody>${htmlRows}</tbody></table></div>`;
  const headers = columns.map(([, label]) => label).join(" | ");
  const plainRows = rows.map(row => [...findingEmailColumns.map(([key]) => findingCell(row[key])), leadFor(row)].join(" | "));
  return { html, text: ["Audit Findings", headers, ...(plainRows.length ? plainRows : ["No findings recorded."])].join("\n") };
}
function insertFindingBlockInText(text: string, block: string) {
  const lines = text.split("\n");
  const closeAt = lines.findIndex(line => closingLine.test(line));
  if (closeAt >= 0) {
    lines.splice(closeAt, 0, block, "");
    return lines.join("\n");
  }
  return `${text.replace(/\s*$/, "")}${text.trim() ? "\n\n" : ""}${block}`;
}
function visibleHtmlText(value: string) {
  return value.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}
function insertFindingBlockInHtml(html: string, block: string) {
  const paragraphs = [...html.matchAll(/<p\b[^>]*>[\s\S]*?<\/p>/gi)];
  const closeParagraph = paragraphs.find(paragraph =>
    visibleHtmlText(paragraph[0]).split("\n").some(line => closingLine.test(line)));
  if (closeParagraph?.index !== undefined) {
    return `${html.slice(0, closeParagraph.index)}${block}${html.slice(closeParagraph.index)}`;
  }
  const wrapperEnd = html.toLowerCase().lastIndexOf("</div>");
  return wrapperEnd >= 0 ? `${html.slice(0, wrapperEnd)}${block}${html.slice(wrapperEnd)}` : `${html}${block}`;
}
function htmlFromPlainText(text: string) {
  return `<div>${text.split("\n").map(line =>
    `<p style="margin:0 0 12px;white-space:pre-wrap">${escapeHtml(line) || "<br>"}</p>`,
  ).join("")}</div>`;
}
export function renderEmailRuleTemplate(
  template: EmailRuleTemplate | undefined,
  defaults: { subject: string; text: string },
  values: Record<string, unknown>,
) {
  const resolve = (token: string) => {
    const replacement = values[fieldKey(token)];
    return replacement == null || replacement === "" ? "Not available" : String(replacement);
  };
  const linkForToken = (token: string) => fieldKey(token) === "app_link"
    ? normalizeEmailAppLink(values.app_link) ?? undefined : undefined;
  const render = (value: string) => value.replace(tokenPattern, (_match, token: string) => resolve(token));
  const body = template ? emailRuleBodyText(template) : "";
  const rich = template?.bodyRichText && body.trim()
    ? renderEmailRichText(template.bodyRichText, resolve, linkForToken) : undefined;
  const hasAppLinkToken = [...body.matchAll(tokenPattern)].some(match => fieldKey(match[1]!) === "app_link");
  const linkedPlainBody = !rich && hasAppLinkToken && linkForToken("app_link")
    ? renderEmailRichText(plainTextToEmailRichText(body), resolve, linkForToken) : undefined;
  let text = rich?.text ?? (body.trim() ? render(body) : defaults.text);
  let html = rich?.html ?? linkedPlainBody?.html;
  if (template?.includeAuditFindingTable) {
    const block = auditFindingEmailBlock(values.audit_finding_rows);
    if (block) {
      text = insertFindingBlockInText(text, block.text);
      html = insertFindingBlockInHtml(html ?? htmlFromPlainText(rich?.text ?? (body.trim() ? render(body) : defaults.text)), block.html);
    }
  }
  return {
    subject: template?.subjectTemplate?.trim() ? render(template.subjectTemplate).replace(/[\r\n]+/g, " ") : defaults.subject,
    text,
    ...(html ? { html } : {}),
  };
}
export const auditEmailTemplateExamples = {
  request: {
    label: "Schedule approval request",
    subjectTemplate: "{audit_schedule_name} – {next_approval_level} Approval Required",
    bodyTemplate: "Dear {recipient_name},\n\nThe audit schedule for {audit_schedule_name} is ready for your review.\n\nKindly review the schedule and provide your approval to proceed with the next stage of the audit process.\n\nAudit Schedule: {audit_schedule_name}\nAudit Period: {audit_start_date} to {audit_end_date}\n\nRegards,\n{creator_name}\nAudit Program Manager",
  },
  approved: {
    label: "Schedule fully approved",
    subjectTemplate: "{audit_schedule_name} – Approved",
    bodyTemplate: "Dear {recipient_name},\n\nThe audit schedule for {audit_schedule_name} has been reviewed and received final approval.\n\nAudit Schedule: {audit_schedule_name}\nAudit Period: {audit_start_date} to {audit_end_date}\n\nRegards,\n{system_name}",
  },
  sendBack: {
    label: "Schedule sent back",
    subjectTemplate: "{audit_schedule_name} – Sent back by {approval_level}",
    bodyTemplate: "Dear {recipient_name},\n\nThe audit schedule for {audit_schedule_name} has been sent back and requires correction.\n\nAudit Schedule: {audit_schedule_name}\nReview comments: {review_comments}\n\nKindly make the required corrections and resubmit the audit schedule for approval.\n\nRegards,\n{system_name}",
  },
  plan: {
    label: "Audit Plan circulation",
    subjectTemplate: "Audit Plan – {audit_name}",
    bodyTemplate: "Dear {recipient_name},\n\nThe Audit Plan for {audit_name} has been created by the Audit Program Manager.\n\nPlease review the Audit Plan and proceed with the necessary actions as applicable.\n\nRegards,\n{creator_name}\nAudit Program Manager",
  },
  finding: {
    label: "Corrective action required",
    subjectTemplate: "{audit_name} – Corrective Action Required",
    bodyTemplate: "Dear {recipient_name},\n\nA finding in {audit_name} has been marked against you. It requires your corrective action.\n\nAudit Name: {audit_name}\nAudit Area: {audit_area}\nAudit Description: {audit_description}\nAudit Finding: {audit_finding}\n\nKindly review the Audit finding and proceed with the necessary corrective actions as applicable.\n\nRegards,\n{system_name}",
  },
  report: {
    label: "Audit Report circulation",
    subjectTemplate: "{audit_name} – Report",
    bodyTemplate: "Dear {recipient_name},\n\nPlease review the audit report for {audit_name}, conducted from {audit_start_date} to {audit_end_date}.\n\nKindly review the Audit report and proceed with the necessary corrective actions as applicable.\n\nRegards,\n{system_name}",
  },
};