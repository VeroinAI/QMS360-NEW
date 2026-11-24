import { programmeLines } from "./audit-programme-pptx-layout";

export type ScopeLine = { text: string; bold: boolean; bullet: boolean };

/** Keep headings with their first data line and continue long bullets unmarked. */
export function scopePages(text: string, objective = false): ScopeLine[][] {
  const capacity = objective ? 2 : 16;
  const lines: ScopeLine[] = text.split(/\r?\n/).flatMap(paragraph => {
    const bold = !objective && /^\d+\.\s/.test(paragraph);
    const bullet = !objective && paragraph.startsWith("• ");
    const content = bullet ? paragraph.slice(2) : paragraph;
    return programmeLines(content, objective ? 78 : bullet ? 19 : 21)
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
