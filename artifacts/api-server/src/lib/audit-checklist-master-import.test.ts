import { describe, expect, it } from "vitest";
import {
  applyChecklistFieldRules,
  isAuditFindingAllowed,
  applyLiveMasterQuestionStatuses,
  buildImportedChecklistItems,
  filterChecklistGroupsByAuditTypes,
  syncChecklistFindingDate,
  type MasterChecklistGroupRow,
  type MasterChecklistQuestionRow,
} from "./audit-checklist-master-import";

const groups: MasterChecklistGroupRow[] = [
  { id: "g2", value: "GRP-10", label: "Engineering Controls", active: true, status: "active", metadata: { auditTypeValues: ["Quality Internal Product Audit"] } },
  { id: "g1", value: "GRP-2", label: "General Requirements", active: true, status: "active", metadata: { auditTypeValues: ["Quality Internal Product Audit", "Quality Internal Process Audit"] } },
  { id: "g3", value: "GRP-3", label: "Process Only Group", active: true, status: "active", metadata: { auditTypeValues: ["Quality Internal Process Audit"] } },
  { id: "g4", value: "GRP-4", label: "Inactive Group", active: false, status: "inactive", metadata: { auditTypeValues: ["Quality Internal Product Audit"] } },
];

const questions: MasterChecklistQuestionRow[] = [
  {
    id: "q1", value: "Q-2", label: "Fallback 2", sortOrder: 2, active: true, status: "active",
    metadata: { checklistGroupCode: "GRP-2", clauseRef: "7.1", auditArea: "QA/QC", section: "Docs", questionText: "Are documents controlled?" },
  },
  {
    id: "q2", value: "Q-1", label: "Fallback 1", sortOrder: 1, active: true, status: "active",
    metadata: { checklistGroupCode: "GRP-2", clauseRef: "4.1", auditArea: "Management", section: "Context", questionText: "Is context defined?" },
  },
  {
    id: "q3", value: "Q-3", label: "Inactive Q", sortOrder: 3, active: false, status: "inactive",
    metadata: { checklistGroupCode: "GRP-2", clauseRef: "8.1", auditArea: "QA/QC", section: "Ops", questionText: "Inactive question" },
  },
  {
    id: "q4", value: "Q-10", label: "Eng Q", sortOrder: 1, active: true, status: "active",
    metadata: { checklistGroupCode: "GRP-10", clauseRef: "8.3", auditArea: "Design", section: "Engineering", questionText: "Are design inputs reviewed?" },
  },
];

