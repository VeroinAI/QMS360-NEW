import { and, asc, eq, inArray, isNull, notExists, sql } from "drizzle-orm";
import {
  auditAuditLogEntries, auditPermissions, auditPlans, auditSchedules, auditUserWorkspaceRoles,
  auditWorkspaceRolePermissions, auditWorkspaceRoles, db, emailEventRules, organizations, organizationSettings, projects, users,
} from "@workspace/db";
import {
  AUDIT_PLAN_REMINDER_ACTION, AUDIT_PLAN_REMINDER_DAYS, AUDIT_PLAN_REMINDER_EVENT, AUDIT_PLAN_REMINDER_CUSTOM_MODES,
  AUDIT_PLAN_OVERDUE_ACTION, AUDIT_PLAN_OVERDUE_EVENT, isAuditPlanReminderCustomMode, plannedDate, validAuditPlanReminderDays,
} from "@workspace/field-controls";
import { auditDepartmentId } from "./audit-department-scope";
import { auditeeAssignmentMatches, type ParticipantContext } from "./audit-participant-scope";
import { enqueueEmail } from "./email-queue";
import { configuredWorkspaceRoleNames, resolveEmailTarget } from "./email-rules";
import { logger } from "./logger";
import { roleDepartments } from "./role-departments";

type Schedule = typeof auditSchedules.$inferSelect;
type ScheduleDetails = {
  programme?: boolean; parentId?: string; plannedStartDate?: string; plannedEndDate?: string;
  feasibilityDecision?: string; teamLeadIds?: string[]; qaqcReference?: string; auditNumber?: string;
  departmentProject?: string;
};
type Rule = typeof emailEventRules.$inferSelect;
const PROGRAM_MANAGER = "audit_program_manager";
const TEAM_LEAD = "audit_team_lead";
const PARTICIPANTS = "audit_reminder_participants";
const reminderModes = [PARTICIPANTS, ...AUDIT_PLAN_REMINDER_CUSTOM_MODES];
/** The countdown repeats daily; the overdue escalation goes once per planned start date. */
const KINDS = {
  countdown: { event: AUDIT_PLAN_REMINDER_EVENT, action: AUDIT_PLAN_REMINDER_ACTION, modes: reminderModes },
  overdue: { event: AUDIT_PLAN_OVERDUE_EVENT, action: AUDIT_PLAN_OVERDUE_ACTION, modes: [...AUDIT_PLAN_REMINDER_CUSTOM_MODES] as string[] },
};
type Kind = keyof typeof KINDS;
const sentForStart = (org: string, scheduleId: string | undefined) => and(
  eq(auditAuditLogEntries.organizationId, org), eq(auditAuditLogEntries.entityType, "audit_schedule"),
  eq(auditAuditLogEntries.action, AUDIT_PLAN_OVERDUE_ACTION),
  scheduleId ? eq(auditAuditLogEntries.entityId, scheduleId) : undefined,
);
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function details(status: string): ScheduleDetails {
  try { return JSON.parse(status) ?? {}; } catch { return {}; }
}

