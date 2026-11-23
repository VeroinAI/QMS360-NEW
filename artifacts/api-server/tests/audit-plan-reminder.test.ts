import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { auditAuditLogEntries, auditPermissions, auditPlans, auditSchedules, auditUserWorkspaceRoles,
  auditWorkspaceRolePermissions, auditWorkspaceRoles, db, emailEventRules, organizations, projects, users } from "@workspace/db";
import { AUDIT_PLAN_REMINDER_EVENT, validAuditPlanReminderDays } from "@workspace/field-controls";
import { auditPlanReminderEligible, auditPlanReminderRecipients, auditReminderWindow, runAuditPlanReminders } from "../src/lib/audit-plan-reminder";
import { enqueueEmail } from "../src/lib/email-queue";

// Exercise the real PostgreSQL queries and transaction without mailing anyone.
vi.mock("../src/lib/email-queue", () => ({ enqueueEmail: vi.fn().mockResolvedValue({ queued: 2 }) }));

it("uses the tenant calendar, lead time and morning boundary", () => {
  expect(auditReminderWindow(new Date("2026-11-20T05:59:00Z"), "Asia/Riyadh", 10)).toBeNull();
  expect(auditReminderWindow(new Date("2026-11-20T06:00:00Z"), "Asia/Riyadh", 10)).toMatchObject({ localDay: "2026-11-20", latestStartDate: "2026-11-30" });
  expect(auditReminderWindow(new Date("2026-12-31T22:00:00Z"), "Asia/Riyadh", 5)).toBeNull();
  expect(auditReminderWindow(new Date("2026-12-31T06:00:00Z"), "Asia/Riyadh", 10)?.latestStartDate).toBe("2027-01-10");
  expect([0, 10.5, 366].every(days => !validAuditPlanReminderDays(days))).toBe(true);
});

it("rejects cancelled, deleted, unapproved and wrongly dated audits", () => {
  const details = { parentId: "programme", plannedStartDate: "2029-01-11" };
  const base = { status: JSON.stringify(details), workflowState: "approved", deletedAt: null };
  expect(auditPlanReminderEligible(base, "2029-01-11", false)).toBe(true);
  expect(auditPlanReminderEligible(base, "2029-01-11", true)).toBe(false);
  expect(auditPlanReminderEligible(base, "2029-01-12", false)).toBe(true);
  expect(auditPlanReminderEligible(base, "2029-01-10", false)).toBe(false);
  expect(auditPlanReminderEligible({ ...base, workflowState: "draft" }, "2029-01-11", false)).toBe(false);
  expect(auditPlanReminderEligible({ ...base, deletedAt: new Date() }, "2029-01-11", false)).toBe(false);
  expect(auditPlanReminderEligible({ ...base, status: JSON.stringify({ ...details, feasibilityDecision: "cancelled" }) }, "2029-01-11", false)).toBe(false);
  expect(auditPlanReminderEligible({ ...base, status: JSON.stringify({ ...details, programme: true }) }, "2029-01-11", false)).toBe(false);
});

it("uses the matching department without borrowing unrelated project access, and deduplicates email", () => {
  const row = { id: "manager", email: "both@example.test", name: "Manager", permission: "audit_program_manager",
    projectIds: [], departmentIds: ["D1"], businessUnitIds: [] };
  const lead = { ...row, id: "lead", name: "Lead", permission: "audit_team_lead" };
  const unrelated = { ...lead, departmentIds: [], projectIds: ["P1"] };
  const context = { process: true, departmentId: "D1", projectIds: [] };
  expect(auditPlanReminderRecipients([row, unrelated], context, ["lead"])).toEqual([]);
  expect(auditPlanReminderRecipients([row, lead], context, [])).toEqual([]);
  expect(auditPlanReminderRecipients([row, lead], context, ["lead"])).toHaveLength(1);
});

