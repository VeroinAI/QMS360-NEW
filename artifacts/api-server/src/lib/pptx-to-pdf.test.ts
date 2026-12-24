import { readFile } from "node:fs/promises";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { convertPptxToPdf } from "./pptx-to-pdf";

describe("PowerPoint-to-PDF conversion", () => {
  it("keeps the source slide dimensions and returns a readable PDF", async () => {
    const pptx = await readFile(new URL("../assets/audit-report-template.pptx", import.meta.url));
    const pdf = await convertPptxToPdf(pptx);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    const document = await PDFDocument.load(pdf);
    expect(document.getPageCount()).toBeGreaterThan(0);
    const firstPage = document.getPage(0);
    expect(firstPage.getWidth() / firstPage.getHeight()).toBeCloseTo(16 / 9, 2);
  }, 30_000);

  it("rejects invalid PowerPoint input before starting conversion", async () => {
    await expect(convertPptxToPdf(Buffer.from("not a PPTX"))).rejects.toThrow("invalid or exceeds");
  });
});
