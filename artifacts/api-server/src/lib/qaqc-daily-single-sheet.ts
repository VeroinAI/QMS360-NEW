import * as XLSX from "xlsx";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { dailyColumnSheets, readDailyColumnSheets } from "./qaqc-daily-excel-columns";
import type { ReportingWorkbookError } from "./qaqc-reporting-excel";

export const DAILY_SHEET = "Daily Submission";
const revisionHeaders = ["Document type", "Revision name", "Approved status count"];
const xml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
type Block = { name: string; heading: number; header: number; start: number; end: number };

/** All indexes are zero-based; dropdown ranges and upload errors convert to Excel row numbers. */
export function dailySingleSheetLayout() {
  const rows: unknown[][] = [
    ["Daily Submission Template"],
    ["Enter counts in the yellow cells. Blue cells have dropdowns. Enter 0 for no items; blanks remain missing."],
    ["Select project and reporting date in the application. Till Yesterday and totals are calculated there. Upload previews only; it does not save or submit."],
    ["New reports: enter cumulative counts through the selected date. Pending Days is a snapshot. Older reports retain their saved input meaning. Keep headings; insert extra revision rows at the bottom if needed."],
    ["No updates today?", ""], [],
  ];
  const blocks: Block[] = [];
  for (const spec of [...dailyColumnSheets, { name: "Revisions", headers: revisionHeaders, rows: [] }]) {
    const heading = rows.length;
    rows.push([spec.name], spec.headers);
    const start = rows.length;
    if (spec.name === "Revisions") for (let i = 0; i < 30; i++) rows.push(["", "", ""]);
    else rows.push(...spec.rows.map(row => [...row.labels, ...row.paths.map(() => "")]));
    blocks.push({ name: spec.name, heading, header: heading + 1, start, end: rows.length - 1 });
    rows.push([]);
  }
  return { rows, blocks };
}

