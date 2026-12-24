import type { Element } from "@xmldom/xmldom";

const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
export const NCR_HEADERS = ["Ref", "Date", "Finding", "Objective evidence", "Audit Area", "Pending With", "Grade"];
const WIDTHS = [1850000, 1450000, 1850000, 1650000, 1450000, 1572472, 1269200];
const nodes = (node: Element, tag: string) => Array.from(node.getElementsByTagNameNS(A, tag));

/** Extend the original artwork with Date and Pending With; preserve Grade shading. */
export function prepareNcrTable(table: Element, setText: (node: Element, value: string) => void) {
  const grid = nodes(table, "tblGrid")[0]!;
  const columns = nodes(grid, "gridCol");
  grid.insertBefore(columns[0]!.cloneNode(true), columns[1]!);
  grid.insertBefore(columns.at(-2)!.cloneNode(true), columns.at(-1)!);
  nodes(grid, "gridCol").forEach((column, index) => column.setAttribute("w", String(WIDTHS[index])));
  nodes(table, "tr").forEach((row, index) => {
    const cells = nodes(row, "tc");
    row.insertBefore(cells[1]!.cloneNode(true), cells[1]!);
    row.insertBefore(cells.at(-2)!.cloneNode(true), cells.at(-1)!);
    if (index === 0) nodes(row, "tc").forEach((cell, col) => setText(cell, NCR_HEADERS[col]!));
    if (index === 1) {
      nodes(row, "tc")[0]!.setAttribute("gridSpan", String(NCR_HEADERS.length));
      // The category band is uniform; only actual finding grades are shaded.
      const last = cells.at(-1)!, props = nodes(last, "tcPr")[0]!;
      last.replaceChild(nodes(cells.at(-2)!, "tcPr")[0]!.cloneNode(true), props);
    }
  });
}

/** Client grade colour key; unlisted values keep the template shading. */
const GRADE_FILLS: Record<string, string> = { major: "C0273B", moderate: "E3800B", minor: "5877B5", ofi: "2A9D8F" };

/** Colour each finding's Grade cell, with white text for contrast. Run after the rows are filled. */
export function shadeNcrGrades(table: Element) {
  const doc = table.ownerDocument!;
  const solid = (color: string) => {
    const fill = doc.createElementNS(A, "a:solidFill"), rgb = doc.createElementNS(A, "a:srgbClr");
    rgb.setAttribute("val", color); fill.appendChild(rgb);
    return fill;
  };
  const children = (node: Element) => Array.from(node.childNodes).filter((child): child is Element => child.nodeType === 1);
  const isFill = (node: Element) => ["noFill", "solidFill", "gradFill", "blipFill", "pattFill", "grpFill"].includes(node.localName!);
  for (const row of nodes(table, "tr").slice(2)) {
    const cell = nodes(row, "tc").at(-1)!;
    const color = GRADE_FILLS[nodes(cell, "t").map(t => t.textContent ?? "").join("").trim().toLowerCase()];
    if (!color) continue;
    // Fill must replace only the cell's own fill (not border fills) and keep schema order.
    const props = nodes(cell, "tcPr")[0]!;
    children(props).filter(isFill).forEach(child => props.removeChild(child));
    props.insertBefore(solid(color), children(props).find(child => ["headers", "extLst"].includes(child.localName!)) ?? null);
    for (const run of nodes(cell, "rPr")) {
      children(run).filter(isFill).forEach(child => run.removeChild(child));
      run.insertBefore(solid("FFFFFF"), children(run).find(child => child.localName !== "ln") ?? null);
    }
  }
}
