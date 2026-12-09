import { describe, expect, it } from "vitest";
import { directorAssignmentCutovers } from "./audit-director-assignment-timeline";

describe("QA/QC Director assignment cutovers", () => {
  it("ends the existing director the day before a replacement takes effect", () => {
    expect(directorAssignmentCutovers([
      { id: "current", effectiveFrom: "2024-03-01" },
    ], "2026-12-10")).toEqual({
      ok: true,
      cutovers: [{ id: "current", effectiveTo: "2026-12-09" }],
    });
  });

  it("allows a future assignment without overlapping the current one", () => {
    expect(directorAssignmentCutovers([
      { id: "current", effectiveFrom: "2024-03-01" },
    ], "2027-01-01")).toEqual({
      ok: true,
      cutovers: [{ id: "current", effectiveTo: "2026-12-31" }],
    });
  });

  it("rejects assignments that would replace a same-day or future record", () => {
    expect(directorAssignmentCutovers([
      { id: "future", effectiveFrom: "2027-01-01" },
    ], "2026-12-10").ok).toBe(false);
    expect(directorAssignmentCutovers([
      { id: "same-day", effectiveFrom: "2026-12-10" },
    ], "2026-12-10").ok).toBe(false);
  });
});
