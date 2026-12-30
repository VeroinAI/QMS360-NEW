import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { EmailRuleAttachmentEditor } from './email-rule-attachment-editor';
import { selectedEmailReports } from '@workspace/field-controls';

function render(eventType: string, value: string[] = []) {
  return renderToStaticMarkup(<EmailRuleAttachmentEditor eventType={eventType} value={value} onChange={() => {}} />);
}
describe('Email Rule report attachment selector', () => {
  it('shows only the Lesson Learned PDF for a Lessons event', () => {
    const html = render('lessons.lesson_form.submit', ['lesson_pdf']);
    expect(html).toContain('No attachment');
    expect(html).toContain('Lesson Learned form (PDF)');
    expect(html).not.toContain('Audit Plan');
    expect(html).not.toContain('Completed Audit report');
  });
  it.each(['complete', 'approve_report', 'approved_final', 'send_back_report'])('supports selecting the Word attendance register for %s', action => {
    const html = render(`audit.audit.${action}`, ['audit_report_pdf', 'audit_report_pptx', 'audit_attendance_register_docx']);
    expect(html).toContain('Completed Audit report (PDF), Completed Audit report (PowerPoint), Audit Plan (PDF), Attendance Register (Word), Audit Checklist (Excel), Additional Documents Attachment');
    expect(html).not.toContain('Lesson Learned form');
  });
  it.each(['submit', 'approved_final'])('offers the generated Corrective Action Report Word file for CAR %s', action => {
    const html = render(`audit.corrective_action_report.${action}`, ['audit_car_report_docx']);
    expect(html).toContain('Corrective Action Report (Word)');
    expect(html).not.toContain('no standalone attachment');
  });
  it.each(['complete', 'approve_report', 'send_back_report'])('offers checklist and Additional Documents files for %s', action => {
    const html = render(`audit.audit.${action}`, ['audit_checklist_xlsx', 'audit_additional_documents']);
    expect(html).toContain('Audit Checklist (Excel), Additional Documents Attachment');
  });
  it('keeps required Audit Report attachments selected after final approval', () => {
    const html = render('audit.audit.approved_final');
    expect(html).toContain('Audit Plan (PDF), Attendance Register (Word), Audit Checklist (Excel), Additional Documents Attachment');
  });
  it('keeps required Audit Report attachments selected when optional selection is empty', () => {
    expect(render('audit.audit.complete')).toContain('Audit Plan (PDF), Attendance Register (Word), Audit Checklist (Excel), Additional Documents Attachment');
  });
  it.each(['monthly', 'daily'])('displays both selected %s PDFs together', type => {
    const html = render(`qaqc.${type}_report.approved_final`, ['qaqc_report_pdf', 'qaqc_dashboard_pdf']);
    expect(html).toContain(type === 'monthly' ? 'Monthly QA/QC report (PDF), Monthly QA/QC dashboard (PDF)'
      : 'Daily Submission report (PDF), Daily Submission dashboard (PDF)');
  });
  it('keeps CSAT limited to its survey PDF', () => {
    const html = render('qaqc.csat_report.submit', ['qaqc_report_pdf']);
    expect(html).toContain('Customer Satisfaction (CSAT) report (PDF)');
    expect(html).not.toContain('dashboard (PDF)');
  });
  it('opens legacy single-report rules as a multi-selection and allows clearing them', () => {
    expect(selectedEmailReports({ reportAttachment: 'audit_report_pdf' })).toEqual(['audit_report_pdf']);
    expect(selectedEmailReports({ reportAttachment: 'audit_report_pdf', reportAttachments: [] })).toEqual([]);
    expect(selectedEmailReports({ reportAttachments: ['audit_report_pdf', 'audit_report_pptx'] })).toEqual(['audit_report_pdf', 'audit_report_pptx']);
  });
  it('does not offer reports from other modules or unsupported events', () => {
    const html = render('qaqc.workspace_role.update');
    expect(html).toContain('no standalone attachment');
    expect(html).not.toContain('value="lesson_pdf"');
    expect(html).not.toContain('value="audit_report_pptx"');
  });
  it('does not retain the selection when editing an unrelated Audit Plan event', () => {
    const html = render('audit.audit_plan.send_for_audit', ['audit_attendance_register_docx']);
    expect(html).toContain('No attachment');
    expect(html).not.toContain('Attendance Register');
  });
});
