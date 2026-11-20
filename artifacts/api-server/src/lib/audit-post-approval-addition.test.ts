import { describe, expect, it } from "vitest";
import { historicalPostApprovalAddition } from "./audit-post-approval-addition";

const at = (day: number) => `2026-11-${String(day).padStart(2, "0")}T00:00:00.000Z`;
function transition(action: string, day: number, from: string, to: string) {
  return { action, createdAt: new Date(at(day)), before: { workflowState: from }, after: { workflowState: to, updatedAt: at(day) } };
}
function creation(day: number, state = "approved") {
  return { action: "create", createdAt: new Date(at(day)), before: null, after: {
    workflowState: state, createdAt: at(day), status: '{"parentId":"schedule"}', _auditContext: { actorName: "Audit user" },
  } };
}

describe("historical additions to an approved Audit Schedule", () => {
  const history = [
    transition("submit", 1, "draft", "submitted"),
    transition("approve", 2, "submitted", "submitted"),
    transition("approve", 4, "submitted", "approved"),
    transition("resubmit", 8, "approved", "submitted"),
    transition("approve", 12, "submitted", "approved"),
  ];

  it("retains the approval in place when the audit was first added", () => {
    expect(historicalPostApprovalAddition(creation(6), "schedule", history)).toEqual({
      addedAt: at(6), addedBy: "Audit user", scheduleApprovedAt: at(4),
    });
    expect(historicalPostApprovalAddition(creation(14), "schedule", history)?.scheduleApprovedAt).toBe(at(12));
  });

  it("does not infer a late addition from a draft, an intermediate approval, an unrelated schedule, or missing events", () => {
    for (const [event, parent, events] of [
      [creation(3), "schedule", history],
      [creation(10), "schedule", history],
      [creation(6, "draft"), "schedule", history],
      [creation(6), "different-schedule", history],
      [creation(6), "schedule", []],
      [undefined, "schedule", history],
    ] as const) {
      expect(historicalPostApprovalAddition(event, parent, [...events])).toBeUndefined();
    }
  });
});
