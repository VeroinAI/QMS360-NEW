export type MasterChecklistGroupRow = {
  id: string;
  value: string; // Group Code
  label: string; // Checklist Group name
  active: boolean;
  status: string;
  metadata?: Record<string, unknown> | null;
};

export type MasterChecklistQuestionRow = {
  id: string;
  value: string; // Question Number
  label: string; // Fallback Question Text
  sortOrder: number;
  active: boolean;
  status: string;
  metadata?: Record<string, unknown> | null;
};

export type AuditTypeOption = {
  value: string;
  label: string;
};

export type MatchedChecklistGroup = {
  id: string;
  code: string;
  name: string;
  auditTypes: string[];
  activeQuestionCount: number;
};

export const CHECKLIST_YES_NO_NA_VALUES = ["Yes", "No", "NA"] as const;
export type ChecklistYesNoNa = (typeof CHECKLIST_YES_NO_NA_VALUES)[number];
export const RISK_EXEMPT_AUDIT_FINDINGS = new Set(["Not applicable", "Good Practices"]);

export function isRiskExemptAuditFinding(finding?: string | null): boolean {
  return typeof finding === "string" && RISK_EXEMPT_AUDIT_FINDINGS.has(finding.trim());
}

const AUDIT_FINDINGS_BY_ANSWER: Record<string, ReadonlySet<string>> = {
  Yes: RISK_EXEMPT_AUDIT_FINDINGS,
  No: new Set(["Minor NC", "Moderate NC", "Major NC", "OFI"]),
};

/** A blank finding, or an unanswered / NA question, is not restricted. */
export function isAuditFindingAllowed(yesNoNa: unknown, finding: unknown): boolean {
  const value = String(finding ?? "").trim();
  const allowed = AUDIT_FINDINGS_BY_ANSWER[String(yesNoNa ?? "")];
  return !value || !allowed || allowed.has(value);
}

/** Null when valid. Unchanged historical combinations remain editable. */
export function auditFindingAnswerError(previous: Record<string, any>, next: Record<string, any>): string | null {
  const before = String(previous.auditFinding ?? previous.result ?? "").trim();
  const after = String((next.auditFinding !== undefined ? next.auditFinding : next.result) ?? "").trim();
  const unchanged = before === after && (previous.yesNoNa ?? null) === (next.yesNoNa ?? null);
  if (unchanged || isAuditFindingAllowed(next.yesNoNa, after)) return null;
  return next.yesNoNa === "Yes"
    ? "When Yes/No/NA is Yes, Audit Findings must be Good Practices or Not applicable"
    : "When Yes/No/NA is No, Audit Findings must be Minor NC, Moderate NC, Major NC or OFI";
}

export function isFindingsTabAuditFinding(finding?: string | null): boolean {
  return typeof finding === "string" && Boolean(finding.trim()) && !isRiskExemptAuditFinding(finding);
}

/**
 * Automatically maintains findingDate when a checklist item's Audit Findings changes:
 * - Set or changed to a Findings-tab value (e.g. Minor NC, Major NC, Moderate NC, OFI): set to todayIso.
 * - Changed to a non-Findings value (blank, Not applicable, Good Practices): clear to null.
 * - Unchanged Findings-tab value: preserve existing findingDate.
 */
export function syncChecklistFindingDate(
  previous: Record<string, any>,
  next: Record<string, any>,
  todayIso: string,
): Record<string, any> {
  const prevFinding = String(previous.auditFinding ?? previous.result ?? "").trim();
  const nextFinding = String(next.auditFinding ?? next.result ?? "").trim();
  if (!isFindingsTabAuditFinding(nextFinding)) {
    return next.findingDate !== undefined && next.findingDate !== null
      ? { ...next, findingDate: null }
      : { ...next, findingDate: null };
  }
  if (nextFinding.toLowerCase() !== prevFinding.toLowerCase()) {
    return { ...next, findingDate: todayIso };
  }
  return next;
}

