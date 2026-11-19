import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db, organizations, users, projects, auditWorkspaceRoles, auditUserWorkspaceRoles,
  lessonsWorkspaceRoles, lessonsUserWorkspaceRoles, workspaceRoles, userWorkspaceRoles,
  masterDataGroups, masterDataValues } from "@workspace/db";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const source = vi.hoisted(() => ({ candidate: vi.fn(), provision: vi.fn(), audit: vi.fn() }));
vi.mock("./admin-users", () => ({ candidate: source.candidate }));
vi.mock("./provisioning", () => ({ provisionDronaIdentity: source.provision }));
vi.mock("../workspace", () => ({ writeAuditLog: source.audit }));
import { importAuditDronaUsers, importWorkspaceDronaUsers, AuditImportRejected } from "./audit-import";
import { DronaAccessError } from "./errors";

const realTransaction = db.transaction.bind(db);
let org: string, actor: string, roleId: string, project1: string, project2: string;
let application: "audit" | "lessons" | "qaqc" = "audit";
const tables = {
  audit: { roles: auditWorkspaceRoles, assignments: auditUserWorkspaceRoles },
  lessons: { roles: lessonsWorkspaceRoles, assignments: lessonsUserWorkspaceRoles },
  qaqc: { roles: workspaceRoles, assignments: userWorkspaceRoles },
};
let snapshot: { users: unknown[]; assignments: any[]; otherAssignments: any[] };
let existingScope: "project" | "organization" | undefined;
let failApply = false;
const hits = new Map<string, number>();
const row = (n: number, email = "one@example.test", extra = {}) => ({
  row: n, email, role: "Auditor", accessScope: "Selected projects",
  departmentProject: "Tower (T)", designation: "", ...extra,
});
beforeEach(() => {
  org = randomUUID(); actor = randomUUID(); roleId = randomUUID(); project1 = randomUUID(); project2 = randomUUID();
  existingScope = undefined; failApply = false; hits.clear(); snapshot = { users: [], assignments: [], otherAssignments: [] };
  vi.clearAllMocks();
  source.candidate.mockImplementation(async (_tx, email: string) => {
    if (email.startsWith("bad")) throw new DronaAccessError(403, "No active QMS360 assignment.");
    return { email, externalUserId: "41", fullName: "Test User", alreadyPresent: !!existingScope,
      target: { organizationId: org, environment: "test", moduleValue: "QMS360" } };
  });
  source.provision.mockImplementation(async (tx, email: string) => {
    const count = (hits.get(email) ?? 0) + 1; hits.set(email, count);
    if (failApply && email.startsWith("two") && count === 2) throw new DronaAccessError(409, "Source changed during import.");
    const found = await tx.select().from(users).where(and(eq(users.organizationId, org), eq(users.email, email)));
    const user = found[0] ?? (await tx.insert(users).values({
      organizationId: org, email, username: `${org}-${email}`, fullName: "Imported Test User",
    }).returning())[0];
    return { id: user.id, organizationId: org, externalUserId: "41" };
  });
  // Every test uses real PostgreSQL savepoints, row locks and rollback, but never commits test data.
  vi.spyOn(db, "transaction").mockImplementation((async (run: (tx: any) => Promise<unknown>) => {
    class Completed extends Error { constructor(public result: unknown) { super(); } }
    try {
      await realTransaction(async tx => {
        const { roles, assignments } = tables[application];
        const otherTables = Object.entries(tables).filter(([key]) => key !== application).map(([, value]) => value);
        const readSnapshot = async () => ({
          users: await tx.select().from(users).where(eq(users.organizationId, org)),
          assignments: await tx.select().from(assignments).where(eq(assignments.organizationId, org)),
          otherAssignments: (await Promise.all(otherTables.map(({ assignments: table }) =>
            tx.select().from(table).where(eq(table.organizationId, org))))).flat(),
        });
        await tx.insert(organizations).values({ id: org, name: "Isolated Import Test", code: org });
        await tx.insert(users).values({ id: actor, organizationId: org, email: "actor@example.test",
          username: org, fullName: "Test Actor" });
        await tx.insert(roles).values([
          { id: roleId, organizationId: org, name: "Auditor" },
          { organizationId: org, name: "Lead" },
        ]);
        for (const { roles: otherRoles } of otherTables) {
          await tx.insert(otherRoles).values([
            { organizationId: org, name: "Auditor" },
            { organizationId: org, name: "Other-only role" },
          ]);
        }
        const [group] = await tx.insert(masterDataGroups).values({
          organizationId: org, code: "departments", name: "Departments",
        }).returning();
        await tx.insert(masterDataValues).values([
          { organizationId: org, groupId: group!.id, label: "Quality", value: "QA" },
          { organizationId: org, groupId: group!.id, label: "Safety", value: "HS" },
        ]);
        await tx.insert(projects).values([
          { id: project1, organizationId: org, name: "Tower", code: "T" },
          { id: project2, organizationId: org, name: "Mall", code: "M" },
        ]);
        if (existingScope) {
          await tx.insert(users).values({ id: `${actor.slice(0, -1)}${actor.endsWith("0") ? "1" : "0"}`,
            organizationId: org, email: "one@example.test", username: `${org}-existing`, fullName: "Existing User" });
          const [person] = await tx.select().from(users).where(and(eq(users.organizationId, org), eq(users.email, "one@example.test")));
          await tx.insert(assignments).values({ organizationId: org, userId: person!.id,
            workspaceRoleId: roleId, projectIds: existingScope === "project" ? [project2] : [] });
        }
        try {
          const result = await run(tx);
          snapshot = await readSnapshot();
          throw new Completed(result);
        } catch (error) {
          if (error instanceof AuditImportRejected) {
            snapshot = await readSnapshot();
          }
          throw error;
        }
      });
      throw new Error("Test transaction must roll back");
    } catch (error) {
      if (error instanceof Completed) return error.result;
      throw error;
    }
  }) as typeof db.transaction);
});
afterEach(async () => {
  vi.restoreAllMocks();
  expect(await db.select().from(organizations).where(eq(organizations.id, org))).toEqual([]);
});
const run = (rows: ReturnType<typeof row>[]) => application === "audit"
  ? importAuditDronaUsers({ rows, organizationId: org, actorId: actor })
  : importWorkspaceDronaUsers({ rows, organizationId: org, actorId: actor, application });
