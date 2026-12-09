import { describe, expect, it } from "vitest";
import {
  PARTICIPATION_BOTTOM,
  programmeParticipantBoxHeight,
  programmeParticipantPages,
  programmeParticipationPages,
} from "./audit-programme-pptx-layout";

describe("Audit programme participation layout", () => {
  it("starts each participant on a new line and keeps line groups within the card capacity", () => {
    expect(programmeParticipantPages("Alice Engineer\nBob Tester", 4, 26))
      .toEqual([["Alice Engineer", "Bob Tester"]]);
  });

  it("keeps a designation beside the name when it fits, otherwise moves the full designation below", () => {
    const participant = "Noura Al-Qahtani / Corporate QA/QC Manager";
    expect(programmeParticipantPages(participant, 4, 29)).toEqual([[participant]]);
    expect(programmeParticipantPages(participant, 4, 26))
      .toEqual([["Noura Al-Qahtani", "/ Corporate QA/QC Manager"]]);
  });

  it("continues unusually long names across pages instead of exceeding the card line limit", () => {
    const pages = programmeParticipantPages(`${"A".repeat(80)}\nBob Tester`, 2, 10);
    expect(pages.length).toBeGreaterThan(1);
    expect(pages.every(page => page.length <= 2)).toBe(true);
    expect(pages.flat().at(-1)).toBe("Bob Tester");
  });

  it("sizes the text box to its lines but caps it at the template card height", () => {
    expect(programmeParticipantBoxHeight(3, 731520)).toBe(512826);
    expect(programmeParticipantBoxHeight(8, 731520)).toBe(731520);
  });

  it("fits all 4 participation tiles onto one slide when content fits and overflows cleanly onto continuation slides", () => {
    const single = programmeParticipationPages(
      ["Test User 1 / Line Engineer\nTest User 2 / QAQC Civil Engineer", "Sara Al-Dosari\nNoura Al-Qahtani / QA/QC Manager\nAjay Mishra", "Fahad Al-Mutairi / Program Director", "Noura Al-Qahtani / QA/QC Manager"],
      [29, 29, 29, 29],
    );
    expect(single).toHaveLength(1);
    const cards = single[0]!;
    for (let i = 0; i < 3; i++) {
      expect(cards[i]!.cardY + cards[i]!.cardHeight).toBeLessThan(cards[i + 1]!.cardY);
    }
    expect(cards[3]!.cardY + cards[3]!.cardHeight).toBeLessThanOrEqual(PARTICIPATION_BOTTOM);

    const manyOpening = Array.from({ length: 12 }, (_, i) => `Opening Absent ${i + 1}`).join("\n");
    const manyClosing = Array.from({ length: 12 }, (_, i) => `Closing Absent ${i + 1}`).join("\n");
    const multi = programmeParticipationPages(
      ["Lead Auditor", "Auditee One\nAuditee Two", manyOpening, manyClosing],
      [29, 29, 29, 29],
    );
    expect(multi.length).toBeGreaterThan(1);
    for (const page of multi) {
      for (let i = 0; i < 3; i++) {
        expect(page[i]!.cardY + page[i]!.cardHeight).toBeLessThan(page[i + 1]!.cardY);
      }
      expect(page[3]!.cardY + page[3]!.cardHeight).toBeLessThanOrEqual(PARTICIPATION_BOTTOM);
    }
    expect(multi.flatMap(p => p[2]!.lines)).toEqual(expect.arrayContaining(["Opening Absent 1", "Opening Absent 12"]));
    expect(multi.flatMap(p => p[3]!.lines)).toEqual(expect.arrayContaining(["Closing Absent 1", "Closing Absent 12"]));
  });
});
