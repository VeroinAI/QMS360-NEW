import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { DRONA_USER_TEMPLATE_HEADERS } from "./drona-user-template-workbook";
import { readDronaUserImport } from "./drona-user-import-workbook";
async function workbook(rows: Record<number, unknown[]>, badHeader = false) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Sheet1");
  sheet.addRow(badHeader ? ["Wrong"] : [...DRONA_USER_TEMPLATE_HEADERS]);
  Object.entries(rows).forEach(([row, values]) => { sheet.getRow(Number(row)).values = values as ExcelJS.CellValue[]; });
  book.addWorksheet("_DronaOptions").addRow(["Ignore this"]);
  const bytes = await book.xlsx.writeBuffer();
  return bytes as ArrayBuffer;
}
describe("Audit workbook upload reader", () => {
  it("retains exact Excel row numbers and ignores blank rows and hidden options", async () => {
    const parsed = await readDronaUserImport(await workbook({
      2: [" person@example.test ", "Auditor", "Selected projects", "Tower (T)", ""],
      8: ["person@example.test", "Lead", "Organization-wide", "", "Engineer"],
    }));
    expect(parsed.errors).toEqual([]);
    expect(parsed.rows.map(row => row.row)).toEqual([2, 8]);
    expect(parsed.rows[0]!.email).toBe("person@example.test");
  });
  it("reports all nontext/formula cells without trusting cached results", async () => {
    const parsed = await readDronaUserImport(await workbook({
      3: [{ formula: '"person@example.test"', result: "person@example.test" }, 123],
      5: ["another@example.test", "Auditor", new Date()],
    }));
    expect(parsed.errors.map(error => error.row)).toEqual([3, 3, 5]);
  });
  it("rejects out-of-range populated rows", async () => {
    expect((await readDronaUserImport(await workbook({ 1002: ["person@example.test"] }))).errors[0]!.row).toBe(1002);
  });
  it("rejects empty workbooks and altered headers", async () => {
    await expect(readDronaUserImport(await workbook({}))).rejects.toThrow("no user data");
    await expect(readDronaUserImport(await workbook({}, true))).rejects.toThrow("five original");
  });
});
