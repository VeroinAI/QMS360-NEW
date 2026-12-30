import { Router } from "express";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  auditAuditLogEntries, auditLogEntries, auditWorkspaceRoles, db, emailEventRules,
  lessonsAuditLogEntries, lessonsWorkspaceRoles, users, workspaceRoles, projects,
} from "@workspace/db";
import { CreateEmailRuleBody, ReorderEmailRulesBody, SimulateEmailRuleBody, UpdateEmailRuleBody } from "@workspace/api-zod";
import { requireAdmin, requireAuth } from "../middlewares/auth";
import { asyncHandler, HttpError, writeAuditLog } from "../lib/workspace";
import { resolveEmailRule } from "../lib/email-rules";
import { emailCcTargetError } from "../lib/email-cc-validation";
import {
  getOrganizationEmailAppLink, listPlaceholderDefinitions, mutatePlaceholderRegistry,
  updateOrganizationEmailAppLink, validateAppLinkReference, validateCustomRuleTemplate,
} from "../lib/email-placeholder-registry";
import { CreateEmailPlaceholderBody, UpdateEmailAppLinkBody, UpdateEmailPlaceholderBody, SetEmailPlaceholderActivationBody } from "@workspace/api-zod";
import { AUDIT_PLAN_REMINDER_EVENT, AUDIT_PLAN_OVERDUE_EVENT, isAuditPlanReminderEvent, AUDIT_PLAN_REMINDER_DAYS, isAuditPlanReminderCustomMode, validAuditPlanReminderDays, emailRichTextToPlain, validEmailReportSelection, validEmailReportSelections } from "@workspace/field-controls";
import { finalApprovalEmailEvents, qaqcReportEmailEvents } from "../lib/approval-email-events";

