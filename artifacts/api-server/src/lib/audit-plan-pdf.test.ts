import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { readFile, writeFile } from "node:fs/promises";
import { auditPlanReportData, NO_DATA } from "./audit-plan-report-data";
import { renderAuditPlanPdf } from "./audit-plan-pdf";
import { auditPlanDateErrors } from "@workspace/field-controls";
import { getDateFormat, setDateFormatResolver } from "@workspace/spreadsheet-dates";
import sharp from "sharp";

const previousDateFormat = getDateFormat();
beforeAll(() => setDateFormatResolver(() => "DD-MM-YYYY"));
afterAll(() => setDateFormatResolver(() => previousDateFormat));

const people = new Map([["lead", "Test Lead Auditor"], ["team", "Test Team Member"], ["owner", "Test Activity Owner"], ["creator", "Test Plan Creator"]]);
const roles = new Map([["role", "Project Team"], ["procurement", "Procurement Lead"], ["quality", "Quality Manager"]]);
const meta = {
  leadAuditorId: "lead", auditeeRoleIds: ["role"], qaqcScope: "Project management and construction", auditTypes: ["Internal"],
  auditObjective: "Verify conformity", auditLanguage: "Verbal: English\nWriting: English", qaqcReference: "QAM-IA/26-007",
  startDateTime: "2026-01-26T03:30:00Z", endDateTime: "2026-01-27T11:00:00Z",
  openingMeetingDateTime: "2026-01-26T03:30:00Z", closingMeetingDateTime: "2026-01-27T11:00:00Z",
  activityDateTime: "2026-01-26T04:00:00Z",
  activities: [{ section: "General Requirement", remarks: "Quality policy\nQuality records\nDocument controls", roleIds: ["procurement", "quality"], auditeeId: "owner" }],
};
const plan = { teamMemberIds: ["team"], createdAt: "2026-01-22T12:00:00Z" };
const schedule = { auditNumber: "AGC-007", qaqcClauses: "ISO 9001:2015" };
const project = { name: "TEST PROJECT FOR AUDIT PLAN", code: "Not a contract number", customFields: {
  "Contract Number": "TEST-44001", Client: "Test Client", Consultant: "Test Consultant", "Project Manager": "Test Manager",
} };
const data = () => auditPlanReportData(plan, meta, schedule, project, people, roles, "Asia/Kolkata");

