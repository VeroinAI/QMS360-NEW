import type { Document, Element } from "@xmldom/xmldom";

const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const P = "http://schemas.openxmlformats.org/presentationml/2006/main";
const nodes = (node: Element, ns: string, tag: string) => Array.from(node.getElementsByTagNameNS(ns, tag));
const LINE = 177800; // 14pt at an explicit 11pt font.
const INSET = 73152;
const REF_MIN_WIDTH = 1508760; // 1.65in
const FINDING_MIN_WIDTH = 2743200; // 3in
const REF_FONT_SIZE = 900; // 9pt
type OfiRow = { cells: string[]; height: number };
export type OfiPage = { rows: OfiRow[]; continuation?: { reference: string; lines: string[] }; referenceFontSize?: number };

/** Proportional glyph width in ems with italic/Office safety so cells use full width without overflowing. */
export function glyphWidthEm(char: string): number {
  if (/[ \t.,:;!'|()[\]{}]/.test(char)) return 0.30;
  if (/[ijlIfrt\-\/\\]/.test(char)) return 0.34;
  if (/[mw]/.test(char)) return 0.78;
  if (/[a-z]/.test(char)) return 0.52;
  if (/[0-9]/.test(char)) return 0.56;
  if (/[MW@%]/.test(char)) return 0.96;
  if (/[A-Z]/.test(char)) return 0.68;
  if (/[^\u0000-\u024f]/u.test(char)) return 1.05;
  return 0.58;
}

/** Word-aware proportional wrapping that uses available cell width and preserves every character. */
export function wrapAuditTableText(text: string, width: number, fontSizePt = 11, inset = INSET): string[] {
  const usable = Math.max(fontSizePt * 12700, (width - inset * 2) * 0.96);
  const capacity = usable / (fontSizePt * 12700);
  return text.split(/\r?\n/).flatMap(paragraph => {
    const result: string[] = [];
    let line = "", used = 0;
    for (const char of paragraph) {
      const w = glyphWidthEm(char);
      if (line && used + w > capacity) {
        if (char === " ") {
          result.push(line + char);
          line = "";
          used = 0;
          continue;
        }
        const space = line.lastIndexOf(" ");
        if (space > 0) {
          result.push(line.slice(0, space + 1));
          line = line.slice(space + 1);
          used = Array.from(line).reduce((n, c) => n + glyphWidthEm(c), 0);
        } else {
          result.push(line);
          line = "";
          used = 0;
        }
      }
      line += char;
      used += w;
    }
    return [...result, line];
  });
}

/** Conservative proportional wrapping, preserving every character (including unbroken identifiers). */
export function auditTableLines(text: string, width: number): string[] {
  return wrapAuditTableText(text, width, 11, INSET);
}

function referenceWidth(text: string): number {
  const glyphUnits = (char: string) => /[MW@%]/u.test(char) ? 0.82
    : /[A-Z]/u.test(char) ? 0.62
    : /[a-z]/u.test(char) ? 0.52
    : /[0-9]/u.test(char) ? 0.56
    : /[._\-\/]/u.test(char) ? 0.36 : 0.86;
  const textWidth = Array.from(text).reduce((sum, char) => sum + glyphUnits(char), 0)
    * (REF_FONT_SIZE / 100) * 12700;
  // Office readers can apply both table-cell margins and text-body insets.
  return Math.ceil(textWidth + INSET * 4);
}

function fitReferenceColumn(table: Element, rows: string[][]): number {
  const columns = nodes(table, A, "tblGrid")[0] ? nodes(nodes(table, A, "tblGrid")[0]!, A, "gridCol") : [];
  if (columns.length < 2) throw new Error("OFI table is missing its Ref or Finding column");
  const refWidth = Number(columns[0]!.getAttribute("w"));
  const findingWidth = Number(columns[1]!.getAttribute("w"));
  const maxRefWidth = refWidth + findingWidth - FINDING_MIN_WIDTH;
  const desiredWidth = Math.max(REF_MIN_WIDTH, ...rows.map(row => referenceWidth(row[0] ?? "")));
  const fittedWidth = Math.max(refWidth, Math.min(desiredWidth, maxRefWidth));
  const increase = fittedWidth - refWidth;
  columns[0]!.setAttribute("w", String(fittedWidth));
  columns[1]!.setAttribute("w", String(findingWidth - increase));
  return fittedWidth;
}

export function ofiPages(table: Element, rows: string[][], options?: {
  labels?: string[]; findingType?: string; singleLineReference?: boolean;
}): OfiPage[] {
  if (options?.singleLineReference) fitReferenceColumn(table, rows);
  const templateRows = nodes(table, A, "tr");
  const budget = templateRows.slice(2).reduce((sum, row) => sum + Number(row.getAttribute("h")), 0);
  const widths = nodes(table, A, "gridCol").map(col => Number(col.getAttribute("w")));
  const maxLines = Math.floor((budget - INSET * 2) / LINE);
  // Reserve one line for a continuation notice only for exceptional, page-sized cells.
  const pages: OfiPage[] = [{ rows: [], ...(options?.singleLineReference ? { referenceFontSize: REF_FONT_SIZE } : {}) }];
  let used = 0;
  for (const row of rows) {
    const wrapped = row.map((cell, i) => i === 0 && options?.singleLineReference
      ? [cell] : auditTableLines(cell, widths[i]!));
    const overflow = wrapped.some(cell => cell.length > maxLines);
    const limit = overflow ? maxLines - 1 : maxLines;
    const cells = wrapped.map(cell => [
      ...cell.slice(0, limit), ...(cell.length > limit ? ["(Text continues)"] : []),
    ].join("\n"));
    const height = Math.max(676656, Math.max(...wrapped.map(cell => Math.min(cell.length, limit) + (cell.length > limit ? 1 : 0))) * LINE + INSET * 2);
    if (used + height > budget && pages.at(-1)!.rows.length) {
      pages.push({ rows: [], ...(options?.singleLineReference ? { referenceFontSize: REF_FONT_SIZE } : {}) });
      used = 0;
    }
    pages.at(-1)!.rows.push({ cells, height }); used += height;
    if (overflow) {
      const labels = options?.labels ?? ["Finding reference", "Audit area / finding", "Objective evidence", "Requirement", "Grade"];
      const rest = wrapped.flatMap((cell, col) => cell.length > limit
        ? auditTableLines(`${labels[col]} (continued)\n${cell.slice(limit).join("\n")}`, widths.reduce((a, b) => a + b, 0)) : []);
      const heading = auditTableLines(`Continued text for ${row[0]} — not an additional ${options?.findingType ?? "OFI"}`, widths.reduce((a, b) => a + b, 0));
      const capacity = Math.max(1, maxLines - heading.length);
      for (let i = 0; i < rest.length; i += capacity) pages.push({
        rows: [], continuation: { reference: row[0]!, lines: [...heading, ...rest.slice(i, i + capacity)] },
        ...(options?.singleLineReference ? { referenceFontSize: REF_FONT_SIZE } : {}),
      });
      // A following finding starts on its own table page, never inside continuation text.
      pages.push({ rows: [], ...(options?.singleLineReference ? { referenceFontSize: REF_FONT_SIZE } : {}) }); used = 0;
    }
  }
  if (pages.length > 1 && !pages.at(-1)!.rows.length && !pages.at(-1)!.continuation) pages.pop();
  return pages;
}

/** Explicit spacing is inserted BEFORE template bullet/default-run properties. */
export function formatAuditTableText(container: Element, fontSize = 1100) {
  const doc = container.ownerDocument!;
  for (const body of nodes(container, A, "bodyPr")) {
    for (const tag of ["normAutofit", "spAutoFit", "noAutofit"]) for (const child of nodes(body, A, tag)) body.removeChild(child);
    body.setAttribute("wrap", "none");
    // Use a single margin layer on tcPr (for table cells) rather than double-applying bodyPr insets.
    const isCell = container.localName === "tc";
    body.setAttribute("lIns", isCell ? "0" : String(INSET));
    body.setAttribute("rIns", isCell ? "0" : String(INSET));
    body.setAttribute("tIns", "0"); body.setAttribute("bIns", "0");
    body.appendChild(doc.createElementNS(A, "a:noAutofit"));
  }
  for (const props of nodes(container, A, "tcPr")) {
    props.setAttribute("marL", String(INSET));
    props.setAttribute("marR", String(INSET));
  }
  for (const paragraph of nodes(container, A, "p")) {
    let props = nodes(paragraph, A, "pPr")[0];
    if (!props) { props = doc.createElementNS(A, "a:pPr"); paragraph.insertBefore(props, paragraph.firstChild); }
    for (const tag of ["lnSpc", "spcBef", "spcAft"]) for (const child of nodes(props, A, tag)) props.removeChild(child);
    for (const tag of ["spcAft", "spcBef", "lnSpc"]) {
      const spacing = doc.createElementNS(A, `a:${tag}`), value = doc.createElementNS(A, "a:spcPts");
      value.setAttribute("val", tag === "lnSpc" ? "1400" : "0");
      spacing.appendChild(value); props.insertBefore(spacing, props.firstChild);
    }
    for (const tag of ["rPr", "endParaRPr"]) for (const run of nodes(paragraph, A, tag)) run.setAttribute("sz", String(fontSize));
  }
}

export function renderOfiPage(doc: Document, table: Element, page: OfiPage, setText: (node: Element, value: string) => void,
  emptyMessage = "No opportunities for improvement recorded.") {
  const rows = nodes(table, A, "tr"), prototype = rows[2]!.cloneNode(true) as Element;
  for (const row of rows.slice(2)) table.removeChild(row);
  for (const item of page.rows) {
    const row = prototype.cloneNode(true) as Element; row.setAttribute("h", String(item.height));
    nodes(row, A, "tc").forEach((cell, i) => {
      setText(cell, item.cells[i]!); formatAuditTableText(cell, i === 0 ? page.referenceFontSize ?? 1100 : 1100);
      const props = nodes(cell, A, "tcPr")[0]!;
      props.setAttribute("marT", String(INSET)); props.setAttribute("marB", String(INSET)); props.setAttribute("anchor", "t");
    });
    table.appendChild(row);
  }
  let frame = table.parentNode as Element;
  while (frame.localName !== "graphicFrame") frame = frame.parentNode as Element;
  const height = nodes(table, A, "tr").reduce((sum, row) => sum + Number(row.getAttribute("h")), 0);
  nodes(frame, A, "ext")[0]!.setAttribute("cy", String(height));
  if (!page.rows.length) {
    // Empty state and continued prose are text boxes, never fabricated finding rows.
    const tree = frame.parentNode!;
    const box = doc.createElementNS(P, "p:sp");
    const id = Math.max(...nodes(tree as Element, P, "cNvPr").map(n => Number(n.getAttribute("id")))) + 1;
    const properties = doc.createElementNS(P, "p:nvSpPr");
    const info = doc.createElementNS(P, "p:cNvPr"); info.setAttribute("id", String(id)); info.setAttribute("name", "OFI section note");
    properties.appendChild(info); properties.appendChild(doc.createElementNS(P, "p:cNvSpPr")); properties.appendChild(doc.createElementNS(P, "p:nvPr")); box.appendChild(properties);
    const geometry = doc.createElementNS(P, "p:spPr"), transform = doc.createElementNS(A, "a:xfrm");
    const off = nodes(frame, A, "off")[0]!.cloneNode(true) as Element;
    off.setAttribute("y", String(Number(off.getAttribute("y")) + height + INSET));
    const ext = nodes(frame, A, "ext")[0]!.cloneNode(true) as Element; ext.setAttribute("cy", "3383280");
    transform.appendChild(off); transform.appendChild(ext); geometry.appendChild(transform); box.appendChild(geometry);
    const body = nodes(prototype, A, "txBody")[0]!.cloneNode(true) as Element;
    const txBody = doc.createElementNS(P, "p:txBody");
    for (const child of Array.from(body.childNodes)) txBody.appendChild(child.cloneNode(true));
    box.appendChild(txBody);
    const notice = page.continuation
      ? page.continuation.lines.join("\n")
      : emptyMessage;
    setText(box, notice); formatAuditTableText(box); tree.appendChild(box);
  }
}
