import type { AuditDronaImportRow, AuditDronaImportError } from "@workspace/api-zod";

export type ScopeType = "organization" | "project" | "department";
export type Choice = { id: string; name: string; code?: string };
export type AssignmentPlan = { roleId: string; scope: ScopeType; ids: string[]; rows: number[] };
export type UserPlan = { email: string; designation: string; rows: number[]; assignments: AssignmentPlan[] };
const scopes: Record<string, ScopeType> = {
  "Organization-wide": "organization", "Selected projects": "project", "Selected departments": "department",
};

/** Resolve only current, organization-owned master choices; do not trust Excel validation. */
export function planAuditImport(rows: AuditDronaImportRow[], masters: {
  roles: Choice[]; projects: Choice[]; departments: Choice[];
}) {
  const errors: AuditDronaImportError[] = [];
  const people = new Map<string, UserPlan>();
  const seenRows = new Set<number>();
  const add = (row: number, message: string) => errors.push({ row, message });
  const match = (choices: Choice[], value: string, row: number, label: string, coded: boolean) => {
    const found = choices.filter(choice => (coded
      ? `${choice.name}${choice.code ? ` (${choice.code})` : ""}` : choice.name).trim() === value);
    if (found.length !== 1) {
      add(row, `${label} "${value}" is ${found.length ? "ambiguous" : "not an active available choice"}. Download a fresh template.`);
      return undefined;
    }
    return found[0]!.id;
  };
  for (const input of rows) {
    const { row } = input;
    if (!Number.isInteger(row) || seenRows.has(row)) add(row, "Excel row numbers must be distinct integers.");
    seenRows.add(row);
    const email = input.email.trim().toLowerCase();
    const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    if (!validEmail) add(row, "Email from Drona must be a valid email address.");
    const roleId = match(masters.roles, input.role.trim(), row, "Role", false);
    const scope = scopes[input.accessScope.trim()];
    if (!scope) add(row, "Access Scope must be Organization-wide, Selected projects or Selected departments.");
    const selection = input.departmentProject.trim();
    let scopeId: string | undefined;
    if (scope === "organization" && selection) add(row, "Department / Project must be blank for Organization-wide access.");
    else if (scope && scope !== "organization") {
      scopeId = match(scope === "project" ? masters.projects : masters.departments, selection, row,
        scope === "project" ? "Project" : "Department", true);
    }
    if (!validEmail) continue;
    let person = people.get(email);
    if (!person) {
      person = { email, designation: "", rows: [], assignments: [] };
      people.set(email, person);
    }
    person.rows.push(row);
    const designation = input.designation.trim();
    if (designation && person.designation && person.designation !== designation) {
      for (const affected of person.rows) add(affected, "Conflicting Designation values for the same user.");
    } else if (designation) person.designation = designation;
    if (!roleId || !scope || (scope !== "organization" && !scopeId)) continue;
    let assignment = person.assignments.find(item => item.roleId === roleId);
    if (!assignment) {
      assignment = { roleId, scope, rows: [], ids: [] };
      person.assignments.push(assignment);
    }
    assignment.rows.push(row);
    if (assignment.scope !== scope) {
      for (const affected of assignment.rows) add(affected, "The same user and role must use one Access Scope type throughout the file.");
    }
    if (scopeId && !assignment.ids.includes(scopeId)) assignment.ids.push(scopeId);
  }
  return { users: [...people.values()], errors };
}

/** Additive only: never silently widen or replace an existing scope type. */
export function mergeAuditAssignment(plan: AssignmentPlan, existing?: {
  projectIds: string[]; departmentIds: string[]; businessUnitIds: string[];
}) {
  if (existing) {
    const current: ScopeType = existing.departmentIds.length ? "department"
      : existing.projectIds.length ? "project" : "organization";
    if (existing.businessUnitIds.length || (existing.projectIds.length && existing.departmentIds.length)
      || current !== plan.scope) throw new Error("Access Scope conflicts with the existing role assignment. Use the same scope type or change it manually first.");
  }
  return {
    projectIds: plan.scope === "project" ? [...new Set([...(existing?.projectIds ?? []), ...plan.ids])] : [],
    departmentIds: plan.scope === "department" ? [...new Set([...(existing?.departmentIds ?? []), ...plan.ids])] : [],
    businessUnitIds: [] as string[],
  };
}