const router = Router();
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const knownEvents = [
  AUDIT_PLAN_REMINDER_EVENT,
  AUDIT_PLAN_OVERDUE_EVENT,
  ...Object.keys(finalApprovalEmailEvents),
  ...Object.keys(qaqcReportEmailEvents),
  "qaqc.qaqc_report.create", "qaqc.qaqc_report.update", "qaqc.qaqc_report.delete",
  "qaqc.qaqc_report.submit", "qaqc.qaqc_report.approve", "qaqc.qaqc_report.send_back",
  "audit.audit.complete", "audit.audit.approve_report", "audit.audit.send_back_report",
  "audit.audit.create", "audit.audit.delete", "audit.audit.update", "audit.audit.update_checklist",
  "audit.audit_finding.create", "audit.audit_finding.delete", "audit.audit_finding.update",
  "audit.audit_plan.create", "audit.audit_plan.delete", "audit.audit_plan.send_for_audit", "audit.audit_plan.share", "audit.audit_plan.update",
  "audit.audit_programme.approve", "audit.audit_programme.approved_final", "audit.audit_programme.create", "audit.audit_programme.delete", "audit.audit_programme.reject", "audit.audit_programme.send_back", "audit.audit_programme.submit", "audit.audit_programme.withdraw",
  "audit.audit_schedule.approve", "audit.audit_schedule.approved_final", "audit.audit_schedule.cancel_audit", "audit.audit_schedule.create", "audit.audit_schedule.delete", "audit.audit_schedule.reject", "audit.audit_schedule.reschedule_audit", "audit.audit_schedule.send_back", "audit.audit_schedule.submit", "audit.audit_schedule.update",
  "audit.corrective_action_report.cancel_extension", "audit.corrective_action_report.close", "audit.corrective_action_report.create",
  "audit.corrective_action_report.request_extension", "audit.corrective_action_report.submit", "audit.corrective_action_report.update",
  "audit.delegation.create", "audit.delegation.revoke", "audit.escalation_rules.replace",
  "audit.evidence.confirm", "audit.evidence.create", "audit.field_controls.update", "audit.notification_template.update",
  "audit.user_workspace_role.assign_role", "audit.user_workspace_role.remove_role", "audit.workspace_role.create", "audit.workspace_role.update",
  "lessons.ai_settings.update", "lessons.approver_scope.create", "lessons.approver_scope.delete",
  "lessons.delegation.create", "lessons.delegation.revoke", "lessons.escalation_rules.replace",
  "lessons.evidence.confirm", "lessons.evidence.create_intent", "lessons.evidence.create_photo_intent", "lessons.evidence.delete",
  "lessons.field_controls.update", "lessons.lesson_form.approve", "lessons.lesson_form.create", "lessons.lesson_form.delete",
  "lessons.lesson_form.reject", "lessons.lesson_form.send_back", "lessons.lesson_form.submit", "lessons.lesson_form.transfer", "lessons.lesson_form.update",
  "lessons.notification.mark_read", "lessons.notification_template.update", "lessons.role.create", "lessons.role.update",
  "lessons.user_profile.update", "lessons.user_role.assign_role", "lessons.user_role.remove_role",
  "audit.user.update_email", "audit.user.update_platform_role",
  "lessons.user.update_email", "lessons.user.update_platform_role",
  "qaqc.user.update_email", "qaqc.user.update_platform_role",
  "qaqc.ai_settings.update", "qaqc.customer_satisfaction.create", "qaqc.customer_satisfaction.update",
  "qaqc.delegation.create", "qaqc.document_governance.create", "qaqc.document_governance.update",
  "qaqc.escalation_rules.replace", "qaqc.evidence.confirm", "qaqc.evidence.create_evidence_intent", "qaqc.evidence.delete",
  "qaqc.field_controls.update", "qaqc.material_inspection.create", "qaqc.material_inspection.update",
  "qaqc.metric.approve", "qaqc.metric.create", "qaqc.metric.import_create", "qaqc.metric.import_update",
  "qaqc.metric.reject", "qaqc.metric.submit", "qaqc.metric.update", "qaqc.notification_template.update",
  "qaqc.qtbt.create", "qaqc.qtbt.update", "qaqc.quality_brief.ai_draft", "qaqc.quality_brief.approve",
  "qaqc.quality_brief.create", "qaqc.quality_brief.reject", "qaqc.quality_brief.submit", "qaqc.quality_brief.update",
  "qaqc.user_workspace_role.assign_role", "qaqc.user_workspace_role.remove_role", "qaqc.workspace_role.create", "qaqc.workspace_role.update",
];
function bodyValue(value: unknown): string | null { return typeof value === "string" ? value.trim() || null : null; }
async function validate(input: any, organizationId: string) {
  const template = input.recipientConfig ?? {};
  if (template.templateMode !== undefined && template.templateMode !== "standard" && template.templateMode !== "lesson_learned_visual") {
    throw new HttpError(422, "Invalid email template mode");
  }
  if (template.templateMode === "lesson_learned_visual" && input.eventType !== "lessons.lesson_form.approve") {
    throw new HttpError(422, "Lesson Learned Visual Summary template is only available for Lesson Learned final approval");
  }
  if (!validEmailReportSelection(input.eventType, template.reportAttachment)
    || !validEmailReportSelections(input.eventType, template.reportAttachments))
    throw new HttpError(422, "Select reports belonging to this email event, or choose No attachment");
  if (template.bodyRichText != null) {
    try {
      // Derive plain text server-side so placeholder validation cannot be bypassed
      // by submitting inconsistent plain and formatted bodies.
      template.bodyTemplate = emailRichTextToPlain(template.bodyRichText);
    } catch (error) {
      throw new HttpError(422, error instanceof Error ? error.message : "Invalid email body formatting");
    }
  }
  if (/[\r\n]/.test(template.subjectTemplate ?? "")) throw new HttpError(422, "Email subject must be a single line");
  await validateCustomRuleTemplate(db, organizationId, input.eventType, template);
  if (!input || typeof input.name !== "string" || !input.name.trim() || typeof input.eventType !== "string" || !/^[a-z0-9_-]+\.[a-z0-9_-]+\.[a-z0-9_-]+$/.test(input.eventType)) throw new HttpError(422, "Invalid rule name or canonical eventType");
  if (!Number.isInteger(input.priority) || input.priority < 0) throw new HttpError(422, "Rule priority must be a non-negative whole number");
  const isReminder = isAuditPlanReminderEvent(input.eventType);
  if (isReminder) {
    const automaticAllowed = input.eventType === AUDIT_PLAN_REMINDER_EVENT && input.recipientMode === "audit_reminder_participants";
    if (!automaticAllowed && !isAuditPlanReminderCustomMode(input.recipientMode))
      throw new HttpError(422, "Select automatic participants, a specific user or email, or Audit workspace roles.");
    if (input.createdByUserId) throw new HttpError(422, "Scheduled reminders cannot be triggered by a specific user.");
    if (input.eventType === AUDIT_PLAN_REMINDER_EVENT && !validAuditPlanReminderDays(template.reminderDays ?? AUDIT_PLAN_REMINDER_DAYS))
      throw new HttpError(422, "Reminder lead time must be a whole number from 1 to 365.");
  } else if (!["all_users", "internal_user", "external_email", "workspace_role", "project_members", "project_role", "linked_approver", "linked_creator", "audit_finding_action_takers"].includes(input.recipientMode)) {
    throw new HttpError(422, "Select a recipient mode");
  }
  if (input.recipientMode === "audit_finding_action_takers" && input.eventType !== "audit.audit.complete") {
    throw new HttpError(422, "Findings Action Takers is only available for Audit completion emails.");
  }
  if (template.includeAuditFindingTable && input.eventType !== "audit.audit.complete") {
    throw new HttpError(422, "The Audit findings table is only available for Audit completion emails.");
  }
  const isLessonsFormEvent = input.eventType.startsWith("lessons.lesson_form.");
  if (input.recipientMode === "linked_approver" && !isLessonsFormEvent) throw new HttpError(422, "Linked Lessons approver is only available for Lessons Learned form events");
  if (input.recipientMode === "linked_creator" && !isLessonsFormEvent) throw new HttpError(422, "Linked Lessons creator is only available for Lessons Learned form events");
  if (input.recipientMode === "internal_user" && !input.receiverUserId) throw new HttpError(422, "Select an internal recipient");
  if (input.recipientMode === "external_email" && ((!isReminder && !input.receiverName?.trim()) || !emailPattern.test(input.receiverEmail ?? "")))
    throw new HttpError(422, isReminder ? "Enter a valid To email address." : "Enter a valid external recipient name and email");
  const roleNames = [...new Set([
    ...(input.recipientConfig?.roleNames ?? []),
    ...(input.recipientConfig?.roleName ? [input.recipientConfig.roleName] : []),
  ].map((name: string) => name.trim()).filter(Boolean))];
  if (input.recipientMode === "workspace_role" && !roleNames.length) throw new HttpError(422, "Select at least one workspace role");
  if (input.recipientMode === "project_role" && !input.recipientConfig?.roleName?.trim()) throw new HttpError(422, "Enter a workspace role name");
  if (["project_members", "project_role"].includes(input.recipientMode) && !input.recipientConfig?.projectIds?.length) throw new HttpError(422, "Select at least one project");
  const cc = template.ccRecipient ?? (template.ccRoleNames?.length ? {mode: "workspace_role", roleNames: template.ccRoleNames} : undefined);
  const ccError = emailCcTargetError(input.recipientMode, cc, input.eventType);
  if (ccError) throw new HttpError(422, ccError);
  if (cc) {
    if (cc.mode === "internal_user") await ensureUsers(organizationId, [cc.userId]);
    if (["workspace_role", "project_role"].includes(cc.mode))
      await ensureWorkspaceRoles(organizationId, input.eventType.split(".")[0], cc.mode === "workspace_role" ? cc.roleNames ?? [] : [cc.roleName]);
    if (["project_members", "project_role"].includes(cc.mode)) {
      const ids = [...new Set<string>(cc.projectIds ?? [])];
      const rows = await db.select({id: projects.id}).from(projects).where(and(
        eq(projects.organizationId, organizationId), isNull(projects.deletedAt), inArray(projects.id, ids),
      ));
      if (rows.length !== ids.length) throw new HttpError(422, "CC projects must belong to this organization.");
    }
  }
}
async function ensureUsers(org: string, ids: Array<string | null | undefined>) {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (!wanted.length) return;
  const rows = await db.select({ id: users.id }).from(users).where(and(
    eq(users.organizationId, org), eq(users.accessStatus, "active"),
    isNull(users.deletedAt), inArray(users.id, wanted),
  ));
  if (rows.length !== wanted.length) throw new HttpError(422, "Receiver user must belong to this organization");
}

