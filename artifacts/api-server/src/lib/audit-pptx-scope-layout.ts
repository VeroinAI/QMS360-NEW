import { programmeLines } from "./audit-programme-pptx-layout";

export type ScopeLine = { text: string; bold: boolean; bullet: boolean };

/** Keep headings with their first data line and continue long bullets unmarked. */
export function scopePages(text: string, objective = false, tileWidthEm = 21): ScopeLine[][] {
  const capacity = objective ? 2 : 16;
  // programmeLines deliberately overestimates Latin glyph widths for safer
  // wrapping. Calibrate that estimate to the real tile width; subtract the
  // 9pt hanging indent used by body and bullet paragraphs.
  const conservativeWidth = tileWidthEm * 1.1;
  const bodyWidth = Math.max(1, conservativeWidth - 0.9);
  const lines: ScopeLine[] = text.split(/\r?\n/).flatMap(paragraph => {
    const bold = !objective && /^\d+\.\s/.test(paragraph);
    const bullet = !objective && paragraph.startsWith("• ");
    const content = bullet ? paragraph.slice(2) : paragraph;
    return programmeLines(content, objective ? 78 : bold ? conservativeWidth : bodyWidth)
      .map((text, index) => ({ text, bold, bullet: bullet && index === 0 }));
  });
  const pages: ScopeLine[][] = [[]];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const page = pages.at(-1)!;
    if (page.length === capacity || (line.bold && page.length === capacity - 1 && lines[i + 1])) pages.push([]);
    pages.at(-1)!.push(line);
  }
  return pages;
}
