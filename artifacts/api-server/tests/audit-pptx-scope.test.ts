import { mkdir, writeFile } from "node:fs/promises";
import { DOMParser, type Document, type Element } from "@xmldom/xmldom";
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { buildConsolidatedAuditReport } from "../src/lib/audit-consolidated-report";
import { renderConsolidatedAuditPptx } from "../src/lib/audit-consolidated-pptx";
import { scopePages } from "../src/lib/audit-pptx-scope-layout";

const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const P = "http://schemas.openxmlformats.org/presentationml/2006/main";
const nodes = (node: Document | Element, ns: string, tag: string) => Array.from(node.getElementsByTagNameNS(ns, tag));
const text = (node: Element) => nodes(node, A, "t").map(t => t.textContent).join("");
const shape = (doc: Document, id: number) => nodes(doc, P, "sp").find(s => nodes(s, P, "cNvPr")[0]?.getAttribute("id") === String(id))!;
const fixture = (plan = {
  auditCriteria: ["ISO 45001:2018", "Project Quality Plan", "ISO/IEC 17025:2017"],
  auditMethods: ["Interviews", "Sample-based review of records", "Observation of activities"],
}) => ({
  audit: { title: "Scope verification", reportDetails: { values: {
    inScope: "System and process audits\nDesign review", notInScope: "DO NOT PRINT THIS",
    samplePeriod: "Saved evidence.pdf\nActual sample", projectPhases: "Engineering\nConstruction",
    criteria: "STALE CRITERIA", method: "STALE METHOD",
  }, rows: {} } },
  plan, legacyFindings: [], cars: [], evidence: [], names: new Map(), roleNames: new Map(),
});

describe("Objective, scope, criteria and method PowerPoint slide", () => {
  it.each(["process", "project"] as const)("uses numbered bold scope headings and normal bulleted Plan data (%s)", async reportLayout => {
    const sections = buildConsolidatedAuditReport({ ...fixture(), pptxWorkbookMappings: true });
    const bytes = await renderConsolidatedAuditPptx({ sections, reportLayout });
    const files = unzipSync(bytes);
    const doc = Object.entries(files).filter(([path]) => /^ppt\/slides\/slide\d+\.xml$/.test(path))
      .map(([, bytes]) => new DOMParser().parseFromString(strFromU8(bytes), "application/xml"))
      .find(doc => nodes(doc, A, "t").some(t => t.textContent === "Objective, scope, criteria and method"))!;
    const scope = shape(doc, 11);
    const paragraphs = nodes(scope, A, "p");
    const headings = paragraphs.filter(p => /^\d+\./.test(text(p)));
    expect(headings.map(text)).toEqual(["1. In scope", "2. Period and sample covered", "3. Project phases covered"]);
    for (const paragraph of paragraphs) {
      const heading = headings.includes(paragraph);
      expect(nodes(paragraph, A, "rPr").every(props => props.getAttribute("b") === (heading ? "1" : "0"))).toBe(true);
      expect(nodes(paragraph, A, "buChar").length).toBe(heading ? 0 : 1);
    }
    for (const [id, expected] of [
      [16, fixture().plan.auditCriteria], [21, fixture().plan.auditMethods],
    ] as const) {
      const box = shape(doc, id);
      expect(nodes(box, A, "buChar")).toHaveLength(expected.length);
      expect(text(box)).toBe(expected.join(""));
      expect(nodes(box, A, "rPr").every(props => props.getAttribute("b") === "0")).toBe(true);
    }
    expect(text(scope)).not.toMatch(/not in scope|DO NOT PRINT/i);
    expect(text(shape(doc, 21))).not.toMatch(/Sampling basis|STALE/);
    if (process.env.AUDIT_SCOPE_FIXTURE && reportLayout === "project") {
      await mkdir("../../generated-artifacts/audit-scope", { recursive: true });
      await writeFile("../../generated-artifacts/audit-scope/scope.pptx", bytes);
    }
  });

  it("does not fall back to old report values, Audit Type or Schedule clauses when Plan selections are missing", () => {
    const data = fixture({ auditCriteria: [], auditMethods: [] });
    const input = { ...data, plan: { ...data.plan, criteria: ["Wrong audit type"], method: "Legacy method" },
      schedule: { qaqcClauses: "Wrong schedule clauses" } };
    const section = (pptxWorkbookMappings: boolean) => buildConsolidatedAuditReport({ ...input, pptxWorkbookMappings })
      .find(section => section.key === "scope")!;
    for (const label of ["Audit criteria", "Method"]) {
      expect(section(true).fields.find(f => f.label === label)?.value).toBe("-");
    }
    expect(section(false).fields.find(f => f.label === "Audit criteria")?.value).toBe("STALE CRITERIA");
    expect(section(false).fields.find(f => f.label === "Method")?.value).toBe("STALE METHOD");
  });

  it("retains long content and starts a heading and its data on the same page", () => {
    const text = "1. In scope\n• " + "Complete saved sentence. ".repeat(50) +
      "\n2. Period and sample covered\n• Evidence.pdf\n3. Project phases covered\n• Construction";
    const pages = scopePages(text);
    expect(pages.length).toBeGreaterThan(1);
    expect(pages.every(page => page.length <= 16)).toBe(true);
    expect(pages.slice(0, -1).every(page => !page.at(-1)!.bold)).toBe(true);
    expect(pages.flat().filter(line => line.bullet)).toHaveLength(3);
    expect(pages.flat().map(line => line.text).join("").replace(/\s/g, ""))
      .toBe(text.replace(/• /g, "").replace(/\s/g, ""));
  });
});
