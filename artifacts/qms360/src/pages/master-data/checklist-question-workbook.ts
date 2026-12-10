import * as XLSX from "xlsx";
import type { MasterDataValue } from "@workspace/api-client-react";

export const checklistQuestionHeaders = [
  "Question No.",
  "Checklist Group",
  "Audit Area",
  "Section",
  "Clause_Ref",
  "Question text",
  "Sequence",
  "Status",
] as const;

export const checklistQuestionStatuses = ["Active", "Inactive"] as const;

export type MasterOption = { value: string; label: string };

export type ChecklistQuestionImportRow = {
  questionNo: string;
  checklistGroupCode: string;
  auditArea: string;
  section: string;
  clauseRef: string;
  questionText: string;
  sequence: number;
  active: boolean;
};

const MAX_ROWS = 1000;
const SHEET_NAME = "Checklist Questions";

const metaString = (value: MasterDataValue, key: string) =>
  typeof value.metadata?.[key] === "string" ? value.metadata[key] : "";

export async function createChecklistQuestionWorkbook(
  checklistGroups: MasterOption[],
  auditAreas: MasterOption[],
  items: MasterDataValue[] = [],
) {
  if (items.length > MAX_ROWS) {
    throw new Error(`Audit Checklist Question Master has more than ${MAX_ROWS} items; the Excel export cannot include all records.`);
  }
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(SHEET_NAME, { views: [{ state: "frozen", ySplit: 1 }] });
  sheet.addRow([...checklistQuestionHeaders]);
  sheet.columns = [18, 34, 28, 28, 22, 60, 12, 14].map((width) => ({ width }));
  sheet.getRow(1).font = { bold: true };
  sheet.getRow(1).height = 24;

  const groupLabelByCode = new Map(checklistGroups.map((item) => [item.value, item.label]));
  const areaLabelByValue = new Map(auditAreas.map((item) => [item.value, item.label]));

  const sortedItems = [...items].sort(
    (a, b) =>
      metaString(a, "checklistGroupCode").localeCompare(metaString(b, "checklistGroupCode"), undefined, { numeric: true, sensitivity: "base" })
      || a.value.localeCompare(b.value, undefined, { numeric: true, sensitivity: "base" })
      || (a.sortOrder - b.sortOrder),
  );

  for (const item of sortedItems) {
    const groupCode = metaString(item, "checklistGroupCode");
    const auditArea = metaString(item, "auditArea");
    const section = metaString(item, "section");
    const clauseRef = metaString(item, "clauseRef");
    const questionText = metaString(item, "questionText") || (item.label !== item.value ? item.label : "");
    const row = sheet.addRow([
      item.value,
      groupLabelByCode.get(groupCode) ?? groupCode,
      areaLabelByValue.get(auditArea) ?? auditArea,
      section,
      clauseRef,
      questionText,
      item.sortOrder,
      item.active ? "Active" : "Inactive",
    ]);
    row.getCell(6).alignment = { wrapText: true, vertical: "top" };
  }

  const valuesSheet = workbook.addWorksheet("Dropdown Values", { state: "veryHidden" });
  checklistGroups.forEach((group, index) => { valuesSheet.getCell(index + 2, 1).value = group.label; });
  auditAreas.forEach((area, index) => { valuesSheet.getCell(index + 2, 2).value = area.label; });
  checklistQuestionStatuses.forEach((status, index) => { valuesSheet.getCell(index + 2, 3).value = status; });

  if (checklistGroups.length) {
    workbook.definedNames.add(`'Dropdown Values'!$A$2:$A$${checklistGroups.length + 1}`, "ChecklistGroups");
  }
  if (auditAreas.length) {
    workbook.definedNames.add(`'Dropdown Values'!$B$2:$B$${auditAreas.length + 1}`, "QuestionAuditAreas");
  }
  workbook.definedNames.add(`'Dropdown Values'!$C$2:$C$${checklistQuestionStatuses.length + 1}`, "QuestionStatuses");

  const validationLimit = Math.max(MAX_ROWS + 1, sortedItems.length + 1);
  for (let rowNum = 2; rowNum <= validationLimit; rowNum++) {
    if (checklistGroups.length) {
      sheet.getCell(`B${rowNum}`).dataValidation = {
        type: "list", allowBlank: false, showErrorMessage: true, errorStyle: "error",
        errorTitle: "Select a Checklist Group", error: "Choose an active Checklist Group from the dropdown.",
        formulae: ["ChecklistGroups"],
      };
    }
    if (auditAreas.length) {
      sheet.getCell(`C${rowNum}`).dataValidation = {
        type: "list", allowBlank: false, showErrorMessage: true, errorStyle: "error",
        errorTitle: "Select an Audit Area", error: "Choose an active Audit Area from the dropdown.",
        formulae: ["QuestionAuditAreas"],
      };
    }
    sheet.getCell(`H${rowNum}`).dataValidation = {
      type: "list", allowBlank: true, showErrorMessage: true, errorStyle: "error",
      errorTitle: "Select a Status", error: "Choose Active or Inactive.",
      formulae: ["QuestionStatuses"],
    };
  }

  const instructions = workbook.addWorksheet("Instructions");
  [
    ["Audit Checklist Question Master — Excel Import"],
    ["Mandatory fields", "Question No., Checklist Group, and Audit Area are required for every row."],
    ["Dropdowns", "Choose Checklist Group (from Audit Checklist Group Master), Audit Area (from Audit Area master), and Status (Active or Inactive) from the dropdowns."],
    ["Character limits", "Section: max 100 characters. Clause_Ref: max 50 characters. Question text: max 1500 characters."],
    ["Sequence", "Enter a whole number (for example 10, 20, 30). Blank defaults to 0."],
    ["Updates & new rows", "Matching Question No. updates the existing question; new Question No. creates a new question. Omitted rows are not deleted."],
    ["Validation", `Up to ${MAX_ROWS} rows per upload. Any invalid row cancels the whole upload so data stays consistent.`],
  ].forEach((row) => instructions.addRow(row));
  instructions.getRow(1).font = { bold: true };
  instructions.getColumn(1).width = 22;
  instructions.getColumn(2).width = 100;

  return workbook;
}