describe("Audit Plan PDF mappings", () => {
  it("resolves saved activity keys to master labels without changing the saved plan", () => {
    const activities = [
      { ...meta.activities[0], section: "opening_meeting" },
      { ...meta.activities[0], section: "quality_records" },
    ];
    const report = auditPlanReportData(plan, { ...meta, activities }, schedule, project, people, roles, "UTC", undefined,
      new Map([["opening_meeting", "Opening Meeting"], ["quality_records", "Quality Records"]]));
    expect(report.activities.map(row => row.section)).toEqual(["Opening Meeting", "Quality Records"]);
    expect(activities.map(row => row.section)).toEqual(["opening_meeting", "quality_records"]);
    expect(report.activities[0].remarks).toBe(meta.activities[0].remarks);
    expect(report.activities[0].auditee).toBe("Test Activity Owner");
  });
  it("resolves legacy single-activity keys and preserves historical free-text sections", () => {
    const labels = new Map([["opening_meeting", "Opening Meeting"]]);
    const legacy = auditPlanReportData(plan, { activitySection: "opening_meeting" }, schedule, project, people, roles, "UTC", undefined, labels);
    expect(legacy.activities[0].section).toBe("Opening Meeting");
    const historical = auditPlanReportData(plan, { activitySection: "Historical section" }, schedule, project, people, roles, "UTC", undefined, labels);
    expect(historical.activities[0].section).toBe("Historical section");
    const missing = auditPlanReportData(plan, {}, schedule, project, people, roles, "UTC", undefined, labels);
    expect(missing.activities[0].section).toBe(NO_DATA);
  });
  it("maps each activity range independently, preserves local times and marks legacy derivation", () => {
    const report = auditPlanReportData(plan, { ...meta, activities: [
      { ...meta.activities[0], plannedStartDateTime: "2026-01-26T09:00", plannedEndDateTime: "2026-01-26T10:00" },
      { section: "Design", remarks: "Design records", auditeeId: "team", plannedStartDateTime: "2026-01-27T22:00", plannedEndDateTime: "2026-01-27T23:59" },
    ] }, schedule, project, people, roles, "Asia/Kolkata");
    expect(report.activities[0]?.plannedStart).toBe("26-01-2026\n09:00");
    expect(report.activities[1]?.plannedEnd).toBe("27-01-2026\n23:59");
    expect(report.activities[1]?.dateTime).not.toContain("26-01-2026");
    expect(data().activities[0]?.legacyDateTimeDerived).toBe(true);
    const unavailable = auditPlanReportData({}, {}, {}, undefined, people, roles, "UTC");
    expect(unavailable.activities[0]?.plannedStart).toBe(NO_DATA);
    expect(unavailable.activities[0]?.plannedEnd).toBe(NO_DATA);
  });
  it("resolves distinct lead, team, plan auditee roles, and activity Auditees for the Activity", () => {
    const report = data();
    expect(report.lead).toBe("Test Lead Auditor");
    expect(report.team).toBe("Test Team Member");
    expect(report.auditee).toBe("Project Team");
    expect(report.activities[0]?.auditee).toBe("Test Activity Owner");
    expect(report.sheqReference).toBe("QAM-IA/26-007");
    expect(report.standards).toBe("ISO 9001:2015");
  });
  it("prints named plan Auditees and activity Auditees for the Activity for a user-based plan", () => {
    const report = auditPlanReportData(plan, { ...meta, auditeeUserIds: ["auditee-1", "auditee-2"] }, schedule, project,
      new Map([...people, ["auditee-1", "Named Auditee One"], ["auditee-2", "Named Auditee Two"]]), roles, "UTC");
    expect(report.auditee).toBe("Named Auditee One, Named Auditee Two");
    expect(report.activities[0]?.auditee).toBe("Test Activity Owner");
  });
  it("uses each row's saved auditee user IDs (Auditees for the Activity), not roles or plan-level Auditee", () => {
    const report = auditPlanReportData(plan, { ...meta, activities: [
      { ...meta.activities[0], auditeeIds: ["owner", "team"] },
      { ...meta.activities[0], section: "Design", roleIds: ["quality"], auditeeIds: ["owner"] },
    ] }, schedule, project, people, roles, "UTC");
    expect(report.activities.map(row => row.auditee)).toEqual(["Test Activity Owner, Test Team Member", "Test Activity Owner"]);
    expect(report.auditee).toBe("Project Team");
  });
  it.each([undefined, [], ["missing-user"]])("returns '-' when activity auditee user IDs are unavailable (%s)", auditeeIds => {
    const report = auditPlanReportData(plan, { ...meta, activities: [{ ...meta.activities[0], auditeeId: undefined, auditeeIds }] },
      schedule, project, people, roles, "UTC");
    expect(report.activities[0]?.auditee).toBe(NO_DATA);
  });
  it("uses explicit project master fields, not project codes as contract numbers", () => {
    expect(data().project.find(([key]) => key === "Contract #")?.[1]).toBe("TEST-44001");
    const report = auditPlanReportData(plan, meta, schedule, { ...project, customFields: {} }, people, roles, "UTC");
    expect(report.project.find(([key]) => key === "Contract #")?.[1]).toBe(NO_DATA);
    expect(data().project.find(([key]) => key === "Contract Value")?.[1]).toBe(NO_DATA);
  });
  it("maps the Program Manager to the original plan creator, independently from the lead", () => {
    const report = auditPlanReportData(plan, meta, schedule, project, people, roles, "UTC", "creator");
    expect(report.programManager).toBe("Test Plan Creator");
    expect(report.lead).toBe("Test Lead Auditor");
    expect(data().programManager).toBe(NO_DATA);
    expect(auditPlanReportData(plan, meta, schedule, project, people, roles, "UTC", "unknown").programManager).toBe(NO_DATA);
  });
  it("does not fabricate dates, sample people or sample activity topics for legacy records", () => {
    const report = auditPlanReportData({}, {}, {}, undefined, new Map(), new Map(), "UTC");
    expect(report.opening).toBe(NO_DATA);
    expect(report.preparedDate).toBe(NO_DATA);
    expect(report.lead).toBe(NO_DATA);
    expect(report.activities[0]?.section).toBe(NO_DATA);
  });
  it("preserves planned meeting times rather than converting them to the downloading user's timezone", () => {
    expect(data().opening).toBe("26-01-2026\n03:30");
    expect(data().start).toBe("26-01-2026");
  });
  it.each(["Z", "+14:00", "-12:00"])("preserves boundary dates and wall-clock times for planned timestamps ending in %s", suffix => {
    const start = `2026-01-01T00:15${suffix}`, end = `2026-01-02T23:59${suffix}`;
    const planned = { ...meta, startDateTime: start, endDateTime: end,
      openingMeetingDateTime: start, closingMeetingDateTime: end,
      activities: [{ ...meta.activities[0], plannedStartDateTime: start, plannedEndDateTime: end }] };
    expect(auditPlanDateErrors(planned, { plannedStartDate: "2026-01-01", plannedEndDate: "2026-01-02" }, planned.activities)).toEqual({});
    for (const zone of ["Asia/Kolkata", "America/Los_Angeles", "UTC"]) {
      const report = auditPlanReportData(plan, planned, schedule, project, people, roles, zone);
      expect(report.start).toBe("01-01-2026");
      expect(report.end).toBe("02-01-2026");
      expect(report.opening).toBe("01-01-2026\n00:15");
      expect(report.closing).toBe("02-01-2026\n23:59");
      expect(report.activities[0]?.plannedStart).toBe("01-01-2026\n00:15");
      expect(report.activities[0]?.plannedEnd).toBe("02-01-2026\n23:59");
    }
  });
  it("converts actual preparation timestamps to the requested timezone", () => {
    const created = { ...plan, createdAt: "2026-01-22T23:45:00Z" };
    expect(auditPlanReportData(created, meta, schedule, project, people, roles, "Asia/Kolkata").preparedDate).toBe("23-01-2026");
    expect(auditPlanReportData(created, meta, schedule, project, people, roles, "America/Los_Angeles").preparedDate).toBe("22-01-2026");
  });
  it("keeps invalid planned dates unavailable instead of rolling them into another day", () => {
    const report = auditPlanReportData(plan, { ...meta, activities: [
      { ...meta.activities[0], plannedStartDateTime: "2026-02-30T00:15Z", plannedEndDateTime: "2026-01-02T23:59-24:00" },
    ] }, schedule, project, people, roles, "Asia/Kolkata");
    expect(report.activities[0]?.plannedStart).toBe(NO_DATA);
    expect(report.activities[0]?.plannedEnd).toBe(NO_DATA);
  });
  it("preserves repeatable activity order and supports legacy single activity fields", () => {
    const multiple = auditPlanReportData(plan, { ...meta, activities: [...meta.activities, { section: "Design", remarks: "Design records", auditeeId: "team" }] }, schedule, project, people, roles, "UTC");
    expect(multiple.activities.map(r => r.section)).toEqual(["General Requirement", "Design"]);
    const legacy = auditPlanReportData(plan, { activitySection: "Legacy section", activityRemarks: "Legacy notes", activityAuditeeId: "owner" }, schedule, project, people, roles, "UTC");
    expect(legacy.activities[0]).toMatchObject({ section: "Legacy section", remarks: "Legacy notes", auditee: "Test Activity Owner" });
  });
});

