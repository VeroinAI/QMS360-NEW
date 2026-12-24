export type DirectorScopeType = "project" | "department";
export type DirectorScopeTarget = { scopeType: DirectorScopeType; scopeId: string };
type ExistingDirectorAssignment = { id: string; effectiveFrom: string };
export type ScopedExistingDirectorAssignment = ExistingDirectorAssignment & DirectorScopeTarget;

export function directorScopeKey(scopeType: DirectorScopeType, scopeId: string) {
  return `${scopeType}:${scopeId}`;
}

export function deduplicateMemoDirectors<T extends { userId: string }>(directors: T[]): T[] {
  const seen = new Set<string>();
  const unique: T[] = [];
  for (const director of directors) {
    if (seen.has(director.userId)) continue;
    seen.add(director.userId);
    unique.push(director);
  }
  return unique;
}

export function normalizeBulkDirectorScopes(scopes: DirectorScopeTarget[]): DirectorScopeTarget[] {
  const seen = new Set<string>();
  const normalized: DirectorScopeTarget[] = [];
  for (const scope of scopes) {
    const scopeId = scope.scopeId.trim();
    if (!scopeId) continue;
    const key = directorScopeKey(scope.scopeType, scopeId);
    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push({ scopeType: scope.scopeType, scopeId });
  }
  return normalized;
}

export function directorAssignmentCutovers(
  overlapping: ExistingDirectorAssignment[],
  effectiveFrom: string,
) {
  const cutovers: Array<{ id: string; effectiveTo: string }> = [];
  for (const assignment of overlapping) {
    if (assignment.effectiveFrom >= effectiveFrom) {
      return {
        ok: false as const,
        reason: "A future assignment already starts on or after this date. End or correct it before adding another director.",
      };
    }
    const effectiveTo = dayBefore(effectiveFrom);
    if (effectiveTo < assignment.effectiveFrom) {
      return {
        ok: false as const,
        reason: "This scope already has a director assignment starting on the selected date. Choose a later effective date.",
      };
    }
    cutovers.push({ id: assignment.id, effectiveTo });
  }
  return { ok: true as const, cutovers };
}

export function planBulkDirectorAssignments(
  scopes: Array<DirectorScopeTarget & { scopeName: string }>,
  overlapping: ScopedExistingDirectorAssignment[],
  effectiveFrom: string,
) {
  const overlappingByScope = new Map<string, ExistingDirectorAssignment[]>();
  for (const row of overlapping) {
    const key = directorScopeKey(row.scopeType, row.scopeId);
    const list = overlappingByScope.get(key) ?? [];
    list.push({ id: row.id, effectiveFrom: row.effectiveFrom });
    overlappingByScope.set(key, list);
  }

  const cutovers: Array<{ id: string; effectiveTo: string }> = [];
  const conflicts: Array<{ scopeType: DirectorScopeType; scopeId: string; scopeName: string; reason: string }> = [];

  for (const scope of scopes) {
    const key = directorScopeKey(scope.scopeType, scope.scopeId);
    const result = directorAssignmentCutovers(overlappingByScope.get(key) ?? [], effectiveFrom);
    if (!result.ok) {
      conflicts.push({ ...scope, reason: result.reason });
    } else {
      cutovers.push(...result.cutovers);
    }
  }

  if (conflicts.length > 0) {
    const preview = conflicts.slice(0, 5).map((conflict) => conflict.scopeName).join(", ");
    const extra = conflicts.length > 5 ? ` and ${conflicts.length - 5} more` : "";
    const reason = conflicts.length === 1
      ? `${conflicts[0]!.scopeName}: ${conflicts[0]!.reason}`
      : `Could not save bulk assignment because ${conflicts.length} scopes already have a same-day or future director assignment (${preview}${extra}). End or cancel those assignments, or choose a later effective date.`;
    return { ok: false as const, conflicts, reason };
  }

  return { ok: true as const, cutovers };
}

function dayBefore(value: string) {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}
