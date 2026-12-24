import { and, eq, inArray, isNull } from "drizzle-orm";
import {
  auditFindings, auditPlans, auditSchedules, audits, auditUserWorkspaceRoles,
  auditWorkspaceRoles, correctiveActionReports, db, projects, users,
} from "@workspace/db";
import { auditDepartmentId } from "./audit-department-scope";
import { roleDepartments } from "./role-departments";

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export type AuditRecipientEvent = {
  organizationId: string;
  entityType?: string;
  entityId?: string | null;
  record?: Record<string, any>;
};

export type AuditRecipientScope = {
  projectIds: string[];
  businessUnitIds: string[];
  departmentIds: string[];
};

type RoleMemberQuery = {
  roleIds?: string[];
  roleNames?: string[];
};

type AssignmentScope = {
  projectIds?: string[] | null;
  businessUnitIds?: string[] | null;
  departmentIds?: string[] | null;
};

const emptyScope = (): AuditRecipientScope => ({ projectIds: [], businessUnitIds: [], departmentIds: [] });
const parseMetadata = (value: unknown): Record<string, any> => {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, any>;
  if (typeof value !== "string") return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
};
const validIds = (values: unknown) => Array.isArray(values)
  ? values.filter((value): value is string => typeof value === "string" && UUID.test(value))
  : [];
const unique = (values: string[]) => [...new Set(values)];

async function addScheduleScope(
  organizationId: string,
  row: Record<string, any>,
  scope: AuditRecipientScope,
) {
  const meta = parseMetadata(row.status);
  const projectIds = unique([...validIds(meta.projectIds), ...validIds([row.projectId])]);
  if (projectIds.length) {
    scope.projectIds.push(...projectIds);
    return;
  }
  const departmentValue = meta.departmentProject;
  if (typeof departmentValue === "string" && departmentValue.trim()) {
    const departmentId = auditDepartmentId(departmentValue, await roleDepartments(organizationId));
    if (departmentId) scope.departmentIds.push(departmentId);
  }
}

async function findSchedule(database: Pick<typeof db, "select">, organizationId: string, id: string) {
  const [row] = await database.select().from(auditSchedules).where(and(
    eq(auditSchedules.id, id), eq(auditSchedules.organizationId, organizationId), isNull(auditSchedules.deletedAt),
  )).limit(1);
  return row;
}

async function addPlanScope(
  database: Pick<typeof db, "select">,
  organizationId: string,
  row: Record<string, any>,
  scope: AuditRecipientScope,
) {
  const projectIds = validIds([row.projectId]);
  if (projectIds.length) {
    scope.projectIds.push(...projectIds);
    return;
  }
  const scheduleId = typeof row.auditScheduleId === "string" ? row.auditScheduleId : null;
  if (scheduleId) {
    const schedule = await findSchedule(database, organizationId, scheduleId);
    if (schedule) await addScheduleScope(organizationId, schedule, scope);
  }
}

async function addAuditScope(
  database: Pick<typeof db, "select">,
  organizationId: string,
  row: Record<string, any>,
  scope: AuditRecipientScope,
) {
  const projectIds = validIds([row.projectId]);
  if (projectIds.length) {
    scope.projectIds.push(...projectIds);
    return;
  }
  const planId = typeof row.auditPlanId === "string" ? row.auditPlanId : null;
  if (!planId) return;
  const [plan] = await database.select().from(auditPlans).where(and(
    eq(auditPlans.id, planId), eq(auditPlans.organizationId, organizationId), isNull(auditPlans.deletedAt),
  )).limit(1);
  if (plan) await addPlanScope(database, organizationId, plan, scope);
}

async function addProgrammeChildrenScope(
  database: Pick<typeof db, "select">,
  organizationId: string,
  programmeId: string,
  scope: AuditRecipientScope,
) {
  const rows = await database.select().from(auditSchedules).where(and(
    eq(auditSchedules.organizationId, organizationId), isNull(auditSchedules.deletedAt),
  ));
  for (const row of rows) {
    const meta = parseMetadata(row.status);
    if (meta.programme || meta.parentId !== programmeId) continue;
    await addScheduleScope(organizationId, row, scope);
  }
}