// This workbook has only one worksheet. These hidden columns contain the two
// dependent status lists on that SAME worksheet, not a second lookup worksheet.
export function makeDailySingleSheetTemplate(): Buffer {
  const { rows, blocks } = dailySingleSheetLayout();
  const workbook = XLSX.utils.book_new(), sheet = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.sheet_add_aoa(sheet, [["Under Review", "Status A"], ["", "Status B"], ["", "Status C"], ["", "Status D"], ["", "Status E"]], { origin: "H2" });
  sheet["!cols"] = [...[28, 30, 23, 20, 20, 22].map(wch => ({ wch })), { wch: 3 }, { wch: 20, hidden: true }, { wch: 20, hidden: true }];
  sheet["!merges"] = [0, 1, 2, 3, ...blocks.map(block => block.heading)].map(r => ({ s: { r, c: 0 }, e: { r, c: 5 } }));
  sheet["!rows"] = rows.map((_, row) => ({ hpt: row === 0 ? 30 : row >= 1 && row <= 3 ? 40 : 24 }));
  XLSX.utils.book_append_sheet(workbook, sheet, DAILY_SHEET);
  const validations: string[] = [];
  const styles = new Map<string, number>();
  const cellStyle = (r: number, c: number, style: number) => styles.set(XLSX.utils.encode_cell({ r, c }), style);
  const dropdown = (ref: string, values: string[] | string) => {
    const formula = Array.isArray(values) ? `"${values.join(",")}"` : values;
    validations.push(`<dataValidation type="list" errorStyle="stop" allowBlank="1" showInputMessage="1" showErrorMessage="1" errorTitle="Invalid selection" error="Choose a value from the dropdown." promptTitle="Select a value" prompt="Use the dropdown arrow to choose a value." sqref="${ref}"><formula1>${xml(formula)}</formula1></dataValidation>`);
  };
  for (let r = 0; r < 4; r++) cellStyle(r, 0, r === 0 ? 1 : 6);
  cellStyle(4, 0, 3); cellStyle(4, 1, 5); dropdown("B5", ["Yes", "No"]);
  for (const block of blocks) {
    cellStyle(block.heading, 0, 1);
    const spec = dailyColumnSheets.find(s => s.name === block.name);
    const headers = spec?.headers ?? revisionHeaders, labelCount = spec?.rows[0]!.labels.length ?? 2;
    headers.forEach((_, col) => cellStyle(block.header, col, 3));
    for (let r = block.start; r <= block.end; r++) {
      headers.forEach((_, col) => cellStyle(r, col, col < labelCount ? 5 : 4));
      // Numeric inputs use native Excel whole-number validation as well as server validation.
      const numericRef = `${XLSX.utils.encode_col(labelCount)}${r + 1}:${XLSX.utils.encode_col(headers.length - 1)}${r + 1}`;
      validations.push(`<dataValidation type="whole" operator="between" allowBlank="1" showErrorMessage="1" errorStyle="stop" errorTitle="Invalid count" error="Enter a nonnegative whole number." sqref="${numericRef}"><formula1>0</formula1><formula2>9007199254740991</formula2></dataValidation>`);
      if (block.name === "Revisions") {
        dropdown(`A${r + 1}`, ["Drawings", "Submittals"]);
        cellStyle(r, 1, 4); // Revision names are free text, not a fixed-list field.
      } else {
        for (let col = 0; col < labelCount; col++) {
          const ref = `${XLSX.utils.encode_col(col)}${r + 1}`;
          if (block.name === "Pending Days" && col === 1)
            dropdown(ref, `IF($A${r + 1}="Client",$H$2,$I$2:$I$6)`);
          else dropdown(ref, [...new Set(spec!.rows.map(row => row.labels[col]!))]);
        }
      }
    }
  }
  const files = unzipSync(XLSX.write(workbook, { type: "buffer", bookType: "xlsx", sheetStubs: true }) as Buffer);
  let sheetXml = strFromU8(files["xl/worksheets/sheet1.xml"]!);
  sheetXml = sheetXml.replace(/<c r="([^"]+)"/g, (tag, ref) => `${tag} s="${styles.get(ref) ?? 0}"`)
    .replace(/<sheetViews>[\s\S]*?<\/sheetViews>/, '<sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="6" topLeftCell="A7" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>')
    .replace(/(<ignoredErrors|<\/worksheet>)/, `<dataValidations count="${validations.length}">${validations.join("")}</dataValidations>$1`);
  files["xl/worksheets/sheet1.xml"] = strToU8(sheetXml);
  files["xl/styles.xml"] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="3"><font><sz val="11"/><name val="Calibri"/><color rgb="FF252133"/></font><font><b/><sz val="13"/><name val="Calibri"/><color rgb="FFFFFFFF"/></font><font><b/><sz val="11"/><name val="Calibri"/><color rgb="FF542D80"/></font></fonts>
