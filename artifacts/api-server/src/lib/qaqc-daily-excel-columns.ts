import * as XLSX from "xlsx";
import { dailyPendingStatusApplies } from "@workspace/field-controls";
import { DAILY_DOCUMENT_TYPES, DISCIPLINES, ENTITIES, PENDING_STATUSES, BUCKETS, DAILY_STATUSES } from "./qaqc-reporting-model";
import type { ReportingWorkbookError } from "./qaqc-reporting-excel";

type Spec = { name: string; headers: string[]; rows: { labels: string[]; paths: string[] }[] };
const sections = ["Drawings", "Submittals"];
const statusLabel = (status: string) => status === "underReview" ? "Under Review" : `Status ${status}`;

/** Display labels and safe, fixed destinations are shared by generation and parsing. */
export const dailyColumnSheets: Spec[] = [
  {
    name: "Disciplines", headers: ["Document type", "Discipline", "Approved", "Resubmit", "Rejected", "Under Review"],
    rows: sections.flatMap(section => DISCIPLINES.map(discipline => ({
      labels: [section, discipline], paths: DAILY_STATUSES.map(status => `disciplines.${section.toLowerCase()}.${discipline}.${status}`),
    }))),
  },
  {
    name: "Document Types", headers: ["Document type", "Till Current Date"],
    rows: DAILY_DOCUMENT_TYPES.map(type => ({ labels: [type], paths: [`documentTypes.${type}`] })),
  },
  {
    name: "Pending Days", headers: ["Entity", "Status", "≤7 days", "8–30 days", "≥31 days"],
    rows: ENTITIES.flatMap(entity => PENDING_STATUSES.filter(status => dailyPendingStatusApplies(entity, status))
      .map(status => ({ labels: [entity, statusLabel(status)], paths: BUCKETS.map(bucket => `pending.${entity}.${status}.${bucket}`) }))),
  },
  {
    name: "Correspondence", headers: ["Direction", "Till Current Date"],
    rows: ["Incoming", "Outgoing"].map(label => ({ labels: [label], paths: [`correspondence.${label.toLowerCase()}`] })),
  },
  {
    name: "Rejected Submissions", headers: ["Document type", "Till Current Date"],
    rows: [["Drawings", "drawing"], ["Materials", "materials"], ["Calculations", "calculation"], ["General", "general"]]
      .map(([label, key]) => ({ labels: [label!], paths: [`rejectedSubmissions.${key}`] })),
  },
];

export function appendDailyColumnSheets(workbook: XLSX.WorkBook) {
  for (const spec of dailyColumnSheets) {
    const sheet = XLSX.utils.aoa_to_sheet([spec.headers, ...spec.rows.map(row => [...row.labels, ...row.paths.map(() => "")])]);
    sheet["!cols"] = spec.headers.map((_, index) => ({ wch: index < spec.rows[0]!.labels.length ? 25 : 22 }));
    sheet["!autofilter"] = { ref: sheet["!ref"]! };
    XLSX.utils.book_append_sheet(workbook, sheet, spec.name);
  }
}

export function readDailyColumnSheets(
  workbook: XLSX.WorkBook, data: Record<string, unknown>, errors: ReportingWorkbookError[],
  sourceRows: Map<string, { sheet: string; row: number }>,
) {
  for (const spec of dailyColumnSheets) {
    if (!workbook.Sheets[spec.name]) continue; // Older JSON templates remain supported.
    const rows = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[spec.name]!, { header: 1, defval: "", blankrows: true });
    if (spec.headers.some((header, col) => String(rows[0]?.[col] ?? "").trim() !== header)) {
      errors.push({ sheet: spec.name, row: 1, field: "header", message: `Expected columns: ${spec.headers.join(", ")}` });
      continue;
    }
    const seen = new Set<string>();
    rows.slice(1).forEach((row, index) => {
      const rowNumber = index + 2, labelCount = spec.rows[0]!.labels.length;
      if (row.every(value => value === "" || value == null)) return;
      const labels = row.slice(0, labelCount).map(value => String(value).trim());
      const match = spec.rows.find(entry => entry.labels.every((label, col) => label === labels[col]));
      if (!match) {
        errors.push({ sheet: spec.name, row: rowNumber, field: spec.headers[0]!, message: "Unrecognized row labels; retain the labels from the template" });
        return;
      }
      const identity = match.paths[0]!;
      if (seen.has(identity)) {
        errors.push({ sheet: spec.name, row: rowNumber, field: labels.join(" / "), message: "Row is duplicated" });
        return;
      }
      seen.add(identity);
      match.paths.forEach((path, col) => {
        const raw = row[labelCount + col], location = { sheet: spec.name, row: rowNumber };
        sourceRows.set(path, location);
        sourceRows.set(path.split(".")[0]!, location);
        if (raw === "" || raw == null) return; // Blank is missing, never silently converted to zero.
        if (typeof raw !== "number" || !Number.isSafeInteger(raw) || raw < 0) {
          errors.push({ ...location, field: spec.headers[labelCount + col]!, message: "Enter a nonnegative whole number" });
          return;
        }
        const parts = path.split(".");
        let cursor = data;
        for (const key of parts.slice(0, -1)) {
          if (!cursor[key] || typeof cursor[key] !== "object" || Array.isArray(cursor[key])) cursor[key] = {};
          cursor = cursor[key] as Record<string, unknown>;
        }
        if (cursor[parts.at(-1)!] !== undefined) {
          errors.push({ ...location, field: spec.headers[labelCount + col]!, message: "Value is also supplied in Report Data; use only one input layout" });
          return;
        }
        cursor[parts.at(-1)!] = raw;
      });
    });
  }
}
