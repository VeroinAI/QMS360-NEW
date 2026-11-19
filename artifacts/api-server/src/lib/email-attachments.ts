import { randomUUID } from "node:crypto";
import { getObject, removeObject, storeObject } from "./objectStorage";
import { privateObjectPath } from "./storage-config";

const REPORT_MIME = {
  pdf: "application/pdf",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
} as const;
type ReportKind = keyof typeof REPORT_MIME;
export type EmailReportAttachment = {
  filename: string;
  contentType: typeof REPORT_MIME[ReportKind];
  objectPath: string;
};
export type EmailPdfAttachment = EmailReportAttachment & { contentType: "application/pdf" };

const MAX_EMAIL_REPORT_BYTES = 10 * 1024 * 1024;

function sanitizeObjectPathPart(value: string) {
  return value.trim().replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 100) || "record";
}

/**
 * Stores one private PDF under a unique per-delivery path and returns the
 * durable metadata to include in an outbound email queue entry.
 */
export async function storeEmailPdfAttachment(
  organizationId: string,
  recordId: string,
  bytes: Buffer,
): Promise<EmailPdfAttachment> {
  return { ...await storeEmailReportAttachment(organizationId, recordId, bytes, "pdf"), contentType: "application/pdf" };
}

function reportKind(mime: string) {
  if (mime === REPORT_MIME.pdf) return "pdf";
  if (mime === REPORT_MIME.pptx) return "pptx";
  if (mime === REPORT_MIME.docx) return "docx";
  throw new Error("Email attachment metadata is invalid");
}
function validateReportBytes(bytes: Buffer, kind: ReportKind) {
  if (kind === "pdf" ? !bytes.subarray(0, 5).equals(Buffer.from("%PDF-"))
    : !bytes.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) {
    throw new Error(`Email attachment must contain a ${kind.toUpperCase()} report`);
  }
}

export async function storeEmailReportAttachment(
  organizationId: string, recordId: string, bytes: Buffer, kind: ReportKind,
): Promise<EmailReportAttachment> {
  if (!Buffer.isBuffer(bytes) || bytes.length > MAX_EMAIL_REPORT_BYTES) {
    throw new Error("Email report attachment must be 10 MB or smaller");
  }
  validateReportBytes(bytes, kind);
  const organizationPart = sanitizeObjectPathPart(organizationId);
  const recordPart = sanitizeObjectPathPart(recordId);
  const filename = `${recordPart}.${kind}`;
  const relativePath = `email-attachments/${organizationPart}/${recordPart}/${randomUUID()}.${kind}`;
  const contentType = REPORT_MIME[kind];
  const objectPath = await storeObject(relativePath, bytes, contentType);
  return { filename, contentType, objectPath };
}

function validateEmailReportPath(organizationId: string, objectPath: string) {
  const prefix = `${privateObjectPath(`email-attachments/${sanitizeObjectPathPart(organizationId)}`)}/`;
  if (!prefix || !objectPath.startsWith(prefix) || objectPath.includes("\\") || /[?#]/.test(objectPath)) {
    throw new Error("Email report attachment has an invalid private object path");
  }
  const parts = objectPath.slice(prefix.length).split("/");
  if (parts.length !== 2 || !/^[a-zA-Z0-9_-]+$/.test(parts[0]!)
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(pdf|pptx|docx)$/i.test(parts[1]!)) {
    throw new Error("Email report attachment has an invalid private object path");
  }
}

export async function removeEmailPdfAttachment(organizationId: string, objectPath: string) {
  validateEmailReportPath(organizationId, objectPath);
  await removeObject(objectPath);
}

export async function loadEmailPdfAttachments(organizationId: string, attachments: EmailReportAttachment[]) {
  return Promise.all(attachments.map(async (attachment) => {
    if (!attachment
      || typeof attachment.filename !== "string" || typeof attachment.objectPath !== "string") {
      throw new Error("Email attachment metadata is invalid");
    }
    validateEmailReportPath(organizationId, attachment.objectPath);
    const kind = reportKind(attachment.contentType);
    if (!attachment.objectPath.endsWith(`.${kind}`)) throw new Error("Email attachment format does not match its private object path");
    const response = await getObject(attachment.objectPath);
    if ((response.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase() !== attachment.contentType) {
      throw new Error(`Email attachment object is not a ${kind.toUpperCase()} report`);
    }
    const declaredLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(declaredLength) && declaredLength > MAX_EMAIL_REPORT_BYTES) {
      throw new Error("Email report attachment exceeds the 10 MB limit");
    }
    if (!response.body) throw new Error("Email report attachment could not be read");
    const reader = response.body.getReader();
    const chunks: Buffer[] = [];
    let length = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > MAX_EMAIL_REPORT_BYTES) {
          await reader.cancel();
          throw new Error("Email report attachment exceeds the 10 MB limit");
        }
        chunks.push(Buffer.from(value));
      }
    } finally {
      reader.releaseLock();
    }
    const content = Buffer.concat(chunks, length);
    validateReportBytes(content, kind);
    const safeFilename = attachment.filename.replaceAll("\\", "_").replaceAll("/", "_").replace(/[\r\n\0]/g, "_");
    return {
      filename: safeFilename.toLowerCase().endsWith(`.${kind}`) ? safeFilename : `${safeFilename}.${kind}`,
      contentType: attachment.contentType,
      content,
    };
  }));
}