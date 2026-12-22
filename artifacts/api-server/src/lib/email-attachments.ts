import { randomUUID } from "node:crypto";
import { getObject, removeObject, storeObject } from "./objectStorage";
import { privateObjectPath } from "./storage-config";

const REPORT_MIME = {
  pdf: "application/pdf",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
} as const;
type ReportKind = keyof typeof REPORT_MIME;
export type EmailReportAttachment = {
  filename: string;
  contentType: string;
  objectPath: string;
  sizeBytes?: number;
  cid?: string;
  contentDisposition?: "inline" | "attachment";
};
export type EmailPdfAttachment = EmailReportAttachment & { contentType: "application/pdf" };

const MAX_EMAIL_REPORT_BYTES = 10 * 1024 * 1024;
const MAX_EMAIL_EVIDENCE_BYTES = 200 * 1024 * 1024;
const EVIDENCE_DOCUMENT_MIME = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "text/plain",
]);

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
  return (Object.entries(REPORT_MIME).find(([, value]) => value === mime)?.[0] ?? null) as ReportKind | null;
}
const isSupportedEvidenceMime = (mime: string) => EVIDENCE_DOCUMENT_MIME.has(mime) || mime.startsWith("image/") || mime.startsWith("video/");
const safeFilename = (filename: string) => filename.replaceAll("\\", "_").replaceAll("/", "_")
  .replace(/[\r\n\0]/g, "_").trim().slice(0, 240) || "attachment";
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

/**
 * Stores a private, immutable copy of a source file from the Audit attachment
 * tile. The original remains in the audit evidence store.
 */
export async function storeEmailEvidenceAttachment(
  organizationId: string, recordId: string, filename: string, contentType: string, bytes: Buffer,
): Promise<EmailReportAttachment> {
  if (!Buffer.isBuffer(bytes) || bytes.length > MAX_EMAIL_EVIDENCE_BYTES || !isSupportedEvidenceMime(contentType)) {
    throw new Error("Additional Documents file is unsupported or exceeds the 200 MB email attachment limit");
  }
  const organizationPart = sanitizeObjectPathPart(organizationId);
  const recordPart = sanitizeObjectPathPart(recordId);
  const objectPath = await storeObject(
    `email-attachments/${organizationPart}/${recordPart}/${randomUUID()}.file`, bytes, contentType,
  );
  return { filename: safeFilename(filename), contentType, objectPath, sizeBytes: bytes.length };
}

/**
 * Stores a private inline image (e.g. CID logo or cropped photo) for HTML email
 * delivery alongside regular file attachments.
 */
export async function storeEmailInlineImage(
  organizationId: string,
  recordId: string,
  filename: string,
  contentType: "image/png" | "image/jpeg",
  bytes: Buffer,
  cid: string,
): Promise<EmailReportAttachment> {
  if (!Buffer.isBuffer(bytes) || bytes.length === 0 || bytes.length > MAX_EMAIL_REPORT_BYTES) {
    throw new Error("Inline email image is empty or exceeds the 10 MB limit");
  }
  const organizationPart = sanitizeObjectPathPart(organizationId);
  const recordPart = sanitizeObjectPathPart(recordId);
  const objectPath = await storeObject(
    `email-attachments/${organizationPart}/${recordPart}/${randomUUID()}.file`,
    bytes,
    contentType,
  );
  return {
    filename: safeFilename(filename),
    contentType,
    objectPath,
    sizeBytes: bytes.length,
    cid,
    contentDisposition: "inline",
  };
}

function validateEmailReportPath(organizationId: string, objectPath: string) {
  const prefix = `${privateObjectPath(`email-attachments/${sanitizeObjectPathPart(organizationId)}`)}/`;
  if (!prefix || !objectPath.startsWith(prefix) || objectPath.includes("\\") || /[?#]/.test(objectPath)) {
    throw new Error("Email report attachment has an invalid private object path");
  }
  const parts = objectPath.slice(prefix.length).split("/");
  if (parts.length !== 2 || !/^[a-zA-Z0-9_-]+$/.test(parts[0]!)
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(pdf|pptx|docx|xlsx|file)$/i.test(parts[1]!)) {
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
    const evidenceFile = kind === null;
    if (evidenceFile
      ? !attachment.objectPath.endsWith(".file") || !isSupportedEvidenceMime(attachment.contentType)
      : !attachment.objectPath.endsWith(`.${kind}`)) {
      throw new Error("Email attachment format does not match its private object path");
    }
    const response = await getObject(attachment.objectPath);
    if ((response.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase() !== attachment.contentType) {
      throw new Error(evidenceFile ? "Additional Documents file has an unexpected content type"
        : `Email attachment object is not a ${kind.toUpperCase()} report`);
    }
    const limit = evidenceFile ? MAX_EMAIL_EVIDENCE_BYTES : MAX_EMAIL_REPORT_BYTES;
    const declaredLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(declaredLength) && declaredLength > limit) {
      throw new Error(evidenceFile ? "Additional Documents file exceeds the 200 MB limit"
        : "Email report attachment exceeds the 10 MB limit");
    }
    if (attachment.sizeBytes !== undefined && Number.isFinite(declaredLength) && declaredLength !== attachment.sizeBytes) {
      throw new Error("Email attachment size does not match its private snapshot");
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
        if (length > limit) {
          await reader.cancel();
          throw new Error(evidenceFile ? "Additional Documents file exceeds the 200 MB limit"
            : "Email report attachment exceeds the 10 MB limit");
        }
        chunks.push(Buffer.from(value));
      }
    } finally {
      reader.releaseLock();
    }
    const content = Buffer.concat(chunks, length);
    if (attachment.sizeBytes !== undefined && content.length !== attachment.sizeBytes) {
      throw new Error("Email attachment size does not match its private snapshot");
    }
    if (!evidenceFile) validateReportBytes(content, kind);
    const filename = safeFilename(attachment.filename);
    return {
      filename: evidenceFile
        ? filename
        : filename.toLowerCase().endsWith(`.${kind}`) ? filename : `${filename}.${kind}`,
      contentType: attachment.contentType,
      content,
      ...(attachment.cid ? { cid: attachment.cid } : {}),
      ...(attachment.contentDisposition ? { contentDisposition: attachment.contentDisposition } : {}),
    };
  }));
}