describe("Audit Plan reminder scheduler in PostgreSQL", () => {
  const org = randomUUID(), project = randomUUID(), otherProject = randomUUID(), parent = randomUUID();
  const due = "2041-01-11", today = new Date("2041-01-01T07:00:00Z");
  const id = { missing: randomUUID(), draftExists: randomUUID(), later: randomUUID(), cancelled: randomUUID(), legacy: randomUUID() };
  const people = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  const roles = [randomUUID(), randomUUID()];
  const email = (i: number) => `${people[i]}@example.test`;
  const scheduleStatus = (plannedStartDate: string) => ({ parentId: parent, plannedStartDate, plannedEndDate: plannedStartDate });
  beforeAll(async () => {
    await db.insert(organizations).values({ id: org, name: "Isolated reminder fixture", code: org, timezone: "Asia/Riyadh" });
    await db.insert(projects).values([project, otherProject].map(code => ({ id: code, organizationId: org, code, name: code })));
    await db.insert(users).values(people.map((id, i) => ({ id, organizationId: org, username: id, email: email(i), fullName: `Fixture ${i}` })));
    const permissions = [randomUUID(), randomUUID()];
    await db.insert(auditWorkspaceRoles).values(roles.map(id => ({ id, organizationId: org, name: id })));
    await db.insert(auditPermissions).values(["audit_program_manager", "audit_team_lead"].map((key, i) => ({
      id: permissions[i]!, organizationId: org, key, label: key, category: "Audit",
    })));
    await db.insert(auditWorkspaceRolePermissions).values(roles.map((workspaceRoleId, i) => ({ organizationId: org, workspaceRoleId, permissionId: permissions[i]! })));
    await db.insert(auditUserWorkspaceRoles).values(people.map((userId, i) => ({
      organizationId: org, userId, workspaceRoleId: roles[i === 1 || i === 3 ? 1 : 0]!,
      projectIds: [i === 2 ? otherProject : project],
    })));
    await db.insert(auditSchedules).values({
      id: parent, organizationId: org, title: "Programme", year: 2041, workflowState: "approved",
      status: JSON.stringify({ programme: true, teamLeadIds: [people[1]] }),
    });
    await db.insert(auditSchedules).values(Object.entries(id).map(([kind, id]) => ({
      id, organizationId: org, projectId: project, title: "Repeated title", year: 2041, workflowState: "approved",
      status: JSON.stringify({ ...scheduleStatus(kind === "later" ? "2041-01-12" : due), ...(kind === "cancelled" ? { feasibilityDecision: "cancelled" } : {}) }),
    })));
    await db.insert(auditPlans).values({ organizationId: org, auditScheduleId: id.draftExists, workflowState: "draft" });
    await db.insert(auditAuditLogEntries).values({ organizationId: org, entityId: id.legacy, entityType: "audit_schedule",
      action: "audit_plan_missing_reminder", createdAt: today, after: { plannedStartDate: due } });
    await db.insert(emailEventRules).values({ organizationId: org, eventType: AUDIT_PLAN_REMINDER_EVENT,
      name: "Fixture", recipientMode: "audit_reminder_participants", recipientConfig: { subjectTemplate: "{audit_name}" }, enabled: false });
  });
  afterAll(async () => {
    for (const table of [auditAuditLogEntries, emailEventRules, auditPlans, auditSchedules, auditUserWorkspaceRoles,
      auditWorkspaceRolePermissions, auditWorkspaceRoles, auditPermissions, users, projects]) {
      await db.delete(table).where(eq(table.organizationId, org));
    }
    await db.delete(organizations).where(eq(organizations.id, org));
  });
  it("queues once per local day through and after the start date, then stops when a draft exists", async () => {
    await runAuditPlanReminders(today, org);
    expect(enqueueEmail).not.toHaveBeenCalled();
    await db.update(emailEventRules).set({ enabled: true }).where(eq(emailEventRules.organizationId, org));
    await runAuditPlanReminders(today, org);
    await runAuditPlanReminders(today, org);
    expect(enqueueEmail).toHaveBeenCalledTimes(1);
    const input = vi.mocked(enqueueEmail).mock.calls[0]![1];
    expect(input.context).toMatchObject({ entityId: id.missing, eventType: AUDIT_PLAN_REMINDER_EVENT });
    expect(input.ruleTemplate?.subjectTemplate).toBe("{audit_name}");
    expect(input.recipients?.map(item => item.email).sort()).toEqual([email(0), email(1)].sort());
    await runAuditPlanReminders(new Date("2041-01-02T07:00:00Z"), org);
    const sentIds = () => vi.mocked(enqueueEmail).mock.calls.map(([, input]) => input.context?.entityId);
    expect(sentIds().sort()).toEqual([id.missing, id.missing, id.legacy, id.later].sort());
    await runAuditPlanReminders(new Date("2041-01-11T07:00:00Z"), org);
    await runAuditPlanReminders(new Date("2041-01-12T07:00:00Z"), org);
    expect(sentIds().filter(x => x === id.missing)).toHaveLength(4);
    const rows = await db.select().from(auditAuditLogEntries).where(eq(auditAuditLogEntries.entityId, id.missing));
    expect(rows).toHaveLength(4);
    expect(rows).toContainEqual(expect.objectContaining({ after: expect.objectContaining({ plannedStartDate: due, reminderDate: "2041-01-12" }) }));
    expect(vi.mocked(enqueueEmail).mock.calls.filter(([, input]) => input.context?.entityId === id.missing).at(-1)?.[1].templateValues?.audit_start_date).toBe(due);
    await db.update(auditSchedules).set({ status: JSON.stringify(scheduleStatus("2041-01-14")) }).where(eq(auditSchedules.id, id.missing));
    await runAuditPlanReminders(new Date("2041-01-12T08:00:00Z"), org);
    expect(sentIds().filter(x => x === id.missing)).toHaveLength(4);
    await db.insert(auditPlans).values({ organizationId: org, auditScheduleId: id.missing, workflowState: "draft" });
    await runAuditPlanReminders(new Date("2041-01-13T07:00:00Z"), org);
    expect(sentIds().filter(x => x === id.missing)).toHaveLength(4);
  });

  it("resolves configured To and CC for the same email and scopes Audit roles to the audit", async () => {
    vi.mocked(enqueueEmail).mockClear();
    await db.update(auditSchedules).set({ status: JSON.stringify({ programme: true, teamLeadIds: [] }) })
      .where(eq(auditSchedules.id, parent));
    const setRule = (values: Partial<typeof emailEventRules.$inferInsert>) =>
      db.update(emailEventRules).set({ enabled: true, ...values }).where(eq(emailEventRules.organizationId, org));
    const mailFor = (scheduleId: string) => vi.mocked(enqueueEmail).mock.calls.find(([, input]) => input.context?.entityId === scheduleId)?.[1];

    await setRule({
      recipientMode: "workspace_role", recipientConfig: {
        roleNames: [roles[0]!], ccRecipient: { mode: "external_email", email: "cc@example.test" },
      },
    });
    await runAuditPlanReminders(new Date("2041-02-01T07:00:00Z"), org);
    expect(mailFor(id.later)).toMatchObject({
      recipients: [{ email: email(0) }], ccRecipients: [{ email: "cc@example.test" }],
    });

    vi.mocked(enqueueEmail).mockClear();
    await setRule({
      recipientMode: "external_email", receiverEmail: "to@example.test",
      recipientConfig: { ccRecipient: { mode: "workspace_role", roleNames: [roles[0]!] } },
    });
    await runAuditPlanReminders(new Date("2041-02-02T07:00:00Z"), org);
    expect(mailFor(id.later)).toMatchObject({
      recipients: [{ email: "to@example.test" }], ccRecipients: [{ email: email(0) }],
    });

    vi.mocked(enqueueEmail).mockClear();
    await setRule({
      recipientMode: "internal_user", receiverUserId: people[0]!, receiverEmail: null,
      recipientConfig: { ccRecipient: { mode: "internal_user", userId: people[1]! } },
    });
    await runAuditPlanReminders(new Date("2041-02-03T07:00:00Z"), org);
    expect(mailFor(id.later)).toMatchObject({
      recipients: [{ email: email(0) }], ccRecipients: [{ email: email(1) }],
    });
  });
});