/** Calendar arithmetic uses the tenant's local day, not elapsed 24-hour periods. */
export function auditReminderWindow(now: Date, timeZone: string, days: number) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
  }).formatToParts(now);
  const get = (name: string) => parts.find(part => part.type === name)!.value;
  if (Number(get("hour")) < 9) return null;
  const localDay = `${get("year")}-${get("month")}-${get("day")}`;
  const date = new Date(`${localDay}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return { localDay, latestStartDate: date.toISOString().slice(0, 10), timeZone };
}

function eligibleStartDate(row: Pick<Schedule, "status" | "workflowState" | "deletedAt">, latestStartDate: string, hasPlan: boolean) {
  const meta = details(row.status);
  const start = plannedDate(meta.plannedStartDate);
  return !hasPlan && !row.deletedAt && row.workflowState === "approved" && !meta.programme
    && !!meta.parentId && meta.feasibilityDecision !== "cancelled" && start && start <= latestStartDate ? start : null;
}

export function auditPlanReminderEligible(row: Pick<Schedule, "status" | "workflowState" | "deletedAt">, latestStartDate: string, hasPlan: boolean) {
  return eligibleStartDate(row, latestStartDate, hasPlan) !== null;
}

type ReminderWindow = NonNullable<ReturnType<typeof auditReminderWindow>>;
function queuedOnDay(org: string, scheduleId: string | typeof auditSchedules.id, window: ReminderWindow) {
  return and(
    eq(auditAuditLogEntries.organizationId, org), eq(auditAuditLogEntries.entityType, "audit_schedule"),
    eq(auditAuditLogEntries.entityId, scheduleId), eq(auditAuditLogEntries.action, AUDIT_PLAN_REMINDER_ACTION),
    // Existing send-once rows have no reminderDate. Count them only on the local day they were queued.
    sql`coalesce(${auditAuditLogEntries.after}->>'reminderDate',
      (${auditAuditLogEntries.createdAt} AT TIME ZONE ${window.timeZone})::date::text) = ${window.localDay}`,
  );
}

type ScopedRecipient = Parameters<typeof auditeeAssignmentMatches>[0] & { id: string; email: string; name: string; permission: string };
export function auditPlanReminderRecipients(rows: ScopedRecipient[], context: ParticipantContext, programmeLeadIds: readonly string[]) {
  const leads = new Set(programmeLeadIds);
  const scoped = rows.filter(row => auditeeAssignmentMatches(row, context) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email?.trim() ?? ""));
  const managers = scoped.filter(row => row.permission === PROGRAM_MANAGER);
  const teamLeads = scoped.filter(row => row.permission === TEAM_LEAD && leads.has(row.id));
  return !managers.length || !teamLeads.length ? [] : [...new Map([...managers, ...teamLeads]
    .map(user => [user.email.trim().toLowerCase(), { email: user.email.trim(), name: user.name }])).values()];
}

async function configuredRecipients(
  database: typeof db, org: string, context: ParticipantContext,
  target: Parameters<typeof resolveEmailTarget>[2],
) {
  if (!isAuditPlanReminderCustomMode(target.recipientMode)) return [];
  if (target.recipientMode !== "workspace_role") {
    const { recipients } = await resolveEmailTarget(database, { organizationId: org, app: "audit" }, target);
    return recipients.filter(row => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email?.trim() ?? ""));
  }
  const names = configuredWorkspaceRoleNames(target.recipientConfig);
  if (!names.length) return [];
  const rows = await database.select({
    email: users.email, name: users.fullName, projectIds: auditUserWorkspaceRoles.projectIds,
    departmentIds: auditUserWorkspaceRoles.departmentIds, businessUnitIds: auditUserWorkspaceRoles.businessUnitIds,
  }).from(auditUserWorkspaceRoles)
    .innerJoin(auditWorkspaceRoles, and(eq(auditWorkspaceRoles.id, auditUserWorkspaceRoles.workspaceRoleId),
      eq(auditWorkspaceRoles.organizationId, org), eq(auditWorkspaceRoles.status, "active"),
      isNull(auditWorkspaceRoles.deletedAt), inArray(auditWorkspaceRoles.name, names)))
    .innerJoin(users, and(eq(users.id, auditUserWorkspaceRoles.userId), eq(users.organizationId, org),
      eq(users.accessStatus, "active"), eq(users.status, "active"), isNull(users.deletedAt)))
    .where(and(eq(auditUserWorkspaceRoles.organizationId, org),
      eq(auditUserWorkspaceRoles.status, "active"), isNull(auditUserWorkspaceRoles.deletedAt)));
  return rows.filter(row => auditeeAssignmentMatches(row, context) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email?.trim() ?? ""))
    .map(row => ({ email: row.email.trim(), name: row.name }));
}

async function sendReminder(rule: Rule, scheduleId: string, window: ReminderWindow, days: number, departments: Awaited<ReturnType<typeof roleDepartments>>, kind: Kind) {
  const { event, action, modes } = KINDS[kind];
  const overdue = kind === "overdue";
  const org = rule.organizationId;
  await db.transaction(async tx => {
    // Same lock as Audit Plan creation: recheck absence under the lock before queueing.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${org}), hashtext(${scheduleId}))`);
    const [schedule] = await tx.select().from(auditSchedules).where(and(
      eq(auditSchedules.id, scheduleId), eq(auditSchedules.organizationId, org),
    )).for("update");
    if (!schedule) return;
    const start = eligibleStartDate(schedule, window.latestStartDate, false);
    if (!start) return;
    const [plan] = await tx.select({ id: auditPlans.id }).from(auditPlans).where(and(
      eq(auditPlans.organizationId, org), eq(auditPlans.auditScheduleId, scheduleId), isNull(auditPlans.deletedAt),
    )).limit(1);
    if (plan) return;

    const [prior] = await tx.select({ id: auditAuditLogEntries.id }).from(auditAuditLogEntries).where(overdue
      ? and(sentForStart(org, scheduleId), sql`${auditAuditLogEntries.after}->>'plannedStartDate' = ${start}`)
      : queuedOnDay(org, scheduleId, window)).limit(1);
    if (prior) return;

    const [current] = await tx.select().from(emailEventRules).where(and(
      eq(emailEventRules.id, rule.id), eq(emailEventRules.organizationId, org),
      eq(emailEventRules.eventType, event), isNull(emailEventRules.deletedAt),
    )).limit(1);
    if (!current?.enabled || current.createdByUserId || !modes.includes(current.recipientMode)
      || (!overdue && (current.recipientConfig?.reminderDays ?? AUDIT_PLAN_REMINDER_DAYS) !== days)) return;
    const meta = details(schedule.status);
    if (!meta.parentId || !UUID.test(meta.parentId)) return;
    const [parent] = await tx.select().from(auditSchedules).where(and(
      eq(auditSchedules.id, meta.parentId), eq(auditSchedules.organizationId, org), isNull(auditSchedules.deletedAt),
    )).limit(1);
    const programme = parent && details(parent.status);
    if (!programme?.programme) return;
    const departmentId = !schedule.projectId ? auditDepartmentId(meta.departmentProject, departments) : null;
    const context: ParticipantContext = { projectIds: schedule.projectId ? [schedule.projectId] : [],
      process: !schedule.projectId, departmentId };
    const members = current.recipientMode !== PARTICIPANTS ? [] : await tx.select({ id: users.id, email: users.email, name: users.fullName, permission: auditPermissions.key,
      projectIds: auditUserWorkspaceRoles.projectIds, departmentIds: auditUserWorkspaceRoles.departmentIds,
      businessUnitIds: auditUserWorkspaceRoles.businessUnitIds }).from(auditUserWorkspaceRoles)
      .innerJoin(auditWorkspaceRoles, and(eq(auditWorkspaceRoles.id, auditUserWorkspaceRoles.workspaceRoleId),
        eq(auditWorkspaceRoles.organizationId, org), eq(auditWorkspaceRoles.status, "active"), isNull(auditWorkspaceRoles.deletedAt)))
      .innerJoin(auditWorkspaceRolePermissions, and(eq(auditWorkspaceRolePermissions.workspaceRoleId, auditWorkspaceRoles.id),
        eq(auditWorkspaceRolePermissions.organizationId, org), isNull(auditWorkspaceRolePermissions.deletedAt)))
      .innerJoin(auditPermissions, and(eq(auditPermissions.id, auditWorkspaceRolePermissions.permissionId),
        eq(auditPermissions.organizationId, org), inArray(auditPermissions.key, [PROGRAM_MANAGER, TEAM_LEAD]), isNull(auditPermissions.deletedAt)))
      .innerJoin(users, and(eq(users.id, auditUserWorkspaceRoles.userId), eq(users.organizationId, org),
        eq(users.accessStatus, "active"), isNull(users.deletedAt)))
      .where(and(eq(auditUserWorkspaceRoles.organizationId, org),
        eq(auditUserWorkspaceRoles.status, "active"), isNull(auditUserWorkspaceRoles.deletedAt)));
    const database = tx as unknown as typeof db;
    const recipients = current.recipientMode === PARTICIPANTS
      ? auditPlanReminderRecipients(members, context, Array.isArray(programme.teamLeadIds) ? programme.teamLeadIds : [])
      : await configuredRecipients(database, org, context, current);
    if (!recipients.length) {
      logger.warn({ organizationId: org, scheduleId }, "Missing Audit Plan reminder has no eligible To recipients");
      return;
    }
    const cc = current.recipientConfig?.ccRecipient ?? (current.recipientConfig?.ccRoleNames?.length
      ? { mode: "workspace_role" as const, roleNames: current.recipientConfig.ccRoleNames } : null);
    const ccRecipients = cc ? await configuredRecipients(database, org, context, {
      recipientMode: cc.mode, receiverUserId: cc.userId ?? null, receiverEmail: cc.email ?? null,
      receiverName: cc.name ?? null, recipientConfig: { roleNames: cc.roleNames },
    }) : [];

    const [project] = schedule.projectId ? await tx.select({ name: projects.name }).from(projects).where(and(
      eq(projects.id, schedule.projectId), eq(projects.organizationId, org), isNull(projects.deletedAt),
    )).limit(1) : [];
    const source = project?.name ?? departments.find(department => department.id === departmentId)?.name;
    const reference = meta.qaqcReference || meta.auditNumber;
    const subject = `${overdue ? "Cancel or reschedule audit" : "Audit Plan not created"}: ${schedule.title.replace(/[\r\n]+/g, " ")}`;
    const text = [
      overdue ? "The planned start date of the approved audit below has been reached and no Audit Plan has been created."
        : "An Audit Plan has not been created for the approved audit below.",
      `Audit: ${schedule.title}`, reference && `Audit reference: ${reference}`, source && `Project / Department: ${source}`,
      `Planned start: ${start}`, meta.plannedEndDate && `Planned end: ${meta.plannedEndDate}`,
      overdue ? "Please cancel or reschedule this audit in QMS360 → QMS Audit."
        : "Please create the Audit Plan in QMS360 → QMS Audit → Plans.",
    ].filter(Boolean).join("\n");
    const { queued } = await enqueueEmail(database, {
      organizationId: org, recipientIds: [], recipients, ccRecipients, subject, text,
      ruleTemplate: current.recipientConfig,
      templateValues: { system_name: "QMS360", audit_name: schedule.title, audit_schedule_name: schedule.title,
        record_name: schedule.title, record_reference: reference, audit_start_date: start, audit_end_date: meta.plannedEndDate },
      placeholderEvent: { eventType: event, entityId: scheduleId,
        record: { ...schedule, title: schedule.title, auditScheduleId: scheduleId } },
      context: { kind: "email_event_rule", app: "audit", eventType: event, entityId: scheduleId, ruleId: current.id },
    });
    if (queued) await tx.insert(auditAuditLogEntries).values({
      organizationId: org, action, entityType: "audit_schedule",
      entityId: scheduleId, after: { plannedStartDate: start, reminderDate: window.localDay, ruleId: current.id, queuedRecipients: queued },
    });
  });
}

