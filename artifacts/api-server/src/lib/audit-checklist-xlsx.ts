import * as XLSX from "xlsx";
import { excelDateValue, getExcelDateNumberFormat } from "@workspace/spreadsheet-dates";

export const AUDIT_CHECKLIST_HEADERS = [
  "Audit Name", "Clause", "Audit Area", "Audit Question", "Description", "Audit Findings", "Date of Finding",
] as const;

type ChecklistItem = {
  clause?: unknown;
  auditArea?: unknown;
  question?: unknown;
  description?: unknown;
  notes?: unknown;
  auditFinding?: unknown;
  result?: unknown;
  findingDate?: unknown;
};

const text = (value: unknown) => value == null ? "" : String(value);

/** Build the table used by Audit event emails and downloads. */
export function buildAuditChecklistXlsx(
  auditName: string,
  checklist: unknown[],
  auditAreaLabels: Map<string, string>,
): Buffer {
  const rows: unknown[][] = [Array.from(AUDIT_CHECKLIST_HEADERS)];
  for (const value of checklist) {
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const item = value as ChecklistItem;
    const area = text(item.auditArea);
    const date = item.findingDate ? excelDateValue(item.findingDate) : null;
    rows.push([
      auditName,
      text(item.clause),
      auditAreaLabels.get(area) ?? area,
      text(item.question),
      text(item.description || item.notes),
      text(item.auditFinding || item.result),
      date,
    ]);
  }

  const worksheet = XLSX.utils.aoa_to_sheet(rows as any[][]);
  worksheet["!cols"] = [{ wch: 30 }, { wch: 18 }, { wch: 28 }, { wch: 55 }, { wch: 55 }, { wch: 25 }, { wch: 20 }];
  worksheet["!autofilter"] = { ref: `A1:G${Math.max(1, rows.length)}` };
  for (let row = 2; row <= rows.length; row++) {
    const cell = worksheet[`G${row}`];
    if (cell && typeof cell.v === "number") cell.z = getExcelDateNumberFormat();
  }
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Audit Checklist");
  return XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
}