describe("Audit Checklist Master import", () => {
  it("filters active Checklist Groups by the Audit's Audit Type and sorts naturally", () => {
    const matched = filterChecklistGroupsByAuditTypes(
      groups,
      questions,
      ["Quality Internal Product Audit"],
      [{ value: "Quality Internal Product Audit", label: "Quality Internal Product Audit" }],
    );
    expect(matched.map(g => ({ code: g.code, count: g.activeQuestionCount }))).toEqual([
      { code: "GRP-2", count: 2 },
      { code: "GRP-10", count: 1 },
    ]);
  });

  it("imports only Active questions for selected groups, ordered naturally, without duplicating existing items", () => {
    const matched = filterChecklistGroupsByAuditTypes(groups, questions, ["Quality Internal Product Audit"], []);
    let seq = 0;
    const first = buildImportedChecklistItems([], matched, questions, () => `item-${++seq}`);
    expect(first.importedCount).toBe(3);
    expect(first.skippedCount).toBe(0);
    expect(first.checklist.map(row => ({
      group: row.checklistGroupCode,
      num: row.questionNumber,
      clause: row.clause,
      area: row.auditArea,
      section: row.section,
      question: row.question,
      status: row.questionStatus,
      yesNoNa: row.yesNoNa,
    }))).toEqual([
      { group: "GRP-2", num: "Q-1", clause: "4.1", area: "Management", section: "Context", question: "Is context defined?", status: "Active", yesNoNa: null },
      { group: "GRP-2", num: "Q-2", clause: "7.1", area: "QA/QC", section: "Docs", question: "Are documents controlled?", status: "Active", yesNoNa: null },
      { group: "GRP-10", num: "Q-10", clause: "8.3", area: "Design", section: "Engineering", question: "Are design inputs reviewed?", status: "Active", yesNoNa: null },
    ]);

    // Re-importing the same groups skips duplicates and preserves user edits
    first.checklist[0]!.yesNoNa = "Yes";
    first.checklist[0]!.description = "Verified";
    const second = buildImportedChecklistItems(first.checklist, matched, questions, () => `item-${++seq}`);
    expect(second.importedCount).toBe(0);
    expect(second.skippedCount).toBe(3);
    expect(second.checklist[0]!.yesNoNa).toBe("Yes");
    expect(second.checklist[0]!.description).toBe("Verified");
  });

  it("reflects real-time Active/Inactive master data status changes on imported checklist items", () => {
    const matched = filterChecklistGroupsByAuditTypes(groups, questions, ["Quality Internal Product Audit"], []);
    let seq = 0;
    const imported = buildImportedChecklistItems([], matched, questions, () => `item-${++seq}`);
    const manualItem = { id: "manual-1", clause: "9.1", auditArea: "QA/QC", question: "Manual item" };
    const updatedMasterQuestions: MasterChecklistQuestionRow[] = questions.map(q =>
      q.id === "q2" ? { ...q, active: false, status: "inactive" } : q,
    ).filter(q => q.id !== "q4"); // q4 deleted from master

    const hydrated = applyLiveMasterQuestionStatuses([...imported.checklist, manualItem], updatedMasterQuestions);
    expect(hydrated.find(item => item.masterQuestionId === "q2")?.questionStatus).toBe("Inactive");
    expect(hydrated.find(item => item.masterQuestionId === "q1")?.questionStatus).toBe("Active");
    expect(hydrated.find(item => item.masterQuestionId === "q4")?.questionStatus).toBe("Inactive");
    expect(hydrated.find(item => item.id === "manual-1")).toEqual(manualItem);
  });

  it("blocks edits to Description, Audit Findings, Risk Level, and Evidence when Yes/No/NA is NA while preserving existing values", () => {
    const existing = {
      id: "item-1",
      yesNoNa: "NA",
      description: "Prior notes",
      auditFinding: "Minor NC",
      riskLevel: "Medium",
      evidenceIds: ["ev-1"],
    };

    const blocked = applyChecklistFieldRules(existing, { description: "Changed" });
    expect(blocked.ok).toBe(false);

    const blockedEvidence = applyChecklistFieldRules(existing, { evidenceIds: ["ev-1", "ev-2"] });
    expect(blockedEvidence.ok).toBe(false);

    const unlocked = applyChecklistFieldRules(existing, { yesNoNa: "No" });
    expect(unlocked.ok).toBe(true);
    if (unlocked.ok) {
      expect(unlocked.next.yesNoNa).toBe("No");
      expect(unlocked.next.description).toBe("Prior notes");
      expect(unlocked.next.riskLevel).toBe("Medium");
    }
  });

  it("clears Risk Level when Audit Findings is Not applicable or Good Practices", () => {
    const existing = {
      id: "item-2",
      yesNoNa: "Yes",
      auditFinding: "Major NC",
      riskLevel: "High",
    };

    const notApplicable = applyChecklistFieldRules(existing, { auditFinding: "Not applicable" });
    expect(notApplicable.ok).toBe(true);
    if (notApplicable.ok) {
      expect(notApplicable.next.auditFinding).toBe("Not applicable");
      expect(notApplicable.next.riskLevel).toBeNull();
    }

    const goodPractice = applyChecklistFieldRules(existing, { auditFinding: "Good Practices", riskLevel: "Low" });
    expect(goodPractice.ok).toBe(true);
    if (goodPractice.ok) {
      expect(goodPractice.next.auditFinding).toBe("Good Practices");
      expect(goodPractice.next.riskLevel).toBeNull();
    }
  });

  it("requires Risk Level when Audit Findings is set to any value other than Not applicable or Good Practices", () => {
    const missingRisk = applyChecklistFieldRules({}, {
      clause: "8.5",
      auditArea: "QA/QC",
      question: "Are controls verified?",
      auditFinding: "Minor NC",
      riskLevel: null,
    });
    expect(missingRisk.ok).toBe(false);

    const withRisk = applyChecklistFieldRules({}, {
      clause: "8.5",
      auditArea: "QA/QC",
      question: "Are controls verified?",
      auditFinding: "Minor NC",
      riskLevel: "Medium",
    });
    expect(withRisk.ok).toBe(true);

    const noFindingNoRisk = applyChecklistFieldRules({}, {
      clause: "8.5",
      auditArea: "QA/QC",
      question: "Are controls verified?",
      auditFinding: null,
      riskLevel: null,
    });
    expect(noFindingNoRisk.ok).toBe(true);
  });

  it("automatically sets, updates, preserves, and clears Finding Date based on Audit Findings changes", () => {
    const initial = { id: "item-1", auditFinding: null, findingDate: null };

    // Set to Minor NC on 2026-12-11 -> Finding Date becomes 2026-12-11
    const minor = syncChecklistFindingDate(initial, { ...initial, auditFinding: "Minor NC" }, "2026-12-11");
    expect(minor.findingDate).toBe("2026-12-11");

    // Edit description without changing Audit Finding on 2026-12-12 -> Finding Date preserved
    const sameFinding = syncChecklistFindingDate(minor, { ...minor, description: "Updated notes" }, "2026-12-12");
    expect(sameFinding.findingDate).toBe("2026-12-11");

    // Change Audit Finding to Major NC on 2026-12-12 -> Finding Date updates to 2026-12-12
    const major = syncChecklistFindingDate(minor, { ...minor, auditFinding: "Major NC" }, "2026-12-12");
    expect(major.findingDate).toBe("2026-12-12");

    // Change to Not applicable / Good Practices / blank -> Finding Date cleared to null
    expect(syncChecklistFindingDate(major, { ...major, auditFinding: "Not applicable" }, "2026-12-13").findingDate).toBeNull();
    expect(syncChecklistFindingDate(major, { ...major, auditFinding: "Good Practices" }, "2026-12-13").findingDate).toBeNull();
    expect(syncChecklistFindingDate(major, { ...major, auditFinding: null }, "2026-12-13").findingDate).toBeNull();
  });
});

