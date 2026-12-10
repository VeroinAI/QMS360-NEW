export function activityAuditTypeValidationError(
  selectedTypes: unknown,
  availableTypes: Iterable<string>,
  entityLabel = "Activity",
): string | null {
  const article = /^[aeiou]/i.test(entityLabel) ? "an" : "a";
  if (!Array.isArray(selectedTypes) || selectedTypes.length === 0 || selectedTypes.length > 200
    || selectedTypes.some(value => typeof value !== "string" || !value.trim())) {
    return `Select at least one Audit Type for this ${entityLabel}`;
  }
  if (new Set(selectedTypes).size !== selectedTypes.length) {
    return "Select each Audit Type only once";
  }
  const available = new Set(availableTypes);
  if (!available.size) {
    return `Add an active Audit Type in Audit Type Master before saving ${article} ${entityLabel}`;
  }
  if (selectedTypes.some(value => !available.has(value as string))) {
    return "Select only active values from Audit Type Master";
  }
  return null;
}
