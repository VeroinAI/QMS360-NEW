import { describe, expect, it } from "vitest";
import { reportApprovalSummary, type AuditReportApprovalState } from "./audit-report-approval";

const state: AuditReportApprovalState = {
  status: "Pending approval",
  steps: [{ level: 1, roleIds: ["role"], approvers: [{ id: "reviewer", name: "Reviewer", email: "reviewer@example.test" }] }],
  index: 0, submittedById: "creator", submittedAt: "2026-01-01T00:00:00.000Z",
  history: [{ decision: "approve", userId: "prior", userName: "Prior reviewer", userEmail: "prior@example.test", level: 1, remarks: "", at: "2026-01-02T00:00:00.000Z" }],
};

describe("Audit report approval display summaries", () => {
  it("keeps emails out of default summaries used by report output", () => {
    const summary = reportApprovalSummary(state);
    expect(summary.pendingApprovers[0]).toEqual({ id: "reviewer", name: "Reviewer" });
    expect(summary.history[0]).not.toHaveProperty("userEmail");
  });

  it("includes emails for the Audit screen", () => {
    const summary = reportApprovalSummary(state, false, true);
    expect(summary.pendingApprovers[0]).toEqual({ id: "reviewer", name: "Reviewer", email: "reviewer@example.test" });
    expect((summary.history[0] as { userEmail?: string | null } | undefined)?.userEmail).toBe("prior@example.test");
  });
});
