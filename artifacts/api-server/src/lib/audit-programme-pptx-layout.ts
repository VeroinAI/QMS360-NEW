import { mappedText, PPTX_EMPTY } from "./audit-pptx-mapping";

/** Format the saved wall-clock value, without shifting its date/time by timezone. */
export function programmeDate(value?: string): string {
  const text = mappedText(value);
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(text);
  if (!match) return text;
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(match[2]) - 1];
  if (!month) return text;
  return `${Number(match[3])} ${month} ${match[1]}, ${match[4]}:${match[5]}${text.includes("derived legacy") ? " (derived legacy)" : ""}`;
}

// Conservative em widths leave room for differences between Office fonts.
const width = (text: string) => Array.from(text).reduce((sum, char) =>
  sum + (/\s/.test(char) ? .35 : /[MW@%]|[^\u0000-\u024f]/.test(char) ? 1 : .7), 0);
export function programmeLines(text: string, ems: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      if (line && width(`${line} ${word}`) > ems) { lines.push(line); line = ""; }
      for (const char of word) {
        if (width(line + char) > ems) { lines.push(line); line = ""; }
        line += char;
      }
      line += " ";
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

function participantLines(text: string, ems: number): string[] {
  const separator = text.indexOf(" / ");
  if (separator <= 0 || separator + 3 >= text.length) return programmeLines(text, ems).filter(Boolean);
  const name = text.slice(0, separator).trim();
  const designation = text.slice(separator + 3).trim();
  const combined = `${name} / ${designation}`;
  if (width(combined) <= ems) return [combined];
  return [
    ...programmeLines(name, ems).filter(Boolean),
    ...programmeLines(`/ ${designation}`, ems).filter(Boolean),
  ];
}

/** Keep each participant on a fresh line and keep wrapped names within a card page. */
export function programmeParticipantPages(text: string, maxLines: number, ems: number): string[][] {
  if (!Number.isInteger(maxLines) || maxLines < 1) throw new Error("Participant card line limit must be positive");
  const names = text.split(/\r?\n/).map(name => name.trim()).filter(Boolean);
  if (!names.length) return [[PPTX_EMPTY]];
  const pages: string[][] = [[]];
  for (const name of names) {
    const lines = participantLines(name, ems);
    let offset = 0;
    while (offset < lines.length) {
      let page = pages.at(-1)!;
      if (page.length && (page.length >= maxLines || page.length + lines.length - offset > maxLines)) {
        pages.push([]);
        page = pages.at(-1)!;
      }
      const count = Math.min(maxLines - page.length, lines.length - offset);
      page.push(...lines.slice(offset, offset + count));
      offset += count;
      if (offset < lines.length) pages.push([]);
    }
  }
  return pages.filter(page => page.length);
}

/** Size participation text boxes to their content without exceeding the template card. */
export function programmeParticipantBoxHeight(lineCount: number, maxHeight: number, lineHeight = 1250): number {
  const lines = Math.max(1, Math.floor(lineCount));
  const contentHeight = lines * lineHeight * 127 + 36576;
  return Math.min(maxHeight, contentHeight);
}

export const PARTICIPATION_TOP = 1463040;
export const PARTICIPATION_BOTTOM = 6217920;
export const PARTICIPATION_CARD_GAP = 108000;
export const PARTICIPATION_HEADING_TOP_PAD = 96000;
export const PARTICIPATION_HEADING_HEIGHT = 228600;
export const PARTICIPATION_HEADING_GAP = 36000;
export const PARTICIPATION_BODY_TOP_OFFSET = PARTICIPATION_HEADING_TOP_PAD + PARTICIPATION_HEADING_HEIGHT + PARTICIPATION_HEADING_GAP;
export const PARTICIPATION_BOTTOM_PAD = 96000;
export const PARTICIPATION_LINE_HEIGHT_EMU = 1250 * 127; // 158,750 EMU
export const PARTICIPATION_BODY_PAD = 36576;
export const PARTICIPATION_MIN_CARD_HEIGHT = 660000;

export type ParticipationCardLayout = {
  lines: string[];
  cardY: number;
  cardHeight: number;
  headingY: number;
  headingHeight: number;
  bodyY: number;
  bodyHeight: number;
  circleY: number;
  iconY: number;
};

export function participationCardHeight(lineCount: number): number {
  const lines = Math.max(1, Math.floor(lineCount));
  const bodyHeight = lines * PARTICIPATION_LINE_HEIGHT_EMU + PARTICIPATION_BODY_PAD;
  return Math.max(PARTICIPATION_MIN_CARD_HEIGHT, PARTICIPATION_BODY_TOP_OFFSET + bodyHeight + PARTICIPATION_BOTTOM_PAD);
}

function participantWrappedLines(text: string, ems: number): string[] {
  const names = text.split(/\r?\n/).map(name => name.trim()).filter(Boolean);
  if (!names.length) return [PPTX_EMPTY];
  const lines = names.flatMap(name => participantLines(name, ems));
  return lines.length ? lines : [PPTX_EMPTY];
}

/**
 * Lay out the 4 right-hand participation cards (Audit team, Auditees present,
 * Not represented in the Opening meeting, Not represented in Closing meeting)
 * so all 4 fit cleanly within a single slide whenever possible, and dynamically
 * continue overflow lines onto additional slides without overlapping cards or footer.
 */
export function programmeParticipationPages(
  cards: readonly [string, string, string, string],
  widths: readonly [number, number, number, number],
): ParticipationCardLayout[][] {
  const allLines = cards.map((text, index) => participantWrappedLines(text, widths[index]!));
  const offsets = [0, 0, 0, 0];
  const availableHeight = PARTICIPATION_BOTTOM - PARTICIPATION_TOP - PARTICIPATION_CARD_GAP * 3;
  const pages: ParticipationCardLayout[][] = [];

  const hasRemaining = () => offsets.some((offset, i) => offset < allLines[i]!.length);
  const totalHeightFor = (counts: readonly number[]) =>
    counts.reduce((sum, count) => sum + participationCardHeight(count), 0);

  while (hasRemaining() || pages.length === 0) {
    const counts = [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) {
      const remaining = allLines[i]!.length - offsets[i]!;
      counts[i] = remaining > 0 ? 1 : 0;
    }

    let grew = true;
    while (grew) {
      grew = false;
      for (let i = 0; i < 4; i++) {
        const remaining = allLines[i]!.length - offsets[i]!;
        if (counts[i]! >= remaining) continue;
        const nextCounts = [...counts];
        nextCounts[i] = nextCounts[i]! + 1;
        if (totalHeightFor(nextCounts) <= availableHeight) {
          counts[i] = nextCounts[i]!;
          grew = true;
        }
      }
    }

    let y = PARTICIPATION_TOP;
    const page: ParticipationCardLayout[] = [];
    for (let i = 0; i < 4; i++) {
      const take = counts[i]!;
      const slice = take > 0 ? allLines[i]!.slice(offsets[i]!, offsets[i]! + take) : [PPTX_EMPTY];
      offsets[i] = offsets[i]! + take;
      const cardHeight = participationCardHeight(slice.length);
      const bodyHeight = slice.length * PARTICIPATION_LINE_HEIGHT_EMU + PARTICIPATION_BODY_PAD;
      const circleY = y + Math.min(140000, Math.max(80000, Math.round((cardHeight - 457200) / 2)));
      const iconY = circleY + Math.round((457200 - 210312) / 2);
      page.push({
        lines: slice,
        cardY: y,
        cardHeight,
        headingY: y + PARTICIPATION_HEADING_TOP_PAD,
        headingHeight: PARTICIPATION_HEADING_HEIGHT,
        bodyY: y + PARTICIPATION_BODY_TOP_OFFSET,
        bodyHeight,
        circleY,
        iconY,
      });
      y += cardHeight + PARTICIPATION_CARD_GAP;
    }
    pages.push(page);
  }
  return pages;
}

export function programmeEntries(rows: string[][]): Array<{ times: string; details: string }> {
  return rows.map(row => {
    const times = `Start: ${programmeDate(row[0])}\nEnd: ${programmeDate(row[1])}`;
    // PPTX milestones show main activities only. Keep remarks in the shared
    // report rows for other exports, but exclude them before wrapping/pagination.
    const lines = programmeLines(`Activity: ${mappedText(row[2])}`, 30);
    return { times, details: lines.join("\n") || PPTX_EMPTY };
  });
}

export const PROGRAMME_TOP = 1892808;
export const PROGRAMME_HEIGHT = 4343400;
const TIMES_HEIGHT = 330200;
const LINE_HEIGHT = 146050; // 11.5 points, matching the rendered paragraph spacing.
const DETAILS_PADDING = 41850;
const GAP = 28480;
export type ProgrammeActivityBlock = {
  times: string; details: string; continued: boolean;
  top: number; timesTop: number; detailsHeight: number; height: number;
};

/** One milestone per main activity; only visible content can require continuations. */
export function programmePages(rows: string[][]): ProgrammeActivityBlock[][] {
  const pages: ProgrammeActivityBlock[][] = [[]];
  let page = pages[0]!, used = 0;
  const newPage = () => { page = []; pages.push(page); used = 0; };
  const heightFor = (lines: number) => TIMES_HEIGHT + Math.max(3, lines) * LINE_HEIGHT + DETAILS_PADDING + GAP;
  const maxLines = Math.floor((PROGRAMME_HEIGHT - TIMES_HEIGHT - DETAILS_PADDING - GAP) / LINE_HEIGHT);
  for (const entry of programmeEntries(rows)) {
    let lines = entry.details.split("\n"), continued = false;
    // Keep an activity intact when it fits on a fresh slide.
    if (page.length && (page.length === 5 || heightFor(lines.length) > PROGRAMME_HEIGHT - used)) newPage();
    while (lines.length) {
      const part = lines.slice(0, maxLines), height = heightFor(part.length);
      const top = PROGRAMME_TOP + used;
      page.push({
        times: continued ? "" : entry.times,
        details: part.join("\n"), continued, top, timesTop: top + height - TIMES_HEIGHT - GAP,
        detailsHeight: height - TIMES_HEIGHT - GAP - DETAILS_PADDING, height,
      });
      used += height;
      lines = lines.slice(part.length);
      if (lines.length) { newPage(); continued = true; }
    }
  }
  return pages;
}
