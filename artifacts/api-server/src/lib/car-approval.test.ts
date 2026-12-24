import { describe, expect, it } from "vitest";
import { carApprovalSummary, type CarApprovalState } from "./car-approval";

const state: CarApprovalState = {
  status: "Pending approval", steps: [{ level: 1, roleIds: ["role"], approvers: [] }], index: 0,
  submittedById: "creator", submittedAt: "2026-01-01T00:00:00.000Z",
  history: [{ decision: "accept", userId: "reviewer", userName: "Reviewer", userEmail: "reviewer@example.test",
    level: 1, remarks: "", at: "2026-01-02T00:00:00.000Z" }],
  cycle: 1, reviewers: [],
};

describe("CAR approval display summaries", () => {
  it("does not add emails to default summaries used by generated reports", () => {
    expect(carApprovalSummary(state).history[0]).not.toHaveProperty("userEmail");
  });
});
