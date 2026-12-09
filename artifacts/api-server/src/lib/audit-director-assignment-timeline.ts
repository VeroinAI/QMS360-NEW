type ExistingDirectorAssignment = { id: string; effectiveFrom: string };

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

function dayBefore(value: string) {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}