async function addProjectBusinessUnits(
  database: Pick<typeof db, "select">,
  organizationId: string,
  scope: AuditRecipientScope,
) {
  scope.projectIds = unique(scope.projectIds);
  scope.departmentIds = unique(scope.departmentIds);
  if (!scope.projectIds.length) return;
  const rows = await database.select({ businessUnitId: projects.businessUnitId }).from(projects).where(and(
    eq(projects.organizationId, organizationId), isNull(projects.deletedAt), inArray(projects.id, scope.projectIds),
  ));
  scope.businessUnitIds = unique(rows.flatMap(row => row.businessUnitId ? [row.businessUnitId] : []));
}

/**
 * Resolve the project/department attached to the actual Audit event record.
 * Parent programmes include their child schedule scopes; nested findings and
 * CARs are resolved through their Audit rather than trusting a caller's scope.
 */
export async function resolveAuditRecipientScope(
  database: Pick<typeof db, "select">,
  event: AuditRecipientEvent,
): Promise<AuditRecipientScope> {
  const scope = emptyScope();
  const record = event.record ?? {};
  const org = event.organizationId;
  const entityType = event.entityType ?? "";

  if (entityType === "audit_plan") {
    const [plan] = record.id === event.entityId
      ? [record]
      : event.entityId ? await database.select().from(auditPlans).where(and(
        eq(auditPlans.id, event.entityId), eq(auditPlans.organizationId, org), isNull(auditPlans.deletedAt),
      )).limit(1) : [];
    if (plan) await addPlanScope(database, org, plan, scope);
  } else if (entityType === "audit_programme" || entityType === "audit_schedule") {
    await addScheduleScope(org, record, scope);
    if (entityType === "audit_programme" && event.entityId) {
      await addProgrammeChildrenScope(database, org, event.entityId, scope);
    }
  } else if (entityType === "audit") {
    await addAuditScope(database, org, record, scope);
    if (!scope.projectIds.length && !scope.departmentIds.length && event.entityId) {
      const [audit] = await database.select().from(audits).where(and(
        eq(audits.id, event.entityId), eq(audits.organizationId, org), isNull(audits.deletedAt),
      )).limit(1);
      if (audit) await addAuditScope(database, org, audit, scope);
    }
  } else if (entityType === "audit_finding") {
    let auditId = typeof record.auditId === "string" ? record.auditId : null;
    if (!auditId && event.entityId) {
      const [finding] = await database.select().from(auditFindings).where(and(
        eq(auditFindings.id, event.entityId), eq(auditFindings.organizationId, org), isNull(auditFindings.deletedAt),
      )).limit(1);
      auditId = finding?.auditId ?? null;
    }
    if (auditId) {
      const [audit] = await database.select().from(audits).where(and(
        eq(audits.id, auditId), eq(audits.organizationId, org), isNull(audits.deletedAt),
      )).limit(1);
      if (audit) await addAuditScope(database, org, audit, scope);
    }
  } else if (entityType === "corrective_action_report") {
    let findingId = typeof record.auditFindingId === "string" ? record.auditFindingId : null;
    if (!findingId && event.entityId) {
      const [car] = await database.select().from(correctiveActionReports).where(and(
        eq(correctiveActionReports.id, event.entityId),
        eq(correctiveActionReports.organizationId, org),
        isNull(correctiveActionReports.deletedAt),
      )).limit(1);
      findingId = car?.auditFindingId ?? null;
    }
    if (findingId) {
      const [finding] = await database.select().from(auditFindings).where(and(
        eq(auditFindings.id, findingId), eq(auditFindings.organizationId, org), isNull(auditFindings.deletedAt),
      )).limit(1);
      if (finding?.auditId) {
        const [audit] = await database.select().from(audits).where(and(
          eq(audits.id, finding.auditId), eq(audits.organizationId, org), isNull(audits.deletedAt),
        )).limit(1);
        if (audit) await addAuditScope(database, org, audit, scope);
      }
    }
  } else {
    const projectIds = unique([
      ...validIds(record.projectIds),
      ...validIds([record.projectId]),
    ]);
    scope.projectIds.push(...projectIds);
    if (!projectIds.length && typeof record.auditId === "string") {
      const [audit] = await database.select().from(audits).where(and(
        eq(audits.id, record.auditId), eq(audits.organizationId, org), isNull(audits.deletedAt),
      )).limit(1);
      if (audit) await addAuditScope(database, org, audit, scope);
    } else if (!projectIds.length && typeof record.auditPlanId === "string") {
      const [plan] = await database.select().from(auditPlans).where(and(
        eq(auditPlans.id, record.auditPlanId), eq(auditPlans.organizationId, org), isNull(auditPlans.deletedAt),
      )).limit(1);
      if (plan) await addPlanScope(database, org, plan, scope);
    } else if (!projectIds.length && typeof record.auditScheduleId === "string") {
      const schedule = await findSchedule(database, org, record.auditScheduleId);
      if (schedule) await addScheduleScope(org, schedule, scope);
    } else if (!projectIds.length && typeof record.auditFindingId === "string") {
      const [finding] = await database.select().from(auditFindings).where(and(
        eq(auditFindings.id, record.auditFindingId), eq(auditFindings.organizationId, org), isNull(auditFindings.deletedAt),
      )).limit(1);
      if (finding?.auditId) {
        const [audit] = await database.select().from(audits).where(and(
          eq(audits.id, finding.auditId), eq(audits.organizationId, org), isNull(audits.deletedAt),
        )).limit(1);
        if (audit) await addAuditScope(database, org, audit, scope);
      }
    }
  }

  await addProjectBusinessUnits(database, org, scope);
  return scope;
}

