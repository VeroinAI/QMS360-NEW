import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import nodemailer from "nodemailer";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import {
  cropLessonPhotoForEmail,
  readLessonEmailLogoBytes,
  renderLessonEmailPreview,
  renderLessonLearnedEmail,
  type LessonEmailRecord,
} from "./lesson-learned-email";

const baseRecord: LessonEmailRecord = {
  reference: "AGH-QAM-4400022815-ELE-LLR-002",
  project: "Integration of Hajer-2 380KV IPP BSP (OHTL Portion)",
  impact: "Negative",
  discipline: "Electrical",
  categorization: "Quality",
  hasPhotos: true,
  description: "Tower structural members were found stored directly on sandy ground without wooden supports.",
  root_cause: "Inadequate implementation of approved material storage and handling practices.",
  correction: "Tower structural members were rearranged and placed on wooden supports off the ground.",
  corrective_action: "Ensure all tower structural members are stored on suitable supports with ground clearance.",
};

const baseAi = {
  headline: "Is your tower steel stored right?",
  what_happened: "Tower steel left scattered on bare sand at Tower 95",
  root_cause: "Weak supervision and housekeeping on storage rules",
  correction: "Steel rearranged on wooden supports, off the ground",
  corrective_action: "Keep steel raised, sorted, protected and inspected",
};

