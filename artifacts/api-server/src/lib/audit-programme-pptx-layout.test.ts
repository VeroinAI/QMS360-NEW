import { describe, expect, it } from "vitest";
import { programmeParticipantBoxHeight, programmeParticipantPages } from "./audit-programme-pptx-layout";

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
});
