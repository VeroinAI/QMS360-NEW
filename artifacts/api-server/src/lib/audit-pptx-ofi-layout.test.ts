import { DOMParser } from "@xmldom/xmldom";
import { describe, expect, it } from "vitest";
import { ofiPages } from "./audit-pptx-ofi-layout";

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
});
