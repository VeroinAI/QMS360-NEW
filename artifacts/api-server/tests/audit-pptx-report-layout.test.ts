import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DOMParser } from "@xmldom/xmldom";
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { auditPptxReportLayout, type AuditPptxReportLayout } from "../src/lib/audit-pptx-report-layout";
import { buildConsolidatedAuditReport } from "../src/lib/audit-consolidated-report";
import { renderConsolidatedAuditPptx } from "../src/lib/audit-consolidated-pptx";

const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const P = "http://schemas.openxmlformats.org/presentationml/2006/main";
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const REL = "http://schemas.openxmlformats.org/package/2006/relationships";
const parse = (bytes: Uint8Array) => new DOMParser().parseFromString(strFromU8(bytes), "application/xml");
function visibleSlides(bytes: Uint8Array) {
  const files = unzipSync(bytes);
  const rels = Array.from(parse(files["ppt/_rels/presentation.xml.rels"]!).getElementsByTagNameNS(REL, "Relationship"));
  return Array.from(parse(files["ppt/presentation.xml"]!).getElementsByTagNameNS(P, "sldId")).map(slide => {
    const target = rels.find(rel => rel.getAttribute("Id") === slide.getAttributeNS(R, "id"))!.getAttribute("Target")!;
    const doc = parse(files[`ppt/${target}`]!);
    return { target, doc, text: Array.from(doc.getElementsByTagNameNS(A, "t")).map(t => t.textContent).join("\n") };
  });
}
function fixture(layout: AuditPptxReportLayout) {
  return buildConsolidatedAuditReport({
    audit: { title: "Verification Audit", reportNumber: "RPT-001", checklist: [] },
    plan: { auditTypes: [layout === "process" ? "Quality Internal Process Audit" : "Quality Internal Product Audit"],
      startDateTime: "2026-10-01", endDateTime: "2026-10-02", activities: [] },
    project: { name: "Verification Project", customFields: { qmsAdditionalData: {
      client: "Verification Client", contractProjectNumber: "PROJECT-001",
    } } },
    legacyFindings: [], cars: [], evidence: [], names: new Map(), roleNames: new Map(),
    pptxWorkbookMappings: true,
  });
}

describe("Approved Audit PowerPoint report variants", () => {
  it.each(["Quality Internal Process Audit", "Process Audit", "  PROCESS AUDIT "])("classifies %s without relying on project presence", type => {
    expect(auditPptxReportLayout({ schedule: { auditTypes: [type] }, projectId: "legacy-project" })).toBe("process");
  });
  it.each(["Quality Internal Product Audit", "Product Audit"])("classifies %s as the Product/Project report", type => {
    expect(auditPptxReportLayout({ schedule: { auditTypes: [type] } })).toBe("project");
  });
  it("uses the linked Schedule before stale Plan metadata and supports legacy/custom classifications", () => {
    expect(auditPptxReportLayout({ schedule: { auditTypes: ["Process Audit"] }, plan: { auditTypes: ["Product Audit"] } })).toBe("process");
    expect(auditPptxReportLayout({ plan: { auditTypes: ["Process Audit"] } })).toBe("process");
    expect(auditPptxReportLayout({ schedule: { auditTypes: ["Custom"], auditCategory: "Warehouse" } })).toBe("process");
    expect(auditPptxReportLayout({ schedule: { auditTypes: ["Custom"], auditCategory: "Project" } })).toBe("project");
    expect(auditPptxReportLayout({})).toBe("project");
  });
  it.each([["process", 12], ["project", 14]] as const)("renders the approved %s sequence with %s base slides", async (layout, count) => {
    const sections = fixture(layout), before = JSON.stringify(sections);
    const bytes = await renderConsolidatedAuditPptx({ sections, reportLayout: layout });
    const slides = visibleSlides(bytes);
    const packageFiles = unzipSync(bytes);
    for (const number of [2, 14, 15, 16, ...(layout === "process" ? [8, 9] : [])]) {
      expect(packageFiles[`ppt/slides/slide${number}.xml`]).toBeUndefined();
    }
    expect(slides).toHaveLength(count);
    const expected = [1, 3, 4, 5, 6, 7, ...(layout === "project" ? [8, 9] : []), 10, 11, 12, 13, 17, 18];
    expect(slides.map(s => s.target)).toEqual(expected.map(n => `slides/slide${n}.xml`));
    for (const excluded of ["Document control and approval", "Finding grades and response requirements",
      "Corrective action tracker", "Recommended priority actions"]) {
      expect(slides.some(s => s.text.includes(excluded))).toBe(false);
    }
    expect(JSON.stringify(sections)).toBe(before); // Other export formats retain their input.
    const overview = slides[1]!;
    if (layout === "process") {
      expect(overview.text).not.toContain("Project profile");
      expect(overview.text).not.toContain("Client");
      expect(slides[0]!.text).toContain("Verification Audit");
      expect(slides[0]!.text).not.toContain("Verification Project");
      expect(slides[0]!.text).not.toContain("CONTRACT / PROJECT NO.");
      expect(slides[0]!.text).toContain("AUDIT CATEGORY");
      const shapes = Array.from(overview.doc.getElementsByTagNameNS(P, "sp"));
      const card = shapes.find(s => s.getElementsByTagNameNS(P, "cNvPr")[0]?.getAttribute("id") === "4")!;
      expect(card.getElementsByTagNameNS(A, "ext")[0]!.getAttribute("cx")).toBe("11091720");
    } else {
      expect(overview.text).toContain("Project profile");
      expect(slides[0]!.text).toContain("Verification Project");
      expect(slides[0]!.text).toContain("CONTRACT / PROJECT NO.");
    }
    slides.forEach((slide, index) => {
      for (const s of Array.from(slide.doc.getElementsByTagNameNS(P, "sp"))) {
        const name = s.getElementsByTagNameNS(P, "cNvPr")[0]?.getAttribute("name");
        if (name?.startsWith("Slide Number Placeholder")) {
          expect(Array.from(s.getElementsByTagNameNS(A, "t")).map(t => t.textContent).join("")).toBe(String(index + 1));
        }
      }
    });
    if (process.env.AUDIT_LAYOUT_QA_DIR) {
      await mkdir(process.env.AUDIT_LAYOUT_QA_DIR, { recursive: true });
      await writeFile(join(process.env.AUDIT_LAYOUT_QA_DIR, `${layout}-audit.pptx`), bytes);
    }
  });
  it.each(["process", "project"] as const)("retains full programme continuations within the %s variant", async layout => {
    const sections = fixture(layout);
    const programme = sections.find(s => s.key === "programme")!;
    programme.tables[0]!.rows = Array.from({ length: 20 }, (_, i) => [
      `Activity ${i + 1}`, "2026-10-01T09:00", "2026-10-01T10:00", "", "",
    ]);
    const slides = visibleSlides(await renderConsolidatedAuditPptx({ sections, reportLayout: layout }));
    expect(slides.length).toBeGreaterThan(layout === "process" ? 12 : 14);
    const combined = slides.map(s => s.text).join("\n");
    for (let i = 1; i <= 20; i++) expect(combined).toContain(`Activity ${i}`);
    expect(slides.some(s => s.target === "slides/slide2.xml")).toBe(false);
    expect(slides.some(s => s.target === "slides/slide8.xml")).toBe(layout === "project");
  });
});
