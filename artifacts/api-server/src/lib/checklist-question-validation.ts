export interface ChecklistQuestionValidationInput {
  questionNo?: string;
  checklistGroupCode?: unknown;
  auditArea?: unknown;
  section?: unknown;
  clauseRef?: unknown;
  questionText?: unknown;
  sequence?: unknown;
}

export function checklistQuestionValidationError(
  input: ChecklistQuestionValidationInput,
  availableChecklistGroups: readonly string[],
  availableAuditAreas: readonly string[],
): string | null {
  if (input.questionNo !== undefined && !input.questionNo.trim()) {
    return "Question No. is required";
  }

  const groupCode = typeof input.checklistGroupCode === "string" ? input.checklistGroupCode.trim() : "";
  if (!groupCode) {
    return "Select a Checklist Group";
  }
  if (!availableChecklistGroups.length) {
    return "Add an active Checklist Group in Audit Checklist Group Master before saving a question";
  }
  if (!availableChecklistGroups.includes(groupCode)) {
    return "Select an active Checklist Group from Audit Checklist Group Master";
  }

  const auditArea = typeof input.auditArea === "string" ? input.auditArea.trim() : "";
  if (!auditArea) {
    return "Select an Audit Area";
  }
  if (!availableAuditAreas.length) {
    return "Add an active Audit Area in Audit Area master data before saving a question";
  }
  if (!availableAuditAreas.includes(auditArea)) {
    return "Select an active Audit Area from Audit Area master data";
  }

  if (input.section !== undefined && input.section !== null) {
    if (typeof input.section !== "string") return "Section must be text";
    if (input.section.trim().length > 100) return "Section must be 100 characters or fewer";
  }

  if (input.clauseRef !== undefined && input.clauseRef !== null) {
    if (typeof input.clauseRef !== "string") return "Clause_Ref must be text";
    if (input.clauseRef.trim().length > 50) return "Clause_Ref must be 50 characters or fewer";
  }

  if (input.questionText !== undefined && input.questionText !== null) {
    if (typeof input.questionText !== "string") return "Question text must be text";
    if (input.questionText.trim().length > 1500) return "Question text must be 1500 characters or fewer";
  }

  if (input.sequence !== undefined && input.sequence !== null) {
    if (typeof input.sequence !== "number" || !Number.isInteger(input.sequence)) {
      return "Sequence must be a whole number";
    }
  }

  return null;
}
