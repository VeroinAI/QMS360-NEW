import { mkdir, readFile, writeFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import {
  buildDronaUserTemplate, DRONA_USER_TEMPLATE_HEADERS, DRONA_USER_TEMPLATE_ROWS,
} from "./drona-user-template-workbook";

const template = async () => {
  const bytes = await readFile(new URL("../../assets/drona-user-addition-template.xlsx", import.meta.url));
  return new Uint8Array(bytes).buffer;
};
const options = {
  roles: Array.from({ length: 205 }, (_, i) => ({ id: `role-${i}`, name: `Audit Role ${String(i).padStart(3, "0")}` })),
  projects: [{ id: "p1", name: "Beta Campus", code: "BETA" }, { id: "p2", name: "Alpha Tower", code: "ALPHA" }],
  departments: [{ id: "d1", name: "Quality & Audit", code: "QA" }],
};
describe("Drona user addition Excel template", () => {
  it.each(["lessons", "qaqc"] as const)("creates the %s template with its own role list, notes and dependent validations", async application => {
    const applicationName = application === "lessons" ? "Lessons Learned" : "QA/QC & Document Governance";
    const roleLabel = application === "lessons" ? "Lessons" : "QA/QC";
    const rangePrefix = application === "lessons" ? "DronaLessons" : "DronaQaqc";
    const { default: ExcelJS } = await import("exceljs");
    const workbook = new ExcelJS.Workbook();
    const bytes = await buildDronaUserTemplate(await template(), {
      ...options, roles: options.roles.map(role => ({ ...role, name: role.name.replace("Audit", roleLabel) })),
    }, application);
    await workbook.xlsx.load(bytes.buffer as ArrayBuffer);
    const sheet = workbook.worksheets[0]!;
    expect(sheet.getRow(1).values.slice(1)).toEqual([...DRONA_USER_TEMPLATE_HEADERS]);
    expect(JSON.stringify(sheet.getCell("B1").note)).toContain(applicationName);
    expect(JSON.stringify(sheet.getCell("B1").note)).not.toContain("QMS Audit");
    expect(workbook.getWorksheet("_DronaOptions")!.getCell("A206").value).toBe(`${roleLabel} Role 204`);
    expect(workbook.definedNames.getRanges(`${rangePrefix}Roles`).ranges).toEqual(["'_DronaOptions'!$A$2:$A$206"]);
    expect(workbook.definedNames.getRanges("DronaAuditRoles").ranges).toEqual([]);
    for (const row of [2, 21, DRONA_USER_TEMPLATE_ROWS + 1]) {
      for (const col of [1, 2, 3, 4, 5]) expect(sheet.getCell(row, col).value).toBeNull();
      expect(sheet.getCell(row, 2).dataValidation).toMatchObject({
        formulae: [`${rangePrefix}Roles`], errorStyle: "stop",
      });
      expect(sheet.getCell(row, 3).dataValidation.formulae).toEqual([`${rangePrefix}Scopes`]);
      expect(sheet.getCell(row, 4).dataValidation.formulae).toEqual([
        `INDIRECT(IF($C${row}="Selected projects","${rangePrefix}Projects",IF($C${row}="Selected departments","${rangePrefix}Departments","${rangePrefix}NoScope")))`,
      ]);
    }
    expect(sheet.conditionalFormattings[2]?.rules[0]?.formulae?.[0]).toContain(`${rangePrefix}Departments`);
  });
  it("keeps all five supplied columns, removes sample data and writes native dependent dropdowns for 1000 rows", async () => {
    const { default: ExcelJS } = await import("exceljs");
    const original = new ExcelJS.Workbook();
    await original.xlsx.load(await template());
    const bytes = await buildDronaUserTemplate(await template(), options);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(bytes.buffer as ArrayBuffer);
    const sheet = workbook.worksheets[0]!;
    expect(sheet.name).toBe(original.worksheets[0]!.name);
    expect(sheet.getRow(1).values.slice(1)).toEqual([...DRONA_USER_TEMPLATE_HEADERS]);
    expect(sheet.getCell("B1").style).toEqual(original.worksheets[0]!.getCell("B1").style);
    expect(sheet.getCell("A2").value).toBeNull();
    expect(sheet.getCell("A2").numFmt).toBe("@");
    expect(sheet.getCell("E2").value).toBeNull();
    expect(sheet.getCell("E2").dataValidation).toBeUndefined();
    expect(sheet.views[0]).toMatchObject({ state: "frozen", ySplit: 1 });
    for (const row of [2, 8, 21, DRONA_USER_TEMPLATE_ROWS + 1]) {
      for (const column of [1, 2, 3, 4, 5]) expect(sheet.getCell(row, column).value).toBeNull();
      expect(sheet.getCell(row, 2).dataValidation).toMatchObject({
        type: "list", formulae: ["DronaAuditRoles"], showErrorMessage: true, errorStyle: "stop",
      });
      expect(sheet.getCell(row, 3).dataValidation.formulae).toEqual(["DronaAuditScopes"]);
      expect(sheet.getCell(row, 4).dataValidation.formulae).toEqual([
        `INDIRECT(IF($C${row}="Selected projects","DronaAuditProjects",IF($C${row}="Selected departments","DronaAuditDepartments","DronaAuditNoScope")))`,
      ]);
    }
    const lists = workbook.getWorksheet("_DronaOptions")!;
    expect(lists.state).toBe("veryHidden");
    expect(lists.getCell("A206").value).toBe("Audit Role 204");
    expect(lists.getCell("B2").value).toBe("Organization-wide");
    expect(lists.getCell("B3").value).toBe("Selected projects");
    expect(lists.getCell("B4").value).toBe("Selected departments");
    expect(lists.getCell("C2").value).toBe("Alpha Tower (ALPHA)");
    expect(lists.getCell("D2").value).toBe("Quality & Audit (QA)");
    expect(lists.getCell("E2").value).toBeNull();
    expect(workbook.definedNames.getRanges("DronaAuditRoles").ranges).toEqual(["'_DronaOptions'!$A$2:$A$206"]);
    expect(workbook.definedNames.getRanges("DronaAuditNoScope").ranges).toEqual(["'_DronaOptions'!$E$2"]);
    expect(sheet.conditionalFormattings).toHaveLength(3);
    if (process.env.QMS_DRONA_TEMPLATE_VISUAL === "1") {
      await mkdir("../../generated-artifacts", { recursive: true });
      await writeFile("../../generated-artifacts/drona-user-template.xlsx", bytes);
    }
  });

  it("uses empty dropdown ranges rather than fabricated roles or scopes when master choices are absent", async () => {
    const { default: ExcelJS } = await import("exceljs");
    const workbook = new ExcelJS.Workbook();
    const bytes = await buildDronaUserTemplate(await template(), { roles: [], projects: [], departments: [] });
    await workbook.xlsx.load(bytes.buffer as ArrayBuffer);
    expect(workbook.getWorksheet("_DronaOptions")!.getCell("A2").value).toBeNull();
    expect(workbook.definedNames.getRanges("DronaAuditProjects").ranges).toEqual(["'_DronaOptions'!$C$2"]);
    expect(JSON.stringify(workbook.worksheets[0]!.getCell("B1").note)).toContain("No Audit roles");
    expect(workbook.worksheets[0]!.getCell("D2").dataValidation.errorStyle).toBe("stop");
  });

  it("stores commas, quotes and formula-like master values as literal list items, not formulas", async () => {
    const { default: ExcelJS } = await import("exceljs");
    const workbook = new ExcelJS.Workbook();
    const bytes = await buildDronaUserTemplate(await template(), { ...options,
      roles: [{ id: "r1", name: 'Director, QA & "Audit"' }, { id: "r2", name: "=Example role" }],
    });
    await workbook.xlsx.load(bytes.buffer as ArrayBuffer);
    const values = [workbook.getWorksheet("_DronaOptions")!.getCell("A2").value, workbook.getWorksheet("_DronaOptions")!.getCell("A3").value];
    expect(values).toContain('Director, QA & "Audit"');
    expect(values).toContain("=Example role");
    expect(values.every(value => typeof value === "string")).toBe(true);
  });
});
