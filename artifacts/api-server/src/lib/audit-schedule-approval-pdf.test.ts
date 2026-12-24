import { describe, expect, it, vi } from "vitest";
import { inflateSync } from "node:zlib";
import { spawnSync } from "node:child_process";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { PDFDocument } from "pdf-lib";
import { renderAuditScheduleApprovalPdf } from "./audit-schedule-approval-pdf";

function decodedStreams(pdf: Buffer) {
  const source = pdf.toString("latin1");
  return [...source.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)]
    .map(match => {
      try { return inflateSync(Buffer.from(match[1]!, "latin1")).toString("latin1"); } catch { return ""; }
    }).map(stream => stream.replace(/<([0-9A-Fa-f]+)>/g, (_match, hex: string) =>
      Buffer.from(hex, "hex").toString("latin1")));
}
const decodedPageText = (pdf: Buffer) => decodedStreams(pdf).join("\n");

describe("renderAuditScheduleApprovalPdf", () => {
  it("renders the built PDF module from either launch directory without source assets", async () => {
    const directory = await mkdtemp(join(tmpdir(), "qms360-pdf-assets-"));
    try {
      const output = join(directory, "renderer.mjs");
      await build({
        entryPoints: [fileURLToPath(new URL("./audit-schedule-approval-pdf.ts", import.meta.url))],
        outfile: output,
        bundle: true,
        platform: "node",
        format: "esm",
      });
      await copyFile(
        new URL("../assets/memo-letterhead-logo.png", import.meta.url),
        join(directory, "memo-letterhead-logo.png"),
      );
      const script = `
        import { renderAuditScheduleApprovalPdf } from ${JSON.stringify(pathToFileURL(output).href)};
        const pdf = await renderAuditScheduleApprovalPdf({
          title: "Production launch check", subject: "Final approval",
          memo: "The letterhead must load without a source tree.", rows: [],
        });
        if (pdf.subarray(0, 5).toString() !== "%PDF-") throw new Error("Invalid PDF");
      `;
      for (const cwd of [
        fileURLToPath(new URL("../../../../", import.meta.url)),
        fileURLToPath(new URL("../../", import.meta.url)),
      ]) {
        const result = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
          cwd, encoding: "utf8", timeout: 30_000,
        });
        expect(result.error).toBeUndefined();
        expect(result.stderr).toBe("");
        expect(result.status).toBe(0);
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("places the memo on page one and the approved chart with signatories on page two", async () => {
    const pdf = await renderAuditScheduleApprovalPdf({
      title: "Annual Audit Programme",
      approvalDate: "2026-01-22T14:00:00.000Z",
      reference: "QMS/2026/042",
      from: "Audit Programme Manager",
      to: "Approvals Committee",
      subject: "Approval requested",
      memo: "Please review the proposed schedule.\n\nRegards,\nThe Audit Team",
      signatories: {
        preparedBy: { name: "P. Creator", role: "Audit Program Manager" },
        reviewedBy: [{ name: "A. Reviewer", role: "QA Manager" }],
        approvedBy: { name: "F. Approver", role: "CEO" },
      },
      rows: [{
        title: "Supplier audit",
        auditCategory: "Supplier audit",
        fromDate: "2026-02-02",
        toDate: "2026-02-13",
        departmentProject: "Operations",
        ownerName: "A. Reviewer",
        auditNumber: "AUD-026",
        qaqcReference: "QA-04",
        scope: "Supplier quality controls",
        clauses: "8.4, 9.2",
        remarks: "Coordinate site access",
      }],
    });
    const parsed = await PDFDocument.load(pdf);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(parsed.getPageCount()).toBe(2);
    expect(parsed.getTitle()).toBe("Annual Audit Programme");
    expect(parsed.getSubject()).toBe("Approval requested");
    expect(parsed.getPages()[0]!.getSize()).toEqual({ width: 595.28, height: 841.89 });
    expect(parsed.getPages()[1]!.getSize()).toEqual({ width: 1684, height: 1191 });
    expect(decodedPageText(pdf)).toContain("Supplier audit");
    expect(decodedPageText(pdf)).toContain("Prepared By");
    expect(decodedPageText(pdf)).toContain("Reviewed By");
    expect(decodedPageText(pdf)).toContain("Approved By");
    expect(decodedPageText(pdf)).toContain("F. Approver");
    const memoStream = decodedStreams(pdf).find(stream => stream.includes("INTERNAL MEMO"));
    const chartStream = decodedStreams(pdf).find(stream => stream.includes("Business Category"));
    expect(memoStream).toContain("Date");
    expect(memoStream).toContain("22/01/2026");
    expect(memoStream).toContain("Ref#");
    expect(memoStream).toContain("Email: info@algihaz.com");
    expect(memoStream).not.toContain("Owies Alrababah");
    expect(memoStream).toContain("QMS/2026/042");
    expect(memoStream).toContain("From");
    expect(memoStream).toContain("Audit Programme Manager");
    expect(memoStream).toContain("To");
    expect(memoStream).toContain("Approvals Committee");
    expect(memoStream).toContain("Subject");
    expect(memoStream!.indexOf("Ref#")).toBeLessThan(memoStream!.indexOf("From"));
    expect(memoStream!.indexOf("From")).toBeLessThan(memoStream!.indexOf("To"));
    expect(memoStream!.indexOf("To")).toBeLessThan(memoStream!.indexOf("Subject"));
    expect(memoStream!.indexOf("Subject")).toBeLessThan(memoStream!.indexOf("Please review"));
    expect(memoStream).toContain("Please review the proposed schedule.");
    expect(memoStream).toContain("Regards,");
    expect(memoStream).toContain("The Audit Team");
    expect(memoStream).not.toContain("Business Category");
    expect(chartStream).toContain("F. Approver");
    expect(chartStream).not.toContain("INTERNAL MEMO");
  });

  it("uses the system date even when an older submission has no stored date", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-01T14:00:00.000Z"));
    try {
      const pdf = await renderAuditScheduleApprovalPdf({
        title: "Older submitted schedule",
        subject: "Final approval",
        memo: "This memo was submitted before submission dates were recorded.",
        rows: [],
      });
      const memoStream = decodedStreams(pdf).find(stream => stream.includes("INTERNAL MEMO"));
      expect(memoStream).toContain("01/10/2026");
      expect((await PDFDocument.load(pdf)).getPageCount()).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("flows the entire submitted memo across pages before rendering the schedule", async () => {
    const longMemo = Array.from({ length: 1800 }, (_, index) =>
      `Memo paragraph ${index + 1}: Review the audit scope, timing, and assigned owner.`,
    ).join("\n");
    const pdf = await renderAuditScheduleApprovalPdf({
      title: "Programme",
      subject: "Final approval",
      memo: longMemo,
      rows: [{
        title: "Long-running audit",
        fromDate: "2025-12-29",
        toDate: "2026-01-09",
        remarks: "Crosses the ISO year boundary",
      }],
    });
    const parsed = await PDFDocument.load(pdf);
    expect(parsed.getPageCount()).toBeGreaterThan(2);
    for (const page of parsed.getPages().slice(0, -1)) {
      expect(page.getSize()).toEqual({ width: 595.28, height: 841.89 });
    }
    expect(parsed.getPages().at(-1)!.getSize()).toEqual({ width: 1684, height: 1191 });
    const text = decodedPageText(pdf);
    expect(text).toContain("Memo paragraph 1:");
    expect(text).toContain("Memo paragraph 1800:");
    expect(text).toContain("Long-running audit");
  });

  it("supports empty schedules and malformed dates without failing", async () => {
    const emptyPdf = await renderAuditScheduleApprovalPdf({
      title: "Empty programme",
      subject: "",
      memo: "",
      rows: [],
    });
    const emptyParsed = await PDFDocument.load(emptyPdf);
    expect(emptyParsed.getPageCount()).toBe(2);
    expect(decodedPageText(emptyPdf)).toContain("No audit schedule rows");

    const malformedPdf = await renderAuditScheduleApprovalPdf({
      title: "Invalid schedule dates",
      subject: "",
      memo: "",
      rows: [{
        title: "Unscheduled",
        fromDate: "2026-02-30",
        toDate: "not-a-date",
      }],
    });
    const parsed = await PDFDocument.load(malformedPdf);
    expect(parsed.getPageCount()).toBe(2);
    expect(decodedPageText(malformedPdf)).toContain("Unscheduled");
  });

  it("prints QA/QC Director signature, name, and designation after Best Regards on the memo page", async () => {
    // 1x1 valid PNG pixel encoded as base64
    const tinyPng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    const pdf = await renderAuditScheduleApprovalPdf({
      title: "Test Schedule 2027",
      approvalDate: "2026-12-09T09:00:00.000Z",
      from: "Quality Department",
      to: "All BU, Function Heads & PMs",
      subject: "Test - 281126",
      memo: "Dear All,\n\nLooking forward to your support and collaboration.\n\nBest Regards,",
      memoDirectors: [
        { name: "Noura Alharbi", designation: "Corporate QA/QC Director", signatureDataUrl: tinyPng },
        { name: "Tariq Al-Mansoor", designation: "Regional QA/QC Director", signatureDataUrl: tinyPng },
      ],
      rows: [{
        title: "ISO 9001 Audit",
        fromDate: "2027-01-10",
        toDate: "2027-01-14",
        departmentProject: "IMP-2",
      }],
    });
    const parsed = await PDFDocument.load(pdf);
    expect(parsed.getPageCount()).toBe(2);
    const memoStream = decodedStreams(pdf).find(stream => stream.includes("INTERNAL MEMO")) ?? "";
    expect(memoStream).toContain("Best Regards,");
    expect(memoStream).toContain("Noura Alharbi");
    expect(memoStream).toContain("Corporate QA/QC Director");
    expect(memoStream).toContain("Tariq Al-Mansoor");
    expect(memoStream).toContain("Regional QA/QC Director");
    expect(memoStream.indexOf("Best Regards,")).toBeLessThan(memoStream.indexOf("Noura Alharbi"));
    expect(memoStream.indexOf("Noura Alharbi")).toBeLessThan(memoStream.indexOf("Corporate QA/QC Director"));
  });
});