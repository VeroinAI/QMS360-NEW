import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import { DATE_FORMATS, getDateFormat, setDateFormatResolver } from "@workspace/spreadsheet-dates";
import { AUDIT_CHECKLIST_HEADERS, buildAuditChecklistXlsx } from "./audit-checklist-xlsx";

describe("Audit Checklist email workbook", () => {
  it("exports the requested columns, mapped checklist values and a native organization-formatted finding date", () => {
    const bytes = buildAuditChecklistXlsx("Project A - Quality Audit", [{
      clause: "8.5.1",
      auditArea: "area-id",
      question: "Are controls in place?",
      description: "Review evidence",
      notes: "legacy note",
      auditFinding: "Minor NC",
      result: "Good Practices",
      findingDate: "2026-12-08",
    }], new Map([["area-id", "Production"]]));
    const workbook = XLSX.read(bytes, { type: "buffer", cellDates: true, cellNF: true });
    const sheet = workbook.Sheets["Audit Checklist"]!;
    const rows = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1, raw: true });

    expect(rows[0]).toEqual([...AUDIT_CHECKLIST_HEADERS]);
    expect(rows[1]).toEqual([
      "Project A - Quality Audit", "8.5.1", "Production", "Are controls in place?",
      "Review evidence", "Minor NC", expect.any(Date),
    ]);
    expect(sheet.G2?.z).toBe("dd/mm/yyyy");
    expect(sheet["!autofilter"]?.ref).toBe("A1:G2");
  });

  it("keeps an empty checklist as a valid header-only workbook", () => {
    const workbook = XLSX.read(buildAuditChecklistXlsx("Audit A", [], new Map()), { type: "buffer" });
    expect(XLSX.utils.sheet_to_json<any[]>(workbook.Sheets["Audit Checklist"]!, { header: 1 }))
      .toEqual([[...AUDIT_CHECKLIST_HEADERS]]);
  });

  it("uses the configured organization date format in Excel cells", () => {
    const previous = getDateFormat();
    try {
      for (const format of DATE_FORMATS) {
        setDateFormatResolver(() => format);
        const workbook = XLSX.read(buildAuditChecklistXlsx("Audit A", [{ findingDate: "2026-12-08" }], new Map()), {
          type: "buffer", cellDates: true, cellNF: true,
        });
        const cell = workbook.Sheets["Audit Checklist"]!.G2!;
        expect(cell.z).toBe(format.toLowerCase());
        expect(cell.w).toBe(format.replace("DD", "08").replace("MM", "12").replace("YYYY", "2026"));
      }
    } finally {
      setDateFormatResolver(() => previous);
    }
  });
});
