/** Executive summary "Overall conclusion" box: 5257800 x 1280160 EMU of usable text area. */
const WIDTH_PT = 5257800 / 12700;
const HEIGHT_PT = 1280160 / 12700;
const MAX_SIZE = 1400;
const MIN_SIZE = 800;
// Slightly generous averages for Calibri italic, so estimates err towards fitting.
const CHAR_WIDTH_EM = 0.5;
const LINE_HEIGHT_EM = 1.2;

/** Word-wrap the text into estimated display lines at the given size (hundredths of a point). */
function wrap(text: string, size: number): string[] {
  const perLine = Math.floor(WIDTH_PT / (size / 100 * CHAR_WIDTH_EM));
  return text.split(/\r?\n/).flatMap(paragraph => {
    const lines: string[] = [];
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      for (let start = 0; start < word.length; start += perLine) {
        const part = word.slice(start, start + perLine);
        if (line && line.length + 1 + part.length > perLine) { lines.push(line); line = part; }
        else line = line ? `${line} ${part}` : part;
      }
    }
    lines.push(line);
    return lines;
  });
}
const capacity = (size: number) => Math.floor(HEIGHT_PT / (size / 100 * LINE_HEIGHT_EM));

/**
 * Use the largest size at which the whole text fits. Text too long even at the
 * smallest readable size continues on further slides; nothing is cut off.
 */
export function fitOverallConclusion(text: string): { size: number; pages: string[] } {
  for (let size = MAX_SIZE; size >= MIN_SIZE; size -= 50) {
    if (wrap(text, size).length <= capacity(size)) return { size, pages: [text] };
  }
  const lines = wrap(text, MIN_SIZE);
  const perPage = capacity(MIN_SIZE);
  const pages: string[] = [];
  // Wrapped lines rejoin with spaces so PowerPoint reflows them naturally.
  for (let start = 0; start < lines.length; start += perPage) pages.push(lines.slice(start, start + perPage).join(" "));
  return { size: MIN_SIZE, pages };
}
