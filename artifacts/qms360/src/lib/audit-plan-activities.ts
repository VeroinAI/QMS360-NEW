import type { AuditPlanActivity } from "@workspace/api-client-react";
import { auditActivityAuditeeIds, isRepeatableAuditPlanActivity } from "@workspace/field-controls";

export function newPlanActivity(auditeeIds: readonly string[] = []): AuditPlanActivity {
  const selectedAuditees = [...new Set(auditeeIds)];
  return {
    id: crypto.randomUUID(), section: "", remarks: "", auditeeId: selectedAuditees[0] ?? "",
    ...(selectedAuditees.length ? { auditeeIds: selectedAuditees } : {}),
  };
}

export function defaultPlanActivities(
  options: Array<{ value: string; label: string; metadata?: Record<string, unknown> }>,
  auditTypes: readonly string[],
  auditeeIds: readonly string[] = [],
): AuditPlanActivity[] {
  const selectedTypes = new Set(auditTypes);
  return options.flatMap(option => {
    const linkedTypes = option.metadata?.auditTypeValues;
    if (isRepeatableAuditPlanActivity(option.value) || !Array.isArray(linkedTypes)
      || !linkedTypes.some(type => typeof type === "string" && selectedTypes.has(type))) return [];
    return [{
      ...newPlanActivity(auditeeIds),
      section: option.value,
      remarks: typeof option.metadata?.activityDefaultRemarks === "string" ? option.metadata.activityDefaultRemarks : "",
    }];
  });
}

export function syncDefaultActivityAuditees(
  rows: AuditPlanActivity[], previousPlanAuditees: readonly string[], nextPlanAuditees: readonly string[],
): AuditPlanActivity[] {
  const previous = new Set(previousPlanAuditees);
  const next = new Set(nextPlanAuditees);
  const sameSelection = (first: readonly string[], second: ReadonlySet<string>) =>
    first.length === second.size && first.every(id => second.has(id));
  return rows.map(row => {
    const selected = auditActivityAuditeeIds(row);
    const nextSelected = sameSelection(selected, previous)
      ? [...next]
      : selected.filter(id => next.has(id));
    return {
      ...row,
      auditeeIds: nextSelected,
      auditeeId: nextSelected[0] ?? "",
    };
  });
}

/** Master selections copy remarks only; they must never reset entered dates or auditees. */
export function selectPlanActivity(
  rows: AuditPlanActivity[], id: string, section: string, defaultRemarks: string, remarksLocked: boolean,
): AuditPlanActivity[] {
  return rows.map(row => row.id === id
    ? { ...row, section, remarks: remarksLocked ? row.remarks : defaultRemarks }
    : row);
}