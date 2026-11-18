import type { Document, Element } from "@xmldom/xmldom";
import { standardAuditCategories } from "./audit-category-rule";

export type AuditPptxReportLayout = "process" | "project";

/** Prefer the linked Schedule's classification; Plan metadata supports older records. */
export function auditPptxReportLayout(input: {
  schedule?: { auditTypes?: string[]; auditCategory?: string } | null;
  plan?: { auditTypes?: string[] } | null;
  projectId?: string | null;
}): AuditPptxReportLayout {
  const types = input.schedule?.auditTypes?.length ? input.schedule.auditTypes : input.plan?.auditTypes ?? [];
  const categories = types.map(standardAuditCategories).filter(value => value !== undefined);
  if (categories.some(value => !value.includes("project"))) return "process";
  if (categories.some(value => value.includes("project"))) return "project";
  const category = input.schedule?.auditCategory?.trim().toLowerCase();
  if (category === "project") return "project";
  if (["business unit", "regional office", "warehouse", "department"].includes(category ?? "")) return "process";
  // Unclassified historical/custom reports retain their existing project layout.
  return "project";
}

/** Approved reference sequence: 12 Process / 14 Product-Project base slides. */
export function includeAuditPptxSlide(layout: AuditPptxReportLayout, number: number): boolean {
  if ([2, 14, 15, 16].includes(number)) return false;
  return layout !== "process" || ![8, 9].includes(number);
}

const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const P = "http://schemas.openxmlformats.org/presentationml/2006/main";

/** Preserve the supplied branding while making the audit-only card full width. */
export function applyProcessAuditPptxLayout(
  doc: Document, slideNumber: number, auditTitle: string,
  setText: (element: Element, text: string) => void,
) {
  const shapes = Array.from(doc.getElementsByTagNameNS(P, "sp"));
  const find = (id: number) => shapes.find(s =>
    s.getElementsByTagNameNS(P, "cNvPr")[0]?.getAttribute("id") === String(id));
  const write = (id: number, value: string) => {
    const shape = find(id);
    if (shape) setText(shape, value);
  };
  if (slideNumber === 1) {
    write(7, auditTitle);
    write(13, "AUDIT CATEGORY");
    write(14, "Process Audit");
  }
  if (slideNumber !== 3) return;
  write(3, "Audit details");
  for (const shape of shapes) {
    const id = Number(shape.getElementsByTagNameNS(P, "cNvPr")[0]?.getAttribute("id"));
    if ((id >= 22 && id <= 38) || id === 41) {
      shape.parentNode?.removeChild(shape);
      continue;
    }
    const offset = shape.getElementsByTagNameNS(A, "off")[0];
    const extent = shape.getElementsByTagNameNS(A, "ext")[0];
    if (!offset || !extent) continue;
    if (id === 4) extent.setAttribute("cx", "11091720");
    if ([7, 9, 11, 13, 15, 17, 19, 21].includes(id)) {
      offset.setAttribute("x", "3108960");
      extent.setAttribute("cx", "7955280");
    }
    if ([6, 8, 10, 12, 14, 16, 18, 20].includes(id)) extent.setAttribute("cx", "2194560");
  }
}