describe.each(["audit", "lessons", "qaqc"] as const)("%s import real transaction safety (mocked Drona source)", app => {
  beforeEach(() => { application = app; });
  it("unions repeated project rows, creates one user and rolls successful preflight writes back before apply", async () => {
    expect(await run([row(2), row(3, undefined, { departmentProject: "Mall (M)" }), row(4)]))
      .toMatchObject({ imported: true, userCount: 1, assignmentCount: 1 });
    expect(snapshot.users).toHaveLength(2);
    expect(snapshot.assignments[0].projectIds.sort()).toEqual([project1, project2].sort());
    expect(hits.get("one@example.test")).toBe(2);
    expect(snapshot.otherAssignments).toEqual([]);
    expect(snapshot.assignments[0].workspaceRoleId).toBe(roleId);
    expect(source.audit).toHaveBeenCalledWith(expect.anything(), app, expect.anything(), { dispatch: false });
  });
  it("collects source errors for every email and leaves no preflight users or roles", async () => {
    try {
      await run([row(2), row(4, "bad1@example.test"), row(8, "bad2@example.test")]);
      expect.fail("Expected rejection");
    } catch (error) {
      expect(error).toBeInstanceOf(AuditImportRejected);
      expect((error as AuditImportRejected).errors.map(error => error.row)).toEqual([4, 8]);
    }
    expect(snapshot.users).toHaveLength(1);
    expect(snapshot.assignments).toEqual([]);
    expect(source.audit).not.toHaveBeenCalled();
  });
  it("preserves and extends an existing same-type scope without duplicating users", async () => {
    existingScope = "project";
    await run([row(2, undefined, { designation: "Engineer" })]);
    expect(snapshot.users).toHaveLength(2);
    expect(snapshot.assignments).toHaveLength(1);
    expect(snapshot.assignments[0].projectIds.sort()).toEqual([project1, project2].sort());
    expect(snapshot.users).toEqual(expect.arrayContaining([expect.objectContaining({ designation: "Engineer" })]));
  });
  it("rejects existing organization-wide scope instead of replacing it with projects", async () => {
    existingScope = "organization";
    await expect(run([row(2)])).rejects.toMatchObject({ errors: [{ row: 2, message: expect.stringContaining("conflicts") }] });
    expect(snapshot.assignments[0].projectIds).toEqual([]);
    expect(source.audit).not.toHaveBeenCalled();
  });
  it("rolls the entire transaction back if a later user fails during apply", async () => {
    failApply = true;
    await expect(run([row(2), row(5, "two@example.test")])).rejects.toMatchObject({
      errors: [{ row: 5, message: "Source changed during import." }],
    });
    // afterEach verifies the real database retained no test organization or writes.
  });
  it("reports workbook field errors and identity errors together with no saved users", async () => {
    await expect(run([row(2, undefined, { role: "Unknown role" }), row(9, "bad@example.test")]))
      .rejects.toMatchObject({ errors: expect.arrayContaining([
        { row: 2, message: expect.stringContaining("not an active") },
        { row: 9, message: "No active QMS360 assignment." },
      ]) });
    expect(snapshot.users).toHaveLength(1);
    expect(snapshot.assignments).toEqual([]);
  });
  it("uses only this application's roles, not an identically configured other application", async () => {
    await expect(run([row(2, undefined, { role: "Other-only role" })])).rejects.toMatchObject({
      errors: [{ row: 2, message: expect.stringContaining("not an active") }],
    });
    expect(snapshot.otherAssignments).toEqual([]);
    expect(snapshot.assignments).toEqual([]);
  });
  it("combines departments and assigns another role without duplicating the user", async () => {
    await run([
      row(2, undefined, { accessScope: "Selected departments", departmentProject: "Quality (QA)" }),
      row(3, undefined, { accessScope: "Selected departments", departmentProject: "Safety (HS)" }),
      row(4, undefined, { role: "Lead", accessScope: "Organization-wide", departmentProject: "" }),
    ]);
    expect(snapshot.users).toHaveLength(2);
    expect(snapshot.assignments).toHaveLength(2);
    const scoped = snapshot.assignments.find(assignment => assignment.workspaceRoleId === roleId);
    expect(scoped.departmentIds).toHaveLength(2);
    expect(scoped.projectIds).toEqual([]);
    expect(snapshot.otherAssignments).toEqual([]);
  });
});
