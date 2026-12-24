import { describe, expect, it } from "vitest";
import { auditUserWorkspaceRoles, projects } from "@workspace/db";
import { resolveScopedAuditRoleMembers } from "./audit-email-scope";
import { resolveEmailRuleCc } from "./email-rules";

const projectA = "00000000-0000-4000-8000-0000000000a1";
const projectB = "00000000-0000-4000-8000-0000000000b2";
const projectC = "00000000-0000-4000-8000-0000000000c3";
const businessUnitA = "00000000-0000-4000-8000-0000000000d4";
const departmentA = "00000000-0000-4000-8000-0000000000e5";

function fakeDatabase(rows: Map<unknown, Record<string, unknown>[]>) {
  return {
    select: () => {
      let table: unknown;
      const query: any = {
        from(value: unknown) { table = value; return query; },
        innerJoin() { return query; },
        where() { return Promise.resolve(rows.get(table) ?? []); },
      };
      return query;
    },
  } as any;
}

describe("QMS Audit email recipient scope", () => {
  it("limits a project event to matching project, business-unit, or organization-wide role assignments", async () => {
    const database = fakeDatabase(new Map<unknown, Record<string, unknown>[]>([
      [projects, [{ businessUnitId: businessUnitA }]],
      [auditUserWorkspaceRoles, [
        { userId: "project-a", email: "a@example.test", name: "Project A", projectIds: [projectA], businessUnitIds: [], departmentIds: [] },
        { userId: "project-b", email: "b@example.test", name: "Project B", projectIds: [projectB], businessUnitIds: [], departmentIds: [] },
        { userId: "business-unit-a", email: "bu@example.test", name: "BU A", projectIds: [], businessUnitIds: [businessUnitA], departmentIds: [] },
        { userId: "organization-wide", email: "global@example.test", name: "Global", projectIds: [], businessUnitIds: [], departmentIds: [] },
        { userId: "department-only", email: "dept@example.test", name: "Department", projectIds: [], businessUnitIds: [], departmentIds: [departmentA] },
      ]],
    ]));

    const recipients = await resolveScopedAuditRoleMembers(database, "org-a", { roleNames: ["Process/Product Owner"] }, {
      organizationId: "org-a", app: "audit", entityType: "audit_schedule", entityId: "schedule-a",
      record: { projectId: projectA, status: "{}" },
    } as any);

    expect(recipients.map(recipient => recipient.email).sort()).toEqual([
      "a@example.test", "bu@example.test", "global@example.test",
    ]);
  });

  it("matches programme role assignments to any project covered by that programme", async () => {
    const database = fakeDatabase(new Map<unknown, Record<string, unknown>[]>([
      [projects, [{ businessUnitId: null }, { businessUnitId: null }]],
      [auditUserWorkspaceRoles, [
        { userId: "project-a", email: "a@example.test", name: "Project A", projectIds: [projectA], businessUnitIds: [], departmentIds: [] },
        { userId: "project-b", email: "b@example.test", name: "Project B", projectIds: [projectB], businessUnitIds: [], departmentIds: [] },
        { userId: "project-c", email: "c@example.test", name: "Project C", projectIds: [projectC], businessUnitIds: [], departmentIds: [] },
      ]],
    ]));

    const recipients = await resolveScopedAuditRoleMembers(database, "org-a", { roleNames: ["Auditor"] }, {
      organizationId: "org-a", app: "audit", entityType: "audit_programme", entityId: "programme-a",
      record: { projectId: projectA, status: JSON.stringify({ projectIds: [projectA, projectB], programme: true }) },
    } as any);

    expect(recipients.map(recipient => recipient.email).sort()).toEqual(["a@example.test", "b@example.test"]);
  });

  it("applies the linked project scope to Audit workspace-role CC recipients", async () => {
    const database = fakeDatabase(new Map<unknown, Record<string, unknown>[]>([
      [projects, [{ businessUnitId: businessUnitA }]],
      [auditUserWorkspaceRoles, [
        { userId: "project-a", email: "a@example.test", name: "Project A", projectIds: [projectA], businessUnitIds: [], departmentIds: [] },
        { userId: "project-b", email: "b@example.test", name: "Project B", projectIds: [projectB], businessUnitIds: [], departmentIds: [] },
      ]],
    ]));

    const cc = await resolveEmailRuleCc(database, {
      organizationId: "org-a", app: "audit", entityType: "audit_schedule", entityId: "schedule-a",
      record: { projectId: projectA, status: "{}" },
    } as any, {
      ccRecipient: { mode: "workspace_role", roleNames: ["Process/Product Owner"] },
    } as any);

    expect(cc).toEqual([{ email: "a@example.test", name: "Project A" }]);
  });
});
