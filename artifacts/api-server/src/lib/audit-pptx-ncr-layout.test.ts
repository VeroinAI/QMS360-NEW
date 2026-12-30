import { DOMParser } from "@xmldom/xmldom";
import { describe, expect, it } from "vitest";
import { shadeNcrGrades } from "./audit-pptx-ncr-layout";
import { auditPptxMappings } from "./audit-pptx-mapping";

const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const cell = (text: string) => `<a:tc><a:txBody><a:p><a:r><a:rPr><a:solidFill><a:srgbClr val="111111"/></a:solidFill><a:latin typeface="X"/></a:rPr><a:t>${text}</a:t></a:r></a:p></a:txBody><a:tcPr><a:lnL><a:solidFill><a:srgbClr val="222222"/></a:solidFill></a:lnL><a:solidFill><a:srgbClr val="DDD1EF"/></a:solidFill></a:tcPr></a:tc>`;

describe("Audit NCR PowerPoint finding mapping", () => {
  it("keeps Audit Area only in its own column", () => {
    const mapped = auditPptxMappings([{
      key: "non-conformities",
      title: "Non-conformity register",
      fields: [],
      notes: [],
      photos: [],
      tables: [{
        title: "Non-conformity register",
        columns: ["Ref", "Date", "Finding", "Objective evidence", "Audit Area", "Pending With", "Grade"],
        rows: [["NCR-001", "18-12-2026", "Procedure is not followed", "-", "QMS and documentation", "Audit Lead", "Minor"]],
      }],
    }]).get(11)!.tables[0]!;
    expect(mapped[0]![2]).toBe("Procedure is not followed");
    expect(mapped[0]![4]).toBe("QMS and documentation");
    expect(mapped[0]![2]).not.toContain(mapped[0]![4]!);
  });
});

describe("Audit NCR PowerPoint grade colours", () => {
  it("colours only finding Grade cells by value and keeps borders", () => {
    const grades = ["Grade", "Band", "Major", "Moderate", "Minor", "Unclassified NC"];
    const doc = new DOMParser().parseFromString(
      `<a:tbl xmlns:a="${A}">${grades.map(g => `<a:tr>${cell("Major")}${cell(g)}</a:tr>`).join("")}</a:tbl>`,
      "application/xml",
    );
    shadeNcrGrades(doc.documentElement!);
    const cells = Array.from(doc.getElementsByTagNameNS(A, "tc"));
    const colors = (index: number) => Array.from(cells[index]!.getElementsByTagNameNS(A, "srgbClr")).map(n => n.getAttribute("val"));
    const gradeColors = grades.map((_, row) => colors(row * 2 + 1));
    const unchanged = ["111111", "222222", "DDD1EF"];
    expect(gradeColors).toEqual([
      unchanged, unchanged,
      ["FFFFFF", "222222", "C0273B"], ["FFFFFF", "222222", "E3800B"], ["FFFFFF", "222222", "5877B5"],
      unchanged,
    ]);
    expect(colors(4)).toEqual(unchanged);
  });
});
