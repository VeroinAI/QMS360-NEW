export function isRepeatableAuditPlanActivity(section: string): boolean {
  return section.trim().toLocaleUpperCase() === "OTHERS";
}

export function duplicateAuditPlanActivitySections(sections: readonly string[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const section of sections) {
    const normalized = section.trim().toLocaleLowerCase();
    if (!normalized || isRepeatableAuditPlanActivity(section)) continue;
    if (seen.has(normalized)) duplicates.add(normalized);
    seen.add(normalized);
  }
  return [...duplicates];
}
