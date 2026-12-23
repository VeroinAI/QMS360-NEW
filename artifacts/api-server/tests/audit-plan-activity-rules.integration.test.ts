import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import {
  auditAuditLogEntries, auditPermissions, auditPlans, auditSchedules, auditUserWorkspaceRoles,
  auditWorkspaceRolePermissions, auditWorkspaceRoles, db, masterDataGroups, masterDataValues,
  organizations, organizationSettings, platformRoles, projects, users,
} from "@workspace/db";
import app from "../src/app";
import { issueToken } from "../src/lib/auth";

const org = randomUUID();
const projectId = randomUUID();
const roleId = randomUUID();
const leadRoleId = randomUUID();
const parentId = randomUUID();
const scheduleId = randomUUID();
const legacyScheduleId = randomUUID();
const legacyPlanId = randomUUID();
let server: Server;
let base: string;
let token: string;
let leadId: string;
let teamId: string;
let auditeeOneId: string;
let auditeeTwoId: string;
let otherEligibleId: string;

async function api(path: string, method = "GET", body?: unknown) {
  const response = await fetch(`${base}/api/audit${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data: any;
  try { data = JSON.parse(text); } catch { data = { error: text }; }
  return { status: response.status, data };
}

function planPayload(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    scheduleId,
    auditFeasible: true,
    auditTitle: "Product Audit 1",
    leadAuditorId: leadId,
    teamMemberIds: [teamId],
    auditeeId: auditeeOneId,
    auditeeUserIds: [auditeeOneId, auditeeTwoId],
    circulationRoleIds: [roleId],
    auditPlanCirculation: "Participant",
    qaqcScope: "Scope",
    auditTypes: ["Quality Internal Product Audit"],
    auditObjective: "Verify conformity", auditLanguage: "English",
    qaqcReference: "REF-1",
    startDateTime: "2026-10-01T09:00",
    endDateTime: "2026-10-02T17:00",
    openingMeetingDateTime: "2026-10-01T09:00",
    closingMeetingDateTime: "2026-10-02T16:30",
    activitySection: "Planning",
    activityRemarks: "Review plan",
    activityAuditeeId: auditeeOneId,
    activityDateTime: "2026-10-01T10:00",
    status: "Draft",
    activities: [
      {
        id: randomUUID(),
        section: "Planning",
        remarks: "Review plan",
        auditeeId: auditeeOneId,
        auditeeIds: [auditeeOneId],
        plannedStartDateTime: "2026-10-01T10:00",
        plannedEndDateTime: "2026-10-01T12:00",
      },
    ],
    ...overrides,
  };
}

beforeAll(async () => {
  await db.insert(organizations).values({ id: org, name: "Plan activity rules fixture", code: org });
  const [adminRole] = await db.insert(platformRoles).values({ organizationId: org, name: "Org Admin" }).returning();
  const [admin] = await db.insert(users).values({
    organizationId: org, username: `admin-${org}`, email: `admin-${org}@example.test`,
    fullName: "Fixture Admin", platformRoleId: adminRole!.id,
  }).returning();
  token = issueToken(admin!);

  await db.insert(projects).values({
    id: projectId, organizationId: org, code: "PRJ-1", name: "Project 1",
    customFields: { costCentre: "CC-1", qmsAdditionalData: { contractProjectNumber: "CPN-1" } },
  });
  await db.insert(auditWorkspaceRoles).values([
    { id: roleId, organizationId: org, name: "Participant" },
    { id: leadRoleId, organizationId: org, name: "Lead Role" },
  ]);
  const [marker] = await db.insert(auditPermissions).values({
    organizationId: org, key: "audit_team_lead", label: "Team lead", category: "audit",
  }).returning();
  await db.insert(auditWorkspaceRolePermissions).values({
    organizationId: org, workspaceRoleId: leadRoleId, permissionId: marker!.id, grant: "full",
  });

  const makeUser = async (name: string, wsRoleId = roleId) => {
    const id = randomUUID();
    await db.insert(users).values({
      id, organizationId: org, username: `${name}-${id}`, fullName: name, email: `${id}@example.test`, accessStatus: "active",
    });
    await db.insert(auditUserWorkspaceRoles).values({
      organizationId: org, userId: id, workspaceRoleId: wsRoleId, projectIds: [projectId],
    });
    return id;
  };
  leadId = await makeUser("Lead", leadRoleId);
  teamId = await makeUser("Team");
  auditeeOneId = await makeUser("Auditee One");
  auditeeTwoId = await makeUser("Auditee Two");
  otherEligibleId = await makeUser("Other Eligible");

  const [activityGroup] = await db.insert(masterDataGroups).values({
    organizationId: org, name: "Activities", code: "activities", appKey: "audit",
  }).returning();
  await db.insert(masterDataValues).values([
    { organizationId: org, groupId: activityGroup!.id, value: "Planning", label: "Planning", metadata: { auditTypeValues: ["Quality Internal Product Audit"] } },
    { organizationId: org, groupId: activityGroup!.id, value: "Inspection", label: "Inspection", metadata: { auditTypeValues: ["Quality Internal Process Audit"] } },
    { organizationId: org, groupId: activityGroup!.id, value: "Unmapped", label: "Unmapped", metadata: {} },
    { organizationId: org, groupId: activityGroup!.id, value: "OTHERS", label: "OTHERS", metadata: { auditTypeValues: ["Quality Internal Product Audit"] } },
  ]);

  await db.insert(auditSchedules).values([
    {
      id: parentId, organizationId: org, year: 2026, title: "Programme 2026", workflowState: "approved",
      status: JSON.stringify({ programme: true, teamLeadIds: [leadId] }),
    },
    {
      id: scheduleId, organizationId: org, projectId, year: 2026, title: "Product Audit 1", workflowState: "approved",
      status: JSON.stringify({
        parentId, projectIds: [projectId], auditTypes: ["Quality Internal Product Audit"],
        plannedStartDate: "2026-10-01", plannedEndDate: "2026-10-05", qaqcScope: "Scope", qaqcReference: "REF-1",
      }),
    },
    {
      id: legacyScheduleId, organizationId: org, projectId, year: 2026, title: "Legacy Audit", workflowState: "approved",
      status: JSON.stringify({
        parentId, projectIds: [projectId], auditTypes: ["Quality Internal Product Audit"],
        plannedStartDate: "2026-10-01", plannedEndDate: "2026-10-05", qaqcScope: "Scope", qaqcReference: "REF-2",
      }),
    },
  ]);

  await db.insert(auditPlans).values({
    id: legacyPlanId,
    organizationId: org,
    projectId,
    auditScheduleId: legacyScheduleId,
    leadAuditorId: leadId,
    teamMemberIds: [teamId],
    workflowState: "draft",
    scope: JSON.stringify({
      auditFeasible: true,
      auditTitle: "Legacy Audit",
      auditeeRoleIds: [roleId],
      circulationRoleIds: [roleId],
      auditPlanCirculation: "Participant",
      qaqcScope: "Scope",
      auditTypes: ["Quality Internal Product Audit"],
      auditObjective: "Verify conformity", auditLanguage: "English",
      qaqcReference: "REF-2",
      startDateTime: "2026-10-01T09:00",
      endDateTime: "2026-10-02T17:00",
      openingMeetingDateTime: "2026-10-01T09:00",
      closingMeetingDateTime: "2026-10-02T16:30",
      activities: [{
        id: "legacy-act-1",
        section: "Planning",
        remarks: "Legacy remarks",
        roleIds: [roleId],
        auditeeId: "",
        plannedStartDateTime: "2026-10-01T10:00",
        plannedEndDateTime: "2026-10-01T12:00",
      }],
    }),
  });

  await new Promise<void>(resolve => { server = app.listen(0, resolve); });
  const addr = server.address();
  base = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
});

afterAll(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()));
  await db.delete(auditAuditLogEntries).where(eq(auditAuditLogEntries.organizationId, org));
  await db.delete(auditPlans).where(eq(auditPlans.organizationId, org));
  await db.delete(auditSchedules).where(eq(auditSchedules.organizationId, org));
  await db.delete(masterDataValues).where(eq(masterDataValues.organizationId, org));
  await db.delete(masterDataGroups).where(eq(masterDataGroups.organizationId, org));
  await db.delete(auditUserWorkspaceRoles).where(eq(auditUserWorkspaceRoles.organizationId, org));
  await db.delete(auditWorkspaceRolePermissions).where(eq(auditWorkspaceRolePermissions.organizationId, org));
  await db.delete(auditPermissions).where(eq(auditPermissions.organizationId, org));
  await db.delete(auditWorkspaceRoles).where(eq(auditWorkspaceRoles.organizationId, org));
  await db.delete(projects).where(eq(projects.organizationId, org));
  await db.delete(users).where(eq(users.organizationId, org));
  await db.delete(platformRoles).where(eq(platformRoles.organizationId, org));
  await db.delete(organizationSettings).where(eq(organizationSettings.organizationId, org));
  await db.delete(organizations).where(eq(organizations.id, org));
});

describe("Audit Plan Activity Details rules", () => {
  it("requires a non-blank Objective on create", async () => {
    for (const auditObjective of [undefined, "   "]) {
      const response = await api("/plans", "POST", planPayload({ auditObjective }));
      expect(response.status, JSON.stringify(response.data)).toBe(422);
      expect(response.data.error).toContain("mandatory");
    }
  });

  it("rejects activities that are not linked to the selected Audit Type on create", async () => {
    const otherType = await api("/plans", "POST", planPayload({
      activities: [{
        id: randomUUID(), section: "Inspection", remarks: "Process only", auditeeId: auditeeOneId, auditeeIds: [auditeeOneId],
        plannedStartDateTime: "2026-10-01T10:00", plannedEndDateTime: "2026-10-01T11:00",
      }],
    }));
    expect(otherType.status, JSON.stringify(otherType.data)).toBe(422);
    expect(otherType.data.error).toContain("Audit Type");

    const unmapped = await api("/plans", "POST", planPayload({
      activities: [{
        id: randomUUID(), section: "Unmapped", remarks: "Not linked", auditeeId: auditeeOneId, auditeeIds: [auditeeOneId],
        plannedStartDateTime: "2026-10-01T10:00", plannedEndDateTime: "2026-10-01T11:00",
      }],
    }));
    expect(unmapped.status, JSON.stringify(unmapped.data)).toBe(422);
    expect(unmapped.data.error).toContain("Audit Type");
  });

  it("rejects duplicate non-OTHERS activities on create", async () => {
    const res = await api("/plans", "POST", planPayload({
      activities: [
        {
          id: randomUUID(), section: "Planning", remarks: "First", auditeeId: auditeeOneId, auditeeIds: [auditeeOneId],
          plannedStartDateTime: "2026-10-01T10:00", plannedEndDateTime: "2026-10-01T11:00",
        },
        {
          id: randomUUID(), section: "Planning", remarks: "Second", auditeeId: auditeeTwoId, auditeeIds: [auditeeTwoId],
          plannedStartDateTime: "2026-10-01T11:00", plannedEndDateTime: "2026-10-01T12:00",
        },
      ],
    }));
    expect(res.status, JSON.stringify(res.data)).toBe(422);
    expect(res.data.error).toContain("except OTHERS");
  });

  it("rejects activity auditees outside field 5 or missing auditees with only roleIds on create", async () => {
    const outsideField5 = await api("/plans", "POST", planPayload({
      activities: [{
        id: randomUUID(), section: "Planning", remarks: "Review", auditeeId: otherEligibleId, auditeeIds: [otherEligibleId],
        plannedStartDateTime: "2026-10-01T10:00", plannedEndDateTime: "2026-10-01T12:00",
      }],
    }));
    expect(outsideField5.status, JSON.stringify(outsideField5.data)).toBe(422);
    expect(outsideField5.data.error).toContain("field 5");

    const roleOnly = await api("/plans", "POST", planPayload({
      activities: [{
        id: randomUUID(), section: "Planning", remarks: "Review", roleIds: [roleId], auditeeId: "", auditeeIds: [],
        plannedStartDateTime: "2026-10-01T10:00", plannedEndDateTime: "2026-10-01T12:00",
      }],
    }));
    expect(roleOnly.status, JSON.stringify(roleOnly.data)).toBe(422);
    expect(roleOnly.data.error).toContain("field 5");
  });

  it("allows multiple OTHERS rows and subsets of field 5 Auditees on create", async () => {
    const res = await api("/plans", "POST", planPayload({
      activities: [
        {
          id: randomUUID(), section: "Planning", remarks: "Plan check", auditeeId: auditeeOneId, auditeeIds: [auditeeOneId],
          plannedStartDateTime: "2026-10-01T10:00", plannedEndDateTime: "2026-10-01T11:00",
        },
        {
          id: randomUUID(), section: "OTHERS", remarks: "Custom check 1", auditeeId: auditeeTwoId, auditeeIds: [auditeeTwoId],
          plannedStartDateTime: "2026-10-01T11:00", plannedEndDateTime: "2026-10-01T12:00",
        },
        {
          id: randomUUID(), section: "OTHERS", remarks: "Custom check 2", auditeeId: auditeeOneId, auditeeIds: [auditeeOneId, auditeeTwoId],
          plannedStartDateTime: "2026-10-01T13:00", plannedEndDateTime: "2026-10-01T14:00",
        },
      ],
    }));
    expect(res.status, JSON.stringify(res.data)).toBe(201);
    expect(res.data.activities).toHaveLength(3);
  });

  it("preserves update compatibility for legacy role-only activity rows", async () => {
    const res = await api(`/plans/${legacyPlanId}`, "PUT", {
      id: legacyPlanId,
      scheduleId: legacyScheduleId,
      auditFeasible: true,
      auditTitle: "Legacy Audit",
      leadAuditorId: leadId,
      teamMemberIds: [teamId],
      auditeeId: auditeeOneId,
      auditeeUserIds: [auditeeOneId],
      circulationRoleIds: [roleId],
      auditPlanCirculation: "Participant",
      qaqcScope: "Updated Scope",
      auditTypes: ["Quality Internal Product Audit"],
      auditObjective: "Verify conformity", auditLanguage: "English",
      qaqcReference: "REF-2",
      startDateTime: "2026-10-01T09:00",
      endDateTime: "2026-10-02T17:00",
      openingMeetingDateTime: "2026-10-01T09:00",
      closingMeetingDateTime: "2026-10-02T16:30",
      activitySection: "Planning",
      activityRemarks: "Updated legacy remarks",
      activityAuditeeId: "",
      activityDateTime: "2026-10-01T10:00",
      status: "Draft",
      activities: [{
        id: "legacy-act-1",
        section: "Planning",
        remarks: "Updated legacy remarks",
        roleIds: [roleId],
        auditeeId: "",
        plannedStartDateTime: "2026-10-01T10:00",
        plannedEndDateTime: "2026-10-01T12:00",
      }],
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
  });
});
