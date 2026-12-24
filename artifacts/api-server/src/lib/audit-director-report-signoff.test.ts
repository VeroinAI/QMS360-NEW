import { describe, expect, it } from "vitest";
import { PDFDict, PDFDocument, PDFName } from "pdf-lib";
import { DOMParser } from "@xmldom/xmldom";
import { strFromU8, unzipSync } from "fflate";
import { buildConsolidatedAuditReport } from "./audit-consolidated-report";
import { renderConsolidatedAuditPdf } from "./audit-consolidated-pdf";
import { renderConsolidatedAuditPptx } from "./audit-consolidated-pptx";
import { applyAuditPptxSignoff, auditPptxSignoff } from "./audit-pptx-signoff";

const signature = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=",
  "base64",
);

function sections() {
  return buildConsolidatedAuditReport({
    audit: {},
    plan: {},
    legacyFindings: [],
    cars: [],
    evidence: [],
    names: new Map(),
    roleNames: new Map(),
  });
}

describe("QA/QC Director report sign-off", () => {
  it("keeps the director identity separate from actual approval workflow signers", () => {
    const signoff = auditPptxSignoff({
      director: {
        userId: "director-1",
        name: "Amina Noor",
        designation: "QA/QC Director",
        capturedAt: "2026-12-09T10:15:00.000Z",
      },
    }, new Map());
    const report = sections();
    applyAuditPptxSignoff(report, signoff);

    const signoffTable = report.find(section => section.key === "conclusion")!.tables[0]!;
    expect(signoffTable.rows).toContainEqual(["QA/QC Director", "Amina Noor\nQA/QC Director", "-", "09/12/2026"]);
    expect(signoff.approved).toBeUndefined();
    expect(signoff.history).toEqual([]);
  });

  it("embeds the saved director signature in the PowerPoint sign-off page", async () => {
    const report = sections();
    const signoff = auditPptxSignoff({
      director: { userId: "director-1", name: "Amina Noor", designation: "Director", capturedAt: "2026-12-09T10:15:00.000Z" },
    }, new Map());
    applyAuditPptxSignoff(report, signoff);
    const pptx = await renderConsolidatedAuditPptx({
      sections: report,
      signoffSignatures: new Map([["QA/QC Director", [signature]]]),
    });
    const files = unzipSync(new Uint8Array(pptx));
    const slideText = Object.entries(files)
      .filter(([file]) => /^ppt\/slides\/slide\d+\.xml$/.test(file))
      .map(([, xml]) => {
        const slide = new DOMParser().parseFromString(strFromU8(xml!), "application/xml");
        return Array.from(slide.getElementsByTagNameNS("http://schemas.openxmlformats.org/drawingml/2006/main", "t"))
          .map(node => node.textContent ?? "").join("\n");
      }).join("\n").replace(/\s+/g, " ");

    expect(slideText).toContain("QA/QC Director");
    expect(slideText).toContain("Amina Noor Director");
    expect(Object.keys(files).some(file => /^ppt\/media\/audit-control-signature-/.test(file))).toBe(true);
  });

  it("adds a dedicated PDF sign-off page with an embedded director signature", async () => {
    const pdfBytes = await renderConsolidatedAuditPdf({
      title: "Internal Audit", reference: "AR-2026-01", sections: sections(),
      qaQcDirector: { name: "Amina Noor", designation: "QA/QC Director", signature },
    });
    const pdf = await PDFDocument.load(pdfBytes);
    expect(pdf.getPageCount()).toBeGreaterThan(1);
    const signoffPage = pdf.getPages().at(-1)!;
    const resources = signoffPage.node.Resources();
    const xObjects = resources?.lookup(PDFName.of("XObject"), PDFDict);
    expect(xObjects?.keys().length).toBeGreaterThan(1);
  });
});
