/** Lead / Internal Auditor and Audit Team are separate participant selections. */
export function auditTeamWithoutLead(teamMemberIds: readonly string[], leadAuditorId: string): string[] {
  return teamMemberIds.filter(id => id !== leadAuditorId);
}

export function withoutAuditTeam<T>(entries: readonly T[], leadId: string, teamIds: readonly string[], idFor: (entry: T) => string): T[] {
  const excluded = new Set([leadId, ...teamIds]);
  return entries.filter(entry => !excluded.has(idFor(entry)));
}
