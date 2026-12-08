import type { AuditPlanActivity } from "@workspace/api-client-react";
import { auditActivityAuditeeIds, isRepeatableAuditPlanActivity } from "@workspace/field-controls";

export type ActivityMasterOption = {
  value: string;
  label: string;
  metadata?: Record<string, unknown>;
};

export function newPlanActivity(): AuditPlanActivity {
  return {
    id: crypto.randomUUID(), section: "", remarks: "", auditeeId: "",
  };
}

export function activitiesForAuditTypes<T extends ActivityMasterOption>(
  options: readonly T[],
  auditTypes: readonly string[],
): T[] {
  const selectedTypes = new Set(auditTypes);
  if (!selectedTypes.size) return [];
  return options.filter(option => {
    const linkedTypes = option.metadata?.auditTypeValues;
    return Array.isArray(linkedTypes) && linkedTypes.some(type => typeof type === "string" && selectedTypes.has(type));
  });
}

export function defaultPlanActivities(
  options: readonly ActivityMasterOption[],
  auditTypes: readonly string[],
): AuditPlanActivity[] {
  return activitiesForAuditTypes(options, auditTypes).flatMap(option => {
    if (isRepeatableAuditPlanActivity(option.value)) return [];
    return [{
      ...newPlanActivity(),
      section: option.value,
      remarks: typeof option.metadata?.activityDefaultRemarks === "string" ? option.metadata.activityDefaultRemarks : "",
    }];
  });
}

export function pruneActivityAuditees(
  rows: AuditPlanActivity[], allowedPlanAuditees: readonly string[],
): AuditPlanActivity[] {
  const allowed = new Set(allowedPlanAuditees);
  return rows.map(row => {
    const selected = auditActivityAuditeeIds(row);
    const nextSelected = selected.filter(id => allowed.has(id));
    if (nextSelected.length === selected.length) return row;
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