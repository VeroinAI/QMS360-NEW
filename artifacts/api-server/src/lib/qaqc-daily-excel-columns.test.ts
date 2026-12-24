import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { appendDailyColumnSheets, dailyColumnSheets } from "./qaqc-daily-excel-columns";
import { parseQaqcReportingWorkbook } from "./qaqc-reporting-excel";
import { calculateReport, validateReportData } from "./qaqc-reporting-model";

const encode = (w: XLSX.WorkBook) => (XLSX.write(w, { type: "buffer", bookType: "xlsx" }) as Buffer).toString("base64");
// Compatibility fixture for column-entry workbooks downloaded before the single-sheet revision.
const workbook = () => {
  const w = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(w, XLSX.utils.aoa_to_sheet([
    ["Field", "Description", "Value"], ["noUpdates", "No updates today?", ""],
  ]), "Report Data");
  appendDailyColumnSheets(w);
  XLSX.utils.book_append_sheet(w, XLSX.utils.aoa_to_sheet([
    ["Document type (Drawings or Submittals)", "Revision name (e.g. Rev 00)", "Approved status count"],
  ]), "Revisions");
  return w;
};
const parse = (w: XLSX.WorkBook, validate = false) => parseQaqcReportingWorkbook({
  reportType: "daily", base64: encode(w),
  validate: (type, data, baseline, submit) => validate ? validateReportData(type, data, baseline, submit).errors : [],
});
function completed() {
  const w = workbook();
  for (const spec of dailyColumnSheets) {
    const sheet = w.Sheets[spec.name]!;
    spec.rows.forEach((row, index) => row.paths.forEach((_, col) => {
      sheet[XLSX.utils.encode_cell({ r: index + 1, c: row.labels.length + col })] = { t: "n", v: col + 1 };
    }));
  }
  w.Sheets.Revisions = XLSX.utils.aoa_to_sheet([
    ["Document type (Drawings or Submittals)", "Revision name (e.g. Rev 00)", "Approved status count"],
    ["Drawings", "Rev 00", 4], ["Submittals", "Rev 01", 0],
  ]);
  return w;
}

describe("Daily Submission column-entry Excel", () => {
  it("provides every numeric input as a labelled column without JSON or user-entered calculated totals", () => {
    const w = workbook();
    expect(XLSX.utils.sheet_to_json(w.Sheets["Report Data"]!, { header: 1 })).toEqual([
      ["Field", "Description", "Value"], ["noUpdates", "No updates today?", ""],
    ]);
    expect(dailyColumnSheets.map(s => [s.name, s.rows.length])).toEqual([
      ["Disciplines", 10], ["Document Types", 8], ["Pending Days", 11], ["Correspondence", 2], ["Rejected Submissions", 4],
    ]);
    const pending = dailyColumnSheets.find(s => s.name === "Pending Days")!;
    expect(pending.rows.map(row => row.labels)).toEqual([
      ["Client", "Under Review"],
      ...["Algihaz", "Supplier"].flatMap(entity => ["A", "B", "C", "D", "E"].map(status => [entity, `Status ${status}`])),
    ]);
    expect(dailyColumnSheets.flatMap(s => s.headers).join(" ")).not.toMatch(/JSON|Yesterday|Total/);
  });
  it("round-trips all populated columns through submission validation, preserving cumulative counts and zero", () => {
    const result = parse(completed(), true), data = result.data as any;
    expect(result.errors).toEqual([]);
    expect(data.disciplines.drawings.Civil).toEqual({ approved: 1, resubmit: 2, rejected: 3, underReview: 4 });
    expect(data.disciplines.submittals.Instrumentation).toEqual(data.disciplines.drawings.Civil);
    expect(Object.keys(data.documentTypes)).toHaveLength(8);
    expect(data.pending.Client).toEqual({ underReview: { upTo7: 1, days8To30: 2, over30: 3 } });
    expect(data.pending.Supplier.E).toEqual({ upTo7: 1, days8To30: 2, over30: 3 });
    expect(data.correspondence).toEqual({ incoming: 1, outgoing: 1 });
    expect(data.rejectedSubmissions).toEqual({ drawing: 1, materials: 1, calculation: 1, general: 1 });
    expect(data.revisions.submittals).toEqual([{ name: "Rev 01", value: 0 }]);
    const computed = calculateReport("daily", data, {}) as any;
    expect(computed.disciplineTotals["drawings.Civil"]).toBe(10);
    expect(data.disciplines.drawings.Civil.approved).toBe(1);
    expect(data.__dailyInputMode).toBeUndefined();
  });
  it("keeps blanks missing and points validation errors to their actual worksheet row", () => {
    const w = completed();
    w.Sheets.Disciplines!.C2 = { t: "s", v: "" };
    const result = parse(w, true);
    expect(result.errors).toContainEqual({
      sheet: "Disciplines", row: 2, field: "disciplines",
      message: "disciplines.drawings.Civil.approved is required and must be a nonnegative integer",
    });
    expect((result.data as any).disciplines.drawings.Civil.approved).toBeUndefined();
  });
  it.each([-1, 1.5, "abc"])("rejects invalid counts %s without converting them to zero", value => {
    const w = completed();
    w.Sheets.Correspondence!.B2 = { t: typeof value === "number" ? "n" : "s", v: value };
    expect(parse(w).errors).toContainEqual({
      sheet: "Correspondence", row: 2, field: "Till Current Date", message: "Enter a nonnegative whole number",
    });
  });
  it("rejects duplicate rows, changed labels and changed column headings", () => {
    const w = completed();
    XLSX.utils.sheet_add_aoa(w.Sheets.Correspondence!, [["Incoming", 9]], { origin: "A4" });
    w.Sheets["Pending Days"]!.B2 = { t: "s", v: "Status A" };
    w.Sheets.Disciplines!.C1 = { t: "s", v: "Wrong heading" };
    expect(parse(w).errors.map(e => [e.sheet, e.row, e.message])).toEqual([
      ["Disciplines", 1, expect.stringContaining("Expected columns:")],
      ["Pending Days", 2, expect.stringContaining("Unrecognized row labels")],
      ["Correspondence", 4, "Row is duplicated"],
    ]);
  });
  it("accepts older JSON templates but rejects conflicting mixed-layout values", () => {
    const w = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(w, XLSX.utils.aoa_to_sheet([
      ["Field", "Description", "Value"], ["correspondence", "", '{"incoming":5,"outgoing":0}'],
    ]), "Report Data");
    expect(parse(w).data.correspondence).toEqual({ incoming: 5, outgoing: 0 });
    expect(parse(w).errors).toEqual([]);
    w.Sheets.Correspondence = XLSX.utils.aoa_to_sheet([["Direction", "Till Current Date"], ["Incoming", 6]]);
    w.SheetNames.push("Correspondence");
    expect(parse(w).errors[0]?.message).toContain("only one input layout");
    expect((parse(w).data.correspondence as any).incoming).toBe(5);
  });
});
