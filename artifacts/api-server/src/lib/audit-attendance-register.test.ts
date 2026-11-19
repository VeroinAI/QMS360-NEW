import { readFile, writeFile } from "node:fs/promises";
import { DOMParser } from "@xmldom/xmldom";
import { strFromU8, unzipSync } from "fflate";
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
    expect(attendance?.[3]).toEqual(["1", "Audit Team 1", "Quality Engineer", "To be mapped"]);
    expect(attendance?.[6]?.[1]).toBe("Audit Team 4");
    expect(attendance?.[7]).toEqual(["Auditees"]);
    expect(attendance?.[8]).toEqual(["1", "-", "-", "To be mapped"]);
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
    expect(attendance?.[3]).toEqual(["-", "-", "-", "To be mapped"]);
    expect(attendance?.flat()).not.toContain("Scheduled only");
  });

  it("uses a dash for a missing date endpoint and a blank designation", async () => {
    const bytes = await renderAuditAttendanceRegister({
      start: "2026-10-10", attendees: [ids[0]!], auditTeamIds: [ids[0]!],
      people: new Map([[ids[0]!, { name: "Recorded auditor", designation: "  " }]]),
    });
    const [details, attendance] = readTables(unzipSync(bytes)["word/document.xml"]!);
    expect(details?.[2]?.[2]).toMatch(/\d – -$/);
    expect(attendance?.[3]).toEqual(["1", "Recorded auditor", "-", "To be mapped"]);
  });
});
