import { describe, expect, it } from "vitest";
import { DOMParser } from "@xmldom/xmldom";
import { strFromU8, unzipSync } from "fflate";
import { buildConsolidatedAuditReport } from "./audit-consolidated-report";
import { auditPptxMappings } from "./audit-pptx-mapping";
import { renderConsolidatedAuditPptx } from "./audit-consolidated-pptx";

function report(pptxWorkbookMappings = false) {
  return buildConsolidatedAuditReport({
    audit: { openingMeeting: { attendees: ["u1", "u2"] } },
    plan: { teamMemberIds: ["u1", "u2"], auditeeUserIds: ["u1", "u2"] },
    legacyFindings: [], cars: [], evidence: [],
    names: new Map([["u1", "Smith, Alex"], ["u2", "Jules User"]]),
    roleNames: new Map(), pptxWorkbookMappings,
  });
}

describe("Audit report participation names", () => {
  it("line-separates team members and auditees in the PowerPoint-only fields", () => {
    const sections = report(true);
    const programme = sections.find(section => section.key === "programme")!;
    expect(programme.fields.find(field => field.label === "Audit team")?.value).toBe("Smith, Alex\nJules User");
    expect(programme.fields.find(field => field.label === "Auditees present")?.value).toBe("Smith, Alex\nJules User");
    const pptx = auditPptxMappings(sections).get(5)!;
    expect(pptx.shapes[28]).toBe("Smith, Alex\nJules User");
    expect(pptx.shapes[33]).toBe("Smith, Alex\nJules User");
  });

  it("preserves comma-separated names in non-PowerPoint report data", () => {
    const sections = report(false);
    expect(sections.find(section => section.key === "programme")?.fields.find(field => field.label === "Audit team")?.value)
      .toBe("Smith, Alex, Jules User");
  });

  it("writes participant names as separate paragraphs and sizes their boxes to the content", async () => {
    const pptx = await renderConsolidatedAuditPptx({ sections: report(true), reportLayout: "project" });
    const files = unzipSync(new Uint8Array(pptx));
    const doc = new DOMParser().parseFromString(strFromU8(files["ppt/slides/slide5.xml"]!), "application/xml");
    const P = "http://schemas.openxmlformats.org/presentationml/2006/main";
    const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
    const shape = (id: string) => Array.from(doc.getElementsByTagNameNS(P, "sp")).find(item =>
      item.getElementsByTagNameNS(P, "cNvPr")[0]?.getAttribute("id") === id)!;
    const paragraphs = (id: string) => Array.from(shape(id).getElementsByTagNameNS(A, "p")).map(paragraph =>
      Array.from(paragraph.getElementsByTagNameNS(A, "t")).map(text => text.textContent ?? "").join(""));
    const height = (id: string) => Number(shape(id).getElementsByTagNameNS(A, "ext")[0]!.getAttribute("cy"));

    expect(paragraphs("28")).toEqual(["Smith, Alex", "Jules User"]);
    expect(paragraphs("33")).toEqual(["Smith, Alex", "Jules User"]);
    expect(height("28")).toBeLessThan(731520);
    expect(height("33")).toBeLessThan(1005840);
  });
});
