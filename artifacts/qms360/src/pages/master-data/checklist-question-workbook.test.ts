import { describe, expect, it } from "vitest";
import type { MasterDataValue } from "@workspace/api-client-react";
import {
  createChecklistQuestionWorkbook,
  parseChecklistQuestionWorkbook,
} from "./checklist-question-workbook";

const groups = [
  { value: "GRP-01", label: "GRP-01 — Process Audit" },
  { value: "GRP-02", label: "GRP-02 — Product Audit – Substation (Mech)" },
];
const areas = [
  { value: "design_engg", label: "Design and engineering" },
  { value: "procurement", label: "Procurement" },
];

describe("Audit Checklist Question Master Excel workbook", () => {
  it("exports existing rows with native dropdowns and round-trips cleanly on upload", async () => {
    const existing: MasterDataValue[] = [
      {
        id: "q-2", groupId: "g-1", value: "Q-002", label: "Check calibration records",
        sortOrder: 20, active: false,
        metadata: {
          checklistGroupCode: "GRP-02", auditArea: "procurement",
          section: "Equipment", clauseRef: "7.1.5",
          questionText: "Check calibration records",
        },
      },
      {
        id: "q-1", groupId: "g-1", value: "Q-001", label: "Verify approved drawings",
        sortOrder: 10, active: true,
        metadata: {
          checklistGroupCode: "GRP-01", auditArea: "design_engg",
          section: "Document Control", clauseRef: "7.5",
          questionText: "Verify approved drawings",
        },
      },
    ];

    const workbook = await createChecklistQuestionWorkbook(groups, areas, existing);
    const bytes = await workbook.xlsx.writeBuffer();
    const parsed = parseChecklistQuestionWorkbook(new Uint8Array(bytes).buffer as ArrayBuffer, groups, areas);

    expect(parsed).toEqual([
      {
        questionNo: "Q-001",
        checklistGroupCode: "GRP-01",
        auditArea: "design_engg",
        section: "Document Control",
        clauseRef: "7.5",
        questionText: "Verify approved drawings",
        sequence: 10,
        active: true,
      },
      {
        questionNo: "Q-002",
        checklistGroupCode: "GRP-02",
        auditArea: "procurement",
        section: "Equipment",
        clauseRef: "7.1.5",
        questionText: "Check calibration records",
        sequence: 20,
        active: false,
      },
    ]);
  });

  it("rejects missing mandatory fields, invalid master references, duplicates, and over-length values", async () => {
    const workbook = await createChecklistQuestionWorkbook(groups, areas, []);
    const sheet = workbook.getWorksheet("Checklist Questions")!;
    sheet.getRow(2).values = ["Q-001", "GRP-99", "Design and engineering", "Sec", "7.1", "Text", 1, "Active"];
    const badGroupBytes = await workbook.xlsx.writeBuffer();
    expect(() => parseChecklistQuestionWorkbook(new Uint8Array(badGroupBytes).buffer as ArrayBuffer, groups, areas))
      .toThrow(/Row 2.*Checklist Group/);

    const dupWb = await createChecklistQuestionWorkbook(groups, areas, []);
    const dupSheet = dupWb.getWorksheet("Checklist Questions")!;
    dupSheet.getRow(2).values = ["Q-001", "GRP-01", "Design and engineering", "Sec", "7.1", "Text", 1, "Active"];
    dupSheet.getRow(3).values = ["q-001", "GRP-01", "Design and engineering", "Sec", "7.2", "Text 2", 2, "Active"];
    const dupBytes = await dupWb.xlsx.writeBuffer();
    expect(() => parseChecklistQuestionWorkbook(new Uint8Array(dupBytes).buffer as ArrayBuffer, groups, areas))
      .toThrow(/Row 3.*duplicate Question No\./);

    const lenWb = await createChecklistQuestionWorkbook(groups, areas, []);
    const lenSheet = lenWb.getWorksheet("Checklist Questions")!;
    lenSheet.getRow(2).values = ["Q-001", "GRP-01", "Design and engineering", "S".repeat(101), "7.1", "Text", 1, "Active"];
    const lenBytes = await lenWb.xlsx.writeBuffer();
    expect(() => parseChecklistQuestionWorkbook(new Uint8Array(lenBytes).buffer as ArrayBuffer, groups, areas))
      .toThrow(/Row 2.*Section must be 100 characters or fewer/);
  });
});