async function ensureWorkspaceRoles(org: string, app: string, names: string[]) {
  const wanted = [...new Set(names.map((name) => name.trim()).filter(Boolean))];
  if (!wanted.length) return;
  const roles = app === "audit" ? auditWorkspaceRoles : app === "lessons" ? lessonsWorkspaceRoles : workspaceRoles;
  const rows = await db.select({ name: roles.name }).from(roles).where(and(
    eq(roles.organizationId, org), eq(roles.status, "active"), isNull(roles.deletedAt), inArray(roles.name, wanted),
  ));
  if (rows.length !== wanted.length) throw new HttpError(422, "Selected workspace roles must belong to this organization and application");
}

router.get("/email-rules/lesson-visual-preview", requireAuth, requireAdmin, asyncHandler(async (req, res) => {
  const raw = typeof req.query.variant === "string" ? req.query.variant : "negative";
  const variant = raw === "positive" || raw === "no_photos" ? raw : "negative";
  const { renderLessonEmailPreview } = await import("../lib/lesson-learned-email");
  res.json(renderLessonEmailPreview(variant));
}));

router.get("/email-rules", requireAuth, requireAdmin, asyncHandler(async (req, res) => {
  const rows = await db.select().from(emailEventRules).where(and(eq(emailEventRules.organizationId, req.currentUser!.organizationId), isNull(emailEventRules.deletedAt))).orderBy(asc(emailEventRules.priority), asc(emailEventRules.createdAt));
  res.json(rows);
}));
router.post("/email-rules", requireAuth, requireAdmin, asyncHandler(async (req, res) => {
  const parsed = CreateEmailRuleBody.safeParse(req.body);
  if (!parsed.success) throw new HttpError(422, "Invalid email rule");
  await validate(parsed.data, req.currentUser!.organizationId);
  await ensureUsers(req.currentUser!.organizationId, [parsed.data.createdByUserId, parsed.data.receiverUserId]);
  await ensureWorkspaceRoles(req.currentUser!.organizationId, parsed.data.eventType.split(".")[0]!, parsed.data.recipientConfig?.ccRoleNames ?? []);
  if (parsed.data.recipientMode === "workspace_role") {
    await ensureWorkspaceRoles(req.currentUser!.organizationId, parsed.data.eventType.split(".")[0]!, [
      ...(parsed.data.recipientConfig?.roleNames ?? []),
      ...(parsed.data.recipientConfig?.roleName ? [parsed.data.recipientConfig.roleName] : []),
    ]);
  }
  const row = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`email-placeholders:${req.currentUser!.organizationId}`}))`);
    await validateCustomRuleTemplate(tx as unknown as typeof db, req.currentUser!.organizationId, parsed.data.eventType, parsed.data.recipientConfig ?? {});
    await validateAppLinkReference(tx as unknown as typeof db, req.currentUser!.organizationId, parsed.data.recipientConfig ?? {});
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`email-rules:${req.currentUser!.organizationId}`}))`);
    const [maximum] = await tx.select({ value: sql<number>`coalesce(max(${emailEventRules.priority}), -1)` })
      .from(emailEventRules).where(and(
        eq(emailEventRules.organizationId, req.currentUser!.organizationId),
        isNull(emailEventRules.deletedAt),
      ));
    const [created] = await tx.insert(emailEventRules).values(({
      organizationId: req.currentUser!.organizationId, name: parsed.data.name.trim(), eventType: parsed.data.eventType,
      enabled: parsed.data.enabled, priority: Number(maximum?.value ?? -1) + 1,
      createdByUserId: bodyValue(parsed.data.createdByUserId), receiverUserId: bodyValue(parsed.data.receiverUserId),
      recipientMode: parsed.data.recipientMode, receiverName: bodyValue(parsed.data.receiverName), receiverEmail: bodyValue(parsed.data.receiverEmail),
      recipientConfig: parsed.data.recipientConfig ?? {},
    }) as any).returning();
    return created!;
  });
  await writeAuditLog(db, "audit", { organizationId: req.currentUser!.organizationId, actorId: req.currentUser!.id, action: "create", entityType: "email_event_rule", entityId: row!.id, after: row as any });
  res.status(201).json(row);
}));
router.patch("/email-rules/:id", requireAuth, requireAdmin, asyncHandler(async (req, res) => {
  const existing = await db.select().from(emailEventRules).where(and(eq(emailEventRules.id, String(req.params.id)), eq(emailEventRules.organizationId, req.currentUser!.organizationId), isNull(emailEventRules.deletedAt))).then((r) => r[0]);
  if (!existing) throw new HttpError(404, "Email rule not found");
  const parsed = UpdateEmailRuleBody.safeParse(req.body);
  if (!parsed.success) throw new HttpError(422, "Invalid email rule");
  await validate(parsed.data, req.currentUser!.organizationId);
  await ensureUsers(req.currentUser!.organizationId, [parsed.data.createdByUserId, parsed.data.receiverUserId]);
  await ensureWorkspaceRoles(req.currentUser!.organizationId, parsed.data.eventType.split(".")[0]!, parsed.data.recipientConfig?.ccRoleNames ?? []);
  if (parsed.data.recipientMode === "workspace_role") {
    await ensureWorkspaceRoles(req.currentUser!.organizationId, parsed.data.eventType.split(".")[0]!, [
      ...(parsed.data.recipientConfig?.roleNames ?? []),
      ...(parsed.data.recipientConfig?.roleName ? [parsed.data.recipientConfig.roleName] : []),
    ]);
  }
  const row = await db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`email-placeholders:${req.currentUser!.organizationId}`}))`);
    await validateCustomRuleTemplate(tx as unknown as typeof db, req.currentUser!.organizationId, parsed.data.eventType, parsed.data.recipientConfig ?? {});
    await validateAppLinkReference(tx as unknown as typeof db, req.currentUser!.organizationId, parsed.data.recipientConfig ?? {});
    const [updated] = await tx.update(emailEventRules).set({
    name: parsed.data.name.trim(), enabled: parsed.data.enabled, priority: parsed.data.priority,
    eventType: parsed.data.eventType, createdByUserId: bodyValue(parsed.data.createdByUserId),
    recipientMode: parsed.data.recipientMode, receiverUserId: bodyValue(parsed.data.receiverUserId), receiverName: bodyValue(parsed.data.receiverName),
    receiverEmail: bodyValue(parsed.data.receiverEmail), updatedAt: new Date(),
    recipientConfig: parsed.data.recipientConfig ?? {},
    }).where(and(eq(emailEventRules.id, existing.id), eq(emailEventRules.organizationId, req.currentUser!.organizationId), isNull(emailEventRules.deletedAt))).returning();
    if (!updated) throw new HttpError(404, "Email rule not found");
    return updated;
  });
  await writeAuditLog(db, "audit", { organizationId: req.currentUser!.organizationId, actorId: req.currentUser!.id, action: "update", entityType: "email_event_rule", entityId: existing.id, before: existing as any, after: row as any });
  res.json(row);
}));
router.delete("/email-rules/:id", requireAuth, requireAdmin, asyncHandler(async (req, res) => {
  const [row] = await db.update(emailEventRules).set({ deletedAt: new Date(), updatedAt: new Date() }).where(and(eq(emailEventRules.id, String(req.params.id)), eq(emailEventRules.organizationId, req.currentUser!.organizationId), isNull(emailEventRules.deletedAt))).returning();
  if (!row) throw new HttpError(404, "Email rule not found");
  await writeAuditLog(db, "audit", { organizationId: req.currentUser!.organizationId, actorId: req.currentUser!.id, action: "delete", entityType: "email_event_rule", entityId: row.id, after: row as any });
  res.status(204).end();
}));
router.post("/email-rules/reorder", requireAuth, requireAdmin, asyncHandler(async (req, res) => {
  const parsed = ReorderEmailRulesBody.safeParse(req.body);
  if (!parsed.success) throw new HttpError(422, "Invalid rule order");
  const ids = parsed.data.ids.map(String);
  if (new Set(ids).size !== ids.length) throw new HttpError(422, "Rule order contains duplicate IDs");
  const existing = await db.select({ id: emailEventRules.id }).from(emailEventRules).where(and(
    eq(emailEventRules.organizationId, req.currentUser!.organizationId), isNull(emailEventRules.deletedAt),
  ));
  if (existing.length !== ids.length || existing.some((row) => !ids.includes(row.id))) {
    throw new HttpError(422, "Rule order must include every active rule exactly once");
  }
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`email-rules:${req.currentUser!.organizationId}`}))`);
    for (const [priority, id] of ids.entries()) {
      await tx.update(emailEventRules).set({ priority, updatedAt: new Date() }).where(and(
        eq(emailEventRules.id, id), eq(emailEventRules.organizationId, req.currentUser!.organizationId),
      ));
    }
  });
  const rows = await db.select().from(emailEventRules).where(and(eq(emailEventRules.organizationId, req.currentUser!.organizationId), isNull(emailEventRules.deletedAt))).orderBy(asc(emailEventRules.priority), asc(emailEventRules.createdAt));
  res.json(rows);
}));
router.get("/email-rules/options/users", requireAuth, requireAdmin, asyncHandler(async (req, res) => {
  const rows = await db.select({ id: users.id, fullName: users.fullName, email: users.email }).from(users).where(and(eq(users.organizationId, req.currentUser!.organizationId), eq(users.accessStatus, "active"), isNull(users.deletedAt))).orderBy(users.fullName);
  res.json(rows);
}));
router.get("/email-rules/options/roles", requireAuth, requireAdmin, asyncHandler(async (req, res) => {
  const app = String(req.query.app ?? "");
  if (!["audit", "lessons", "qaqc"].includes(app)) throw new HttpError(422, "Select a valid application");
  const roles = app === "audit" ? auditWorkspaceRoles : app === "lessons" ? lessonsWorkspaceRoles : workspaceRoles;
  const rows = await db.select({ id: roles.id, name: roles.name }).from(roles).where(and(
    eq(roles.organizationId, req.currentUser!.organizationId), eq(roles.status, "active"), isNull(roles.deletedAt),
  )).orderBy(asc(roles.name));
  res.json(rows);
}));
async function registeredEmailEvents(organizationId: string) {
  const values = new Set(knownEvents);
  for (const [app, table] of [["qaqc", auditLogEntries], ["lessons", lessonsAuditLogEntries], ["audit", auditAuditLogEntries] ] as const) {
    const rows = await db.select({ entityType: table.entityType, action: table.action }).from(table).where(eq(table.organizationId, organizationId)).groupBy(table.entityType, table.action);
    rows.forEach((r) => values.add(`${app}.${r.entityType}.${r.action}`));
  }
  return [...values].sort().map((value) => ({
    value,
    label: value === AUDIT_PLAN_REMINDER_EVENT ? "Audit Schedule — Audit Plan Not Created Reminder"
      : value === AUDIT_PLAN_OVERDUE_EVENT ? "Audit Schedule — Audit Plan Not Created: Cancel / Reschedule"
      : value === "qaqc.qaqc_report.submit" ? "Retired · Shared QA/QC submission · No emails sent"
      : qaqcReportEmailEvents[value] ?? finalApprovalEmailEvents[value as keyof typeof finalApprovalEmailEvents] ?? (value.startsWith("qaqc.qaqc_report.")
      ? `QA/QC · Shared legacy report event · ${value.split(".")[2]!.replaceAll("_", " ")}`
      : value === "audit.audit_programme.submit"
      ? "Audit · Audit Schedule · Submit / Resubmit"
      : value === "audit.audit_programme.withdraw"
        ? "Audit · Audit Schedule · Withdrawn from approval"
      : value === "audit.audit_schedule.cancel_audit"
        ? "Audit · Individual Audit · Audit Cancelled"
      : value === "audit.audit_schedule.reschedule_audit"
        ? "Audit · Individual Audit · Audit Rescheduled"
      : value.split(".").map((part) => part.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase())).join(" · ")),
  }));
}
router.get("/email-rules/catalog", requireAuth, requireAdmin, asyncHandler(async (req, res) => {
  res.json(await registeredEmailEvents(req.currentUser!.organizationId));
}));
router.get("/email-placeholders", requireAuth, requireAdmin, asyncHandler(async (req, res) => {
  res.json(await listPlaceholderDefinitions(db, req.currentUser!.organizationId));
}));
router.get("/email-placeholders/app-link", requireAuth, requireAdmin, asyncHandler(async (req, res) => {
  res.json({ url: await getOrganizationEmailAppLink(db, req.currentUser!.organizationId) });
}));
router.put("/email-placeholders/app-link", requireAuth, requireAdmin, asyncHandler(async (req, res) => {
  const body = UpdateEmailAppLinkBody.safeParse(req.body);
  if (!body.success) throw new HttpError(422, "Enter a URL up to 2,048 characters.");
  res.json(await updateOrganizationEmailAppLink(req.currentUser!.organizationId, req.currentUser!.id, body.data.url));
}));
router.post("/email-placeholders", requireAuth, requireAdmin, asyncHandler(async (req, res) => {
  const body = CreateEmailPlaceholderBody.safeParse(req.body);
  if (!body.success) throw new HttpError(422, "Invalid placeholder definition.");
  res.status(201).json(await mutatePlaceholderRegistry(req.currentUser!.organizationId, req.currentUser!.id,
    { kind: "create", input: body.data }, await registeredEmailEvents(req.currentUser!.organizationId)));
}));
router.put("/email-placeholders/:id", requireAuth, requireAdmin, asyncHandler(async (req, res) => {
  const body = UpdateEmailPlaceholderBody.safeParse(req.body);
  if (!body.success) throw new HttpError(422, "Invalid placeholder definition.");
  res.json(await mutatePlaceholderRegistry(req.currentUser!.organizationId, req.currentUser!.id,
    { kind: "update", id: String(req.params.id), input: body.data }, await registeredEmailEvents(req.currentUser!.organizationId)));
}));
router.patch("/email-placeholders/:id/activation", requireAuth, requireAdmin, asyncHandler(async (req, res) => {
  const body = SetEmailPlaceholderActivationBody.safeParse(req.body);
  if (!body.success) throw new HttpError(422, "Choose activate or deactivate.");
  res.json(await mutatePlaceholderRegistry(req.currentUser!.organizationId, req.currentUser!.id,
    { kind: "activation", id: String(req.params.id), active: body.data.active }, await registeredEmailEvents(req.currentUser!.organizationId)));
}));
router.delete("/email-placeholders/:id", requireAuth, requireAdmin, asyncHandler(async (req, res) => {
  await mutatePlaceholderRegistry(req.currentUser!.organizationId, req.currentUser!.id, { kind: "delete", id: String(req.params.id) }, []);
  res.status(204).end();
}));
router.post("/email-rules/simulate", requireAuth, requireAdmin, asyncHandler(async (req, res) => {
  const parsed = SimulateEmailRuleBody.safeParse(req.body);
  if (!parsed.success) throw new HttpError(422, "eventType is required");
  if (isAuditPlanReminderEvent(parsed.data.eventType)) throw new HttpError(422, "This scheduled reminder depends on the individual audit and cannot be simulated without it.");
  const parts = parsed.data.eventType.split(".");
  if (parts.length !== 3) throw new HttpError(422, "eventType must be app.entityType.action");
  const result = await resolveEmailRule(db, { organizationId: req.currentUser!.organizationId, app: parts[0]!, entityType: parts[1]!, action: parts[2]!, actorId: parsed.data.createdByUserId });
  res.json({
    matched: Boolean(result.rule), rule: result.rule,
    recipients: result.recipients.map((recipient) => ({ userId: null, name: recipient.name ?? null, email: recipient.email })),
  });
}));
export default router;