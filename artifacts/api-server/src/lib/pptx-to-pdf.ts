import { execFile } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const MAX_PPTX_BYTES = 200 * 1024 * 1024;
const MAX_PDF_BYTES = 200 * 1024 * 1024;

/** Convert a generated PowerPoint report without changing its slide layout. */
export async function convertPptxToPdf(pptx: Uint8Array): Promise<Buffer> {
  if (!(pptx instanceof Uint8Array) || pptx.length < 4 || pptx.length > MAX_PPTX_BYTES
    || !Buffer.from(pptx).subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) {
    throw new Error("Audit PowerPoint report is invalid or exceeds the conversion limit");
  }

  const directory = await mkdtemp(path.join(os.tmpdir(), "qms360-audit-report-"));
  const inputPath = path.join(directory, "audit-report.pptx");
  const outputDirectory = path.join(directory, "output");
  const profileDirectory = path.join(directory, "profile");
  try {
    await Promise.all([
      mkdir(outputDirectory, { recursive: true, mode: 0o700 }),
      mkdir(profileDirectory, { recursive: true, mode: 0o700 }),
      writeFile(inputPath, pptx, { mode: 0o600 }),
    ]);
    try {
      await execFileAsync("libreoffice", [
        "--headless",
        `-env:UserInstallation=${pathToFileURL(profileDirectory).href}`,
        "--convert-to", "pdf",
        "--outdir", outputDirectory,
        inputPath,
      ], { timeout: 120_000, maxBuffer: 15 * 1024 * 1024 });
    } catch {
      throw new Error("LibreOffice could not convert the Audit PowerPoint report to PDF");
    }

    const pdfPath = path.join(outputDirectory, "audit-report.pdf");
    const pdf = await readFile(pdfPath);
    if (pdf.length < 5 || pdf.length > MAX_PDF_BYTES || !pdf.subarray(0, 5).equals(Buffer.from("%PDF-"))) {
      throw new Error("PowerPoint conversion did not produce a valid PDF report");
    }
    return pdf;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
