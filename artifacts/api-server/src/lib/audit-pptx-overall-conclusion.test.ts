import { describe, expect, it } from "vitest";
import { fitOverallConclusion } from "./audit-pptx-overall-conclusion";

const sentence = "The audit reviewed records and site controls against ISO 9001:2015. ";

describe("Overall conclusion sizing", () => {
  it("keeps the template size for short text and shrinks as text grows", () => {
    expect(fitOverallConclusion("Effective.").size).toBe(1400);
    const medium = fitOverallConclusion(sentence.repeat(9));
    expect(medium.size).toBeLessThan(1400);
    expect(medium.size).toBeGreaterThanOrEqual(800);
    expect(medium.pages).toHaveLength(1);
    expect(fitOverallConclusion(sentence.repeat(14)).size).toBeLessThan(medium.size);
  });
  it("continues very long text without losing words", () => {
    const text = sentence.repeat(60).trim();
    const fit = fitOverallConclusion(text);
    expect(fit.size).toBe(800);
    expect(fit.pages.length).toBeGreaterThan(1);
    expect(fit.pages.join(" ")).toBe(text);
  });
});
