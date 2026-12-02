import { describe, expect, it } from "vitest";
import { participantAssignmentMatches } from "./audit-participant-scope";

describe("Audit participant project scope", () => {
  it("includes project-matched and truly organization-wide assignments only", () => {
    const context = { projectIds: ["project-1"] };
    expect(participantAssignmentMatches({
      projectIds: ["project-1"], businessUnitIds: [], departmentIds: [],
    }, context)).toBe(true);
    expect(participantAssignmentMatches({
      projectIds: [], businessUnitIds: [], departmentIds: [],
    }, context)).toBe(true);
    expect(participantAssignmentMatches({
      projectIds: ["project-2"], businessUnitIds: [], departmentIds: [],
    }, context)).toBe(false);
    expect(participantAssignmentMatches({
      projectIds: [], businessUnitIds: ["business-unit-1"], departmentIds: [],
    }, context)).toBe(false);
    expect(participantAssignmentMatches({
      projectIds: [], businessUnitIds: [], departmentIds: ["department-1"],
    }, context)).toBe(false);
  });

  it("preserves the existing department and project-role rules for Process audits", () => {
    const context = { projectIds: [], process: true, departmentId: "department-1" };
    expect(participantAssignmentMatches({
      projectIds: [], businessUnitIds: [], departmentIds: ["department-1"],
    }, context)).toBe(true);
    expect(participantAssignmentMatches({
      projectIds: [], businessUnitIds: [], departmentIds: ["department-2"],
    }, context)).toBe(false);
    expect(participantAssignmentMatches({
      projectIds: ["project-2"], businessUnitIds: [], departmentIds: [],
    }, context)).toBe(true);
  });
});
