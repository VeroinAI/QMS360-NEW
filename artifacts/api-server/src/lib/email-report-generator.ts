import { and, eq, isNull } from "drizzle-orm";
import { db, lessonLearnedForms } from "@workspace/db";
import { validEmailReportSelection } from "@workspace/field-controls";
import { storeEmailReportAttachment, type EmailReportAttachment } from "./email-attachments";
import { withOrganizationDateFormat } from "./date-format";

export type EmailReportRequest = { selection: string; eventType: string; entityId: string };

/** Only trusted record identifiers, never a file supplied by a rule administrator. */
export async function generateEmailReport(organizationId: string, request: EmailReportRequest): Promise<EmailReportAttachment> {
  if (!request || typeof request.selection !== "string" || !request.selection
    || typeof request.eventType !== "string" || !validEmailReportSelection(request.eventType, request.selection)
    || typeof request.entityId !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(request.entityId)) {
    throw new Error("Invalid event-specific email report request");
  }
  const attendance = request.selection === "audit_attendance_register_docx";
  const format = request.selection.endsWith("_pptx") ? "pptx" : "pdf";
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
    if (attendance) return audit.auditAttendanceRegisterDocx(organizationId, request.entityId);
    if (request.selection === "audit_plan_pdf") return audit.auditPlanEmailPdf(organizationId, request.entityId);
    if (request.selection === "audit_schedule_pdf") return audit.auditScheduleEmailPdf(organizationId, request.entityId);
    return audit.auditExecutionEmailReport(organizationId, request.entityId, format);
  });
  const name = attendance ? "audit-attendance-register" : request.selection;
  return storeEmailReportAttachment(organizationId, `${name}-${request.entityId}`, Buffer.from(bytes), attendance ? "docx" : format);
}