describe("Audit Findings options by Yes/No/NA", () => {
  it("allows only the matching findings for Yes and No", () => {
    for (const finding of ["Good Practices", "Not applicable"]) {
      expect(isAuditFindingAllowed("Yes", finding)).toBe(true);
      expect(isAuditFindingAllowed("No", finding)).toBe(false);
    }
    for (const finding of ["Minor NC", "Moderate NC", "Major NC", "OFI"]) {
      expect(isAuditFindingAllowed("No", finding)).toBe(true);
      expect(isAuditFindingAllowed("Yes", finding)).toBe(false);
    }
    expect(isAuditFindingAllowed(null, "OFI")).toBe(true);
    expect(isAuditFindingAllowed("Yes", null)).toBe(true);
  });

  it("rejects new mismatches but keeps unchanged historical rows editable", () => {
    const old = { yesNoNa: "Yes", auditFinding: "Major NC", riskLevel: "High" };
    expect(applyChecklistFieldRules(old, { description: "Edited" }).ok).toBe(true);
    expect(applyChecklistFieldRules(old, { auditFinding: "OFI" }).ok).toBe(false);
    expect(applyChecklistFieldRules({ ...old, yesNoNa: "No" }, { yesNoNa: "Yes" }).ok).toBe(false);
    const cleared = applyChecklistFieldRules({ yesNoNa: "No", result: "OFI" }, { yesNoNa: "Yes", auditFinding: null });
    expect(cleared.ok && cleared.next.result).toBe(null);
  });
});
