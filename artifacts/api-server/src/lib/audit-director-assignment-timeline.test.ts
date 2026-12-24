import { describe, expect, it } from "vitest";
import {
  deduplicateMemoDirectors,
  directorAssignmentCutovers,
  normalizeBulkDirectorScopes,
  planBulkDirectorAssignments,
} from "./audit-director-assignment-timeline";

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

  it("deduplicates mixed project and department scopes while preserving order", () => {
    expect(normalizeBulkDirectorScopes([
      { scopeType: "project", scopeId: "p-1" },
      { scopeType: "department", scopeId: "d-1" },
      { scopeType: "project", scopeId: "p-1" },
      { scopeType: "project", scopeId: "  p-2  " },
      { scopeType: "department", scopeId: "" },
    ])).toEqual([
      { scopeType: "project", scopeId: "p-1" },
      { scopeType: "department", scopeId: "d-1" },
      { scopeType: "project", scopeId: "p-2" },
    ]);
  });

  it("plans cutovers across multiple projects and departments atomically", () => {
    const plan = planBulkDirectorAssignments(
      [
        { scopeType: "project", scopeId: "p-1", scopeName: "Project Alpha" },
        { scopeType: "project", scopeId: "p-2", scopeName: "Project Beta" },
        { scopeType: "department", scopeId: "d-1", scopeName: "Quality Assurance" },
      ],
      [
        { id: "a-1", scopeType: "project", scopeId: "p-1", effectiveFrom: "2025-01-01" },
        { id: "a-2", scopeType: "department", scopeId: "d-1", effectiveFrom: "2026-06-01" },
      ],
      "2026-12-10",
    );

    expect(plan).toEqual({
      ok: true,
      cutovers: [
        { id: "a-1", effectiveTo: "2026-12-09" },
        { id: "a-2", effectiveTo: "2026-12-09" },
      ],
    });
  });

  it("reports all conflicting scopes in a bulk request instead of partially succeeding", () => {
    const plan = planBulkDirectorAssignments(
      [
        { scopeType: "project", scopeId: "p-1", scopeName: "Project Alpha" },
        { scopeType: "project", scopeId: "p-2", scopeName: "Project Beta" },
        { scopeType: "department", scopeId: "d-1", scopeName: "Engineering" },
      ],
      [
        { id: "a-1", scopeType: "project", scopeId: "p-1", effectiveFrom: "2025-01-01" },
        { id: "a-2", scopeType: "project", scopeId: "p-2", effectiveFrom: "2026-12-10" },
        { id: "a-3", scopeType: "department", scopeId: "d-1", effectiveFrom: "2027-01-15" },
      ],
      "2026-12-10",
    );

    expect(plan.ok).toBe(false);
    if (!plan.ok) {
      expect(plan.conflicts.map((conflict) => conflict.scopeName)).toEqual(["Project Beta", "Engineering"]);
      expect(plan.reason).toContain("Project Beta, Engineering");
    }
  });

  it("deduplicates repeated QA/QC Directors across multiple programme scopes while preserving order", () => {
    expect(deduplicateMemoDirectors([
      { userId: "u-1", name: "Noura Alharbi" },
      { userId: "u-2", name: "Tariq Al-Mansoor" },
      { userId: "u-1", name: "Noura Alharbi" },
    ])).toEqual([
      { userId: "u-1", name: "Noura Alharbi" },
      { userId: "u-2", name: "Tariq Al-Mansoor" },
    ]);
  });
});