export function applyChecklistFieldRules(
  previous: Record<string, any>,
  patch: Record<string, any>,
): { ok: true; next: Record<string, any> } | { ok: false; message: string } {
  const prevYesNoNa = previous.yesNoNa ?? null;
  const nextYesNoNa = patch.yesNoNa !== undefined ? patch.yesNoNa : prevYesNoNa;

  const sameString = (a: unknown, b: unknown) => (String(a ?? "").trim() || null) === (String(b ?? "").trim() || null);
  const sameEvidence = (a: unknown, b: unknown) => {
    const arrA = Array.isArray(a) ? a.map(String) : [];
    const arrB = Array.isArray(b) ? b.map(String) : [];
    return arrA.length === arrB.length && arrA.every((value, index) => value === arrB[index]);
  };

  if (prevYesNoNa === "NA" && nextYesNoNa === "NA") {
    const modifiedLockedField =
      (patch.description !== undefined && !sameString(patch.description, previous.description ?? previous.notes)) ||
      (patch.auditFinding !== undefined && !sameString(patch.auditFinding, previous.auditFinding)) ||
      (patch.riskLevel !== undefined && !sameString(patch.riskLevel, previous.riskLevel)) ||
      (patch.evidenceIds !== undefined && !sameEvidence(patch.evidenceIds, previous.evidenceIds));
    if (modifiedLockedField) {
      return {
        ok: false,
        message: "Description, Audit Findings, Risk Level, and Evidence cannot be modified when Yes/No/NA is NA",
      };
    }
  }

  const next: Record<string, any> = { ...previous, ...patch };
  // Clearing a finding because the answer changed must also drop its legacy copy.
  if (patch.auditFinding === null && nextYesNoNa !== prevYesNoNa && next.result) next.result = null;
  const answerError = auditFindingAnswerError(previous, next);
  if (answerError) return { ok: false, message: answerError };
  if (nextYesNoNa !== "NA") {
    if (isRiskExemptAuditFinding(next.auditFinding)) {
      next.riskLevel = null;
    } else if (typeof next.auditFinding === "string" && next.auditFinding.trim() && !next.riskLevel) {
      return {
        ok: false,
        message: "Risk Level is required when Audit Findings is entered (except Not applicable and Good Practices)",
      };
    }
  }
  return { ok: true, next };
}

const compareNatural = (a: string, b: string) =>
  a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });

const norm = (value: unknown) => String(value ?? "").trim().toLowerCase();

export function normalizeAuditTypes(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return [...new Set(raw.map(v => String(v ?? "").trim()).filter(Boolean))];
  }
  if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return [...new Set(parsed.map(v => String(v ?? "").trim()).filter(Boolean))];
      }
    } catch {
      return [raw.trim()];
    }
  }
  return [];
}

/**
 * Build a set of normalized identifiers (both value and label) for an audit's Audit Types
 * so group metadata.auditTypeValues matches regardless of whether value or label was saved.
 */
export function expandAuditTypeKeys(auditTypes: string[], masterAuditTypes: AuditTypeOption[]): Set<string> {
  const keys = new Set<string>();
  for (const entry of auditTypes) {
    const key = norm(entry);
    if (!key) continue;
    keys.add(key);
    for (const option of masterAuditTypes) {
      if (norm(option.value) === key || norm(option.label) === key) {
        if (norm(option.value)) keys.add(norm(option.value));
        if (norm(option.label)) keys.add(norm(option.label));
      }
    }
  }
  return keys;
}

export function groupAuditTypes(group: Pick<MasterChecklistGroupRow, "metadata">): string[] {
  const raw = group.metadata?.auditTypeValues;
  return Array.isArray(raw) ? raw.map(v => String(v ?? "").trim()).filter(Boolean) : [];
}

export function filterChecklistGroupsByAuditTypes(
  groups: MasterChecklistGroupRow[],
  questions: MasterChecklistQuestionRow[],
  auditTypes: string[],
  masterAuditTypes: AuditTypeOption[],
): MatchedChecklistGroup[] {
  const allowedKeys = expandAuditTypeKeys(auditTypes, masterAuditTypes);
  if (!allowedKeys.size) return [];

  const activeCountByGroupCode = new Map<string, number>();
  for (const question of questions) {
    if (!question.active || norm(question.status) !== "active") continue;
    const code = norm(question.metadata?.checklistGroupCode);
    if (!code) continue;
    activeCountByGroupCode.set(code, (activeCountByGroupCode.get(code) ?? 0) + 1);
  }

  return groups
    .filter(group => {
      if (!group.active || norm(group.status) !== "active") return false;
      const types = groupAuditTypes(group);
      return types.some(type => allowedKeys.has(norm(type)));
    })
    .map(group => ({
      id: group.id,
      code: group.value,
      name: group.label,
      auditTypes: groupAuditTypes(group),
      activeQuestionCount: activeCountByGroupCode.get(norm(group.value)) ?? 0,
    }))
    .sort((a, b) => compareNatural(a.code, b.code) || compareNatural(a.name, b.name));
}

