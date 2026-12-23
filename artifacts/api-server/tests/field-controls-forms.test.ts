import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import express, { type Express } from "express";
import type { Server } from "node:http";
import { and, eq } from "drizzle-orm";
import {
  applicationAccess, auditAuditLogEntries, auditEvidenceFiles, auditFindings, auditPermissions, auditPlans,
  auditSchedules, audits, auditUserWorkspaceRoles, auditWorkspaceRolePermissions, auditWorkspaceRoles,
  correctiveActionReports, db, lessonLearnedForms, lessonsAuditLogEntries, lessonsDisciplines,
  lessonsPermissions, lessonsUserWorkspaceRoles, lessonsWorkspaceRolePermissions, lessonsWorkspaceRoles,
  masterDataGroups, masterDataValues, moduleFieldSettings, organizations, organizationSettings, platformRoles, projects, users,
} from "@workspace/db";
import lessonsRouter from "../src/routes/lessons";
import auditRouter from "../src/routes/audit";
import filesRouter from "../src/routes/files";
import { issueToken } from "../src/lib/auth";
import { readFieldControls, writeFieldControls } from "../src/lib/field-controls";

const testObjects = vi.hoisted(() => new Map<string, { bytes: Uint8Array; mimeType: string }>());
vi.mock("../src/lib/objectStorage", () => ({
  signedUploadUrl: async (key: string) => ({
    storageKey: `gcs:/test-bucket/${key}`,
    uploadUrl: `https://storage.example.invalid/${key}`,
  }),
  storeObject: async (key: string, bytes: Buffer, mimeType: string) => {
    testObjects.set(key, { bytes: Uint8Array.from(bytes), mimeType });
    return `/test-bucket/${key}`;
  },
  getObject: async (key: string) => {
    const object = testObjects.get(key.replace(/^\/test-bucket\//, ""));
    if (!object) throw new Error("Object not found");
    return new Response(new Blob([object.bytes.slice().buffer as ArrayBuffer]), {
      headers: { "Content-Type": object.mimeType, "Content-Length": String(object.bytes.length) },
    });
  },
  removeObject: async (key: string) => { testObjects.delete(key.replace(/^\/test-bucket\//, "")); },
}));

// Route-level regression tests for server-side Form Fields enforcement
// (organization_settings.branding.fieldControls) on the Lessons and Audit
// apps, complementing the QA/QC coverage in field-controls.test.ts. Each
// create/update handler must call assertFieldControls: a non-admin writing a
// read-only field or omitting a mandatory one gets a 422 naming the field,
// while Org Admins bypass the matrix (matching the UI). Runs against the real
// development database with a throwaway organization, including the LOV
// master-data values the lessons/audit handlers validate against.

let app: Express;
let server: Server;
let baseUrl: string;

const suffix = Math.random().toString(36).slice(2, 8);
let orgId: string;
let projectId: string;
let auditId: string;
let admin: { id: string; token: string };
let member: { id: string; token: string };

async function api(
  method: string,
  path: string,
  options: { token?: string; body?: unknown } = {},
): Promise<{ status: number; json: any }> {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await response.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* non-JSON error page */ }
  return { status: response.status, json };
}

async function expectUnprocessable(res: { status: number; json: any }, field: string) {
  expect(res.status).toBe(422);
  expect(res.json?.error).toContain(field);
}

// Matrix under test: each form gets one read-only field and one mandatory
// field whose defaults are blank, so enforcement is observable with ordinary
// form payloads.
const lessonBody = (overrides: Record<string, unknown> = {}) => ({
  id: crypto.randomUUID(),
  projectId,
  title: "Locked-valve lesson",
  disciplineId: "Civil",
  categorisationId: "Process",
  issueCategory: "Minor",
  impact: "Positive",
  description: "What happened and why it matters",
  rootCause: "Root cause analysis",
  correction: "Immediate fix",
  correctiveAction: "Prevention plan",
  capturedAt: "2026-04-15T09:30:00.000Z",
  version: 1,
  conflictFlag: false,
  workflowState: "Draft",
  ...overrides,
});

const scheduleBody = (overrides: Record<string, unknown> = {}) => ({
  id: crypto.randomUUID(),
  year: 2026,
  title: `Annual audit schedule ${suffix}`,
  projectIds: [] as string[],
  auditCategory: "Internal",
  departmentProject: "QA Department",
  plannedStartDate: "2026-03-01",
  plannedEndDate: "2026-09-30",
  workflowState: "Draft",
  ...overrides,
});

const planBody = (scheduleId: string, overrides: Record<string, unknown> = {}) => ({
  id: crypto.randomUUID(),
  scheduleId,
  auditFeasible: true,
  auditTitle: "Generated audit title",
  leadAuditorId: member.id,
  teamMemberIds: [member.id],
  auditeeId: member.id,
  qaqcScope: "Document control and site processes",
  auditTypes: ["Internal"],
  auditObjective: "Verify conformity", auditLanguage: "Verbal: English\nWriting: English",
  qaqcReference: "QA/QC reference",
  description: "Verify clause 8.5 controls",
  startDateTime: "2026-05-10T08:00:00.000Z",
  endDateTime: "2026-05-10T17:00:00.000Z",
  openingMeetingDateTime: "2026-05-10T08:00:00.000Z",
  closingMeetingDateTime: "2026-05-10T16:30:00.000Z",
  activitySection: "General Requirement",
  activityRemarks: "Review documented information",
  activityAuditeeId: member.id,
  activityDateTime: "2026-05-10T09:00:00.000Z",
  auditPlanCirculation: "Audit team",
  scope: "Document control and site processes",
  criteria: ["ISO 9001:2015"],
  auditDate: "2026-05-10",
  location: "",
  objectives: "Verify clause 8.5 controls",
  status: "Draft",
  ...overrides,
});

const findingBody = (overrides: Record<string, unknown> = {}) => ({
  id: crypto.randomUUID(),
  auditId,
  title: "Finding from audit",
  description: "Finding description",
  classification: "Observation",
  priority: "P6",
  riskLevel: "Low",
  responsibleDepartments: ["QA Department"],
  status: "Open",
  ...overrides,
});

beforeAll(async () => {
  app = express();
  app.use(express.json());
  app.use("/api/files", filesRouter);
  app.use("/api/lessons", lessonsRouter);
  app.use("/api/audit", auditRouter);
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", () => resolve()); });
  const address = server.address();
  if (typeof address === "string" || !address) throw new Error("Failed to bind test server");
  baseUrl = `http://127.0.0.1:${address.port}/api`;

  const [org] = await db.insert(organizations).values({ name: `Field Controls Forms Org ${suffix}`, code: `FF${suffix}` }).returning();
  orgId = org!.id;
  const [role] = await db.insert(platformRoles).values({ organizationId: orgId, name: "Org Admin", isSystem: true }).returning();

  const insertUser = (name: string, platformRoleId?: string) => db.insert(users).values({
    organizationId: orgId,
    email: `${name.toLowerCase().replace(/\s+/g, ".")}.${suffix}@example.test`,
    username: `${name.toLowerCase().replace(/\s+/g, ".")}.${suffix}`,
    fullName: name,
    platformRoleId: platformRoleId ?? null,
  }).returning();
  const [adminRow] = await insertUser("Admin One", role!.id);
  const [memberRow] = await insertUser("Member One");
  admin = { id: adminRow!.id, token: issueToken(adminRow!) };
  member = { id: memberRow!.id, token: issueToken(memberRow!) };

  await db.insert(applicationAccess).values({
    organizationId: orgId, username: memberRow!.username, canOpenLessons: true, canOpenAudit: true,
  });

  // Lessons grants: the forms module accepts the "own" grant for writes.
  const [lessonRole] = await db.insert(lessonsWorkspaceRoles).values({ organizationId: orgId, name: `Lesson Contributor ${suffix}` }).returning();
  const [lessonPerm] = await db.insert(lessonsPermissions).values({ organizationId: orgId, key: "lessons", label: "Lessons", category: "lessons" }).returning();
  await db.insert(lessonsWorkspaceRolePermissions).values({ organizationId: orgId, workspaceRoleId: lessonRole!.id, permissionId: lessonPerm!.id, grant: "own" });
  await db.insert(lessonsUserWorkspaceRoles).values({ organizationId: orgId, userId: member.id, workspaceRoleId: lessonRole!.id });

  // Audit grants: schedule/plan/finding/CAR writes require the "full" grant.
  const [auditRole] = await db.insert(auditWorkspaceRoles).values({ organizationId: orgId, name: `Audit Contributor ${suffix}` }).returning();
  for (const key of ["schedules", "plans", "findings", "cars"]) {
    const [perm] = await db.insert(auditPermissions).values({ organizationId: orgId, key, label: key, category: "audit" }).returning();
    await db.insert(auditWorkspaceRolePermissions).values({ organizationId: orgId, workspaceRoleId: auditRole!.id, permissionId: perm!.id, grant: "full" });
  }
  await db.insert(auditUserWorkspaceRoles).values({ organizationId: orgId, userId: member.id, workspaceRoleId: auditRole!.id });

  const [project] = await db.insert(projects).values({ organizationId: orgId, code: `P-${suffix}`, name: "Field Controls Forms Project" }).returning();
  projectId = project!.id;

  // LOV master-data values the lessons and audit handlers validate against.
  for (const [code, values] of [
    ["disciplines", ["Civil"]],
    ["lesson_categorisations", ["Process"]],
    ["lesson_issue_categories", ["Minor"]],
    ["lesson_impacts", ["Positive"]],
    ["audit_categories", ["Internal"]],
    ["nc_classifications", ["Observation"]],
    ["finding_priorities", ["P6"]],
    ["risk_levels", ["Low"]],
    ["Audit Area", ["Construction", "QMS"]],
  ] as Array<[string, string[]]>) {
    const [group] = await db.insert(masterDataGroups).values({ organizationId: orgId, code, name: code }).returning();
    for (const value of values) {
      await db.insert(masterDataValues).values({ organizationId: orgId, groupId: group!.id, value, label: value });
    }
  }

  // An audit record to hang findings on (the findings route requires it).
  const [auditRow] = await db.insert(audits).values({
    organizationId: orgId, projectId, referenceNumber: `AUD-${suffix}`, workflowState: "planned",
  }).returning();
  auditId = auditRow!.id;

  await writeFieldControls(orgId, "lessons", {
    "lesson-form": {
      reference: { access: "read_only", requirement: "optional" },
      rootCause: { access: "editable", requirement: "mandatory" },
    },
  });
  await writeFieldControls(orgId, "audit", {
    schedule: {
      remarks: { access: "read_only", requirement: "optional" },
      departmentProject: { access: "editable", requirement: "mandatory" },
      activityRoleAssignments: { access: "editable", requirement: "mandatory" },
    },
    plan: {
      location: { access: "read_only", requirement: "optional" },
      objectives: { access: "editable", requirement: "mandatory" },
    },
    finding: {
      clause: { access: "read_only", requirement: "optional" },
      description: { access: "editable", requirement: "mandatory" },
    },
    car: {
      rootCause: { access: "read_only", requirement: "optional" },
      correctiveAction: { access: "editable", requirement: "mandatory" },
    },
  });
});

afterAll(async () => {
  await new Promise((resolve) => setTimeout(resolve, 300));
  await new Promise((resolve) => server.close(resolve));
  await db.delete(lessonsAuditLogEntries).where(eq(lessonsAuditLogEntries.organizationId, orgId));
  await db.delete(auditAuditLogEntries).where(eq(auditAuditLogEntries.organizationId, orgId));
  await db.delete(lessonLearnedForms).where(eq(lessonLearnedForms.organizationId, orgId));
  await db.delete(lessonsDisciplines).where(eq(lessonsDisciplines.organizationId, orgId));
  await db.delete(correctiveActionReports).where(eq(correctiveActionReports.organizationId, orgId));
  await db.delete(auditEvidenceFiles).where(eq(auditEvidenceFiles.organizationId, orgId));
  await db.delete(auditFindings).where(eq(auditFindings.organizationId, orgId));
  await db.delete(audits).where(eq(audits.organizationId, orgId));
  await db.delete(auditPlans).where(eq(auditPlans.organizationId, orgId));
  await db.delete(auditSchedules).where(eq(auditSchedules.organizationId, orgId));
  await db.delete(masterDataValues).where(eq(masterDataValues.organizationId, orgId));
  await db.delete(masterDataGroups).where(eq(masterDataGroups.organizationId, orgId));
  await db.delete(applicationAccess).where(eq(applicationAccess.organizationId, orgId));
  await db.delete(lessonsUserWorkspaceRoles).where(eq(lessonsUserWorkspaceRoles.organizationId, orgId));
  await db.delete(lessonsWorkspaceRolePermissions).where(eq(lessonsWorkspaceRolePermissions.organizationId, orgId));
  await db.delete(lessonsPermissions).where(eq(lessonsPermissions.organizationId, orgId));
  await db.delete(lessonsWorkspaceRoles).where(eq(lessonsWorkspaceRoles.organizationId, orgId));
  await db.delete(auditUserWorkspaceRoles).where(eq(auditUserWorkspaceRoles.organizationId, orgId));
  await db.delete(auditWorkspaceRolePermissions).where(eq(auditWorkspaceRolePermissions.organizationId, orgId));
  await db.delete(auditPermissions).where(eq(auditPermissions.organizationId, orgId));
  await db.delete(auditWorkspaceRoles).where(eq(auditWorkspaceRoles.organizationId, orgId));
  await db.delete(projects).where(eq(projects.organizationId, orgId));
  await db.delete(users).where(eq(users.organizationId, orgId));
  await db.delete(platformRoles).where(eq(platformRoles.organizationId, orgId));
  await db.delete(organizationSettings).where(eq(organizationSettings.organizationId, orgId));
  await db.delete(organizations).where(eq(organizations.id, orgId));
});

describe("Audit Plan dedicated selections", () => {
  let scheduleId: string;
  let roleId: string;
  const methods = ["Interviews", "Supplier or third-party verification"];
  const criteria = ["ISO 45001:2018", "Company procedures: [list]", "Approved drawings and specifications"];
  const payload = (extra: Record<string, unknown> = {}) => planBody(scheduleId, {
    auditeeRoleIds: [roleId], circulationRoleIds: [roleId],
    activities: [{ id: "selection-activity", section: "General Requirement", remarks: "Review",
      auditeeId: member.id, plannedStartDateTime: "2026-05-10T09:00", plannedEndDateTime: "2026-05-10T10:00" }],
    ...extra,
  });
  beforeAll(async () => {
    const [role] = await db.select().from(auditWorkspaceRoles).where(eq(auditWorkspaceRoles.organizationId, orgId));
    roleId = role!.id;
    await db.update(projects).set({ customFields: { qmsAdditionalData: { contractProjectNumber: "SELECTION" } } }).where(eq(projects.id, projectId));
    const [group] = await db.insert(masterDataGroups).values({ organizationId: orgId, code: "activities", name: "Activities" }).returning();
    await db.insert(masterDataValues).values({ organizationId: orgId, groupId: group!.id, value: "General Requirement", label: "General Requirement" });
    const [parent] = await db.insert(auditSchedules).values({
      organizationId: orgId, projectId, title: "Selection programme", year: 2026, workflowState: "approved",
      status: JSON.stringify({ programme: true, projectIds: [projectId], teamLeadIds: [member.id] }),
    }).returning();
    const [schedule] = await db.insert(auditSchedules).values({
      organizationId: orgId, projectId, title: "Selection audit", year: 2026, workflowState: "approved",
      status: JSON.stringify({ parentId: parent!.id, auditTypes: ["Internal"], plannedStartDate: "2026-05-10",
        plannedEndDate: "2026-05-10", qaqcReference: "QA-SELECT", qaqcScope: "Selection scope", location: "" }),
    }).returning();
    scheduleId = schedule!.id;
  });
  it("saves multiple selections, replays safely, preserves omitted fields, clears and protects Audit Type", async () => {
    const input = payload({ auditMethods: methods, auditCriteria: criteria });
    const created = await api("POST", "/audit/plans", { token: member.token, body: input });
    expect(created.status, JSON.stringify(created.json)).toBe(201);
    const path = `/audit/plans/${input.id}`;
    const replay = await api("POST", "/audit/plans", { token: member.token, body: input });
    expect(replay.status).toBe(200);
    expect((await api("POST", "/audit/plans", { token: member.token, body: { ...input, auditMethods: [] } })).status).toBe(409);
    for (const response of [created, await api("GET", path, { token: member.token })]) {
      expect(response.json).toMatchObject({ auditMethods: methods, auditCriteria: criteria, auditTypes: ["Internal"], criteria: ["Internal"] });
    }
    const legacyUpdate = payload({ id: input.id });
    const preserved = await api("PUT", path, { token: member.token, body: legacyUpdate });
    expect(preserved.status, JSON.stringify(preserved.json)).toBe(200);
    expect(preserved.json).toMatchObject({ auditMethods: methods, auditCriteria: criteria });
    for (const field of ["auditMethods", "auditCriteria"]) {
      const invalid = await api("PUT", path, { token: member.token, body: { ...legacyUpdate, [field]: ["Unsupported option"] } });
      expect(invalid.status).toBe(422);
      expect((await api("POST", "/audit/plans", { token: member.token, body: { ...input, [field]: ["Unsupported option"] } })).status).toBe(422);
    }
    const cleared = await api("PUT", path, { token: member.token, body: { ...legacyUpdate, auditMethods: [], auditCriteria: [] } });
    expect(cleared.status).toBe(200);
    expect(cleared.json).toMatchObject({ auditMethods: [], auditCriteria: [], auditTypes: ["Internal"], criteria: ["Internal"] });
    const [stored] = await db.select().from(auditPlans).where(eq(auditPlans.id, input.id));
    expect(JSON.parse(stored!.criteria!)).toEqual(["Internal"]);
    // Simulate a real pre-feature record, without any selection metadata.
    const meta = JSON.parse(stored!.status!); delete meta.auditMethods; delete meta.auditCriteria;
    await db.update(auditPlans).set({ status: JSON.stringify(meta) }).where(eq(auditPlans.id, input.id));
    expect((await api("GET", path, { token: member.token })).json).toMatchObject({ auditMethods: [], auditCriteria: [] });
  });
  it("enforces configured locks and requirements on create and update, without default requirements", async () => {
    const [plan] = await db.select().from(auditPlans).where(eq(auditPlans.auditScheduleId, scheduleId));
    const path = `/audit/plans/${plan!.id}`;
    const originalControls = await readFieldControls(orgId, "audit");
    try {
      for (const field of ["auditMethods", "auditCriteria"]) {
        const values = field === "auditMethods" ? methods : criteria;
        await writeFieldControls(orgId, "audit", { plan: { [field]: { access: "read_only", requirement: "optional" } } });
        for (const [method, url] of [["POST", "/audit/plans"], ["PUT", path]]) {
          await expectUnprocessable(await api(method, url, { token: member.token, body: payload({ id: plan!.id, [field]: values }) }), field);
        }
        await writeFieldControls(orgId, "audit", { plan: { [field]: { access: "editable", requirement: "mandatory" } } });
        for (const [method, url] of [["POST", "/audit/plans"], ["PUT", path]]) {
          await expectUnprocessable(await api(method, url, { token: member.token, body: payload({ id: plan!.id }) }), field);
        }
        const saved = await api("PUT", path, { token: member.token, body: payload({ id: plan!.id, [field]: values }) });
        expect(saved.status, JSON.stringify(saved.json)).toBe(200);
        expect((await api("PUT", path, { token: member.token, body: payload({ id: plan!.id }) })).status).toBe(200);
      }
    } finally {
      await writeFieldControls(orgId, "audit", originalControls);
    }
  });
  it("enforces module field locks separately and permits unchanged or omitted selections", async () => {
    const [plan] = await db.select().from(auditPlans).where(eq(auditPlans.auditScheduleId, scheduleId));
    const path = `/audit/plans/${plan!.id}`;
    try {
      for (const field of ["auditMethods", "auditCriteria"]) {
        await db.insert(moduleFieldSettings).values({
          organizationId: orgId, module: "audit", formKey: "plan", fieldKey: field, access: "read_only",
        });
        const values = field === "auditMethods" ? methods : criteria;
        await expectUnprocessable(await api("PUT", path, { token: member.token,
          body: payload({ id: plan!.id, [field]: [] }) }), field);
        expect((await api("PUT", path, { token: member.token,
          body: payload({ id: plan!.id, [field]: values }) })).status).toBe(200);
        expect((await api("PUT", path, { token: member.token, body: payload({ id: plan!.id }) })).status).toBe(200);
        await expectUnprocessable(await api("POST", "/audit/plans", { token: member.token,
          body: payload({ [field]: values }) }), field);
      }
    } finally {
      await db.delete(moduleFieldSettings).where(eq(moduleFieldSettings.organizationId, orgId));
    }
  });
});

describe("Audit checklist items", () => {
  it("appends valid rows, preserves legacy rows and rejects missing or non-master Audit Areas", async () => {
    const historical = { id: crypto.randomUUID(), clause: "Old", question: "Previous question", result: "Observation", notes: "Earlier notes", evidenceIds: ["legacy-proof"] };
    await db.update(audits).set({ checklistState: [historical] as any }).where(eq(audits.id, auditId));
    const path = `/audit/audits/${auditId}/checklist/items`;
    const input = { clause: "9.2", auditArea: "Construction", question: "Are records complete?", description: "Evidence checked", auditFinding: "Moderate NC", riskLevel: null };
    const invalid = await api("POST", path, { token: admin.token, body: { ...input, auditArea: "Not in master data" } });
    expect(invalid.status).toBe(422);
    const blank = await api("POST", path, { token: admin.token, body: { ...input, clause: " " } });
    expect(blank.status).toBe(422);
    const badEvidence = await api("POST", path, { token: admin.token, body: { ...input, evidenceIds: [crypto.randomUUID()] } });
    expect(badEvidence.status).toBe(422);
    const oldEndpoint = await api("PUT", `/audit/audits/${auditId}/checklist`, { token: admin.token, body: [
      historical, { id: crypto.randomUUID(), clause: "9.2", question: "Unapproved area", auditArea: "Invalid" },
    ] });
    expect(oldEndpoint.status).toBe(422);

    const added = await api("POST", path, { token: admin.token, body: input });
    expect(added.status).toBe(201);
    expect(added.json.checklist).toEqual([
      historical,
      expect.objectContaining({ clause: "9.2", auditArea: "Construction", question: input.question, description: input.description, auditFinding: "Moderate NC", riskLevel: null, evidenceIds: [] }),
    ]);
    const another = await api("POST", path, { token: admin.token, body: { ...input, question: "Second question?", auditFinding: undefined } });
    expect(another.status).toBe(201);
    expect(another.json.checklist).toHaveLength(3);
    expect(another.json.checklist[2].auditFinding).toBeNull();
    const detail = await api("GET", `/audit/audits/${auditId}`, { token: admin.token });
    expect(detail.json.checklist).toHaveLength(3);
  });

  it("edits only the selected item and imports a valid workbook batch without partial rows", async () => {
    const path = `/audit/audits/${auditId}/checklist`;
    const before = await api("GET", `/audit/audits/${auditId}`, { token: admin.token });
    const original = before.json.checklist;
    const selected = original[1];
    const invalidEdit = await api("PUT", `${path}/items/${selected.id}`, { token: admin.token, body: {
      clause: "10", auditArea: "Not configured", question: "Updated?", riskLevel: "Low",
    } });
    expect(invalidEdit.status).toBe(422);
    const missing = await api("PUT", `${path}/items/${crypto.randomUUID()}`, { token: admin.token, body: {
      clause: "10", auditArea: "QMS", question: "Updated?", riskLevel: "Low",
    } });
    expect(missing.status).toBe(404);
    const changed = await api("PUT", `${path}/items/${selected.id}`, { token: admin.token, body: {
      clause: "10", auditArea: "QMS", question: "Updated?", description: "", auditFinding: "OFI", riskLevel: "Low",
    } });
    expect(changed.status).toBe(200);
    expect(changed.json.checklist).toHaveLength(original.length);
    expect(changed.json.checklist[0]).toEqual(original[0]);
    expect(changed.json.checklist[2]).toEqual(original[2]);
    expect(changed.json.checklist[1]).toEqual(expect.objectContaining({ id: selected.id, clause: "10", auditArea: "QMS", question: "Updated?", auditFinding: "OFI" }));

    const first = { clause: "1.1", auditArea: "Construction", question: "First imported question" };
    const rejected = await api("POST", `${path}/import`, { token: admin.token, body: [
      first, { clause: "1.2", auditArea: "Invalid", question: "Bad import row" },
    ] });
    expect(rejected.status).toBe(422);
    const still = await api("GET", `/audit/audits/${auditId}`, { token: admin.token });
    expect(still.json.checklist).toHaveLength(original.length);
    const imported = await api("POST", `${path}/import`, { token: admin.token, body: [
      first, { clause: "1.2", auditArea: "QMS", question: "Second imported question", auditFinding: "Not applicable" },
    ] });
    expect(imported.status).toBe(201);
    expect(imported.json.checklist).toHaveLength(original.length + 2);
    expect(imported.json.checklist.slice(-2)).toEqual([
      expect.objectContaining({ question: first.question, evidenceIds: [] }),
      expect.objectContaining({ question: "Second imported question", auditFinding: "Not applicable" }),
    ]);
    const newId = imported.json.checklist.at(-2).id;
    const reloaded = await api("POST", `${path}/import`, { token: admin.token, body: [
      { id: newId, clause: "1.1", auditArea: "Construction", question: "Edited from Excel", description: "" },
      { id: original[0].id, clause: "Old", auditArea: "QMS", question: "Previous question", description: "Earlier notes" },
    ] });
    expect(reloaded.status).toBe(201);
    expect(reloaded.json.checklist).toHaveLength(original.length + 2);
    expect(reloaded.json.checklist.at(-2)).toEqual(expect.objectContaining({ id: newId, question: "Edited from Excel" }));
    expect(reloaded.json.checklist[0]).toEqual(expect.objectContaining({
      id: original[0].id, auditArea: "QMS", result: "Observation", notes: "Earlier notes", evidenceIds: ["legacy-proof"],
    }));
    const duplicateIds = await api("POST", `${path}/import`, { token: admin.token, body: [
      { id: newId, ...first }, { id: newId, ...first },
    ] });
    expect(duplicateIds.status).toBe(422);
    const foreignId = await api("POST", `${path}/import`, { token: admin.token, body: [
      first, { id: crypto.randomUUID(), ...first },
    ] });
    expect(foreignId.status).toBe(422);
    const final = await api("GET", `/audit/audits/${auditId}`, { token: admin.token });
    expect(final.json.checklist).toHaveLength(original.length + 2);
  });
});

describe("Opening meeting authoritative schedule bounds", () => {
  it("resolves retained former users for display without making them selectable or exposing UUIDs", async () => {
    const [former] = await db.insert(users).values({
      organizationId: orgId, username: `former.meeting.${suffix}`, email: `former.meeting.${suffix}@example.test`,
      fullName: "Retained former attendee", deletedAt: new Date(),
    }).returning();
    const [audit] = await db.insert(audits).values({
      organizationId: orgId, projectId, referenceNumber: `FORMER-${suffix}`, workflowState: "complete",
      status: JSON.stringify({
        openingMeeting: { heldAt: "2026-10-04T10:00Z", attendees: [former!.id], minutes: "Opening" },
        closingMeeting: { heldAt: "2026-10-04T15:00Z", attendees: [], minutes: "Closing" },
        reportDetails: { values: { notRepresented: "Old manual roles" }, rows: {} },
      }),
    }).returning();
    const options = await api("GET", `/audit/audits/${audit!.id}/attendee-options`, { token: admin.token });
    expect(options.json.find((u: any) => u.id === former!.id)).toMatchObject({ fullName: "Retained former attendee", canSelect: false });
    const report = await api("GET", `/audit/audits/${audit!.id}/report`, { token: admin.token });
    expect(report.status).toBe(200);
    const programme = report.json.sections.find((s: any) => s.key === "programme");
    expect(programme.fields.find((f: any) => f.label === "Not represented in Closing meeting")?.value).toBe("Retained former attendee");
    expect(programme.fields.some((f: any) => String(f.value).includes(former!.id))).toBe(false);
  });
  it("rejects direct API bypasses, includes both boundary days, and preserves invalid history until corrected", async () => {
    const [schedule] = await db.insert(auditSchedules).values({
      organizationId: orgId, projectId, title: "Authoritative date source", year: 2026,
      status: JSON.stringify({ plannedStartDate: "2026-10-04", plannedEndDate: "2026-10-06" }),
    }).returning();
    const [plan] = await db.insert(auditPlans).values({ organizationId: orgId, projectId, auditScheduleId: schedule!.id }).returning();
    const [audit] = await db.insert(audits).values({
      organizationId: orgId, projectId, auditPlanId: plan!.id, referenceNumber: `BOUNDS-${suffix}`,
      status: JSON.stringify({ openingMeeting: { heldAt: "2026-10-01T10:00:00.000Z", attendees: [], minutes: "Historical" } }),
    }).returning();
    const path = `/audit/audits/${audit!.id}`;
    const save = (heldAt: string) => api("PUT", `${path}/opening-meeting`, {
      token: admin.token, body: { heldAt, attendees: [], minutes: "Recorded minutes" },
    });
    const old = await api("GET", path, { token: admin.token });
    expect(old.json.openingMeeting.heldAt).toBe("2026-10-01T10:00:00.000Z");
    expect(old.json.openingMeetingBounds).toEqual({ fromDate: "2026-10-04", toDate: "2026-10-06" });
    for (const value of ["2026-10-01T10:00", "2026-10-03T23:59-12:00", "2026-10-07T00:00+14:00"]) {
      await expectUnprocessable(await save(value), "04/10/2026 to 06/10/2026 (inclusive)");
    }
    const legacyPayload = {
      id: audit!.id, planId: plan!.id, projectId, title: "Boundary audit", status: "Planned",
      openingMeeting: { heldAt: "2026-10-03T23:59", heldAtLocal: "2026-10-04T00:00", attendees: [], minutes: "Bypass attempt" },
    };
    await expectUnprocessable(await api("PUT", path, { token: admin.token, body: legacyPayload }), "04/10/2026 to 06/10/2026");
    await expectUnprocessable(await api("POST", "/audit/audits", { token: admin.token,
      body: { ...legacyPayload, id: crypto.randomUUID() } }), "04/10/2026 to 06/10/2026");
    const unchanged = await api("GET", path, { token: admin.token });
    expect(unchanged.json.openingMeeting).toEqual(old.json.openingMeeting);
    for (const value of ["2026-10-04T00:00", "2026-10-06T23:59:59.999", "2026-10-04T00:01+14:00", "2026-10-06T23:59-12:00"]) {
      const result = await save(value);
      expect(result.status, JSON.stringify(result.json)).toBe(200);
      expect(result.json.openingMeeting.heldAtLocal).toBe(value);
      expect(result.json.openingMeeting.heldAt).toBe(new Date(value).toISOString());
    }
    for (const meta of [
      { plannedStartDate: "2026-10-04" },
      { plannedStartDate: "2026-02-30", plannedEndDate: "2026-10-06" },
      { programme: true, plannedStartDate: "2026-01-01", plannedEndDate: "2026-12-31" },
      {},
    ]) {
      await db.update(auditSchedules).set({ status: JSON.stringify(meta) }).where(eq(auditSchedules.id, schedule!.id));
      await expectUnprocessable(await save("2026-10-04T10:00"), "Correct the Audit schedule dates");
    }
    await db.update(auditSchedules).set({ status: JSON.stringify({ plannedStartDate: "2026-10-04", plannedEndDate: "2026-10-04" }) }).where(eq(auditSchedules.id, schedule!.id));
    for (const value of ["2026-10-04T00:00", "2026-10-04T23:59:59.999"]) expect((await save(value)).status).toBe(200);
    await expectUnprocessable(await save("2026-10-05T00:00"), "04/10/2026 to 04/10/2026");
    // Closing meeting rules are deliberately unchanged.
    expect((await api("PUT", `${path}/closing-meeting`, { token: admin.token,
      body: { heldAt: "2026-12-31T12:00", attendees: [], minutes: "Closing" } })).status).toBe(200);
  });
});

describe("Audit meeting attendee selection", () => {
  it("offers active Audit users and preserves selected IDs and legacy names in both meetings", async () => {
    const [schedule] = await db.insert(auditSchedules).values({
      organizationId: orgId, projectId, title: "Meeting audit", year: 2026,
      status: JSON.stringify({ plannedStartDate: "2026-10-10", plannedEndDate: "2026-10-10" }),
    }).returning();
    const [plan] = await db.insert(auditPlans).values({ organizationId: orgId, projectId, auditScheduleId: schedule!.id }).returning();
    await db.update(audits).set({ auditPlanId: plan!.id }).where(eq(audits.id, auditId));
    const [role] = await db.select().from(auditWorkspaceRoles).where(eq(auditWorkspaceRoles.organizationId, orgId)).limit(1);
    const [attendee] = await db.insert(users).values({
      organizationId: orgId, username: `meeting.attendee.${suffix}`,
      email: `meeting.attendee.${suffix}@example.test`, fullName: "Meeting Attendee",
    }).returning();
    await db.insert(applicationAccess).values({ organizationId: orgId, username: attendee!.username, canOpenAudit: true });
    await db.insert(auditUserWorkspaceRoles).values({ organizationId: orgId, userId: attendee!.id, workspaceRoleId: role!.id });
    const [unapproved] = await db.insert(users).values({
      organizationId: orgId, username: `meeting.unapproved.${suffix}`,
      email: `meeting.unapproved.${suffix}@example.test`, fullName: "Unapproved Audit User",
    }).returning();
    await db.insert(auditUserWorkspaceRoles).values({ organizationId: orgId, userId: unapproved!.id, workspaceRoleId: role!.id });

    const options = await api("GET", `/audit/audits/${auditId}/attendee-options`, { token: admin.token });
    expect(options.status).toBe(200);
    expect(options.json.map((user: { id: string }) => user.id)).toEqual(expect.arrayContaining([member.id, attendee!.id]));
    expect(options.json.map((user: { id: string }) => user.id)).not.toContain(unapproved!.id);
    const invalid = await api("PUT", `/audit/audits/${auditId}/opening-meeting`, { token: admin.token, body: {
      heldAt: "2026-10-10T10:10:00.000Z", attendees: [unapproved!.id], minutes: "Opening remarks",
    } });
    expect(invalid.status).toBe(422);
    const saved = await api("PUT", `/audit/audits/${auditId}/opening-meeting`, { token: admin.token, body: {
      heldAt: "2026-10-10T10:10:00.000Z", attendees: [member.id, attendee!.id], minutes: "Opening remarks",
    } });
    expect(saved.status).toBe(200);
    const reloaded = await api("GET", `/audit/audits/${auditId}`, { token: admin.token });
    expect(reloaded.json.openingMeeting.attendees).toEqual([member.id, attendee!.id]);
    const [current] = await db.select({ status: audits.status }).from(audits).where(eq(audits.id, auditId));
    await db.update(audits).set({ status: JSON.stringify({
      ...JSON.parse(current!.status), openingMeeting: {
        heldAt: "2026-10-10T10:10:00.000Z", attendees: ["Original typed attendee"], minutes: "Legacy minutes",
      },
    }) }).where(eq(audits.id, auditId));
    const legacy = await api("PUT", `/audit/audits/${auditId}/opening-meeting`, { token: admin.token, body: {
      heldAt: "2026-10-10T10:10:00.000Z", attendees: [member.id, "Original typed attendee"], minutes: "Legacy minutes",
    } });
    expect(legacy.status).toBe(200);
    expect(legacy.json.openingMeeting.attendees).toEqual([member.id, "Original typed attendee"]);

    const invalidClosing = await api("PUT", `/audit/audits/${auditId}/closing-meeting`, { token: admin.token, body: {
      heldAt: "2026-10-10T16:00:00.000Z", attendees: [unapproved!.id], minutes: "Closing remarks",
    } });
    expect(invalidClosing.status).toBe(422);
    const savedClosing = await api("PUT", `/audit/audits/${auditId}/closing-meeting`, { token: admin.token, body: {
      heldAt: "2026-10-10T16:00:00.000Z", attendees: [member.id, attendee!.id], minutes: "Closing remarks",
    } });
    expect(savedClosing.status).toBe(200);
    const closingReloaded = await api("GET", `/audit/audits/${auditId}`, { token: admin.token });
    expect(closingReloaded.json.closingMeeting.attendees).toEqual([member.id, attendee!.id]);
    const [withClosing] = await db.select({ status: audits.status }).from(audits).where(eq(audits.id, auditId));
    await db.update(audits).set({ status: JSON.stringify({
      ...JSON.parse(withClosing!.status), closingMeeting: {
        heldAt: "2026-10-10T16:00:00.000Z", attendees: ["Original closing attendee"], minutes: "Legacy closing minutes",
      },
    }) }).where(eq(audits.id, auditId));
    const legacyClosing = await api("PUT", `/audit/audits/${auditId}/closing-meeting`, { token: admin.token, body: {
      heldAt: "2026-10-10T16:00:00.000Z", attendees: [attendee!.id, "Original closing attendee"], minutes: "Legacy closing minutes",
    } });
    expect(legacyClosing.status).toBe(200);
    expect(legacyClosing.json.closingMeeting.attendees).toEqual([attendee!.id, "Original closing attendee"]);

    const findingPath = `/audit/audits/${auditId}/finding-items`;
    const finding = { clause: "9.2", auditArea: "Construction", description: "Missing records", auditFinding: "Moderate NC", actionTakerId: attendee!.id, clientReference: crypto.randomUUID() };
    const invalidTaker = await api("POST", findingPath, { token: admin.token, body: { ...finding, actionTakerId: unapproved!.id } });
    expect(invalidTaker.status).toBe(422);
    const notApplicable = await api("POST", findingPath, { token: admin.token, body: { ...finding, auditFinding: "Not applicable" } });
    expect(notApplicable.status).toBe(422);
    const foreignEvidence = await api("POST", findingPath, { token: admin.token, body: { ...finding, evidenceIds: [crypto.randomUUID()] } });
    expect(foreignEvidence.status).toBe(422);
    const created = await api("POST", findingPath, { token: admin.token, body: finding });
    expect(created.status).toBe(201);
    const addedItem = created.json.checklist.at(-1);
    expect(addedItem).toEqual(expect.objectContaining({ source: "finding", question: "", ...finding, evidenceIds: [] }));
    const repeated = await api("POST", findingPath, { token: admin.token, body: finding });
    expect(repeated.status).toBe(201);
    expect(repeated.json.checklist).toHaveLength(created.json.checklist.length);
    expect(repeated.json.checklist.at(-1).id).toBe(addedItem.id);
    const invalidAssignment = await api("PATCH", `${findingPath}/${addedItem.id}/action-taker`, { token: admin.token, body: { actionTakerId: unapproved!.id } });
    expect(invalidAssignment.status).toBe(422);
    const assigned = await api("PATCH", `${findingPath}/${addedItem.id}/action-taker`, { token: admin.token, body: { actionTakerId: member.id } });
    expect(assigned.status).toBe(200);
    expect(assigned.json.checklist.at(-1)).toEqual(expect.objectContaining({ id: addedItem.id, actionTakerId: member.id }));
    const auditReloaded = await api("GET", `/audit/audits/${auditId}`, { token: admin.token });
    expect(auditReloaded.json.checklist.at(-1)).toEqual(expect.objectContaining({ id: addedItem.id, actionTakerId: member.id }));
    const checklistFinding = await api("POST", `/audit/audits/${auditId}/checklist/items`, { token: admin.token, body: {
      clause: "8.1", auditArea: "QMS", question: "Are controls current?", auditFinding: "OFI", riskLevel: null,
    } });
    expect(checklistFinding.status).toBe(201);
    const checklistId = checklistFinding.json.checklist.at(-1).id;
    expect(checklistFinding.json.checklist.at(-1).riskLevel).toBeNull();
    const checklistAssigned = await api("PATCH", `${findingPath}/${checklistId}/action-taker`, { token: admin.token, body: { actionTakerId: attendee!.id } });
    expect(checklistAssigned.status).toBe(200);
    const editedChecklist = await api("PUT", `/audit/audits/${auditId}/checklist/items/${checklistId}`, { token: admin.token, body: {
      clause: "8.1", auditArea: "QMS", question: "Are controls current?", description: "Updated on checklist", auditFinding: "OFI", riskLevel: "Low",
    } });
    expect(editedChecklist.status).toBe(200);
    expect(editedChecklist.json.checklist.at(-1)).toEqual(expect.objectContaining({ id: checklistId, description: "Updated on checklist", riskLevel: "Low", actionTakerId: attendee!.id }));
    const [stored] = await db.select({ checklistState: audits.checklistState }).from(audits).where(eq(audits.id, auditId));
    const legacyId = crypto.randomUUID();
    await db.update(audits).set({ checklistState: [...stored!.checklistState as any[], {
      id: legacyId, clause: "Old", question: "Historical check", result: "Observation",
    }] as any }).where(eq(audits.id, auditId));
    const legacyAssigned = await api("PATCH", `${findingPath}/${legacyId}/action-taker`, { token: admin.token, body: { actionTakerId: member.id } });
    expect(legacyAssigned.status).toBe(200);
    expect(legacyAssigned.json.checklist.at(-1)).toEqual(expect.objectContaining({ id: legacyId, result: "Observation", actionTakerId: member.id }));
  });
});

describe("Audit additional documents", () => {
  const design = [
    ["status-a", "Status A"], ["status-b", "Status B"], ["status-c", "Status C"],
    ["status-d", "Status D"], ["under-review", "Under Review(U/R)"], ["cancelled", "Cancelled"],
  ];
  const procurement = [
    ["total-items-tracked", "Total items tracked"], ["purchase-order-issued", "Purchase order issued"],
    ["in-manufacturing", "In manufacturing"], ["fat-completed", "FAT completed"],
    ["fat-pending", "FAT pending / report under approval"], ["shipped", "Shipped / in transit"],
    ["received-at-site", "Received at site"], ["past-planned-receipt-date", "Past planned receipt date"],
  ];
  const rows = (labels: string[][]): Array<{ id: string; label: string; value: number | null; remarks: string }> =>
    labels.map(([id, label]) => ({ id, label, value: null, remarks: "" }));

  it("persists numeric rows, custom lines and remarks without changing other sections", async () => {
    const path = `/audit/audits/${auditId}/additional-documents`;
    const designRows = [...rows(design), { id: crypto.randomUUID(), label: "Custom design item", value: 3.5, remarks: "First line\nSecond line" }];
    designRows[0]!.value = 12;
    const savedDesign = await api("PUT", `${path}/design-status`, { token: admin.token, body: { rows: designRows } });
    expect(savedDesign.status).toBe(200);
    const procurementRows = rows(procurement);
    procurementRows[0]!.value = 27;
    const savedProcurement = await api("PUT", `${path}/procurement-status`, { token: admin.token, body: { rows: procurementRows } });
    expect(savedProcurement.status).toBe(200);
    const reloaded = await api("GET", `/audit/audits/${auditId}`, { token: admin.token });
    expect(reloaded.json.additionalDocuments.designStatus).toEqual(designRows);
    expect(reloaded.json.additionalDocuments.procurementStatus).toEqual(procurementRows);
    expect(reloaded.json.additionalDocuments.designRemarks).toBe("Custom design item: First line\nSecond line");
    expect(reloaded.json.additionalDocuments.procurementRemarks).toBe("");
    expect(reloaded.json.checklist).toEqual(savedDesign.json.checklist);
    expect((await api("PUT", `${path}/design-status`, { token: admin.token, body: { rows: [{ ...designRows[0], value: -1 }] } })).status).toBe(422);
    expect((await api("PUT", `${path}/design-status`, { token: admin.token, body: { rows: [...designRows, designRows[0]] } })).status).toBe(422);
  });

  it("saves one independent remark for each status tile without losing row values", async () => {
    const path = `/audit/audits/${auditId}`;
    const before = await api("GET", path, { token: admin.token });
    const documents = before.json.additionalDocuments;
    const designRows = documents.designStatus.map((row: { id: string; label: string; value: number | null }) => ({ ...row, remarks: "" }));
    const procurementRows = documents.procurementStatus.map((row: { id: string; label: string; value: number | null }) => ({ ...row, remarks: "" }));
    const designRemark = "All design documents reviewed.\nPending final approval.";
    const procurementRemark = "Supplier delivery is on schedule.";
    const savedDesign = await api("PUT", `${path}/additional-documents/design-status`, {
      token: admin.token, body: { rows: designRows, remarks: designRemark },
    });
    expect(savedDesign.status).toBe(200);
    const savedProcurement = await api("PUT", `${path}/additional-documents/procurement-status`, {
      token: admin.token, body: { rows: procurementRows, remarks: procurementRemark },
    });
    expect(savedProcurement.status).toBe(200);
    const reloaded = await api("GET", path, { token: admin.token });
    expect(reloaded.json.additionalDocuments).toEqual(expect.objectContaining({
      designStatus: designRows, procurementStatus: procurementRows,
      designRemarks: designRemark, procurementRemarks: procurementRemark,
    }));
    expect(reloaded.json.additionalDocuments.designStatus[0].value).toBe(12);
    expect(reloaded.json.additionalDocuments.procurementStatus[0].value).toBe(27);
  });

  it("replaces one confirmed chart atomically and rejects stale or unrelated files", async () => {
    const path = `/audit/audits/${auditId}/additional-documents/organization-chart`;
    const createFile = async (fileName: string, recordId = auditId) => {
      const [file] = await db.insert(auditEvidenceFiles).values({
        organizationId: orgId, recordType: "audit", recordId, category: "organization_chart",
        fileName, mimeType: "application/pdf", sizeBytes: 12, storageKey: "",
        uploadedById: admin.id, status: "stored",
      }).returning();
      return file!.id;
    };
    const first = await createFile("chart.pdf");
    const second = await createFile("updated.pdf");
    const wrongAudit = await createFile("other.pdf", crypto.randomUUID());
    const invalid = await createFile("chart.png");
    expect((await api("PUT", path, { token: admin.token, body: { evidenceId: wrongAudit, previousId: null } })).status).toBe(422);
    expect((await api("PUT", path, { token: admin.token, body: { evidenceId: invalid, previousId: null } })).status).toBe(422);
    expect((await api("PUT", path, { token: admin.token, body: { evidenceId: first, previousId: null } })).status).toBe(200);
    const stale = await api("PUT", path, { token: admin.token, body: { evidenceId: second, previousId: null } });
    expect(stale.status).toBe(409);
    const [stillThere] = await db.select({ deletedAt: auditEvidenceFiles.deletedAt }).from(auditEvidenceFiles).where(eq(auditEvidenceFiles.id, first));
    expect(stillThere!.deletedAt).toBeNull();
    const replaced = await api("PUT", path, { token: admin.token, body: { evidenceId: second, previousId: first } });
    expect(replaced.status).toBe(200);
    expect(replaced.json.additionalDocuments.organizationChartFileName).toBe("updated.pdf");
    expect((await api("PUT", path, { token: admin.token, body: { evidenceId: second, previousId: first } })).status).toBe(200);
    const [removed] = await db.select({ deletedAt: auditEvidenceFiles.deletedAt }).from(auditEvidenceFiles).where(eq(auditEvidenceFiles.id, first));
    expect(removed!.deletedAt).not.toBeNull();
    const reloaded = await api("GET", `/audit/audits/${auditId}`, { token: admin.token });
    expect(reloaded.json.additionalDocuments.organizationChartId).toBe(second);
    expect(reloaded.json.additionalDocuments.designStatus).toHaveLength(7);
    // The old chart must remain downloadable if a checklist cites the same evidence.
    const [audit] = await db.select({ checklistState: audits.checklistState }).from(audits).where(eq(audits.id, auditId));
    await db.update(audits).set({ checklistState: [
      ...(Array.isArray(audit!.checklistState) ? audit!.checklistState : []),
      { id: crypto.randomUUID(), question: "Document reviewed?", evidenceIds: [second] },
    ] as any }).where(eq(audits.id, auditId));
    const third = await createFile("next.pdf");
    expect((await api("PUT", path, { token: admin.token, body: { evidenceId: third, previousId: second } })).status).toBe(200);
    const [shared] = await db.select({ deletedAt: auditEvidenceFiles.deletedAt }).from(auditEvidenceFiles).where(eq(auditEvidenceFiles.id, second));
    expect(shared!.deletedAt).toBeNull();
  });

  it("accepts PDF, Word, Excel and PowerPoint uploads for an Organization Chart", async () => {
    const types = [
      ["chart.pdf", "application/pdf"], ["chart.doc", "application/msword"],
      ["chart.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
      ["chart.xls", "application/vnd.ms-excel"],
      ["chart.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
      ["chart.ppt", "application/vnd.ms-powerpoint"],
      ["chart.pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"],
    ];
    for (const [fileName, mimeType] of types) {
      const intent = await api("POST", "/audit/evidence", { token: admin.token, body: {
        recordType: "audit", recordId: auditId, category: "organization_chart",
        fileName, mimeType, sizeBytes: 12, clientReference: crypto.randomUUID(),
      } });
      expect(intent.status, fileName).toBe(201);
      expect(intent.json.uploadUrl).toBe(`https://storage.example.invalid/qms360/audit/${intent.json.id}`);
      // Direct browser-to-storage uploads must be verified before confirming.
      expect((await api("PUT", `/audit/evidence/${intent.json.id}/confirm`, { token: admin.token })).status).toBe(422);
      testObjects.set(`qms360/audit/${intent.json.id}`, { bytes: new TextEncoder().encode("file content"), mimeType });
      expect((await api("PUT", `/audit/evidence/${intent.json.id}/confirm`, { token: admin.token })).status).toBe(200);
      const current = await api("GET", `/audit/audits/${auditId}`, { token: admin.token });
      const attached = await api("PUT", `/audit/audits/${auditId}/additional-documents/organization-chart`, {
        token: admin.token, body: { evidenceId: intent.json.id, previousId: current.json.additionalDocuments.organizationChartId },
      });
      expect(attached.status, fileName).toBe(200);
      expect(attached.json.additionalDocuments.organizationChartFileName).toBe(fileName);
    }
  });

  it("keeps additional documents when an audit is edited through the older audit form", async () => {
    const [plan] = await db.insert(auditPlans).values({ organizationId: orgId, projectId }).returning();
    const [audit] = await db.insert(audits).values({
      organizationId: orgId, projectId, auditPlanId: plan!.id, referenceNumber: `META-${suffix}`,
      status: JSON.stringify({ title: "Status audit", additionalDocuments: {
        organizationChartId: null, designStatus: [{ id: "status-a", label: "Status A", value: 7, remarks: "Tracked" }],
      } }),
    }).returning();
    try {
      const path = `/audit/audits/${audit!.id}`;
      const before = await api("GET", path, { token: admin.token });
      const update = await api("PUT", path, { token: admin.token, body: {
        ...before.json, title: "Audit with saved documents",
      } });
      expect(update.status, JSON.stringify(update.json)).toBe(200);
      expect(update.json.additionalDocuments).toEqual(before.json.additionalDocuments);
      const reloaded = await api("GET", path, { token: admin.token });
      expect(reloaded.json.additionalDocuments).toEqual(before.json.additionalDocuments);
    } finally {
      await db.delete(audits).where(eq(audits.id, audit!.id));
      await db.delete(auditPlans).where(eq(auditPlans.id, plan!.id));
    }
  });
});

describe("Conforming and Good Practices", () => {
  it("saves repeatable rows and verified attachments without changing other document sections", async () => {
    const path = `/audit/audits/${auditId}/additional-documents/good-practices`;
    const before = await api("GET", `/audit/audits/${auditId}`, { token: admin.token });
    const first = {
      id: crypto.randomUUID(), areaProcess: "Fabrication",
      verifiedConforming: "Inspection completed and found conforming",
      evidenceReference: "Inspection record", referenceNumber: "IR-001", evidenceId: null,
    };
    const second = {
      id: crypto.randomUUID(), areaProcess: "Installation",
      verifiedConforming: "Installed per approved drawings",
      evidenceReference: "Site record", referenceNumber: "SR-002", evidenceId: null,
    };
    const saved = await api("PUT", path, { token: admin.token, body: { rows: [first, second] } });
    expect(saved.status).toBe(200);
    expect(saved.json.additionalDocuments.goodPractices).toEqual([
      { ...first, evidenceFileName: null }, { ...second, evidenceFileName: null },
    ]);
    expect(saved.json.additionalDocuments.designStatus).toEqual(before.json.additionalDocuments.designStatus);
    expect(saved.json.additionalDocuments.procurementStatus).toEqual(before.json.additionalDocuments.procurementStatus);
    expect((await api("PUT", path, { token: admin.token, body: { rows: [first, first] } })).status).toBe(422);

    const intent = await api("POST", "/audit/evidence", { token: admin.token, body: {
      recordType: "audit", recordId: auditId, category: "good_practices",
      fileName: "inspection.pdf", mimeType: "application/pdf",
      sizeBytes: 12, clientReference: crypto.randomUUID(),
    } });
    expect(intent.status).toBe(201);
    expect(intent.json.uploadUrl).toBe(`https://storage.example.invalid/qms360/audit/${intent.json.id}`);
    const linked = { ...first, evidenceId: intent.json.id };
    expect((await api("PUT", path, { token: admin.token, body: { rows: [linked, second] } })).status).toBe(422);
    expect((await api("PUT", `/audit/evidence/${intent.json.id}/confirm`, { token: admin.token })).status).toBe(422);
    testObjects.set(`qms360/audit/${intent.json.id}`, {
      bytes: new TextEncoder().encode("file content"), mimeType: "application/pdf",
    });
    expect((await api("PUT", `/audit/evidence/${intent.json.id}/confirm`, { token: admin.token })).status).toBe(200);
    const attached = await api("PUT", path, { token: admin.token, body: { rows: [linked, second] } });
    expect(attached.status).toBe(200);
    expect(attached.json.additionalDocuments.goodPractices[0]).toEqual({
      ...linked, evidenceFileName: "inspection.pdf",
    });
    const reloaded = await api("GET", `/audit/audits/${auditId}`, { token: admin.token });
    expect(reloaded.json.additionalDocuments.goodPractices).toEqual(attached.json.additionalDocuments.goodPractices);
    const download = await fetch(`${baseUrl}/files/${intent.json.id}`, {
      headers: { authorization: `Bearer ${admin.token}` },
    });
    expect(download.status).toBe(200);
    expect(await download.text()).toBe("file content");

    const [other] = await db.insert(auditEvidenceFiles).values({
      organizationId: orgId, recordType: "audit", recordId: crypto.randomUUID(),
      category: "good_practices", fileName: "other.pdf", mimeType: "application/pdf",
      sizeBytes: 12, storageKey: "", uploadedById: admin.id, status: "stored",
    }).returning();
    expect((await api("PUT", path, { token: admin.token, body: {
      rows: [{ ...first, evidenceId: other!.id }],
    } })).status).toBe(422);
    const removed = await api("PUT", path, { token: admin.token, body: { rows: [second] } });
    expect(removed.status).toBe(200);
    expect(removed.json.additionalDocuments.goodPractices).toEqual([{ ...second, evidenceFileName: null }]);
    expect((await fetch(`${baseUrl}/files/${intent.json.id}`, {
      headers: { authorization: `Bearer ${admin.token}` },
    })).status).toBe(200);
  });
});

describe("Audit Attachment tile", () => {
  it("hides Checklist files, keeps older standalone uploads, and confirms multiple independent attachments", async () => {
    const legacyChecklistId = crypto.randomUUID();
    const legacyStandaloneId = crypto.randomUUID();
    const newChecklistId = crypto.randomUUID();
    await db.insert(auditEvidenceFiles).values([
      { id: legacyChecklistId, organizationId: orgId, recordType: "audit", recordId: auditId,
        category: "document", fileName: "old-checklist.pdf", mimeType: "application/pdf",
        sizeBytes: 12, storageKey: "", uploadedById: admin.id, status: "stored" },
      { id: legacyStandaloneId, organizationId: orgId, recordType: "audit", recordId: auditId,
        category: "document", fileName: "old-attachment.pdf", mimeType: "application/pdf",
        sizeBytes: 12, storageKey: "", uploadedById: admin.id, status: "stored" },
      { id: newChecklistId, organizationId: orgId, recordType: "audit", recordId: auditId,
        category: "checklist", fileName: "new-checklist.pdf", mimeType: "application/pdf",
        sizeBytes: 12, storageKey: "", uploadedById: admin.id, status: "stored" },
    ]);
    const [audit] = await db.select({ checklistState: audits.checklistState }).from(audits).where(eq(audits.id, auditId));
    await db.update(audits).set({ checklistState: [
      ...(audit!.checklistState as any[]), { id: crypto.randomUUID(), evidenceIds: [legacyChecklistId] },
    ] as any }).where(eq(audits.id, auditId));
    const listPath = `/audit/evidence?recordType=audit&recordId=${auditId}&page=1&limit=200`;
    const before = await api("GET", `${listPath}&scope=attachments`, { token: admin.token });
    expect(before.status).toBe(200);
    expect(before.json.items.map((file: { id: string }) => file.id)).toContain(legacyStandaloneId);
    expect(before.json.items.map((file: { id: string }) => file.id)).not.toContain(legacyChecklistId);
    expect(before.json.items.map((file: { id: string }) => file.id)).not.toContain(newChecklistId);
    const unfiltered = await api("GET", listPath, { token: admin.token });
    expect(unfiltered.json.items.map((file: { id: string }) => file.id)).toContain(legacyChecklistId);

    const attachedIds: string[] = [];
    for (const fileName of ["first.pdf", "second.pdf"]) {
      const created = await api("POST", "/audit/evidence", { token: admin.token, body: {
        recordType: "audit", recordId: auditId, category: "attachment",
        fileName, mimeType: "application/pdf", sizeBytes: 12, clientReference: crypto.randomUUID(),
      } });
      expect(created.status).toBe(201);
      expect(created.json.uploadUrl).toBe(`https://storage.example.invalid/qms360/audit/${created.json.id}`);
      testObjects.set(`qms360/audit/${created.json.id}`, {
        bytes: new TextEncoder().encode("file content"), mimeType: "application/pdf",
      });
      expect((await api("PUT", `/audit/evidence/${created.json.id}/confirm`, { token: admin.token })).status).toBe(200);
      attachedIds.push(created.json.id);
    }
    const listed = await api("GET", `${listPath}&scope=attachments`, { token: admin.token });
    expect(listed.json.items.map((file: { id: string }) => file.id)).toEqual(
      expect.arrayContaining([legacyStandaloneId, ...attachedIds]),
    );
    const paged = await api("GET", `/audit/evidence?recordType=audit&recordId=${auditId}&page=1&limit=1&scope=attachments`, { token: admin.token });
    expect(paged.json.total).toBe(listed.json.total);
    expect(paged.json.items).toHaveLength(1);
    await db.update(audits).set({ checklistState: audit!.checklistState }).where(eq(audits.id, auditId));
  });
});

describe("Audit evidence for projectless Process audits", () => {
  it("stores and links authenticated attachments for project-backed and Process audits", async () => {
    const [schedule] = await db.insert(auditSchedules).values({
      organizationId: orgId, year: 2026, title: "Department process audit",
      status: JSON.stringify({ auditTypes: ["Quality Internal Process Audit"], departmentProject: "Quality Department" }),
    }).returning();
    const [plan] = await db.insert(auditPlans).values({
      organizationId: orgId, auditScheduleId: schedule!.id,
    }).returning();
    const [processAudit] = await db.insert(audits).values({
      organizationId: orgId, auditPlanId: plan!.id, referenceNumber: `PROCESS-EVIDENCE-${suffix}`,
    }).returning();
    const attachment = {
      recordType: "audit", recordId: processAudit!.id, category: "document",
      fileName: "inspection.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      sizeBytes: 12, clientReference: crypto.randomUUID(),
    };
    const bytes = Buffer.from("file content");
    for (const recordId of [auditId, processAudit!.id]) {
      const intent = await api("POST", "/audit/evidence", { token: admin.token, body: {
        ...attachment, recordId, clientReference: crypto.randomUUID(),
      } });
      expect(intent.status).toBe(201);
      expect(intent.json.uploadUrl).toBe(`/api/files/${intent.json.id}`);
      const fileUrl = `${new URL(baseUrl).origin}${intent.json.uploadUrl}`;
      const unauthenticated = await fetch(fileUrl, { method: "PUT", headers: { "Content-Type": attachment.mimeType }, body: bytes });
      expect(unauthenticated.status).toBe(401);
      const uploaded = await fetch(fileUrl, { method: "PUT", headers: {
        authorization: `Bearer ${admin.token}`, "Content-Type": attachment.mimeType,
      }, body: bytes });
      expect(uploaded.status).toBe(200);
      const confirmed = await api("PUT", `/audit/evidence/${intent.json.id}/confirm`, { token: admin.token });
      expect(confirmed.status).toBe(200);
      const linked = await api("POST", `/audit/audits/${recordId}/checklist/items`, { token: admin.token, body: {
        clause: "9.2", auditArea: "Construction", question: "Evidence attached", evidenceIds: [intent.json.id], riskLevel: null,
      } });
      expect(linked.status).toBe(201);
      expect(linked.json.checklist).toEqual(expect.arrayContaining([expect.objectContaining({ evidenceIds: [intent.json.id] })]));
      const listed = await api("GET", `/audit/evidence?recordType=audit&recordId=${recordId}&page=1&limit=20`, { token: admin.token });
      expect(listed.status).toBe(200);
      expect(listed.json.items).toEqual(expect.arrayContaining([expect.objectContaining({ id: intent.json.id, status: "confirmed" })]));
      const downloaded = await fetch(fileUrl, { headers: { authorization: `Bearer ${admin.token}` } });
      expect(downloaded.status).toBe(200);
      expect(await downloaded.text()).toBe("file content");
    }

    const [orphan] = await db.insert(audits).values({
      organizationId: orgId, referenceNumber: `ORPHAN-EVIDENCE-${suffix}`,
    }).returning();
    const denied = await api("POST", "/audit/evidence", { token: admin.token, body: {
      ...attachment, recordId: orphan!.id, clientReference: crypto.randomUUID(),
    } });
    expect(denied.status).toBe(404);
  });
});

describe("Lessons application access", () => {
  it("enables the application when an administrator assigns a Lessons role", async () => {
    const [target] = await db.insert(users).values({
      organizationId: orgId,
      email: `new.creator.${suffix}@example.test`,
      username: `new.creator.${suffix}`,
      fullName: "New Lesson Creator",
    }).returning();
    const [role] = await db.select().from(lessonsWorkspaceRoles).where(eq(lessonsWorkspaceRoles.organizationId, orgId)).limit(1);

    const assigned = await api("POST", `/lessons/admin/users/${target!.id}/roles`, {
      token: admin.token,
      body: { roleId: role!.id, scopeType: "organization", scopeIds: [] },
    });
    expect(assigned.status).toBe(200);

    const [access] = await db.select().from(applicationAccess).where(and(
      eq(applicationAccess.organizationId, orgId),
      eq(applicationAccess.username, target!.username),
    )).limit(1);
    expect(access).toMatchObject({ canOpenLessons: true, status: "active" });
  });
});

describe("field-controls enforcement over HTTP (lessons form)", () => {
  let lessonId: string;

  it("rejects a non-admin create that writes the read-only reference field", async () => {
    const res = await api("POST", "/lessons/forms", { token: member.token, body: lessonBody({ reference: "REF-LOCKED" }) });
    await expectUnprocessable(res, "reference");
  });

  it("rejects a non-admin create that blanks the mandatory root cause", async () => {
    const res = await api("POST", "/lessons/forms", { token: member.token, body: lessonBody({ rootCause: "" }) });
    await expectUnprocessable(res, "rootCause");
  });

  it("accepts a non-admin create that respects both rules", async () => {
    const res = await api("POST", "/lessons/forms", { token: member.token, body: lessonBody() });
    expect(res.status).toBe(201);
    lessonId = res.json.id;
  });

  it("rejects a non-admin update that writes the read-only reference field", async () => {
    const res = await api("PUT", `/lessons/forms/${lessonId}`, { token: member.token, body: lessonBody({ id: lessonId, reference: "REF-EDITED" }) });
    await expectUnprocessable(res, "reference");
  });

  it("rejects a non-admin update that blanks the mandatory root cause", async () => {
    const res = await api("PUT", `/lessons/forms/${lessonId}`, { token: member.token, body: lessonBody({ id: lessonId, rootCause: "" }) });
    await expectUnprocessable(res, "rootCause");
  });

  it("accepts a non-admin update that respects both rules and persists capturedAt", async () => {
    const capturedAt = "2026-05-16T14:45:00.000Z";
    const res = await api("PUT", `/lessons/forms/${lessonId}`, { token: member.token, body: lessonBody({ id: lessonId, title: "Locked-valve lesson (revised)", capturedAt }) });
    expect(res.status).toBe(200);
    expect(new Date(res.json.capturedAt).toISOString()).toBe(capturedAt);
  });

  it("lets an admin create despite both rules (bypass)", async () => {
    const res = await api("POST", "/lessons/forms", { token: admin.token, body: lessonBody({ reference: "REF-ADMIN", rootCause: "" }) });
    expect(res.status).toBe(201);
  });
});

describe("field-controls enforcement over HTTP (audit schedule)", () => {
  let scheduleId: string;

  it("rejects a non-admin create that writes the read-only remarks field", async () => {
    const res = await api("POST", "/audit/schedules", { token: member.token, body: scheduleBody({ remarks: "Edited remarks" }) });
    await expectUnprocessable(res, "remarks");
  });

  it("rejects a non-admin create that omits the mandatory department/project", async () => {
    const body = scheduleBody();
    delete (body as any).departmentProject;
    const res = await api("POST", "/audit/schedules", { token: member.token, body });
    await expectUnprocessable(res, "departmentProject");
  });

  it("accepts a non-admin create that respects both rules", async () => {
    const body = scheduleBody();
    const res = await api("POST", "/audit/schedules", { token: member.token, body });
    expect(res.status).toBe(201);
    scheduleId = res.json.id;
    const retry = await api("POST", "/audit/schedules", { token: member.token, body });
    expect(retry.status).toBe(201);
    expect(retry.json.id).toBe(scheduleId);
  });

  it("persists GPS coordinates for a schedule location", async () => {
    const gpsLat = 12.345678;
    const gpsLng = 77.123456;
    const res = await api("POST", "/audit/schedules", {
      token: admin.token,
      body: scheduleBody({ location: `${gpsLat}, ${gpsLng}`, gpsLat, gpsLng }),
    });
    expect(res.status).toBe(201);
    expect(res.json.location).toBe(`${gpsLat}, ${gpsLng}`);
    expect(res.json.gpsLat).toBe(gpsLat);
    expect(res.json.gpsLng).toBe(gpsLng);
  });

  it("rejects a non-admin update that writes the read-only remarks field", async () => {
    const res = await api("PUT", `/audit/schedules/${scheduleId}`, { token: member.token, body: scheduleBody({ id: scheduleId, remarks: "Edited remarks" }) });
    await expectUnprocessable(res, "remarks");
  });

  it("rejects a non-admin update that blanks the mandatory department/project", async () => {
    const res = await api("PUT", `/audit/schedules/${scheduleId}`, { token: member.token, body: scheduleBody({ id: scheduleId, departmentProject: "" }) });
    await expectUnprocessable(res, "departmentProject");
  });

  it("accepts a non-admin update that resubmits both fields unchanged", async () => {
    const res = await api("PUT", `/audit/schedules/${scheduleId}`, { token: member.token, body: scheduleBody({ id: scheduleId, title: `Annual audit schedule ${suffix} v2` }) });
    expect(res.status).toBe(200);
  });

  it("lets an admin create despite both rules (bypass)", async () => {
    const body = scheduleBody({ remarks: "Admin remarks" });
    delete (body as any).departmentProject;
    const res = await api("POST", "/audit/schedules", { token: admin.token, body });
    expect(res.status).toBe(201);
  });

  it("creates without activity assignments despite historical mandatory field settings", async () => {
    const result = await api("POST", "/audit/schedules", { token: member.token, body: scheduleBody() });
    expect(result.status).toBe(201);
    expect(result.json.activityRoleAssignments).toEqual([]);
  });

  it("preserves historical activity assignments across an unrelated edit and reopen", async () => {
    const created = await api("POST", "/audit/schedules", { token: member.token, body: scheduleBody() });
    expect(created.status).toBe(201);
    const id = created.json.id;
    const assignments = [{ roleId: crypto.randomUUID(), userIds: [crypto.randomUUID()] }];
    const [before] = await db.select().from(auditSchedules).where(eq(auditSchedules.id, id));
    const metadata = JSON.parse(before!.status!);
    await db.update(auditSchedules).set({ status: JSON.stringify({ ...metadata, activityRoleAssignments: assignments }) })
      .where(eq(auditSchedules.id, id));
    const updated = await api("PUT", `/audit/schedules/${id}`, {
      token: member.token, body: scheduleBody({ id, title: "Unrelated title change" }),
    });
    expect(updated.status).toBe(200);
    expect(updated.json.activityRoleAssignments).toEqual(assignments);
    const reopened = await api("GET", `/audit/schedules/${id}`, { token: member.token });
    expect(reopened.status).toBe(200);
    expect(reopened.json.title).toBe("Unrelated title change");
    expect(reopened.json.activityRoleAssignments).toEqual(assignments);
    const [stored] = await db.select().from(auditSchedules).where(eq(auditSchedules.id, id));
    expect(JSON.parse(stored!.status!).activityRoleAssignments).toEqual(assignments);
  });
});

describe("field-controls enforcement over HTTP (audit plan)", () => {
  let scheduleId: string;
  let planId: string;
  let createdPlanBody: ReturnType<typeof planBody>;

  beforeAll(async () => {
    const res = await api("POST", "/audit/schedules", { token: admin.token, body: scheduleBody() });
    expect(res.status).toBe(201);
    scheduleId = res.json.id;
  });

  it("rejects a non-admin create that writes the read-only location field", async () => {
    const res = await api("POST", "/audit/plans", { token: member.token, body: planBody(scheduleId, { location: "Site B" }) });
    await expectUnprocessable(res, "location");
  });

  it("rejects a non-admin create that omits the mandatory objectives", async () => {
    const body = planBody(scheduleId);
    delete (body as any).objectives;
    const res = await api("POST", "/audit/plans", { token: member.token, body });
    await expectUnprocessable(res, "objectives");
  });

  it("accepts a non-admin create that respects both rules", async () => {
    createdPlanBody = planBody(scheduleId);
    const res = await api("POST", "/audit/plans", { token: member.token, body: createdPlanBody });
    expect(res.status).toBe(201);
    planId = res.json.id;
  });

  it("treats a repeated offline synchronization request as already created", async () => {
    const res = await api("POST", "/audit/plans", { token: member.token, body: createdPlanBody });
    expect(res.status).toBe(200);
    expect(res.json.id).toBe(planId);
  });

  it("returns active Audit users as Master options", async () => {
    const res = await api("GET", `/audit/plan-options?scheduleId=${scheduleId}`, { token: member.token });
    expect(res.status).toBe(200);
    expect(res.json.users.some((user: { id: string }) => user.id === member.id)).toBe(true);
  });

  it("persists Stage 2 fields and derives schedule and circulation values on the server", async () => {
    const res = await api("GET", `/audit/plans/${planId}`, { token: member.token });
    expect(res.status).toBe(200);
    expect(res.json.auditTitle).toBe(`Annual audit schedule ${suffix}`);
    expect(res.json.activitySection).toBe("General Requirement");
    expect(res.json.activityRemarks).toBe("Review documented information");
    expect(new Date(res.json.startDateTime).toISOString()).toBe("2026-05-10T08:00:00.000Z");
    expect(res.json.auditPlanCirculation).not.toBe("Audit team");
    expect(res.json.auditPlanCirculation.length).toBeGreaterThan(0);
  });

  it("rejects an end date and time before the start", async () => {
    const res = await api("POST", "/audit/plans", {
      token: member.token,
      body: planBody(scheduleId, { endDateTime: "2026-05-09T17:00:00.000Z" }),
    });
    await expectUnprocessable(res, "End Date & Time");
  });

  it("rejects a non-admin update that writes the read-only location field", async () => {
    const res = await api("PUT", `/audit/plans/${planId}`, { token: member.token, body: planBody(scheduleId, { id: planId, location: "Site C" }) });
    await expectUnprocessable(res, "location");
  });

  it("rejects a non-admin update that blanks the mandatory objectives", async () => {
    const res = await api("PUT", `/audit/plans/${planId}`, { token: member.token, body: planBody(scheduleId, { id: planId, objectives: "" }) });
    await expectUnprocessable(res, "objectives");
  });

  it("accepts a non-admin update that resubmits both fields unchanged", async () => {
    const res = await api("PUT", `/audit/plans/${planId}`, { token: member.token, body: planBody(scheduleId, { id: planId, scope: "Revised scope" }) });
    expect(res.status).toBe(200);
  });

  it("rejects edits after the Audit Plan is shared", async () => {
    await db.update(auditPlans).set({ workflowState: "shared" }).where(eq(auditPlans.id, planId));
    const res = await api("PUT", `/audit/plans/${planId}`, { token: member.token, body: planBody(scheduleId, { id: planId }) });
    expect(res.status).toBe(409);
    expect(res.json?.error).toContain("Only draft plans");
  });
});

describe("field-controls enforcement over HTTP (audit finding)", () => {
  let findingId: string;

  it("rejects a non-admin create that writes the read-only clause field", async () => {
    const res = await api("POST", "/audit/findings", { token: member.token, body: findingBody({ clause: "4.1" }) });
    await expectUnprocessable(res, "clause");
  });

  it("rejects a non-admin create that blanks the mandatory description", async () => {
    const res = await api("POST", "/audit/findings", { token: member.token, body: findingBody({ description: "" }) });
    await expectUnprocessable(res, "description");
  });

  it("accepts a non-admin create that respects both rules", async () => {
    const res = await api("POST", "/audit/findings", { token: member.token, body: findingBody() });
    expect(res.status).toBe(201);
    findingId = res.json.id;
  });

  it("rejects a non-admin update that writes the read-only clause field", async () => {
    const res = await api("PUT", `/audit/findings/${findingId}`, { token: member.token, body: findingBody({ id: findingId, clause: "9.9" }) });
    await expectUnprocessable(res, "clause");
  });

  it("rejects a non-admin update that blanks the mandatory description", async () => {
    const res = await api("PUT", `/audit/findings/${findingId}`, { token: member.token, body: findingBody({ id: findingId, description: "" }) });
    await expectUnprocessable(res, "description");
  });

  it("accepts a non-admin update that resubmits both fields unchanged", async () => {
    const res = await api("PUT", `/audit/findings/${findingId}`, { token: member.token, body: findingBody({ id: findingId, title: "Finding from audit (revised)" }) });
    expect(res.status).toBe(200);
  });
});

describe("field-controls enforcement over HTTP (audit CAR)", () => {
  let carId: string;
  let findingId: string;

  const carBody = (overrides: Record<string, unknown> = {}) => ({
    id: carId,
    findingId,
    responsibleDepartment: "QA Department",
    ownerId: member.id,
    rootCause: null,
    correction: "Immediate correction",
    correctiveAction: "Long-term corrective action",
    status: "Open",
    dueDate: "2026-12-31",
    ...overrides,
  });

  beforeAll(async () => {
    const findingRes = await api("POST", "/audit/findings", { token: member.token, body: findingBody() });
    expect(findingRes.status).toBe(201);
    findingId = findingRes.json.id;
    const [car] = await db.insert(correctiveActionReports).values({
      organizationId: orgId, auditFindingId: findingId, responsibleDepartment: "QA Department",
      ownerId: member.id, workflowState: "open", dueDate: "2026-12-31",
    }).returning();
    carId = car!.id;
  });

  it("rejects a non-admin update that writes the read-only root cause", async () => {
    const res = await api("PUT", `/audit/cars/${carId}`, { token: member.token, body: carBody({ rootCause: "Pre-diagnosed cause" }) });
    await expectUnprocessable(res, "rootCause");
  });

  it("rejects a non-admin update that blanks the mandatory corrective action", async () => {
    const res = await api("PUT", `/audit/cars/${carId}`, { token: member.token, body: carBody({ correctiveAction: "" }) });
    await expectUnprocessable(res, "correctiveAction");
  });

  it("accepts a non-admin update that resubmits both fields unchanged", async () => {
    const res = await api("PUT", `/audit/cars/${carId}`, { token: member.token, body: carBody({ correction: "Revised correction" }) });
    expect(res.status).toBe(200);
  });
});
