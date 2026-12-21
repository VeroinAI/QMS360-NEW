export type ParticipantContext = { projectIds: string[]; process?: boolean; departmentId?: string | null };
type Assignment = { projectIds: string[] | null; businessUnitIds: string[] | null; departmentIds: string[] | null };

/** Process Audit team membership requires an owner grant for its department,
 * or an organization-wide Audit assignment. Other participant lists are unchanged. */
export function processTeamAssignmentMatches(row: Assignment, departmentId: string | null | undefined, owner: boolean): boolean {
  const organizationWide = !row.projectIds?.length && !row.departmentIds?.length && !row.businessUnitIds?.length;
  return organizationWide || !!departmentId && owner && !!row.departmentIds?.includes(departmentId);
}

/** Evaluate each qualifying Audit assignment independently; never union unrelated grants. */
export function participantAssignmentMatches(row: Assignment, context?: ParticipantContext): boolean {
  if (!context) return false;
  const projects = row.projectIds ?? [], departments = row.departmentIds ?? [];
  const organizationWide = !projects.length && !departments.length && !row.businessUnitIds?.length;
  if (context.process) {
    // Preserve legacy project-role Process participation, but not department-only widening.
    return organizationWide || projects.length > 0 || !!context.departmentId && departments.includes(context.departmentId);
  }
  return context.projectIds.length > 0 && (organizationWide || context.projectIds.every(id => projects.includes(id)));
}

/** Unlike legacy Process participants, an Auditee cannot qualify via another project's assignment. */
export function auditeeAssignmentMatches(row: Assignment, context?: ParticipantContext): boolean {
  if (!context?.process) return participantAssignmentMatches(row, context);
  return !!context.departmentId && processTeamAssignmentMatches(row, context.departmentId, true);
}

/** Opening/Closing Meeting attendees must be linked to the audit's selected
 * project (for Product / project audits) or department (for Process audits),
 * or hold an organization-wide Audit assignment. */
export function meetingAttendeeAssignmentMatches(row: Assignment, context?: ParticipantContext): boolean {
  if (!context) return false;
  const projects = row.projectIds ?? [];
  const departments = row.departmentIds ?? [];
  const organizationWide = !projects.length && !departments.length && !row.businessUnitIds?.length;
  if (context.process) {
    return organizationWide || (!!context.departmentId && departments.includes(context.departmentId));
  }
  return context.projectIds.length > 0 && (organizationWide || context.projectIds.every(id => projects.includes(id)));
}

/** Process / Product Owner for an Audit Schedule must be linked to the audit's selected
 * project (for project audits) or department (for process audits), or hold an
 * organization-wide Audit assignment. */
export function processOwnerAssignmentMatches(row: Assignment, context?: ParticipantContext): boolean {
  if (!context) return false;
  const projects = row.projectIds ?? [];
  const departments = row.departmentIds ?? [];
  const organizationWide = !projects.length && !departments.length && !row.businessUnitIds?.length;
  if (organizationWide) return true;
  if (context.process) {
    return !!context.departmentId && departments.includes(context.departmentId);
  }
  return context.projectIds.length > 0 && context.projectIds.every(id => projects.includes(id));
}

export function auditPlanAuditeeSelectionError(
  ids: readonly string[], leadId: string, teamIds: readonly string[], eligible: ReadonlySet<string>,
): string | null {
  if (!ids.length) return "Select at least one Auditee.";
  const auditors = new Set([leadId, ...teamIds]);
  if (ids.some(id => auditors.has(id))) return "The Lead / Internal Auditor and Audit Team members cannot be selected as Auditees.";
  return ids.some(id => !eligible.has(id)) ? "Select active Auditees eligible for the linked audit's project or department." : null;
}
