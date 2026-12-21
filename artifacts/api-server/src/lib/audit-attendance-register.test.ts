import { readFile, writeFile } from "node:fs/promises";
import { DOMParser } from "@xmldom/xmldom";
import { strFromU8, unzipSync } from "fflate";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { attendanceIdentities, renderAuditAttendanceRegister } from "./audit-attendance-register";

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const ids = Array.from({ length: 5 }, (_, i) => `a1000000-0000-4000-8000-00000000000${i}`);
const readTables = (file: Uint8Array) => {
  const doc = new DOMParser().parseFromString(strFromU8(file), "application/xml");
  return Array.from(doc.getElementsByTagNameNS(W, "tbl")).map(table =>
    Array.from(table.getElementsByTagNameNS(W, "tr")).map(row =>
      Array.from(row.getElementsByTagNameNS(W, "tc")).map(cell =>
        Array.from(cell.getElementsByTagNameNS(W, "t")).map(text => text.textContent).join(""))));
};

describe("Audit Attendance Register Word export", () => {
  it("preserves the original branding, maps saved values, and expands beyond the template slots", async () => {
    const attendees = attendanceIdentities(
      { attendees: [...ids, "Legacy attendee", ...Array.from({ length: 15 }, (_, i) => `Auditee ${i + 1}`)] },
      { attendees: [ids[0]!.toUpperCase(), " Legacy attendee "] },
    );
    const bytes = await renderAuditAttendanceRegister({
      title: "Project controls & procurement", auditTypes: ["Quality Internal Product Audit"], auditNumber: "AUD-0042",
      project: { name: "Example Project", customFields: { qmsAdditionalData: {
        contractProjectNumber: "CN-1", contractor: "Example contractor", contractSigned: "2026-04-03", tcc: "2026-07-09",
      } } }, location: "Site office", start: "2026-09-10T09:00:00", end: "2026-09-11T10:00:00",
      attendees, auditTeamIds: ids.slice(0, 4), people: new Map(ids.slice(0, 4).map((id, i) =>
        [id, { name: `Audit Team ${i + 1}`, designation: "Quality Engineer" }])),
    });
    if (process.env.QMS_ATTENDANCE_RENDER_FIXTURE) await writeFile(process.env.QMS_ATTENDANCE_RENDER_FIXTURE, bytes);
    const files = unzipSync(bytes);
    const original = unzipSync(await readFile(new URL("../assets/audit-attendance-template.docx", import.meta.url)));
    for (const path of Object.keys(original).filter(path => path !== "word/document.xml")) {
      expect(files[path]).toEqual(original[path]);
    }
    const [details, attendance] = readTables(files["word/document.xml"]!);
    expect(details?.[2]?.slice(0, 2)).toEqual(["Quality Internal Product Audit / Project controls & procurement", "AUD-0042"]);
    expect(details?.[2]?.[2]).not.toContain("To be mapped");
    expect(details?.[3]?.[1]).toBe("Example Project");
    expect(details?.[5]).toEqual(["CN-1", "Example contractor", "Site office"]);
    expect(details?.[7]?.slice(-2)).toEqual(["-", "-"]);
    expect(attendance?.[3]).toEqual(["1", "Audit Team 1", "Quality Engineer", ""]);
    expect(attendance?.[6]?.[1]).toBe("Audit Team 4");
    expect(attendance?.[7]).toEqual(["Auditees"]);
    expect(attendance?.[8]).toEqual(["1", "-", "-", ""]);
    expect(attendance?.[9]?.[1]).toBe("Legacy attendee");
    expect(attendance?.at(-1)?.[1]).toBe("Auditee 15");
    expect(attendance?.flat()).not.toContain(ids[4]);
    expect(attendance?.flat().filter(value => value === "Audit Team 1")).toHaveLength(1);
  });

  it("maps a process audit's department and does not present planned participants as attendance", async () => {
    const bytes = await renderAuditAttendanceRegister({
      department: { name: "Operations", code: "OPS" },
      attendees: [], auditTeamIds: ids, people: new Map([[ids[0]!, { name: "Scheduled only" }]]),
    });
    const [details, attendance] = readTables(unzipSync(bytes)["word/document.xml"]!);
    expect(details?.[2]).toEqual(["-", "-", "-"]);
    expect(details?.[3]?.[1]).toBe("Operations");
    expect(details?.[5]).toEqual(["OPS", "-", "-"]);
    expect(details?.[7]).toEqual(["-", "-", "-", "-", "-"]);
    expect(attendance?.[3]).toEqual(["-", "-", "-", ""]);
    expect(attendance?.flat()).not.toContain("Scheduled only");
  });

  it("uses a dash for a missing date endpoint and a blank designation", async () => {
    const bytes = await renderAuditAttendanceRegister({
      start: "2026-10-10", attendees: [ids[0]!], auditTeamIds: [ids[0]!],
      people: new Map([[ids[0]!, { name: "Recorded auditor", designation: "  " }]]),
    });
    const [details, attendance] = readTables(unzipSync(bytes)["word/document.xml"]!);
    expect(details?.[2]?.[2]).toMatch(/\d – -$/);
    expect(attendance?.[3]).toEqual(["1", "Recorded auditor", "-", ""]);
  });

  it("embeds each profile image in the correct signature cell without copying it into overflow rows", async () => {
    const signature = (background: string) => sharp({ create: { width: 120, height: 25, channels: 3, background } }).png().toBuffer();
    const [auditor, auditee] = await Promise.all([signature("#28225f"), signature("#421059")]);
    const bytes = await renderAuditAttendanceRegister({
      attendees: [...ids, "Legacy attendee"], auditTeamIds: ids.slice(0, 4),
      people: new Map(ids.map((id, i) =>
        [id, { name: `Person ${i}`, signature: i === 2 ? auditor : i === 4 ? auditee : undefined }])),
    });
    if (process.env.QMS_ATTENDANCE_SIGNATURE_FIXTURE) await writeFile(process.env.QMS_ATTENDANCE_SIGNATURE_FIXTURE, bytes);
    const files = unzipSync(bytes);
    const doc = new DOMParser().parseFromString(strFromU8(files["word/document.xml"]!), "application/xml");
    const attendance = Array.from(doc.getElementsByTagNameNS(W, "tbl")[1]!.getElementsByTagNameNS(W, "tr"));
    const cell = (row: number) => attendance[row]!.getElementsByTagNameNS(W, "tc")[3]!;
    const relationships = new DOMParser().parseFromString(strFromU8(files["word/_rels/document.xml.rels"]!), "application/xml");
    const relation = (id: string) => Array.from(relationships.getElementsByTagName("Relationship"))
      .find(node => node.getAttribute("Id") === id)?.getAttribute("Target");
    const embed = (row: number) => cell(row).getElementsByTagName("a:blip")[0]?.getAttribute("r:embed");
    expect(embed(5)).toBe("attendanceSignature1");
    expect(embed(8)).toBe("attendanceSignature2");
    for (const [row, expected] of [[5, auditor], [8, auditee]] as const) {
      const png = files[`word/${relation(embed(row)!)}`]!;
      expect(await sharp(png).raw().toBuffer()).toEqual(await sharp(expected).raw().toBuffer());
    }
    expect(embed(6)).toBeUndefined(); // Overflow auditor must not inherit the preceding signature.
    expect(embed(9)).toBeUndefined(); // Legacy name-only attendee cannot be matched safely.
    for (const row of [3, 4, 5, 6, 8, 9]) expect(cell(row).textContent?.trim()).toBe("");
  });

  it("populates the Auditors table from the Audit Plan Lead / Internal Auditor including signature without duplicating attendees", async () => {
    const sig = await sharp({ create: { width: 120, height: 25, channels: 3, background: "#28225f" } }).png().toBuffer();
    const bytes = await renderAuditAttendanceRegister({
      auditTypes: ["Quality Internal Product Audit"],
      leadAuditorId: ids[0]!,
      attendees: [ids[0]!.toUpperCase(), ids[1]!],
      auditTeamIds: [ids[0]!],
      people: new Map([
        [ids[0]!, { name: "Lead Auditor", designation: "Lead QA Auditor", signature: sig }],
        [ids[1]!, { name: "Auditee One", designation: "Project Manager" }],
      ]),
    });
    const files = unzipSync(bytes);
    const [details, attendance] = readTables(files["word/document.xml"]!);
    expect(details).toHaveLength(8);
    expect(attendance?.[3]).toEqual(["1", "Lead Auditor", "Lead QA Auditor", ""]);
    expect(attendance?.[4]).toEqual(["", "", "", ""]);
    expect(attendance?.[7]).toEqual(["1", "Auditee One", "Project Manager", ""]);
    expect(attendance?.flat().filter(v => v === "Lead Auditor")).toHaveLength(1);
    const doc = new DOMParser().parseFromString(strFromU8(files["word/document.xml"]!), "application/xml");
    const auditorSigCell = Array.from(doc.getElementsByTagNameNS(W, "tbl")[1]!.getElementsByTagNameNS(W, "tr"))[3]!.getElementsByTagNameNS(W, "tc")[3]!;
    expect(auditorSigCell.getElementsByTagName("a:blip")[0]?.getAttribute("r:embed")).toBe("attendanceSignature1");

    // Also works when Opening/Closing Meeting attendees are completely empty
    const leadOnly = await renderAuditAttendanceRegister({
      auditTypes: ["Quality Internal Product Audit"],
      leadAuditorId: ids[0]!,
      attendees: [],
      auditTeamIds: [ids[0]!],
      people: new Map([[ids[0]!, { name: "Lead Auditor", designation: "Lead QA Auditor", signature: sig }]]),
    });
    const [, leadOnlyAttendance] = readTables(unzipSync(leadOnly)["word/document.xml"]!);
    expect(leadOnlyAttendance?.[3]).toEqual(["1", "Lead Auditor", "Lead QA Auditor", ""]);
  });

  it("omits Contractor, Contract Signing, Contract Period, TCC, PAC, and FAC for Quality Internal Process Audit", async () => {
    const bytes = await renderAuditAttendanceRegister({
      title: "HR Process Audit",
      auditTypes: ["Quality Internal Process Audit"],
      auditNumber: "AUD-PROC-1",
      department: { name: "Human Resources", code: "HR-01" },
      location: "Head Office",
      leadAuditorId: ids[0]!,
      attendees: [],
      auditTeamIds: [ids[0]!],
      people: new Map([[ids[0]!, { name: "Process Lead", designation: "Lead Auditor" }]]),
    });
    const files = unzipSync(bytes);
    const [details, attendance] = readTables(files["word/document.xml"]!);
    expect(details).toHaveLength(6);
    expect(details?.[3]?.[1]).toBe("Human Resources");
    expect(details?.[4]).toEqual(["Contract No.", "Location / Place"]);
    expect(details?.[5]).toEqual(["HR-01", "Head Office"]);
    const allDetailsText = details?.flat().join(" ") ?? "";
    for (const omitted of ["Contractor", "Contract Signing", "Contract Period", "TCC", "PAC", "FAC"]) {
      expect(allDetailsText).not.toContain(omitted);
    }
    const doc = new DOMParser().parseFromString(strFromU8(files["word/document.xml"]!), "application/xml");
    const detailRowsEl = Array.from(doc.getElementsByTagNameNS(W, "tbl")[0]!.getElementsByTagNameNS(W, "tr"));
    for (const rowIndex of [4, 5]) {
      const locCell = Array.from(detailRowsEl[rowIndex]!.getElementsByTagNameNS(W, "tc"))[1]!;
      expect(locCell.getElementsByTagNameNS(W, "gridSpan")[0]?.getAttribute("w:val")).toBe("4");
      expect(locCell.getElementsByTagNameNS(W, "tcW")[0]?.getAttribute("w:w")).toBe("8394");
    }
    expect(attendance?.[3]).toEqual(["1", "Process Lead", "Lead Auditor", ""]);
  });
});
