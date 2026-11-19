import type { AuditDronaImportRow, AuditDronaImportError } from "@workspace/api-client-react";
import { DRONA_USER_TEMPLATE_HEADERS, DRONA_USER_TEMPLATE_ROWS } from "./drona-user-template-workbook";

export async function readDronaUserImport(bytes: ArrayBuffer): Promise<{
  rows: AuditDronaImportRow[]; errors: AuditDronaImportError[];
}> {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes);
  const sheet = workbook.worksheets[0];
  if (!sheet || DRONA_USER_TEMPLATE_HEADERS.some((header, col) => sheet.getCell(1, col + 1).text.trim() !== header)) {
    throw new Error("Use the downloaded user template with all five original column headings.");
  }
  const rows: AuditDronaImportRow[] = [];
  const errors: AuditDronaImportError[] = [];
  sheet.eachRow((excelRow, row) => {
    if (row === 1) return;
    const cells = DRONA_USER_TEMPLATE_HEADERS.map((_, col) => excelRow.getCell(col + 1));
    if (!cells.some(cell => cell.value !== null && cell.text.trim())) return;
    if (row > DRONA_USER_TEMPLATE_ROWS + 1) {
      errors.push({ row, message: "Only rows 2–1001 can be uploaded. Split larger files." }); return;
    }
    const values = cells.map((cell, index) => {
      if (cell.value !== null && typeof cell.value !== "string") {
        errors.push({ row, message: `${DRONA_USER_TEMPLATE_HEADERS[index]} must contain plain text, not formulas or other cell types.` });
      }
      return cell.text.trim();
    });
    rows.push({ row, email: values[0]!, role: values[1]!, accessScope: values[2]!,
      departmentProject: values[3]!, designation: values[4]! });
  });
  if (!rows.length && !errors.length) throw new Error("The workbook has no user data. Enter at least one row.");
  return { rows, errors };
}