export async function downloadChecklistQuestionWorkbook(
  checklistGroups: MasterOption[],
  auditAreas: MasterOption[],
  items: MasterDataValue[] = [],
) {
  const workbook = await createChecklistQuestionWorkbook(checklistGroups, auditAreas, items);
  const bytes = await workbook.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes).buffer as ArrayBuffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "audit-checklist-question-master.xlsx";
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function resolveOptionValue(raw: string, options: MasterOption[]): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const exactValue = options.find((opt) => opt.value.toLowerCase() === trimmed.toLowerCase());
  if (exactValue) return exactValue.value;
  const exactLabel = options.find((opt) => opt.label.toLowerCase() === trimmed.toLowerCase());
  if (exactLabel) return exactLabel.value;
  const prefixMatch = trimmed.split(/\s+[—–-]\s+/)[0]?.trim();
  if (prefixMatch) {
    const byPrefix = options.find((opt) => opt.value.toLowerCase() === prefixMatch.toLowerCase());
    if (byPrefix) return byPrefix.value;
  }
  return null;
}

export function parseChecklistQuestionWorkbook(
  bytes: ArrayBuffer,
  checklistGroups: MasterOption[],
  auditAreas: MasterOption[],
): ChecklistQuestionImportRow[] {
  const workbook = XLSX.read(bytes, { type: "array" });
  const sheet = workbook.Sheets[SHEET_NAME] ?? workbook.Sheets[workbook.SheetNames[0] ?? ""];
  if (!sheet) throw new Error(`Use the downloaded template (${SHEET_NAME} worksheet is missing).`);

  const header = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, range: 0, blankrows: false })[0] ?? [];
  if (checklistQuestionHeaders.some((col, index) => String(header[index] ?? "").trim() !== col)) {
    throw new Error("The columns do not match the Audit Checklist Question Master Excel template.");
  }

  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "", raw: false, blankrows: false });
  if (!rows.length) throw new Error("The spreadsheet has no checklist question rows.");
  if (rows.length > MAX_ROWS) throw new Error(`Upload no more than ${MAX_ROWS} checklist questions at once.`);

  const seenQuestionNos = new Set<string>();
  const parsed: ChecklistQuestionImportRow[] = [];

  for (const row of rows) {
    const line = ((row as Record<string, unknown>).__rowNum__ as number) + 1;
    const questionNo = String(row["Question No."] ?? "").trim();
    const rawGroup = String(row["Checklist Group"] ?? "").trim();
    const rawArea = String(row["Audit Area"] ?? "").trim();
    const section = String(row["Section"] ?? "").trim();
    const clauseRef = String(row["Clause_Ref"] ?? "").trim();
    const questionText = String(row["Question text"] ?? "").trim();
    const rawSequence = String(row["Sequence"] ?? "").trim();
    const rawStatus = String(row["Status"] ?? "").trim();

    if (!questionNo && !rawGroup && !rawArea && !section && !clauseRef && !questionText && !rawSequence && !rawStatus) {
      continue;
    }

    for (let col = 0; col < checklistQuestionHeaders.length; col++) {
      if (sheet[`${"ABCDEFGH"[col]}${line}`]?.f) {
        throw new Error(`Row ${line}: formulas are not supported in Excel cells.`);
      }
    }

    if (!questionNo) throw new Error(`Row ${line}: Question No. is required.`);
    const normalizedKey = questionNo.toLowerCase();
    if (seenQuestionNos.has(normalizedKey)) {
      throw new Error(`Row ${line}: duplicate Question No. "${questionNo}" in the uploaded file.`);
    }
    seenQuestionNos.add(normalizedKey);

    if (!rawGroup) throw new Error(`Row ${line}: Checklist Group is required.`);
    const checklistGroupCode = resolveOptionValue(rawGroup, checklistGroups);
    if (!checklistGroupCode) {
      throw new Error(`Row ${line}: Checklist Group "${rawGroup}" is not an active value in Audit Checklist Group Master.`);
    }

    if (!rawArea) throw new Error(`Row ${line}: Audit Area is required.`);
    const auditArea = resolveOptionValue(rawArea, auditAreas);
    if (!auditArea) {
      throw new Error(`Row ${line}: Audit Area "${rawArea}" is not an active value in Audit Area master data.`);
    }

    if (section.length > 100) throw new Error(`Row ${line}: Section must be 100 characters or fewer.`);
    if (clauseRef.length > 50) throw new Error(`Row ${line}: Clause_Ref must be 50 characters or fewer.`);
    if (questionText.length > 1500) throw new Error(`Row ${line}: Question text must be 1500 characters or fewer.`);

    let sequence = 0;
    if (rawSequence !== "") {
      const num = Number(rawSequence);
      if (!Number.isInteger(num)) throw new Error(`Row ${line}: Sequence must be a whole number.`);
      sequence = num;
    }

    let active = true;
    if (rawStatus !== "") {
      if (rawStatus.toLowerCase() === "active") active = true;
      else if (rawStatus.toLowerCase() === "inactive") active = false;
      else throw new Error(`Row ${line}: Status must be Active or Inactive.`);
    }

    parsed.push({
      questionNo,
      checklistGroupCode,
      auditArea,
      section,
      clauseRef,
      questionText,
      sequence,
      active,
    });
  }

  if (!parsed.length) throw new Error("The spreadsheet has no checklist question rows.");
  return parsed;
}
