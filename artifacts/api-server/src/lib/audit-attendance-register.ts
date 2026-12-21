import { readFile } from "node:fs/promises";
import { DOMParser, XMLSerializer, type Element } from "@xmldom/xmldom";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { formatDate, parseSpreadsheetDate } from "@workspace/spreadsheet-dates";
import { wordSignatureWriter } from "./car-word-signatures";

export const ATTENDANCE_REGISTER_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const MISSING = "-";
const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const value = (input: unknown) => typeof input === "string" ? input.trim() : typeof input === "number" ? String(input) : "";
const record = (input: unknown): Record<string, unknown> =>
  input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : {};

export function attendanceIdentities(...meetings: unknown[]): string[] {
  return [...new Set(meetings.flatMap(meeting => {
    const attendees = record(meeting).attendees;
    return Array.isArray(attendees) ? attendees.map(value).filter(Boolean)
      .map(name => uuid.test(name) ? name.toLowerCase() : name) : [];
  }))];
}

export const isAttendanceUserId = (id: string) => uuid.test(id);
type Person = { name?: string | null; designation?: string | null; signature?: Uint8Array };
type RegisterInput = {
  title?: string | null; auditTypes?: string[]; auditNumber?: string;
  start?: string | Date | null; end?: string | Date | null; location?: string | null;
  project?: { name: string; customFields: unknown }; department?: { name: string; code: string };
  attendees: string[]; auditTeamIds: string[]; leadAuditorId?: string | null;
  people: ReadonlyMap<string, Person>;
};

const isProcessAuditType = (auditTypes?: string[]) => {
  const normalized = (auditTypes ?? []).map(type => value(type).toLowerCase()).filter(Boolean);
  return normalized.includes("quality internal process audit") && !normalized.includes("quality internal product audit");
};

function detailRows(input: RegisterInput) {
  const fields = record(input.project?.customFields);
  const additional = record(fields.qmsAdditionalData);
  const field = (key: string, ...aliases: string[]): string =>
    Object.hasOwn(additional, key) ? value(additional[key]) : aliases.map(alias => value(fields[alias])).find(Boolean) ?? "";
  const calendar = (raw: unknown) => {
    const date = raw instanceof Date && Number.isFinite(raw.getTime()) ? raw.toISOString() : value(raw);
    const iso = /^\d{4}-\d{2}-\d{2}(?:$|T)/.test(date) ? parseSpreadsheetDate(date.slice(0, 10)) : null;
    return iso ? formatDate(iso) : "";
  };
  const start = calendar(input.start), end = calendar(input.end);
  const dates = start === end ? start : `${start || MISSING} – ${end || MISSING}`;
  const contract = field("contractSigned", "contractSignedDate");
  return [
    [2, [[input.auditTypes?.map(value).filter(Boolean).join(", "), value(input.title)].filter(Boolean).join(" / "),
      input.auditNumber, dates]],
    [3, [input.project?.name ?? input.department?.name], 1],
    [5, [input.project ? field("contractProjectNumber", "contractNumber", "contractNo", "contract #") : input.department?.code,
      field("contractor", "mainContractor", "mainContractorName", "contractorName"), input.location]],
    [7, [calendar(contract), field("contractPeriod", "contractPeriod"),
      ...["tcc", "pac", "fac"].map(key => {
        const saved = field(key, `${key}Date`, key);
        return calendar(saved) || saved;
      })]],
  ] as const;
}

async function loadTemplate() {
  try { return await readFile(new URL("./audit-attendance-template.docx", import.meta.url)); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return readFile(new URL("../assets/audit-attendance-template.docx", import.meta.url));
  }
}