let running = false;
export async function runAuditPlanReminders(now = new Date(), organizationId?: string) {
  if (running) return;
  running = true;
  try {
    await runKind("countdown", now, organizationId);
    await runKind("overdue", now, organizationId);
  } finally {
    running = false;
  }
}

async function runKind(kind: Kind, now: Date, organizationId?: string) {
  const { event, modes } = KINDS[kind];
  const overdue = kind === "overdue";
    const rows = await db.select({ rule: emailEventRules, timeZone: sql<string>`coalesce(${organizationSettings.timezone}, ${organizations.timezone})` })
      .from(emailEventRules).innerJoin(organizations, and(eq(organizations.id, emailEventRules.organizationId), isNull(organizations.deletedAt)))
      .leftJoin(organizationSettings, and(eq(organizationSettings.organizationId, emailEventRules.organizationId), isNull(organizationSettings.deletedAt)))
      .where(and(eq(emailEventRules.eventType, event), isNull(emailEventRules.deletedAt),
        isNull(emailEventRules.createdByUserId), inArray(emailEventRules.recipientMode, modes),
        organizationId ? eq(emailEventRules.organizationId, organizationId) : undefined))
      .orderBy(asc(emailEventRules.priority), asc(emailEventRules.createdAt), asc(emailEventRules.id));
    const seen = new Set<string>();
    for (const { rule, timeZone } of rows) {
      const org = rule.organizationId;
      if (seen.has(org)) continue;
      seen.add(org);
      const days = rule.recipientConfig?.reminderDays ?? AUDIT_PLAN_REMINDER_DAYS;
      if (!rule.enabled || (!overdue && !validAuditPlanReminderDays(days))) continue;
      try {
        const window = auditReminderWindow(now, timeZone, overdue ? 0 : days);
        if (!window) continue;
        const candidates = await db.select().from(auditSchedules).where(and(
          eq(auditSchedules.organizationId, org), eq(auditSchedules.workflowState, "approved"), isNull(auditSchedules.deletedAt),
          notExists(db.select({ id: auditPlans.id }).from(auditPlans).where(and(
            eq(auditPlans.organizationId, org), eq(auditPlans.auditScheduleId, auditSchedules.id), isNull(auditPlans.deletedAt),
          ))),
          overdue ? undefined : notExists(db.select({ id: auditAuditLogEntries.id }).from(auditAuditLogEntries)
            .where(queuedOnDay(org, auditSchedules.id, window))),
        ));
        const sent = new Set(!overdue ? [] : (await db.select({ id: auditAuditLogEntries.entityId, after: auditAuditLogEntries.after })
          .from(auditAuditLogEntries).where(sentForStart(org, undefined)))
          .map(row => `${row.id}|${(row.after as { plannedStartDate?: string } | null)?.plannedStartDate}`));
        const eligible = candidates.filter(row => auditPlanReminderEligible(row, window.latestStartDate, false)
          && !sent.has(`${row.id}|${plannedDate(details(row.status).plannedStartDate)}`));
        if (!eligible.length) continue;
        const departments = eligible.some(row => !row.projectId) ? await roleDepartments(org) : [];
        for (const schedule of eligible) {
          await sendReminder(rule, schedule.id, window, days, departments, kind).catch(error =>
            logger.error({ error, organizationId: org, scheduleId: schedule.id }, "Missing Audit Plan reminder failed"));
        }
      } catch (error) {
        logger.error({ error, organizationId: org }, "Could not evaluate missing Audit Plan reminders");
      }
    }
}
