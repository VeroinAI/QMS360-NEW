import type { Element } from "@xmldom/xmldom";
import { auditTableLines, formatAuditTableText } from "./audit-pptx-ofi-layout";

const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const P = "http://schemas.openxmlformats.org/presentationml/2006/main";
const nodes = (node: Element, tag: string) => Array.from(node.getElementsByTagNameNS(A, tag));
export const CONFORMING_HEADERS = ["Clause Reference", "Audit Area", "Description", "Evidence"];
const WIDTHS = [2100000, 2360000, 3991672, 2640000]; // Original frame width: 11091672.
const LINE = 177800;
const MARGIN = 73152;
type DisplayRow = { cells: string[]; height: number };

export function conformingPages(table: Element, data: string[][]): DisplayRow[][] {
  const slots = nodes(table, "tr").slice(1);
  const budget = slots.reduce((height, row) => height + Number(row.getAttribute("h")), 0);
  const minimum = Number(slots[0]!.getAttribute("h"));
  if (!data.length) return [slots.map(row => ({ cells: ["", "", "", ""], height: Number(row.getAttribute("h")) }))];
  const capacity = Math.floor((budget - MARGIN * 2) / LINE);
  const pages: DisplayRow[][] = [[]];
  let used = 0;
  for (const row of data) {
    const lines = WIDTHS.map((width, col) => auditTableLines(row[col] ?? "", width));
    const longest = Math.max(...lines.map(cell => cell.length));
    for (let offset = 0; offset < longest; offset += capacity) {
      const height = Math.max(minimum, Math.min(capacity, longest - offset) * LINE + MARGIN * 2);
      if (used + height > budget && pages.at(-1)!.length) { pages.push([]); used = 0; }
      pages.at(-1)!.push({ cells: lines.map(cell => cell.slice(offset, offset + capacity).join("\n")), height });
      used += height;
    }
  }
  return pages;
}

export function renderConformingPage(table: Element, page: DisplayRow[], setText: (element: Element, value: string) => void) {
  const grid = nodes(table, "tblGrid")[0]!;
  grid.appendChild(nodes(grid, "gridCol").at(-1)!.cloneNode(true));
  nodes(grid, "gridCol").forEach((column, i) => column.setAttribute("w", String(WIDTHS[i])));
  const [header, ...body] = nodes(table, "tr");
  const addAreaCell = (row: Element) => {
    const cells = nodes(row, "tc");
    row.insertBefore(cells[1]!.cloneNode(true), cells[1]!);
  };
  addAreaCell(header!);
  nodes(header!, "tc").forEach((cell, i) => setText(cell, CONFORMING_HEADERS[i]!));
  const prototype = body[1]!.cloneNode(true) as Element;
  addAreaCell(prototype);
  for (const row of body) table.removeChild(row);
  for (const { cells, height } of page) {
    const row = prototype.cloneNode(true) as Element;
    row.setAttribute("h", String(height));
    nodes(row, "tc").forEach((cell, i) => {
      setText(cell, cells[i]!);
      formatAuditTableText(cell);
      const props = nodes(cell, "tcPr")[0]!;
      props.setAttribute("marT", String(MARGIN));
      props.setAttribute("marB", String(MARGIN));
      props.setAttribute("anchor", "t");
    });
    table.appendChild(row);
  }
  let frame = table.parentNode as Element;
  while (frame.namespaceURI !== P || frame.localName !== "graphicFrame") frame = frame.parentNode as Element;
  nodes(frame, "ext")[0]!.setAttribute("cy", String(Number(header!.getAttribute("h")) + page.reduce((sum, row) => sum + row.height, 0)));
}
