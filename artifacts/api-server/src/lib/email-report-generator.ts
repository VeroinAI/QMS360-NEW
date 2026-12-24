import { and, eq, isNull } from "drizzle-orm";
import { audits, db, lessonLearnedForms } from "@workspace/db";
import { validEmailReportSelection } from "@workspace/field-controls";
import { listEvidence } from "./evidence";
import {
  removeEmailPdfAttachment, storeEmailEvidenceAttachment, storeEmailReportAttachment, type EmailReportAttachment,
} from "./email-attachments";
import { getObject } from "./objectStorage";
import { withOrganizationDateFormat } from "./date-format";

export type EmailReportRequest = { selection: string; eventType: string; entityId: string };

const PPTX_LAYOUT_AUDIT_EMAIL_PDF_EVENTS = new Set([
  "audit.audit.complete",
  "audit.audit.approve_report",
  "audit.audit.send_back_report",
]);
export const usesPptxLayoutForAuditEmailPdf = (eventType: string) =>
  PPTX_LAYOUT_AUDIT_EMAIL_PDF_EVENTS.has(eventType);

export function selectAdditionalDocumentEvidence(files: any[], checklistState: unknown): any[] {
  const checklistIds = new Set(
    (Array.isArray(checklistState) ? checklistState : [])
      .flatMap((item: any) => Array.isArray(item?.evidenceIds) ? item.evidenceIds : []),
  );
  return files.filter(file => file.status === "stored" && !checklistIds.has(file.id) && file.category !== "checklist")
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

async function additionalDocumentAttachments(organizationId: string, auditId: string): Promise<EmailReportAttachment[]> {
  const [audit] = await db.select({ id: audits.id, checklistState: audits.checklistState }).from(audits).where(and(
    eq(audits.organizationId, organizationId), eq(audits.id, auditId), isNull(audits.deletedAt),
  )).limit(1);
  if (!audit) throw new Error("Audit not found in the event organization");
  const files = selectAdditionalDocumentEvidence(
    await listEvidence(db, "audit", organizationId, "audit", auditId) as any[], audit.checklistState,
  );
  if (!files.length) return [];

  const snapshots: EmailReportAttachment[] = [];
  try {
    for (const file of files) {
      if (typeof file.storageKey !== "string" || !file.storageKey
        || !Number.isSafeInteger(file.sizeBytes) || file.sizeBytes <= 0 || file.sizeBytes > 200 * 1024 * 1024
        || typeof file.fileName !== "string" || typeof file.mimeType !== "string") {
        throw new Error("An Additional Documents attachment has invalid metadata");
      }
      const response = await getObject(file.storageKey);
      const contentType = (response.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
      if (contentType !== file.mimeType.toLowerCase()) {
        throw new Error(`Additional Documents file "${file.fileName}" has an unexpected content type`);
      }
      const declaredLength = Number(response.headers.get("content-length"));
      if (Number.isFinite(declaredLength) && declaredLength !== file.sizeBytes) {
        throw new Error(`Additional Documents file "${file.fileName}" has an unexpected file size`);
      }
      if (!response.body) throw new Error(`Additional Documents file "${file.fileName}" could not be read`);
      const chunks: Buffer[] = [];
      let length = 0;
      const reader = response.body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          length += value.byteLength;
          if (length > file.sizeBytes || length > 200 * 1024 * 1024) {
            await reader.cancel();
            throw new Error(`Additional Documents file "${file.fileName}" has an unexpected file size`);
          }
          chunks.push(Buffer.from(value));
        }
      } finally {
        reader.releaseLock();
      }
      if (length !== file.sizeBytes) {
        throw new Error(`Additional Documents file "${file.fileName}" has an unexpected file size`);
      }
      snapshots.push(await storeEmailEvidenceAttachment(
        organizationId, auditId, file.fileName, file.mimeType, Buffer.concat(chunks, length),
      ));
    }
    return snapshots;
  } catch (error) {
    await Promise.allSettled(snapshots.map(file => removeEmailPdfAttachment(organizationId, file.objectPath)));
    throw error;
  }
}

