import { describe, expect, it } from "vitest";
import { checklistQuestionValidationError } from "./checklist-question-validation";

const groups = ["GRP-01", "GRP-02"];
const areas = ["design_engg", "procurement"];

describe("Audit Checklist Question Master validation", () => {
  it("accepts valid question fields within all character limits", () => {
    expect(checklistQuestionValidationError({
      questionNo: "Q-001",
      checklistGroupCode: "GRP-01",
      auditArea: "design_engg",
      section: "A".repeat(100),
      clauseRef: "B".repeat(50),
      questionText: "C".repeat(1500),
      sequence: 10,
    }, groups, areas)).toBeNull();
  });

  it("requires Question No., active Checklist Group, and active Audit Area", () => {
    expect(checklistQuestionValidationError({
      questionNo: "   ", checklistGroupCode: "GRP-01", auditArea: "design_engg",
    }, groups, areas)).toBe("Question No. is required");
    expect(checklistQuestionValidationError({
      questionNo: "Q-001", checklistGroupCode: "", auditArea: "design_engg",
    }, groups, areas)).toBe("Select a Checklist Group");
    expect(checklistQuestionValidationError({
      questionNo: "Q-001", checklistGroupCode: "GRP-99", auditArea: "design_engg",
    }, groups, areas)).toBe("Select an active Checklist Group from Audit Checklist Group Master");
    expect(checklistQuestionValidationError({
      questionNo: "Q-001", checklistGroupCode: "GRP-01", auditArea: "",
    }, groups, areas)).toBe("Select an Audit Area");
    expect(checklistQuestionValidationError({
      questionNo: "Q-001", checklistGroupCode: "GRP-01", auditArea: "retired",
    }, groups, areas)).toBe("Select an active Audit Area from Audit Area master data");
  });

  it("enforces max lengths on Section (100), Clause_Ref (50), and Question text (1500) and integer Sequence", () => {
    expect(checklistQuestionValidationError({
      questionNo: "Q-001", checklistGroupCode: "GRP-01", auditArea: "design_engg", section: "A".repeat(101),
    }, groups, areas)).toBe("Section must be 100 characters or fewer");
    expect(checklistQuestionValidationError({
      questionNo: "Q-001", checklistGroupCode: "GRP-01", auditArea: "design_engg", clauseRef: "B".repeat(51),
    }, groups, areas)).toBe("Clause_Ref must be 50 characters or fewer");
    expect(checklistQuestionValidationError({
      questionNo: "Q-001", checklistGroupCode: "GRP-01", auditArea: "design_engg", questionText: "C".repeat(1501),
    }, groups, areas)).toBe("Question text must be 1500 characters or fewer");
    expect(checklistQuestionValidationError({
      questionNo: "Q-001", checklistGroupCode: "GRP-01", auditArea: "design_engg", sequence: 1.5,
    }, groups, areas)).toBe("Sequence must be a whole number");
  });
});
