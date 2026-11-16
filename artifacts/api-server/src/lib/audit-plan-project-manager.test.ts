import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";

const mocks = vi.hoisted(() => ({ select: vi.fn(), where: vi.fn() }));
vi.mock("@workspace/db", async original => ({
  ...await original<Record<string, unknown>>(), db: { select: mocks.select },
}));
import { auditPlanProjectManager } from "./audit-plan-project-manager";

const org = "11111111-1111-4111-8111-111111111111";
const projectId = "22222222-2222-4222-8222-222222222222";
beforeEach(() => {
  vi.clearAllMocks();
  const query = { innerJoin: () => query, where: mocks.where };
  mocks.select.mockReturnValue({ from: () => query });
  mocks.where.mockResolvedValue([]);
});
describe("Audit Plan Project Manager role resolution", () => {
  it("skips absent projects and empty or invalid role selections", async () => {
    for (const role of [null, "", " ", {}, 0]) expect(await auditPlanProjectManager(org, projectId, role)).toBeUndefined();
    expect(await auditPlanProjectManager(org, null, "Manager")).toBeUndefined();
    expect(mocks.select).not.toHaveBeenCalled();
  });
  it("includes project or organization-wide assignments, deduplicates and sorts actual names", async () => {
    const row = { departmentIds: [], businessUnitIds: [], projectIds: [projectId] };
    mocks.where.mockResolvedValue([
      { ...row, userId: "z", fullName: "Zoe Manager" },
      { ...row, projectIds: [], userId: "a", fullName: " Amy Manager " },
      { ...row, userId: "z", fullName: "Zoe Manager" },
      { ...row, userId: "x", fullName: " " },
      { ...row, userId: "other", projectIds: ["other"], fullName: "Wrong Project" },
      { ...row, userId: "dept", projectIds: [], departmentIds: ["dept"], fullName: "Department Only" },
      { ...row, userId: "bu", projectIds: [], businessUnitIds: ["bu"], fullName: "Business Unit Only" },
    ]);
    expect(await auditPlanProjectManager(org, projectId, " Project Manager ")).toBe("Amy Manager, Zoe Manager");
  });
  it("queries only active undeleted Audit assignments, roles and users in the organization", async () => {
    await auditPlanProjectManager(org, projectId, " Project Manager ");
    const query = new PgDialect().sqlToQuery(mocks.where.mock.calls[0]![0]);
    for (const table of ["user_workspace_roles", "workspace_roles", "users"]) {
      expect(query.sql).toContain(`"${table}"."organization_id"`);
      expect(query.sql).toContain(`"${table}"."status"`);
      expect(query.sql).toContain(`"${table}"."deleted_at" is null`);
    }
    expect(query.sql).toContain('"app3_audit"."workspace_roles"');
    expect(query.params.filter(value => value === org)).toHaveLength(3);
    expect(query.params).toContain("project manager");
    expect(await auditPlanProjectManager(org, projectId, "Unassigned Role")).toBeUndefined();
  });
});
