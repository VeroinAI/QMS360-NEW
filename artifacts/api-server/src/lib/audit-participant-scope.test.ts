import { describe, expect, it } from "vitest";
import { meetingAttendeeAssignmentMatches, participantAssignmentMatches, processOwnerAssignmentMatches } from "./audit-participant-scope";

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

  it("scopes Process / Product Owner to the selected project or department, or organization-wide assignments", () => {
    const projectCtx = { projectIds: ["project-b"] };
    expect(processOwnerAssignmentMatches({ projectIds: ["project-b"], businessUnitIds: [], departmentIds: [] }, projectCtx)).toBe(true);
    expect(processOwnerAssignmentMatches({ projectIds: [], businessUnitIds: [], departmentIds: [] }, projectCtx)).toBe(true);
    expect(processOwnerAssignmentMatches({ projectIds: ["project-a"], businessUnitIds: [], departmentIds: [] }, projectCtx)).toBe(false);
    expect(processOwnerAssignmentMatches({ projectIds: [], businessUnitIds: [], departmentIds: ["dept-1"] }, projectCtx)).toBe(false);
    expect(processOwnerAssignmentMatches({ projectIds: [], businessUnitIds: ["bu-1"], departmentIds: [] }, projectCtx)).toBe(false);

    const deptCtx = { projectIds: [], process: true, departmentId: "dept-1" };
    expect(processOwnerAssignmentMatches({ projectIds: [], businessUnitIds: [], departmentIds: ["dept-1"] }, deptCtx)).toBe(true);
    expect(processOwnerAssignmentMatches({ projectIds: [], businessUnitIds: [], departmentIds: [] }, deptCtx)).toBe(true);
    expect(processOwnerAssignmentMatches({ projectIds: [], businessUnitIds: [], departmentIds: ["dept-2"] }, deptCtx)).toBe(false);
    expect(processOwnerAssignmentMatches({ projectIds: ["project-b"], businessUnitIds: [], departmentIds: [] }, deptCtx)).toBe(false);
  });

  it("scopes Opening/Closing Meeting attendees to department-linked and organization-wide users for Process Audits", () => {
    const projectCtx = { projectIds: ["project-b"] };
    expect(meetingAttendeeAssignmentMatches({ projectIds: ["project-b"], businessUnitIds: [], departmentIds: [] }, projectCtx)).toBe(true);
    expect(meetingAttendeeAssignmentMatches({ projectIds: [], businessUnitIds: [], departmentIds: [] }, projectCtx)).toBe(true);
    expect(meetingAttendeeAssignmentMatches({ projectIds: ["project-a"], businessUnitIds: [], departmentIds: [] }, projectCtx)).toBe(false);
    expect(meetingAttendeeAssignmentMatches({ projectIds: [], businessUnitIds: [], departmentIds: ["dept-1"] }, projectCtx)).toBe(false);

    const processCtx = { projectIds: [], process: true, departmentId: "dept-1" };
    expect(meetingAttendeeAssignmentMatches({ projectIds: [], businessUnitIds: [], departmentIds: ["dept-1"] }, processCtx)).toBe(true);
    expect(meetingAttendeeAssignmentMatches({ projectIds: [], businessUnitIds: [], departmentIds: [] }, processCtx)).toBe(true);
    expect(meetingAttendeeAssignmentMatches({ projectIds: ["project-b"], businessUnitIds: [], departmentIds: [] }, processCtx)).toBe(false);
    expect(meetingAttendeeAssignmentMatches({ projectIds: [], businessUnitIds: [], departmentIds: ["dept-2"] }, processCtx)).toBe(false);
    expect(meetingAttendeeAssignmentMatches({ projectIds: [], businessUnitIds: ["bu-1"], departmentIds: [] }, processCtx)).toBe(false);
  });
});
