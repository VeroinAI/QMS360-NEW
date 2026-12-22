import { DOMParser } from "@xmldom/xmldom";
import { describe, expect, it } from "vitest";
import { auditTableLines, ofiPages } from "./audit-pptx-ofi-layout";

const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const originalWidths = [731520, 4343400, 2606040, 2514600, 896112];

function tableXml() {
  const columns = originalWidths.map(width => `<a:gridCol w="${width}"/>`).join("");
  const rows = Array.from({ length: 4 }, () => '<a:tr h="676656"/>').join("");
  const doc = new DOMParser().parseFromString(
    `<a:tbl xmlns:a="${A}"><a:tblGrid>${columns}</a:tblGrid>${rows}</a:tbl>`,
    "application/xml",
  );
  return doc.getElementsByTagNameNS(A, "tbl")[0]!;
}

describe("Audit OFI PowerPoint Ref column", () => {
  it("widens the reference cell to keep a finding number on one line", () => {
    const table = tableXml();
    const reference = "QAM-IA-123456-OFI-0002";
    const pages = ofiPages(table, [[reference, "Testing and commissioning\nRandom Findings", "Evidence", "Requirement", "OFI"]],
      { singleLineReference: true });
    const columns = Array.from(table.getElementsByTagNameNS(A, "gridCol"));
    const updatedWidths = columns.map(column => Number(column.getAttribute("w")));

    expect(pages[0]?.rows[0]?.cells[0]).toBe(reference);
    expect(pages[0]?.rows[0]?.cells[0]).not.toContain("\n");
    expect(pages[0]?.referenceFontSize).toBe(900);
    expect(updatedWidths[0]).toBeGreaterThan(originalWidths[0]!);
    expect(updatedWidths[1]).toBeLessThan(originalWidths[1]!);
    expect(updatedWidths.reduce((sum, width) => sum + width, 0))
      .toBe(originalWidths.reduce((sum, width) => sum + width, 0));
  });

  it("uses available table column width and wraps at word boundaries without leading spaces", () => {
    // Conforming Areas Audit Area column (2360000 EMU): fits on one line.
    expect(auditTableLines("Construction and site works", 2360000)).toEqual(["Construction and site works"]);
    // NCR Pending With column (1572472 EMU): fits on one line instead of "Sara Al-Dos / ari".
    expect(auditTableLines("Sara Al-Dosari", 1572472)).toEqual(["Sara Al-Dosari"]);
    // NCR Audit Area column (1450000 EMU): wraps cleanly at word boundary, never "Constructi / on".
    const ncrArea = auditTableLines("Construction and site works", 1450000);
    expect(ncrArea.every(line => !line.startsWith(" "))).toBe(true);
    expect(ncrArea.map(line => line.trim())).toEqual(["Construction and", "site works"]);
    // Long prose in NCR Finding column (1850000 EMU): no mid-word splits or leading spaces.
    const finding = auditTableLines(
      "While testing the Add User from Drona feature in Production, we encountered a backend error because the code is referring to the module column.",
      1850000,
    );
    expect(finding.every(line => !line.startsWith(" "))).toBe(true);
    expect(finding.length).toBeLessThanOrEqual(8);
  });
});
