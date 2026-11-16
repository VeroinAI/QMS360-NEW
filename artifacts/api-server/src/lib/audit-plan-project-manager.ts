import { and, eq, isNull, sql } from "drizzle-orm";
import { db, auditUserWorkspaceRoles, auditWorkspaceRoles, users } from "@workspace/db";
import { participantAssignmentMatches } from "./audit-participant-scope";

/** Project Master stores a role label, not a person's name. */
export async function auditPlanProjectManager(organizationId: string, projectId: string | null | undefined, selectedRole: unknown) {
  if (!projectId || typeof selectedRole !== "string" || !selectedRole.trim()) return undefined;
  const roleName = selectedRole.trim().toLowerCase();
  const rows = await db.select({
    userId: users.id, fullName: users.fullName,
    projectIds: auditUserWorkspaceRoles.projectIds,
    departmentIds: auditUserWorkspaceRoles.departmentIds,
    businessUnitIds: auditUserWorkspaceRoles.businessUnitIds,
  }).from(auditUserWorkspaceRoles)
    .innerJoin(auditWorkspaceRoles, eq(auditWorkspaceRoles.id, auditUserWorkspaceRoles.workspaceRoleId))
    .innerJoin(users, eq(users.id, auditUserWorkspaceRoles.userId))
    .where(and(
      eq(auditUserWorkspaceRoles.organizationId, organizationId),
      eq(auditWorkspaceRoles.organizationId, organizationId), eq(users.organizationId, organizationId),
      eq(auditUserWorkspaceRoles.status, "active"), isNull(auditUserWorkspaceRoles.deletedAt),
      eq(auditWorkspaceRoles.status, "active"), isNull(auditWorkspaceRoles.deletedAt),
      eq(users.status, "active"), isNull(users.deletedAt),
      eq(sql`lower(trim(${auditWorkspaceRoles.name}))`, roleName),
    ));
  const matches = new Map(rows.filter(row => row.fullName?.trim()
    && participantAssignmentMatches(row, { projectIds: [projectId] }))
    .map(row => [row.userId, row.fullName.trim()]));
  return [...matches.values()].sort((a, b) => a.localeCompare(b)).join(", ") || undefined;
}