/** Fill only the supplied Word template's value cells, retaining its artwork and styles. */
export async function renderAuditAttendanceRegister(input: RegisterInput): Promise<Buffer> {
  const files = unzipSync(await loadTemplate());
  const doc = new DOMParser().parseFromString(strFromU8(files["word/document.xml"]!), "application/xml");
  const children = (element: Element, tag: string) =>
    Array.from(element.childNodes).filter((node): node is Element =>
      node.nodeType === 1 && (node as Element).namespaceURI === W && (node as Element).localName === tag);
  const tables = Array.from(doc.getElementsByTagNameNS(W, "tbl"));
  const details = children(tables[0]!, "tr");
  const attendance = children(tables[1]!, "tr");
  const setText = (cell: Element | undefined, text: unknown) => {
    if (!cell) throw new Error("Attendance register template cell is missing");
    const paragraphs = children(cell, "p");
    const paragraph = paragraphs[0]!;
    const run = children(paragraph, "r")[0] ?? doc.createElementNS(W, "w:r");
    for (const node of Array.from(run.childNodes)) {
      if ((node as Element).localName !== "rPr") run.removeChild(node);
    }
    for (const node of Array.from(paragraph.childNodes)) {
      if ((node as Element).localName !== "pPr" && node !== run) paragraph.removeChild(node);
    }
    for (const extra of paragraphs.slice(1)) cell.removeChild(extra);
    if (!run.parentNode) paragraph.appendChild(run);
    const content = doc.createElementNS(W, "w:t");
    content.setAttribute("xml:space", "preserve");
    content.textContent = value(text).replace(/[\u0000-\u001f]/g, " ").trim() || MISSING;
    run.appendChild(content);
  };
  for (const [rowIndex, values, startColumn = 0] of detailRows(input)) {
    const cells = children(details[rowIndex]!, "tc");
    values.forEach((text, index) => setText(cells[startColumn + index], text));
  }
  if (isProcessAuditType(input.auditTypes)) {
    for (const rowIndex of [4, 5]) {
      const row = details[rowIndex];
      const cells = row ? children(row, "tc") : [];
      const contractorCell = cells[1];
      const locationCell = cells[2];
      if (row && contractorCell && locationCell) {
        row.removeChild(contractorCell);
        const gridSpan = locationCell.getElementsByTagNameNS(W, "gridSpan")[0];
        if (gridSpan) gridSpan.setAttributeNS(W, "w:val", "4");
        const tcW = locationCell.getElementsByTagNameNS(W, "tcW")[0];
        if (tcW) tcW.setAttributeNS(W, "w:w", "8394");
      }
    }
    for (const rowIndex of [7, 6]) {
      const row = details[rowIndex];
      if (row) tables[0]!.removeChild(row);
    }
  }
  const team = new Set(input.auditTeamIds.map(id => id.toLowerCase()));
  const normalizeId = (id: string) => uuid.test(id) ? id.toLowerCase() : id;
  const leadRaw = value(input.leadAuditorId);
  const leadId = leadRaw ? normalizeId(leadRaw) : "";
  if (leadId) team.add(leadId.toLowerCase());
  const auditorIds = [...new Set([
    ...(leadId ? [leadId] : []),
    ...input.attendees.filter(id => team.has(id.toLowerCase())).map(normalizeId),
  ])];
  const auditeeIds = input.attendees.filter(id => !team.has(id.toLowerCase()));
  const toPerson = (id: string) => uuid.test(id) ? input.people.get(id.toLowerCase()) ?? {} : { name: id };
  const auditors = auditorIds.map(toPerson);
  const auditees = auditeeIds.map(toPerson);
  const signatures = wordSignatureWriter(files, doc.documentElement!, "attendance");
  const fillGroup = async (people: Person[], slots: Element[], nextSection: Element | null) => {
    const blankRow = slots.at(-1)!.cloneNode(true) as Element;
    for (const [index, person] of (people.length ? people : [{}]).entries()) {
      let row = slots[index];
      if (!row) {
        row = blankRow.cloneNode(true) as Element;
        tables[1]!.insertBefore(row, nextSection);
      }
      const cells = children(row, "tc");
      [people.length ? index + 1 : "", person.name, person.designation]
        .forEach((text, column) => setText(cells[column], text));
      if (person.signature && !await signatures.insert(cells[3]!, person.signature)) {
        throw new Error("Unable to embed an attendance profile signature");
      }
    }
  };
  await fillGroup(auditors!, attendance.slice(3, 6), attendance[6]!);
  await fillGroup(auditees!, attendance.slice(7), null);
  signatures.finish();
  files["word/document.xml"] = strToU8(new XMLSerializer().serializeToString(doc));
  return Buffer.from(zipSync(files));
}
