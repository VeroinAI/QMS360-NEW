import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";

const { enqueueEmail } = vi.hoisted(() => ({ enqueueEmail: vi.fn() }));
vi.mock("./email-queue", () => ({ enqueueEmail }));

import { auditProgrammeFinalRoleOverride, configuredWorkspaceRoleNames, queueAuditApprovalEmail, resolveEmailRule, resolveEmailTarget } from "./email-rules";
import { db, emailEventRules, auditSchedules, auditUserWorkspaceRoles, projects, users } from "@workspace/db";

function fakeDatabase(rule: any, roleUsers: Array<{ userId: string }> = []) {
  return {
    select: () => {
      let table: unknown;
      const query: any = {
        from(value: unknown) { table = value; return query; },
        innerJoin() { return query; },
        where() {
          return table === emailEventRules
            ? query
            : Promise.resolve(table === auditUserWorkspaceRoles ? roleUsers : []);
        },
        orderBy() {
          return Promise.resolve(table === emailEventRules ? (rule ? [rule] : []) : table === auditUserWorkspaceRoles ? roleUsers : []);
        },
      };
      return query;
    },
  } as unknown as typeof db;
}

describe("email rule workspace role recipients", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    enqueueEmail.mockResolvedValue({ queued: 1 });
  });

  it("reads multiple role names and remains compatible with legacy roleName", () => {
    expect(configuredWorkspaceRoleNames({ roleNames: [" Auditor ", "Reviewer", "Auditor"] }))
      .toEqual(["Auditor", "Reviewer"]);
    expect(configuredWorkspaceRoleNames({ roleName: "Auditor" })).toEqual(["Auditor"]);
    expect(configuredWorkspaceRoleNames({ roleName: "Auditor", roleNames: ["Reviewer"] }))
      .toEqual(["Reviewer", "Auditor"]);
  });

  it("limits role-based approval override to enabled Programme final approval rules", () => {
    expect(auditProgrammeFinalRoleOverride("audit.audit_programme.approved_final", { enabled: true, recipientMode: "workspace_role" })).toBe(true);
    expect(auditProgrammeFinalRoleOverride("audit.audit_programme.submit", { enabled: true, recipientMode: "workspace_role" })).toBe(false);
    expect(auditProgrammeFinalRoleOverride("audit.audit_programme.approve", { enabled: true, recipientMode: "workspace_role" })).toBe(false);
    expect(auditProgrammeFinalRoleOverride("audit.audit_programme.send_back", { enabled: true, recipientMode: "workspace_role" })).toBe(false);
    expect(auditProgrammeFinalRoleOverride("audit.audit_programme.approved_final", { enabled: true, recipientMode: "all_users" })).toBe(false);
    expect(auditProgrammeFinalRoleOverride("audit.audit_programme.approved_final", { enabled: false, recipientMode: "workspace_role" })).toBe(false);
  });

  it("replaces only final Programme approval recipients with users assigned selected Audit roles", async () => {
    const database = fakeDatabase({
      id: "rule-1",
      eventType: "audit.audit_programme.approved_final",
      enabled: true,
      recipientMode: "workspace_role",
      recipientConfig: { roleNames: ["Auditor", "Quality Manager"] },
    }, [{ userId: "role-user-1" }, { userId: "role-user-2" }, { userId: "role-user-1" }]);

    await queueAuditApprovalEmail(database, {
      organizationId: "org-1",
      actorId: "actor-1",
      entityType: "audit_programme",
      entityId: "programme-1",
      action: "approved_final",
      recipientIds: ["workflow-participant"],
      subject: "Final approval",
      text: "Approved",
    });

    expect(enqueueEmail).toHaveBeenCalledWith(database, expect.objectContaining({
      organizationId: "org-1",
      recipientIds: ["role-user-1", "role-user-2"],
    }));
  });

  it("resolves generic workspace_role rules across selected roles and deduplicates recipients by email", async () => {
    const rule = {
      id: "rule-2",
      eventType: "audit.audit_finding.create",
      enabled: true,
      priority: 0,
      createdByUserId: null,
      recipientMode: "workspace_role",
      recipientConfig: { roleNames: ["Auditor", "Quality Manager"] },
    };
    const database = {
      select: () => {
        let table: unknown;
        const query: any = {
          from(value: unknown) { table = value; return query; },
          innerJoin() { return query; },
          where() {
            return table === emailEventRules
              ? query
              : Promise.resolve([
                { email: "reviewer@example.com", name: "Reviewer" },
                { email: "REVIEWER@example.com", name: "Reviewer duplicate" },
                { email: "manager@example.com", name: "Manager" },
              ]);
          },
          orderBy() { return Promise.resolve([rule]); },
        };
        return query;
      },
    } as unknown as typeof db;

    const result = await resolveEmailRule(database, {
      organizationId: "org-1",
      app: "audit",
      entityType: "audit_finding",
      action: "create",
    });

    expect(result.rule).toBe(rule);
    expect(result.recipients).toEqual([
      { email: "REVIEWER@example.com", name: "Reviewer duplicate" },
      { email: "manager@example.com", name: "Manager" },
    ]);
  });

  it("resolves distinct active finding action takers only for an Audit completion event", async () => {
    const queryParams: unknown[][] = [];
    const select = vi.fn(() => {
      let table: unknown;
      const query: any = {
        from(value: unknown) { table = value; return query; },
        where(condition: any) {
          queryParams.push(new PgDialect().sqlToQuery(condition).params);
          return Promise.resolve(table === users ? [
            { email: "owner@example.test", name: "Finding Owner" },
            { email: "OWNER@example.test", name: "Duplicate Owner" },
          ] : []);
        },
      };
      return query;
    });
    const database = { select } as unknown as typeof db;
    const rule = {
      recipientMode: "audit_finding_action_takers",
      receiverEmail: null, receiverName: null, receiverUserId: null, recipientConfig: {},
    } as any;
    const result = await resolveEmailTarget(database, {
      organizationId: "org-1", app: "audit", entityType: "audit", action: "complete", entityId: "audit-1",
      record: { findingRegister: [
        { actionTakers: [{ id: "owner-1" }, { id: "owner-2" }] },
        { actionTakers: [{ id: "owner-1" }] },
      ] },
    }, rule);
    expect(result.recipients).toEqual([{ email: "OWNER@example.test", name: "Duplicate Owner" }]);
    expect(queryParams[0]).toContain("org-1");
    expect(queryParams[0]).toContain("active");

    const before = select.mock.calls.length;
    const noMatch = await resolveEmailTarget(database, {
      organizationId: "org-1", app: "audit", entityType: "audit", action: "update", entityId: "audit-1",
      record: { findingRegister: [{ actionTakers: [{ id: "owner-1" }] }] },
    }, rule);
    expect(noMatch.recipients).toEqual([]);
    expect(select).toHaveBeenCalledTimes(before);
  });

  it("scopes Audit workspace-role Email Rule recipients to the linked project", async () => {
    const projectA = "00000000-0000-4000-8000-0000000000a1";
    const rule = {
      id: "project-rule", eventType: "audit.audit_schedule.submit", enabled: true, priority: 0,
      createdByUserId: null, recipientMode: "workspace_role", recipientConfig: { roleNames: ["Process/Product Owner"] },
    };
    const select = () => {
      let table: unknown;
      const query: any = {
        from(value: unknown) { table = value; return query; },
        innerJoin() { return query; },
        where() {
          if (table === emailEventRules) return query;
          if (table === projects) return Promise.resolve([{ businessUnitId: null }]);
          return Promise.resolve([
            { userId: "project-a-owner", email: "project-a@example.test", name: "Project A Owner", projectIds: [projectA], businessUnitIds: [], departmentIds: [] },
            { userId: "project-b-owner", email: "project-b@example.test", name: "Project B Owner", projectIds: ["00000000-0000-4000-8000-0000000000b2"], businessUnitIds: [], departmentIds: [] },
          ]);
        },
        orderBy() { return Promise.resolve([rule]); },
      };
      return query;
    };

    const result = await resolveEmailRule({ select } as unknown as typeof db, {
      organizationId: "org-1", app: "audit", entityType: "audit_schedule", action: "submit",
      entityId: "schedule-a", record: { projectId: projectA, status: "{}" },
    });

    expect(result.recipients).toEqual([{ email: "project-a@example.test", name: "Project A Owner" }]);
  });

  it("matches a dedicated Email Rule for withdrawing an Audit Programme", async () => {
    const eventType = "audit.audit_programme.withdraw";
    const rule = {
      id: "withdraw-rule", eventType, enabled: true, priority: 0,
      recipientMode: "external_email", receiverEmail: "quality@example.test", recipientConfig: {},
    };

    const result = await resolveEmailRule(fakeDatabase(rule), {
      organizationId: "org-1", app: "audit", entityType: "audit_programme", action: "withdraw",
      actorId: "creator", entityId: "programme-1", record: { id: "programme-1", workflowState: "draft" },
    });

    expect(result.rule?.eventType).toBe(eventType);
    expect(result.recipients).toEqual([{ email: "quality@example.test", name: undefined }]);
  });

  it("scopes built-in Audit approval-role email recipients to the linked schedule project", async () => {
    const projectA = "00000000-0000-4000-8000-0000000000a1";
    const roleId = "00000000-0000-4000-8000-000000000002";
    const rule = { id: "approval-rule", eventType: "audit.audit_schedule.submit", enabled: true, recipientConfig: {} };
    const select = () => {
      let table: unknown;
      const query: any = {
        from(value: unknown) { table = value; return query; },
        innerJoin() { return query; },
        where() {
          if (table === emailEventRules) return query;
          if (table === auditSchedules) return Promise.resolve([]);
          if (table === projects) return Promise.resolve([{ businessUnitId: null }]);
          return Promise.resolve([
            { userId: "project-a-owner", email: "project-a@example.test", name: "Project A Owner", projectIds: [projectA], businessUnitIds: [], departmentIds: [] },
            { userId: "project-b-owner", email: "project-b@example.test", name: "Project B Owner", projectIds: ["00000000-0000-4000-8000-0000000000b2"], businessUnitIds: [], departmentIds: [] },
          ]);
        },
        orderBy() { return Promise.resolve([rule]); },
      };
      return query;
    };

    await queueAuditApprovalEmail({ select } as unknown as typeof db, {
      organizationId: "org-1", actorId: "submitter", entityType: "audit_schedule", entityId: "schedule-a",
      action: "submit", recipientIds: ["unscoped-user"], recipientRoleIds: [roleId],
      record: { projectId: projectA, status: "{}" }, subject: "Submitted", text: "Submitted",
    });

    expect(enqueueEmail).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      recipientIds: ["project-a-owner"],
    }));
  });

  it.each([
    ["audit_schedule", "approved_final", "workspace_role"],
    ["audit_programme", "submit", "workspace_role"],
    ["audit_programme", "approve", "workspace_role"],
    ["audit_programme", "send_back", "workspace_role"],
    ["audit_programme", "approved_final", "all_users"],
  ] as const)("retains workflow recipients for %s %s with mode %s", async (entityType, action, recipientMode) => {
    const database = fakeDatabase({
      id: "rule-1",
      eventType: `audit.${entityType}.${action}`,
      enabled: true,
      recipientMode,
      recipientConfig: { roleNames: ["Auditor"] },
    }, [{ userId: "role-user" }]);

    await queueAuditApprovalEmail(database, {
      organizationId: "org-1",
      actorId: "actor-1",
      entityType,
      entityId: "record-1",
      action,
      recipientIds: ["workflow-participant"],
      subject: "Notice",
      text: "Notice",
    });

    expect(enqueueEmail).toHaveBeenCalledWith(database, expect.objectContaining({
      recipientIds: ["workflow-participant"],
    }));
  });
});