import { describe, expect, it } from "vitest";
import { DOMParser } from "@xmldom/xmldom";
import { strFromU8, unzipSync } from "fflate";
import { buildConsolidatedAuditReport } from "./audit-consolidated-report";
import { auditPptxMappings } from "./audit-pptx-mapping";
import { renderConsolidatedAuditPptx } from "./audit-consolidated-pptx";

function report(pptxWorkbookMappings = false, includeScopePhase = false) {
  return buildConsolidatedAuditReport({
    audit: {
      openingMeeting: { attendees: ["u1", "u2"] },
      ...(includeScopePhase ? {
        checklist: [{ auditArea: "Project management and organization" }],
      } : {}),
    },
    plan: {
      teamMemberIds: ["u1", "u2"], auditeeUserIds: ["u1", "u2"],
      ...(includeScopePhase ? {
        auditCriteria: ["Project management and organization"],
        auditMethods: ["Project management and organization"],
      } : {}),
    },
    legacyFindings: [], cars: [], evidence: [],
    names: new Map([
      ["u1", "Fahad Al-Mutairi / Program Director"],
      ["u2", "Noura Al-Qahtani / Corporate QA/QC Manager"],
    ]),
    roleNames: new Map(), pptxWorkbookMappings,
  });
}

describe("Audit report participation names", () => {
  it("line-separates team members and auditees in the PowerPoint-only fields", () => {
    const sections = report(true);
    const programme = sections.find(section => section.key === "programme")!;
    const participants = "Fahad Al-Mutairi / Program Director\nNoura Al-Qahtani / Corporate QA/QC Manager";
    expect(programme.fields.find(field => field.label === "Audit team")?.value).toBe(participants);
    expect(programme.fields.find(field => field.label === "Auditees present")?.value).toBe(participants);
    const pptx = auditPptxMappings(sections).get(5)!;
    expect(pptx.shapes[28]).toBe(participants);
    expect(pptx.shapes[33]).toBe(participants);
  });

  it("preserves comma-separated names in non-PowerPoint report data", () => {
    const sections = report(false);
    expect(sections.find(section => section.key === "programme")?.fields.find(field => field.label === "Audit team")?.value)
      .toBe("Fahad Al-Mutairi / Program Director, Noura Al-Qahtani / Corporate QA/QC Manager");
  });

  it("shows conclusion field headings before their saved values on the PowerPoint", async () => {
    const sections = report(true);
    const conclusion = sections.find(section => section.key === "conclusion")!;
    conclusion.fields = [
      { label: "Headline conclusion", value: "Test Conclusion" },
      { label: "Objectives achieved", value: "Yes partially" },
      { label: "System effectiveness and priority findings", value: "As per findings table" },
      { label: "Follow-up audit date", value: "17-06-2027" },
      { label: "Follow-up scope", value: "Same Scope" },
      { label: "Report issue date", value: "23-12-2026" },
    ];
    const shapes = auditPptxMappings(sections).get(17)!.shapes;
    expect(shapes[5]).toBe("Test Conclusion");
    expect(shapes[6]).toBeUndefined();
    expect(shapes[7]).toBe("Report issue date: 23-12-2026");

    const bytes = await renderConsolidatedAuditPptx({ sections, reportLayout: "project" });
    const files = unzipSync(new Uint8Array(bytes));
    const slide = new DOMParser().parseFromString(strFromU8(files["ppt/slides/slide17.xml"]!), "application/xml");
    const P = "http://schemas.openxmlformats.org/presentationml/2006/main";
    const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
    const conclusionShapes = Array.from(slide.getElementsByTagNameNS(P, "sp"));
    const textOf = (name: string) => {
      const node = conclusionShapes.find(shape => shape.getElementsByTagNameNS(P, "cNvPr")[0]?.getAttribute("name") === name)!;
      return Array.from(node.getElementsByTagNameNS(A, "t")).map(text => text.textContent ?? "").join("");
    };
    for (const [index, [heading, value]] of [
      ["Were the objectives achieved?", "Yes partially"],
      ["System effectiveness and priority findings", "As per findings table"],
      ["Follow-up audit date", "17-06-2027"],
      ["Follow-up audit scope", "Same Scope"],
    ].entries()) {
      const headingShape = conclusionShapes.find(shape =>
        shape.getElementsByTagNameNS(P, "cNvPr")[0]?.getAttribute("name") === `Conclusion heading ${index + 1}`)!;
      const valueShape = conclusionShapes.find(shape =>
        shape.getElementsByTagNameNS(P, "cNvPr")[0]?.getAttribute("name") === `Conclusion value ${index + 1}`)!;
      expect(textOf(`Conclusion heading ${index + 1}`)).toBe(heading);
      expect(textOf(`Conclusion value ${index + 1}`)).toBe(value);
      expect(headingShape.getElementsByTagNameNS(A, "rPr")[0]?.getAttribute("b")).toBe("1");
      expect(valueShape.getElementsByTagNameNS(A, "rPr")[0]?.getAttribute("b")).not.toBe("1");
    }
  });

  it("writes participant names as separate paragraphs and sizes their boxes to the content", async () => {
    const pptx = await renderConsolidatedAuditPptx({ sections: report(true, true), reportLayout: "project" });
    const files = unzipSync(new Uint8Array(pptx));
    const doc = new DOMParser().parseFromString(strFromU8(files["ppt/slides/slide5.xml"]!), "application/xml");
    const P = "http://schemas.openxmlformats.org/presentationml/2006/main";
    const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
    const shape = (id: string) => Array.from(doc.getElementsByTagNameNS(P, "sp")).find(item =>
      item.getElementsByTagNameNS(P, "cNvPr")[0]?.getAttribute("id") === id)!;
    const paragraphs = (id: string) => Array.from(shape(id).getElementsByTagNameNS(A, "p")).map(paragraph =>
      Array.from(paragraph.getElementsByTagNameNS(A, "t")).map(text => text.textContent ?? "").join(""));
    const height = (id: string) => Number(shape(id).getElementsByTagNameNS(A, "ext")[0]!.getAttribute("cy"));

    const expected = [
      "Fahad Al-Mutairi / Program Director",
      "Noura Al-Qahtani / Corporate QA/QC Manager",
    ];
    expect(paragraphs("28")).toEqual(expected);
    expect(paragraphs("33")).toEqual(expected);
    expect(height("28")).toBeLessThan(731520);
    expect(height("33")).toBeLessThan(1005840);

    const scopeDoc = new DOMParser().parseFromString(strFromU8(files["ppt/slides/slide4.xml"]!), "application/xml");
    for (const id of ["11", "16", "21"]) {
      const scope = Array.from(scopeDoc.getElementsByTagNameNS(P, "sp")).find(item =>
        item.getElementsByTagNameNS(P, "cNvPr")[0]?.getAttribute("id") === id)!;
      const scopeParagraphs = Array.from(scope.getElementsByTagNameNS(A, "p")).map(paragraph =>
        Array.from(paragraph.getElementsByTagNameNS(A, "t")).map(text => text.textContent ?? "").join(""));
      expect(scopeParagraphs).toContain("Project management and organization");
    }
  });

  it("derives Not represented in the Opening meeting from Plan 5. Auditee minus Opening Meeting Attendees and places it before Closing", async () => {
    const u1 = "11111111-1111-4111-8111-111111111111";
    const u2 = "22222222-2222-4222-8222-222222222222";
    const u3 = "33333333-3333-4333-8333-333333333333";
    const sections = buildConsolidatedAuditReport({
      audit: {
        openingMeeting: { attendees: [u1, u3] },
        closingMeeting: { attendees: [u3] },
      },
      plan: { teamMemberIds: [u3], auditeeUserIds: [u1, u2] },
      legacyFindings: [], cars: [], evidence: [],
      names: new Map([
        [u1, "Fahad Al-Mutairi / Program Director"],
        [u2, "Noura Al-Qahtani / Corporate QA/QC Manager"],
        [u3, "Sara Al-Dosari / Site Engineer"],
      ]),
      roleNames: new Map(), pptxWorkbookMappings: true,
    });
    const programme = sections.find(section => section.key === "programme")!;
    expect(programme.fields.find(f => f.label === "Not represented in the Opening meeting")?.value)
      .toBe("Noura Al-Qahtani / Corporate QA/QC Manager");
    expect(programme.fields.find(f => f.label === "Not represented in Closing meeting")?.value)
      .toBe("Fahad Al-Mutairi / Program Director");

    const pptx = await renderConsolidatedAuditPptx({ sections, reportLayout: "project" });
    const files = unzipSync(new Uint8Array(pptx));
    const doc = new DOMParser().parseFromString(strFromU8(files["ppt/slides/slide5.xml"]!), "application/xml");
    const P = "http://schemas.openxmlformats.org/presentationml/2006/main";
    const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
    const shape = (id: string) => Array.from(doc.getElementsByTagNameNS(P, "sp")).find(item =>
      item.getElementsByTagNameNS(P, "cNvPr")[0]?.getAttribute("id") === id)!;
    const textOf = (id: string) => Array.from(shape(id).getElementsByTagNameNS(A, "t")).map(t => t.textContent ?? "").join("");
    const yOf = (id: string) => Number(shape(id).getElementsByTagNameNS(A, "off")[0]!.getAttribute("y"));
    const bottomOf = (id: string) => yOf(id) + Number(shape(id).getElementsByTagNameNS(A, "ext")[0]!.getAttribute("cy"));

    expect(textOf("42")).toBe("Not represented in the Opening meeting");
    expect(textOf("43")).toBe("Noura Al-Qahtani / Corporate QA/QC Manager");
    expect(textOf("37")).toBe("Not represented in Closing meeting");
    expect(textOf("38")).toBe("Fahad Al-Mutairi / Program Director");
    expect(bottomOf("24")).toBeLessThan(yOf("29"));
    expect(bottomOf("29")).toBeLessThan(yOf("39"));
    expect(bottomOf("39")).toBeLessThan(yOf("34"));
    expect(bottomOf("34")).toBeLessThanOrEqual(6217920);
  });
});