<fills count="7"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${["542D80", "EEE7F4", "FFF2CC", "E4EFFA", "F4F5F7"].map(color => `<fill><patternFill patternType="solid"><fgColor rgb="FF${color}"/><bgColor indexed="64"/></patternFill></fill>`).join("")}</fills>
<borders count="2"><border/><border><left style="thin"><color rgb="FFD7D4DC"/></left><right style="thin"><color rgb="FFD7D4DC"/></right><top style="thin"><color rgb="FFD7D4DC"/></top><bottom style="thin"><color rgb="FFD7D4DC"/></bottom></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="7">${[[0, 0, 0, "left", 0], [1, 2, 0, "left", 0], [2, 3, 1, "left", 0], [2, 3, 1, "center", 0], [0, 4, 1, "right", 1], [0, 5, 1, "left", 0], [0, 6, 0, "left", 0]].map(([font, fill, border, align, numFmt]) => `<xf numFmtId="${numFmt}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyAlignment="1" applyFill="1" applyFont="1" applyBorder="1"><alignment horizontal="${align}" vertical="center" wrapText="1"/></xf>`).join("")}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`);
  return Buffer.from(zipSync(files));
}

export function readDailySingleSheet(
  workbook: XLSX.WorkBook, data: Record<string, unknown>, errors: ReportingWorkbookError[],
  sourceRows: Map<string, { sheet: string; row: number }>,
) {
  if (workbook.SheetNames.length !== 1) {
    errors.push({ sheet: DAILY_SHEET, row: 1, field: "sheet", message: "Use the single Daily Submission worksheet only; do not mix template layouts" });
    return;
  }
  const rows = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[DAILY_SHEET]!, { header: 1, defval: "", blankrows: true });
  const virtual = XLSX.utils.book_new(), offsets = new Map<string, number>();
  const names = [...dailyColumnSheets.map(s => s.name), "Revisions"];
  const markers = rows.map((row, r) => ({ name: String(row[0] ?? ""), r }))
    .filter(({ name }) => names.includes(name));
  for (const name of names) {
    const found = markers.filter(marker => marker.name === name);
    if (found.length !== 1) {
      errors.push({ sheet: DAILY_SHEET, row: (found[0]?.r ?? 0) + 1, field: name, message: `Expected one ${name} section` });
      continue;
    }
    const start = found[0]!.r + 1, end = markers.find(marker => marker.r > start)?.r ?? rows.length;
    const sectionRows = rows.slice(start, end).map(row => row.slice(0, 6));
    XLSX.utils.book_append_sheet(virtual, XLSX.utils.aoa_to_sheet(sectionRows), name);
    offsets.set(name, start);
  }
  const localErrors: ReportingWorkbookError[] = [], locations = new Map<string, { sheet: string; row: number }>();
  readDailyColumnSheets(virtual, data, localErrors, locations);
  for (const error of localErrors) errors.push({ ...error, sheet: DAILY_SHEET, row: error.row + (offsets.get(error.sheet) ?? 0) });
  for (const [path, location] of locations) sourceRows.set(path, { sheet: DAILY_SHEET, row: location.row + offsets.get(location.sheet)! });
  const flags = rows.map((row, r) => ({ row, r })).filter(({ row }) => row[0] === "No updates today?");
  if (flags.length !== 1) errors.push({ sheet: DAILY_SHEET, row: 5, field: "noUpdates", message: "Keep one No updates today? field" });
  else {
    const { row, r } = flags[0]!, flag = String(row[1] ?? "").trim().toLowerCase();
    if (flag && !["yes", "no"].includes(flag)) errors.push({ sheet: DAILY_SHEET, row: r + 1, field: "noUpdates", message: "Select Yes or No" });
    else if (flag) data.noUpdates = flag === "yes";
  }
  const revisionSheet = virtual.Sheets.Revisions;
  const revisions: Record<string, { name: string; value: number }[]> = { drawings: [], submittals: [] };
  if (revisionSheet) {
    const revisionRows = XLSX.utils.sheet_to_json<unknown[]>(revisionSheet, { header: 1, defval: "", blankrows: true });
    if (revisionHeaders.some((header, col) => revisionRows[0]?.[col] !== header))
      errors.push({ sheet: DAILY_SHEET, row: offsets.get("Revisions")! + 1, field: "Revisions", message: `Expected columns: ${revisionHeaders.join(", ")}` });
    revisionRows.slice(1).forEach((row, index) => {
      if (row.slice(0, 3).every(value => value === "" || value == null)) return;
      const category = String(row[0] ?? "").trim(), name = String(row[1] ?? "").trim(), value = row[2];
      const location = { sheet: DAILY_SHEET, row: offsets.get("Revisions")! + index + 2 };
      if (!["Drawings", "Submittals"].includes(category) || !name || typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
        errors.push({ ...location, field: "Revisions", message: "Select Drawings or Submittals, enter a revision name and a nonnegative whole-number count" });
        return;
      }
      const section = category.toLowerCase(), entries = revisions[section]!;
      if (entries.some(entry => entry.name.toLowerCase() === name.toLowerCase())) {
        errors.push({ ...location, field: "Revision name", message: "Revision name is duplicated for this document type" });
        return;
      }
      sourceRows.set(`revisions.${section}.${entries.length}.value`, location);
      sourceRows.set("revisions", location);
      entries.push({ name, value });
    });
  }
  data.revisions = revisions;
}