export function buildImportedChecklistItems(
  existingChecklist: Array<Record<string, any>>,
  selectedGroups: MatchedChecklistGroup[],
  questions: MasterChecklistQuestionRow[],
  createId: () => string,
): {
  checklist: Array<Record<string, any>>;
  importedCount: number;
  skippedCount: number;
} {
  const groupByCode = new Map(selectedGroups.map(group => [norm(group.code), group]));
  const existingKeys = new Set<string>();
  for (const item of existingChecklist) {
    if (item.masterQuestionId) existingKeys.add(`id:${item.masterQuestionId}`);
    if (item.checklistGroupCode && item.questionNumber) {
      existingKeys.add(`code:${norm(item.checklistGroupCode)}\0${norm(item.questionNumber)}`);
    }
  }

  const matchingQuestions = questions
    .filter(question => {
      if (!question.active || norm(question.status) !== "active") return false;
      const groupCode = norm(question.metadata?.checklistGroupCode);
      return groupByCode.has(groupCode);
    })
    .sort((a, b) => {
      const codeCmp = compareNatural(
        String(a.metadata?.checklistGroupCode ?? ""),
        String(b.metadata?.checklistGroupCode ?? ""),
      );
      if (codeCmp !== 0) return codeCmp;
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
      return compareNatural(a.value, b.value);
    });

  const additions: Array<Record<string, any>> = [];
  let skippedCount = 0;

  for (const question of matchingQuestions) {
    const groupCodeKey = norm(question.metadata?.checklistGroupCode);
    const group = groupByCode.get(groupCodeKey)!;
    const idKey = `id:${question.id}`;
    const codeKey = `code:${groupCodeKey}\0${norm(question.value)}`;
    if (existingKeys.has(idKey) || existingKeys.has(codeKey)) {
      skippedCount += 1;
      continue;
    }
    existingKeys.add(idKey);
    existingKeys.add(codeKey);
    const meta = question.metadata ?? {};
    const questionText = typeof meta.questionText === "string" && meta.questionText.trim()
      ? meta.questionText.trim()
      : question.label;
    additions.push({
      id: createId(),
      masterQuestionId: question.id,
      checklistGroupCode: group.code,
      checklistGroupName: group.name,
      questionNumber: question.value,
      clause: typeof meta.clauseRef === "string" ? meta.clauseRef.trim() : "",
      auditArea: typeof meta.auditArea === "string" ? meta.auditArea.trim() : "",
      section: typeof meta.section === "string" ? meta.section.trim() : "",
      question: questionText,
      questionStatus: "Active",
      yesNoNa: null,
      description: null,
      auditFinding: null,
      riskLevel: null,
      evidenceIds: [],
    });
  }

  return {
    checklist: [...existingChecklist, ...additions],
    importedCount: additions.length,
    skippedCount,
  };
}

export function applyLiveMasterQuestionStatuses(
  checklist: Array<Record<string, any>>,
  questions: Pick<MasterChecklistQuestionRow, "id" | "value" | "active" | "status" | "metadata">[],
): Array<Record<string, any>> {
  const statusById = new Map<string, "Active" | "Inactive">();
  const statusByGroupAndNumber = new Map<string, "Active" | "Inactive">();

  for (const question of questions) {
    const liveStatus: "Active" | "Inactive" =
      question.active && norm(question.status) === "active" ? "Active" : "Inactive";
    statusById.set(question.id, liveStatus);
    const groupCode = norm(question.metadata?.checklistGroupCode);
    const questionNumber = norm(question.value);
    if (groupCode && questionNumber) {
      statusByGroupAndNumber.set(`${groupCode}\0${questionNumber}`, liveStatus);
    }
  }

  return checklist.map(item => {
    const hasMasterRef = Boolean(item.masterQuestionId || (item.checklistGroupCode && item.questionNumber));
    if (!hasMasterRef) return item;
    const byId = item.masterQuestionId ? statusById.get(String(item.masterQuestionId)) : undefined;
    const byCode = item.checklistGroupCode && item.questionNumber
      ? statusByGroupAndNumber.get(`${norm(item.checklistGroupCode)}\0${norm(item.questionNumber)}`)
      : undefined;
    const liveStatus: "Active" | "Inactive" = byId ?? byCode ?? "Inactive";
    if (item.questionStatus === liveStatus) return item;
    return { ...item, questionStatus: liveStatus };
  });
}