export function auditAssignmentMatchesRecipientScope(
  assignment: AssignmentScope,
  scope: AuditRecipientScope,
) {
  const projectIds = assignment.projectIds ?? [];
  const businessUnitIds = assignment.businessUnitIds ?? [];
  const departmentIds = assignment.departmentIds ?? [];
  const organizationWide = !projectIds.length && !businessUnitIds.length && !departmentIds.length;
  if (organizationWide) return true;

  const projectMatch = projectIds.some(id => scope.projectIds.includes(id))
    || businessUnitIds.some(id => scope.businessUnitIds.includes(id));
  const departmentMatch = departmentIds.some(id => scope.departmentIds.includes(id));
  return projectMatch || departmentMatch;
}

export async function resolveScopedAuditRoleMembers(
  database: Pick<typeof db, "select">,
  organizationId: string,
  roles: RoleMemberQuery,
  event: AuditRecipientEvent,
) {
  const roleIds = unique(roles.roleIds ?? []);
  const roleNames = unique(roles.roleNames ?? []);
  if (!roleIds.length && !roleNames.length) return [];

  const scope = await resolveAuditRecipientScope(database, event);
  const rows = await database.select({
    userId: auditUserWorkspaceRoles.userId,
    email: users.email,
    name: users.fullName,
    projectIds: auditUserWorkspaceRoles.projectIds,
    businessUnitIds: auditUserWorkspaceRoles.businessUnitIds,
    departmentIds: auditUserWorkspaceRoles.departmentIds,
  }).from(auditUserWorkspaceRoles)
    .innerJoin(auditWorkspaceRoles, eq(auditUserWorkspaceRoles.workspaceRoleId, auditWorkspaceRoles.id))
    .innerJoin(users, eq(auditUserWorkspaceRoles.userId, users.id))
    .where(and(
      eq(auditUserWorkspaceRoles.organizationId, organizationId),
      eq(auditUserWorkspaceRoles.status, "active"), isNull(auditUserWorkspaceRoles.deletedAt),
      eq(auditWorkspaceRoles.organizationId, organizationId),
      ...(roleIds.length ? [inArray(auditWorkspaceRoles.id, roleIds)] : []),
      ...(roleNames.length ? [inArray(auditWorkspaceRoles.name, roleNames)] : []),
      eq(auditWorkspaceRoles.status, "active"), isNull(auditWorkspaceRoles.deletedAt),
      eq(users.organizationId, organizationId), eq(users.accessStatus, "active"), isNull(users.deletedAt),
    ));

  const byUser = new Map<string, typeof rows[number]>();
  for (const row of rows) {
    const key = row.userId || row.email?.trim().toLowerCase() || "";
    if (key && auditAssignmentMatchesRecipientScope(row, scope)) byUser.set(key, row);
  }
  return [...byUser.values()];
}