function runSkillCheck(html: string) {
  const dir = mkdtempSync(path.join(tmpdir(), "ll-email-check-"));
  const file = path.join(dir, "output.html");
  try {
    writeFileSync(file, html, "utf8");
    const checkScript = path.resolve(process.cwd(), "../../.agents/skills/lesson-learned-email/scripts/check.mjs");
    return execFileSync("node", [checkScript, file], { encoding: "utf8" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("Lesson Learned Final Approval visual email", () => {
  it("(a) renders a negative lesson with both photos and passes scripts/check.mjs", () => {
    const rendered = renderLessonLearnedEmail(baseRecord, baseAi);
    expect(rendered.subject).toBe("Lesson Learned: Is your tower steel stored right?");
    expect(rendered.fallbacks).toEqual([]);
    expect(rendered.inline).toEqual(["logo", "before", "after"]);
    expect(rendered.html).toContain("AI-generated email &nbsp;&middot;&nbsp; Provided by");
    expect(rendered.html).toContain("QMS 360 Digital");
    expect(rendered.html).toContain("cid:logo");
    expect(rendered.html).toContain("cid:before");
    expect(rendered.html).toContain("cid:after");
    expect(rendered.html).toContain("<!--[if mso]>");
    expect(rendered.html).toContain("<style");
    expect(rendered.html).toContain("#6B1F24");
    expect(rendered.html).toContain("#F4ECEC");
    expect(rendered.html).toContain("&#10005; Found like this");
    expect(rendered.html).toContain("&#10003; Fixed like this");
    expect(rendered.html).toContain("https://digital.algihaz.com/webapp/index3");
    // Text rows appear above the Before/After photo block.
    expect(rendered.html.indexOf("WHAT HAPPENED")).toBeLessThan(rendered.html.indexOf("cid:before"));

    const checkOutput = runSkillCheck(rendered.html);
    expect(checkOutput).toContain("PASS: matches the approved design");
  });

  it("(b) renders a positive lesson in green with Before/After labels and drops empty rows", () => {
    const positiveRecord: LessonEmailRecord = {
      ...baseRecord,
      impact: "Positive",
      root_cause: "",
      correction: "",
    };
    const rendered = renderLessonLearnedEmail(positiveRecord, {
      headline: "Could this setup protect your steel?",
      what_happened: "Pre-staged timber skids kept tower steel undamaged",
      corrective_action: "Adopt pre-staged skid checks across every tower yard",
    });
    expect(rendered.fallbacks).toEqual([]);
    expect(rendered.html).toContain("#1E5C38");
    expect(rendered.html).toContain("#ECF5EF");
    expect(rendered.html).toContain(">Before<");
    expect(rendered.html).toContain(">After<");
    expect(rendered.html).not.toContain("ROOT CAUSE");
    expect(rendered.html).not.toContain("CORRECTION<");
    expect(rendered.html).toContain("CORRECTIVE ACTION");
    expect(runSkillCheck(rendered.html)).toContain("PASS: matches the approved design");
  });

  it("(c) removes the photo block cleanly when hasPhotos is false", () => {
    const rendered = renderLessonLearnedEmail({ ...baseRecord, hasPhotos: false }, baseAi);
    expect(rendered.inline).toEqual(["logo"]);
    expect(rendered.html).toContain("cid:logo");
    expect(rendered.html).not.toContain("cid:before");
    expect(rendered.html).not.toContain("cid:after");
    expect(runSkillCheck(rendered.html)).toContain("PASS: matches the approved design");
  });

  it("(d) handles a very long project name without breaking template structure", () => {
    const longProject = "CONSTRUCTION OF 380KV DOUBLE CIRCUIT OVERHEAD TRANSMISSION LINE BETWEEN GHAZLAN-3 SUBSTATION TO TRANSITION AREA NEAR HALFMOON (CKT. 1 & 2) AND TWO (2) 380KV UNDERGROUND CABLES CIRCUITS FROM PROPOSED TRANSITION AREA TO HALFMOON 380KV BULK SUPPLY POINT";
    const rendered = renderLessonLearnedEmail({ ...baseRecord, project: longProject }, baseAi);
    expect(rendered.html).toContain("380KV DOUBLE CIRCUIT OVERHEAD TRANSMISSION LINE");
    expect(rendered.html).toContain("&amp; 2");
    expect(runSkillCheck(rendered.html)).toContain("PASS: matches the approved design");
  });

  it("(e) falls back cleanly to report text when AI fails or returns empty/over-length copy", () => {
    const rendered = renderLessonLearnedEmail(baseRecord, {});
    expect(rendered.fallbacks).toEqual([
      "headline",
      "what_happened",
      "root_cause",
      "correction",
      "corrective_action",
    ]);
    expect(rendered.subject).toBe("Lesson Learned: Could this happen on your site?");
    expect(rendered.html).not.toContain("AI-generated email");
    expect(rendered.html).toContain("Provided by <b style=\"color:#FFD466;\">QMS 360 Digital</b>");
    expect(rendered.html).toContain("Tower structural members were found stored directly on sandy ground");
    expect(rendered.html).toContain("Inadequate implementation of approved material storage");
    expect(rendered.html).toContain("Tower structural members were rearranged and placed on wooden supports");
    expect(rendered.html).toContain("Ensure all tower structural members are stored on suitable supports");
    expect(runSkillCheck(rendered.html)).toContain("PASS: matches the approved design");
  });

  it("(f) crops photos to 594x792 JPEG under 150 KB and builds valid MIME with inline CIDs + PDF attachment", async () => {
    const syntheticPng = await sharp({
      create: { width: 1200, height: 800, channels: 3, background: { r: 64, g: 120, b: 180 } },
    }).png().toBuffer();

    const cropped = await cropLessonPhotoForEmail(syntheticPng);
    const meta = await sharp(cropped).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.width).toBe(594);
    expect(meta.height).toBe(792);
    expect(cropped.length).toBeLessThanOrEqual(150 * 1024);

    const rendered = renderLessonLearnedEmail(baseRecord, baseAi);
    const transporter = nodemailer.createTransport({ streamTransport: true, newline: "unix", buffer: true });
    const info = await transporter.sendMail({
      from: "qms360@example.com",
      to: "qa@example.com",
      subject: rendered.subject,
      text: "Plain fallback",
      html: rendered.html,
      attachments: [
        { filename: "logo.png", contentType: "image/png", content: readLessonEmailLogoBytes(), cid: "logo", contentDisposition: "inline" },
        { filename: "before.jpg", contentType: "image/jpeg", content: cropped, cid: "before", contentDisposition: "inline" },
        { filename: "after.jpg", contentType: "image/jpeg", content: cropped, cid: "after", contentDisposition: "inline" },
        { filename: "lesson_pdf.pdf", contentType: "application/pdf", content: Buffer.from("%PDF-1.4\n%%EOF\n") },
      ],
    });
    const mime = info.message.toString("utf8");
    expect(mime).toContain("Content-Type: text/html");
    expect(mime).toContain("Content-ID: <logo>");
    expect(mime).toContain("Content-ID: <before>");
    expect(mime).toContain("Content-ID: <after>");
    expect(mime).toContain("Content-Disposition: inline; filename=logo.png");
    expect(mime).toContain("Content-Disposition: attachment; filename=lesson_pdf.pdf");
  });

  it("(g) renders embedded-image previews for negative, positive, and no-photo variants", () => {
    const neg = renderLessonEmailPreview("negative");
    expect(neg.html).toContain("data:image/png;base64,");
    expect(neg.html).toContain("data:image/svg+xml;base64,");
    expect(neg.html).toContain("#6B1F24");

    const pos = renderLessonEmailPreview("positive");
    expect(pos.html).toContain("#1E5C38");
    expect(pos.html).toContain(">Before<");

    const noPhotos = renderLessonEmailPreview("no_photos");
    expect(noPhotos.html).toContain("data:image/png;base64,");
    expect(noPhotos.html).not.toContain("SAMPLE FOUND PHOTO");
  });
});
