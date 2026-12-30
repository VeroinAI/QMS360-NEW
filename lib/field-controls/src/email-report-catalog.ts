/** Server/client allowlist: never accept file paths or arbitrary report URLs. */
export type EmailReportId = "lesson_pdf" | "qaqc_report_pdf" | "qaqc_dashboard_pdf" | "audit_schedule_pdf" | "audit_plan_pdf" | "audit_report_pdf" | "audit_report_pptx" | "audit_attendance_register_docx" | "audit_checklist_xlsx" | "audit_additional_documents" | "audit_car_report_docx";
const AUDIT_REPORT_EVENTS = new Set(["complete", "approve_report", "approved_final", "send_back_report"]);
const REQUIRED_AUDIT_REPORT_ATTACHMENTS: EmailReportId[] = [
  "audit_plan_pdf", "audit_attendance_register_docx", "audit_additional_documents", "audit_checklist_xlsx",
];

export function requiredEmailReportSelections(eventType: string): EmailReportId[] {
  const [app, entity, action] = eventType.split(".");
  return app === "audit" && entity === "audit" && AUDIT_REPORT_EVENTS.has(action ?? "")
    ? [...REQUIRED_AUDIT_REPORT_ATTACHMENTS] : [];
}

export function emailReportOptions(eventType: string): Array<{ value: EmailReportId; label: string }> {
  const [app, entity, action] = eventType.split(".");
  if (!action || action === "delete") return [];
  if (app === "lessons" && entity === "lesson_form")
    return [{ value: "lesson_pdf", label: "Lesson Learned form (PDF)" }];
  if (app === "qaqc" && ["qaqc_report", "monthly_report", "daily_report", "csat_report"].includes(entity)) {
    const options: Array<{ value: EmailReportId; label: string }> = [{ value: "qaqc_report_pdf", label: entity === "monthly_report" ? "Monthly QA/QC report (PDF)"
      : entity === "daily_report" ? "Daily Submission report (PDF)"
      : entity === "csat_report" ? "Customer Satisfaction (CSAT) report (PDF)" : "Event's Monthly / Daily / CSAT report (PDF)" }];
    if (entity === "monthly_report" || entity === "daily_report") options.push({
      value: "qaqc_dashboard_pdf",
      label: entity === "monthly_report" ? "Monthly QA/QC dashboard (PDF)"
        : entity === "daily_report" ? "Daily Submission dashboard (PDF)" : "Event's Monthly / Daily dashboard (PDF)",
    });
    return options;
  }
  if (app !== "audit") return [];
  if (entity === "audit_programme" || entity === "audit_schedule")
    return [{ value: "audit_schedule_pdf", label: "Event's Audit Programme / Schedule (PDF)" }];
  if (entity === "audit_plan") return [{ value: "audit_plan_pdf", label: "Audit Plan (PDF)" }];
  if (entity === "corrective_action_report" && ["submit", "approved_final"].includes(action)) {
    return [{ value: "audit_car_report_docx", label: "Corrective Action Report (Word)" }];
  }
  if (entity === "audit" && ["complete", "approve_report", "approved_final", "send_back_report"].includes(action)) {
    return [
      { value: "audit_report_pdf", label: "Completed Audit report (PDF)" },
      { value: "audit_report_pptx", label: "Completed Audit report (PowerPoint)" },
      { value: "audit_plan_pdf", label: "Audit Plan (PDF)" },
      { value: "audit_attendance_register_docx", label: "Attendance Register (Word)" },
      { value: "audit_checklist_xlsx", label: "Audit Checklist (Excel)" },
      { value: "audit_additional_documents", label: "Additional Documents Attachment" },
    ];
  }
  return [];
}

export function validEmailReportSelection(eventType: string, selection: unknown) {
  return selection === undefined || selection === null || selection === ""
    || emailReportOptions(eventType).some(option => option.value === selection);
}

/** An explicit empty multi-selection overrides an older saved single selection. */
export function selectedEmailReports(config?: { reportAttachments?: string[]; reportAttachment?: string | null } | null): string[] {
  return [...new Set(config?.reportAttachments ?? (config?.reportAttachment ? [config.reportAttachment] : []))];
}

export function validEmailReportSelections(eventType: string, selections: unknown) {
  return selections === undefined || (Array.isArray(selections) && selections.length <= 10
    && selections.every(selection => typeof selection === "string" && selection.length > 0 && validEmailReportSelection(eventType, selection)));
}