describe("Audit Plan PDF rendering", () => {
  it("embeds both user-master signatures with distinct signer names", async () => {
    const signature = await sharp(Buffer.from('<svg width="400" height="90"><path d="M10 60 Q80 5 120 60 T240 40 T390 50" stroke="navy" fill="none" stroke-width="3"/></svg>')).png().toBuffer();
    const report = auditPlanReportData(plan, meta, schedule, project, people, roles, "UTC", "creator");
    report.preparedBySignature = signature;
    report.programManagerSignature = signature;
    const bytes = await renderAuditPlanPdf(report);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThanOrEqual(2);
    await writeFile("/tmp/audit-plan-signature-verification.pdf", bytes);
  });
  it("produces an A4 branded PDF using the blank template", async () => {
    const bytes = await renderAuditPlanPdf(data());
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBeGreaterThanOrEqual(2);
    expect(pdf.getPage(0).getWidth()).toBeCloseTo(595.32, 1);
    expect(pdf.getTitle()).toBe("Audit Plan - TEST PROJECT FOR AUDIT PLAN");
    await writeFile("/tmp/audit-plan-report-verification.pdf", bytes);
  });
  it("paginates long activities instead of dropping rows", async () => {
    const report = data();
    report.activities = Array.from({ length: 12 }, (_, i) => ({ section: `Section ${i + 1}`, remarks: "A long activity description with quality requirements. ".repeat(35),
       auditee: "Procurement Lead, Quality Manager", dateTime: "26-01-2026\n09:30" }));
    report.lead = "Long auditor name ".repeat(35);
    const bytes = await renderAuditPlanPdf(report);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(4);
    await writeFile("/tmp/audit-plan-report-long-verification.pdf", bytes);
  }, 30_000);
  it("has no sample textual data or signature page in the template", async () => {
    const bytes = await readFile(new URL("../assets/audit-plan-template.pdf", import.meta.url));
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(3);
  });
});