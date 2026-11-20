export type AuditPostApprovalAddition = {
  addedAt: string;
  addedBy: string | null;
  scheduleApprovedAt: string | null;
};

type Snapshot = { workflowState?: string; updatedAt?: unknown; createdAt?: unknown; status?: unknown; _auditContext?: { actorName?: string } };
type Event = { action: string; createdAt: Date; before: unknown; after: unknown };

export function snapshotIso(value: unknown): string | null {
  if (!(value instanceof Date) && typeof value !== "string") return null;
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) ? date.toISOString() : null;
}

// Use the time of the recorded transition, not a transaction or log timestamp
// that may precede the moment the programme lock was acquired.
export function scheduleApprovalAt(events: Event[], before?: string): string | null {
  let latest: { at: string; approved: boolean } | undefined;
  for (const event of events) {
    const prior = event.before as Snapshot | null;
    const next = event.after as Snapshot | null;
    if (!next?.workflowState || prior?.workflowState === next.workflowState) continue;
    const at = snapshotIso(next.updatedAt) ?? snapshotIso(event.createdAt);
    if (!at || (before && at >= before) || (latest && at < latest.at)) continue;
    latest = { at, approved: event.action === "approve" && prior?.workflowState === "submitted" && next.workflowState === "approved" };
  }
  return latest?.approved ? latest.at : null;
}

export function historicalPostApprovalAddition(creation: Event | undefined, parentId: string, events: Event[]): AuditPostApprovalAddition | undefined {
  const saved = creation?.after as Snapshot | null;
  if (creation?.action !== "create" || saved?.workflowState !== "approved" || typeof saved.status !== "string") return;
  try {
    if (JSON.parse(saved.status)?.parentId !== parentId) return;
  } catch { return; }
  const addedAt = snapshotIso(saved.createdAt);
  const scheduleApprovedAt = addedAt ? scheduleApprovalAt(events, addedAt) : null;
  if (!addedAt || !scheduleApprovedAt) return;
  const actorName = saved._auditContext?.actorName;
  return { addedAt, addedBy: typeof actorName === "string" ? actorName.trim() || null : null, scheduleApprovedAt };
}
