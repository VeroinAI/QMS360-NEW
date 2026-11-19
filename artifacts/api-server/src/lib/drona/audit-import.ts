import { and, eq, isNull, sql } from "drizzle-orm";
import { db, auditWorkspaceRoles, auditUserWorkspaceRoles, lessonsWorkspaceRoles, lessonsUserWorkspaceRoles,
  workspaceRoles as qaqcWorkspaceRoles, userWorkspaceRoles as qaqcUserWorkspaceRoles,
  projects, masterDataValues, users } from "@workspace/db";
import type { AuditDronaImportRow, AuditDronaImportError } from "@workspace/api-zod";
import { candidate } from "./admin-users";
import { provisionDronaIdentity } from "./provisioning";
import { DronaAccessError } from "./errors";
import { resolveMasterDataGroupId } from "../lov";
import { writeAuditLog } from "../workspace";
import { planAuditImport, mergeAuditAssignment, type UserPlan } from "./audit-import-plan";

export class AuditImportRejected extends Error {
  constructor(public errors: AuditDronaImportError[]) { super("Nothing saved. Correct the listed rows and upload again."); }
}
const safeMessage = (error: unknown) => error instanceof DronaAccessError ? error.message
  : error instanceof AssignmentConflict ? error.message
  : "The source or database could not validate this user. Check Drona configuration and source permissions; nothing was saved.";
class AssignmentConflict extends Error {}

type ImportInput = {
  rows: AuditDronaImportRow[]; organizationId: string; actorId: string; ipAddress?: string;
};

/** Preserve the original Audit API while sharing atomic validation across applications. */
export function importAuditDronaUsers(input: ImportInput) {
  return importWorkspaceDronaUsers({ ...input, application: "audit" });
}

/** The application is selected by the server route, never by workbook/request data.
 * No source table is changed. All QMS writes share one transaction. */
export async function importWorkspaceDronaUsers(input: ImportInput & { application: "audit" | "lessons" | "qaqc" }) {
  const app = input.application;
  const { roles: workspaceRoles, assignments: userWorkspaceRoles } = {
    audit: { roles: auditWorkspaceRoles, assignments: auditUserWorkspaceRoles },
    lessons: { roles: lessonsWorkspaceRoles, assignments: lessonsUserWorkspaceRoles },
    qaqc: { roles: qaqcWorkspaceRoles, assignments: qaqcUserWorkspaceRoles },
  }[app];
  return db.transaction(async tx => {
    const org = input.organizationId;
    // Serialize imports, including different files for the same organization.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`qms-${app}-user-import:${org}`}, 0))`);
    const active = (table: typeof projects | typeof workspaceRoles) =>
      and(eq(table.organizationId, org), eq(table.status, "active"), isNull(table.deletedAt));
    const roles = await tx.select({ id: workspaceRoles.id, name: workspaceRoles.name })
      .from(workspaceRoles).where(active(workspaceRoles)).for("share");
    const projectChoices = await tx.select({ id: projects.id, name: projects.name, code: projects.code })
      .from(projects).where(active(projects)).for("share");
    const groupId = await resolveMasterDataGroupId(tx, org, "departments");
    const departments = groupId ? await tx.select({
      id: masterDataValues.id, name: masterDataValues.label, code: masterDataValues.value,
    }).from(masterDataValues).where(and(eq(masterDataValues.organizationId, org),
      eq(masterDataValues.groupId, groupId), eq(masterDataValues.active, true),
      eq(masterDataValues.status, "active"), isNull(masterDataValues.deletedAt))).for("share") : [];
    const plan = planAuditImport(input.rows, { roles, projects: projectChoices, departments });
    const errors = [...plan.errors];
    const checkAssignments = async (person: UserPlan, userId: string, save: boolean) => {
      for (const assignment of person.assignments) {
        const existing = await tx.select().from(userWorkspaceRoles).where(and(
          eq(userWorkspaceRoles.organizationId, org), eq(userWorkspaceRoles.userId, userId),
          eq(userWorkspaceRoles.workspaceRoleId, assignment.roleId),
          isNull(userWorkspaceRoles.deletedAt))).for("update");
        let values;
        try {
          if (existing.length > 1) throw new Error("Duplicate existing role assignments require administrator review.");
          values = mergeAuditAssignment(assignment, existing[0]);
        } catch (error) {
          if (save) throw new AssignmentConflict((error as Error).message);
          errors.push(...assignment.rows.map(row => ({ row, message: (error as Error).message })));
          continue;
        }
        if (!save) continue;
        const fields = { ...values, status: "active", updatedAt: new Date() };
        const [saved] = existing[0]
          ? await tx.update(userWorkspaceRoles).set(fields).where(eq(userWorkspaceRoles.id, existing[0].id)).returning()
          : await tx.insert(userWorkspaceRoles).values({
            ...fields, organizationId: org, userId, workspaceRoleId: assignment.roleId,
          }).returning();
        await writeAuditLog(tx, app, {
          organizationId: org, actorId: input.actorId, action: "assign_role",
          entityType: "user_workspace_role", entityId: saved!.id,
          before: existing[0], after: saved, ipAddress: input.ipAddress,
        }, { dispatch: false });
      }
    };
    const provision = async (person: UserPlan) => {
      const found = await candidate(tx, person.email, org, true);
      const identity = await provisionDronaIdentity(tx, found.email, found.target, {
        actorId: input.actorId, reference: `admin:${app}-excel-import`, moduleValue: found.target.moduleValue ?? undefined,
      });
      return { found, identity };
    };
    // Rollback-only preflight runs the SAME identity/link/project validations as manual Add.
    // Each savepoint is reverted even on success; collect every user's errors before applying anything.
    for (const person of plan.users) {
      await tx.execute(sql`SAVEPOINT audit_import_preflight`);
      try {
        const { identity } = await provision(person);
        await checkAssignments(person, identity.id, false);
      } catch (error) {
        errors.push(...person.rows.map(row => ({ row, message: safeMessage(error) })));
      } finally {
        await tx.execute(sql`ROLLBACK TO SAVEPOINT audit_import_preflight`);
        await tx.execute(sql`RELEASE SAVEPOINT audit_import_preflight`);
      }
    }
    if (errors.length) throw new AuditImportRejected(errors);
    let assignmentCount = 0;
    for (const person of plan.users) {
      try {
        // Revalidate source eligibility at apply time; any race/failure aborts the complete file.
        const { found, identity } = await provision(person);
        // Keep profile changes serialized with other writes to this existing identity.
        await tx.select({ id: users.id }).from(users).where(eq(users.id, identity.id)).for("update");
        await checkAssignments(person, identity.id, true);
        if (person.designation) {
          await tx.update(users).set({ designation: person.designation, updatedAt: new Date() }).where(
            and(eq(users.id, identity.id), eq(users.organizationId, org)));
        }
        await writeAuditLog(tx, app, {
          organizationId: org, actorId: input.actorId, action: "add_drona_user",
          entityType: "user", entityId: identity.id,
          after: { externalUserId: found.externalUserId, alreadyPresent: found.alreadyPresent,
            source: `${app}_excel_import`, rows: person.rows }, ipAddress: input.ipAddress,
        }, { dispatch: false });
        assignmentCount += person.assignments.length;
      } catch (error) {
        throw new AuditImportRejected(person.rows.map(row => ({ row, message: safeMessage(error) })));
      }
    }
    return { imported: true, userCount: plan.users.length, assignmentCount, errors: [] };
  });
}