/** Only trusted record identifiers, never a file supplied by a rule administrator. */
export async function generateEmailReport(
  organizationId: string, request: EmailReportRequest,
): Promise<EmailReportAttachment | EmailReportAttachment[]> {
  if (!request || typeof request.selection !== "string" || !request.selection
    || typeof request.eventType !== "string" || !validEmailReportSelection(request.eventType, request.selection)
    || typeof request.entityId !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(request.entityId)) {
    throw new Error("Invalid event-specific email report request");
  }
  if (request.selection === "audit_additional_documents") {
    return withOrganizationDateFormat(organizationId, () => additionalDocumentAttachments(organizationId, request.entityId));
  }
  const attendance = request.selection === "audit_attendance_register_docx";
  const carDocx = request.selection === "audit_car_report_docx";
  const kind = request.selection === "audit_checklist_xlsx" ? "xlsx"
    : (attendance || carDocx) ? "docx" : request.selection.endsWith("_pptx") ? "pptx" : "pdf";
  const format = kind === "pptx" ? "pptx" : "pdf";
  const bytes = await withOrganizationDateFormat(organizationId, async () => {
    if (request.selection === "lesson_pdf") {
      const [lesson] = await db.select().from(lessonLearnedForms).where(and(
        eq(lessonLearnedForms.organizationId, organizationId), eq(lessonLearnedForms.id, request.entityId),
        isNull(lessonLearnedForms.deletedAt),
      )).limit(1);
      if (!lesson) throw new Error("Lesson Learned form not found in the event organization");
      const { listEvidence } = await import("./evidence");
      const { lessonReportPdf } = await import("../routes/lessons");
      return lessonReportPdf(lesson, await listEvidence(db, "lessons", organizationId, "lesson_form", lesson.id) as any);
    }
    if (request.selection === "qaqc_report_pdf" || request.selection === "qaqc_dashboard_pdf") {
      const { qaqcReportForEmail } = await import("../routes/qaqc-reporting-tools");
      const { exportQaqcEmailReportPdf } = await import("./qaqc-reporting-export");
      const report = await qaqcReportForEmail(organizationId, request.entityId);
      const entity = request.eventType.split(".")[1];
      if (entity !== "qaqc_report" && entity !== `${report.reportType}_report`)
        throw new Error("Email event does not match the QA/QC report type");
      return exportQaqcEmailReportPdf(report, request.selection === "qaqc_dashboard_pdf" ? "dashboard" : "report");
    }
    const audit = await import("../routes/audit");
    if (request.selection === "audit_checklist_xlsx") return audit.auditChecklistEmailXlsx(organizationId, request.entityId);
    if (request.selection === "audit_plan_pdf" && request.eventType.startsWith("audit.audit.")) {
      return audit.auditPlanForExecutionEmailPdf(organizationId, request.entityId);
    }
    if (request.selection === "audit_report_pdf" && usesPptxLayoutForAuditEmailPdf(request.eventType)) {
      return audit.auditExecutionEmailPowerPointPdf(organizationId, request.entityId);
    }
    if (carDocx) return audit.auditCarEmailDocx(organizationId, request.entityId);
    if (attendance) return audit.auditAttendanceRegisterDocx(organizationId, request.entityId);
    if (request.selection === "audit_plan_pdf") return audit.auditPlanEmailPdf(organizationId, request.entityId);
    if (request.selection === "audit_schedule_pdf") return audit.auditScheduleEmailPdf(organizationId, request.entityId);
    return audit.auditExecutionEmailReport(organizationId, request.entityId, format);
  });
  const name = carDocx ? "Corrective_Action_Report" : attendance ? "audit-attendance-register" : request.selection;
  return storeEmailReportAttachment(organizationId, `${name}-${request.entityId}`, Buffer.from(bytes), kind);
}
