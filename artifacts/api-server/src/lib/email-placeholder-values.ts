import { and, asc, eq, getTableColumns, isNull } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { formatDate } from '@workspace/spreadsheet-dates';
import {
  db, lessonLearnedForms, auditSchedules, auditPlans, audits, auditFindings, correctiveActionReports,
  qaqcMetricEntries, materialInspectionEntries, qtbtEntries, customerSatisfactionEntries,
  qualityAssessmentBriefs, documentGovernanceLogEntries, users, projects, qaqcReportSubmissions,
  auditLogEntries, lessonsAuditLogEntries, auditAuditLogEntries,
} from '@workspace/db';
import { definitionMatchesEvent, findSource, unknownEmailTemplateFields, emailRuleBodyText, type FormatKey, type PlaceholderDefinition } from '@workspace/field-controls';
import { getOrganizationEmailAppLink, listPlaceholderDefinitions, ruleReferencesPlaceholder } from './email-placeholder-registry';

export const EMAIL_PLACEHOLDER_TABLES: Record<string, PgTable> = {
  'shared.projects': projects,
  'app1_qaqc.qaqc_report_submissions': qaqcReportSubmissions,
  'app2_lessons.lesson_learned_forms': lessonLearnedForms,
  'app3_audit.audit_schedules': auditSchedules, 'app3_audit.audit_plans': auditPlans,
  'app3_audit.audits': audits, 'app3_audit.audit_findings': auditFindings,
  'app3_audit.corrective_action_reports': correctiveActionReports,
  'app1_qaqc.qaqc_metric_entries': qaqcMetricEntries, 'app1_qaqc.material_inspection_entries': materialInspectionEntries,
  'app1_qaqc.qtbt_entries': qtbtEntries, 'app1_qaqc.customer_satisfaction_entries': customerSatisfactionEntries,
  'app1_qaqc.quality_assessment_briefs': qualityAssessmentBriefs,
  'app1_qaqc.document_governance_log_entries': documentGovernanceLogEntries,
};
const ENTITY_TABLES: Record<string, PgTable> = {
  'qaqc.monthly_report': qaqcReportSubmissions,
  'qaqc.daily_report': qaqcReportSubmissions,
  'lessons.lesson_form': lessonLearnedForms,
  'audit.audit_programme': auditSchedules, 'audit.audit_schedule': auditSchedules,
  'audit.audit_plan': auditPlans, 'audit.audit': audits, 'audit.audit_finding': auditFindings,
  'audit.corrective_action_report': correctiveActionReports, 'qaqc.metric': qaqcMetricEntries,
  'qaqc.material_inspection': materialInspectionEntries, 'qaqc.qtbt': qtbtEntries,
  'qaqc.customer_satisfaction': customerSatisfactionEntries, 'qaqc.quality_brief': qualityAssessmentBriefs,
  'qaqc.document_governance': documentGovernanceLogEntries,
};
export function formatPlaceholderValue(value: unknown, format: FormatKey, fallback: string): string {
  if (value === null || value === undefined || value === '') return fallback;
  if (format === 'plain') return value instanceof Date ? value.toISOString() : typeof value === 'object' ? fallback : String(value);
  if (['decimal_0', 'decimal_2', 'number_grouped'].includes(format)) {
    const number = typeof value === 'number' || typeof value === 'string' && value.trim() ? Number(value) : NaN;
    if (!Number.isFinite(number)) return fallback;
    if (format === 'decimal_0') return number.toFixed(0);
    if (format === 'decimal_2') return number.toFixed(2);
    return new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 }).format(number);
  }
  // Calendar strings preserve their date/wall-clock components rather than shifting timezones.
  const iso = value instanceof Date ? value.toISOString() : String(value);
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(iso);
  if (!match) return fallback;
  const [, year, month, day, hour = '00', minute = '00'] = match;
  const date = new Date(`${year}-${month}-${day}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== `${year}-${month}-${day}` || Number(hour) > 23 || Number(minute) > 59) return fallback;
  if (format === 'date_iso') return `${year}-${month}-${day}`;
  if (format === 'date_long') return `${Number(day)} ${new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' }).format(date)} ${year}`;
  return `${day}/${month}/${year}${format === 'datetime' ? ` ${hour}:${minute}` : ''}`;
}
export type PlaceholderEventContext = { eventType: string; entityId?: string | null; actorId?: string | null; record?: Record<string, any> };
export function renderCustomPlaceholderValues(definitions: PlaceholderDefinition[], eventType: string, getValue: (d: PlaceholderDefinition) => unknown) {
  return Object.fromEntries(definitions.filter(d => definitionMatchesEvent(d, eventType)).map(d => [
    d.name, d.active ? formatPlaceholderValue(getValue(d), d.format, d.fallback) : d.fallback,
  ]));
}
export async function prepareCustomPlaceholderValues(
  database: typeof db,
  organizationId: string,
  event: PlaceholderEventContext,
  template: { subjectTemplate?: string; bodyTemplate?: string; bodyRichText?: Record<string, unknown> | null },
): Promise<(recipient: { name?: string | null; email: string }) => Record<string, string>> {
  const usesAppLink = ruleReferencesPlaceholder({ recipientConfig: template }, 'app_link');
  if (!unknownEmailTemplateFields(`${template.subjectTemplate ?? ''}\n${emailRuleBodyText(template)}`).length && !usesAppLink) {
    return (_recipient: { name?: string | null; email: string }): Record<string, string> => ({});
  }
  const appLink = usesAppLink ? await getOrganizationEmailAppLink(database, organizationId) : null;
  const definitions = (await listPlaceholderDefinitions(database, organizationId))
    .filter(d => definitionMatchesEvent(d, event.eventType) && ruleReferencesPlaceholder({ recipientConfig: template }, d.name));
  if (!definitions.length) return (_recipient: { name?: string | null; email: string }): Record<string, string> =>
    usesAppLink ? { app_link: appLink ?? 'Not available' } : {};
  const active = definitions.filter(d => d.active);
  const table = ENTITY_TABLES[event.eventType.split('.').slice(0, 2).join('.')];
  const needsApprover = table === lessonLearnedForms && active.some(d => d.sourceKey === 'approver_full_name');
  const needsApprovalDate = table === lessonLearnedForms && active.some(d => d.sourceKey === 'lesson_form_approved_at');
  const needsReviewRemarks = table === lessonLearnedForms && active.some(d =>
    d.sourceKey === 'lesson_form_approval_remarks' || d.sourceKey === 'lesson_form_send_back_remarks');
  let record: Record<string, any> = {};
  const snapshot = event.record;
  const trustedSnapshot = snapshot?.id === event.entityId && snapshot?.organizationId === organizationId;
  if (trustedSnapshot && snapshot) {
    record = snapshot;
  } else if (table && event.entityId && /^[0-9a-f-]{36}$/i.test(event.entityId) && (needsApprover || active.some(d => findSource(d.workspace, d.sourceKey)?.origin === 'record' || d.sourceKey === 'creator_full_name'))) {
    const columns = getTableColumns(table);
    [record] = await database.select().from(table).where(and(eq(columns.id, event.entityId), eq(columns.organizationId, organizationId))).limit(1) as Record<string, any>[];
    record ??= {};
  }
  // Monthly and Daily events share storage with CSAT, but never each other's values.
  // Fill omitted snapshot fields only; explicit nulls must remain unavailable.
  const reportType = event.eventType.startsWith('qaqc.monthly_report.') ? 'monthly'
    : event.eventType.startsWith('qaqc.daily_report.') ? 'daily' : undefined;
  const reportFields = reportType === 'daily'
    ? ['reportType', 'projectId', 'createdById', 'period', 'reviewComments', 'state']
    : ['reportType', 'projectId', 'submittedAt', 'period', 'reviewComments'];
  if (reportType && trustedSnapshot && reportFields.some(key => record[key] === undefined)
    && event.entityId && /^[0-9a-f-]{36}$/i.test(event.entityId)) {
    const [saved] = await database.select().from(qaqcReportSubmissions).where(and(
      eq(qaqcReportSubmissions.id, event.entityId), eq(qaqcReportSubmissions.organizationId, organizationId),
      eq(qaqcReportSubmissions.reportType, reportType), isNull(qaqcReportSubmissions.deletedAt),
    )).limit(1);
    if (saved) record = { ...saved, ...record };
  }
  let reportProjectName: string | undefined;
  if (reportType && record.reportType === reportType && typeof record.projectId === 'string'
    && /^[0-9a-f-]{36}$/i.test(record.projectId)
    && active.some(d => d.sourceKey === `${reportType}_report_project_name`)) {
    const [project] = await database.select({ name: projects.name }).from(projects).where(and(
      eq(projects.id, record.projectId), eq(projects.organizationId, organizationId), isNull(projects.deletedAt),
    )).limit(1);
    reportProjectName = project?.name;
  }
  // Some events carry a partial record snapshot. Load the assignment only when
  // omitted; an explicit null means unassigned and must not use a later value.
  if (needsApprover && trustedSnapshot && record.approverId === undefined && event.entityId && /^[0-9a-f-]{36}$/i.test(event.entityId)) {
    const [form] = await database.select({ approverId: lessonLearnedForms.approverId }).from(lessonLearnedForms).where(and(
      eq(lessonLearnedForms.id, event.entityId), eq(lessonLearnedForms.organizationId, organizationId),
    )).limit(1);
    record = { ...record, approverId: form?.approverId };
  }
  const missingReviewDetails = (needsApprovalDate && (record.reviewedAt === undefined || record.reviewDecision === undefined))
    || (needsReviewRemarks && (record.reviewComments === undefined || record.reviewDecision === undefined));
  if (missingReviewDetails && trustedSnapshot && event.entityId && /^[0-9a-f-]{36}$/i.test(event.entityId)) {
    const [form] = await database.select({
      reviewedAt: lessonLearnedForms.reviewedAt, reviewDecision: lessonLearnedForms.reviewDecision,
      reviewComments: lessonLearnedForms.reviewComments,
    }).from(lessonLearnedForms).where(and(
      eq(lessonLearnedForms.id, event.entityId), eq(lessonLearnedForms.organizationId, organizationId),
    )).limit(1);
    record = {
      ...record,
      reviewedAt: record.reviewedAt === undefined ? form?.reviewedAt : record.reviewedAt,
      reviewDecision: record.reviewDecision === undefined ? form?.reviewDecision : record.reviewDecision,
      reviewComments: record.reviewComments === undefined ? form?.reviewComments : record.reviewComments,
    };
  }
  const nameOf = async (id: unknown) => {
    if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) return undefined;
    const [user] = await database.select({ name: users.fullName }).from(users).where(and(
      eq(users.id, id), eq(users.organizationId, organizationId), isNull(users.deletedAt),
    )).limit(1);
    return user?.name;
  };
  let creatorId: unknown = record.creatorId ?? record.createdById;
  if (active.some(d => d.sourceKey === 'creator_full_name') && !creatorId && event.entityId) {
    const app = event.eventType.split('.')[0];
    const logs = app === 'audit' ? auditAuditLogEntries : app === 'lessons' ? lessonsAuditLogEntries : auditLogEntries;
    const [created] = await database.select({ actorId: logs.actorId }).from(logs).where(and(
      eq(logs.organizationId, organizationId), eq(logs.entityId, event.entityId),
      eq(logs.entityType, event.eventType.split('.')[1]), eq(logs.action, 'create'),
    )).orderBy(asc(logs.createdAt)).limit(1);
    creatorId = created?.actorId;
  }
  const [actorName, creatorName, approverName] = await Promise.all([
    active.some(d => d.sourceKey === 'actor_full_name') ? nameOf(event.actorId) : undefined,
    active.some(d => d.sourceKey === 'creator_full_name') ? nameOf(creatorId) : undefined,
    needsApprover ? nameOf(record.approverId) : undefined,
  ]);
  const dailyCreatorName = reportType === 'daily' && record.reportType === 'daily'
    && active.some(d => d.sourceKey === 'daily_report_created_by')
    ? await nameOf(record.createdById) : undefined;
  let auditProjectName: string | undefined;
  const auditScheduleMeta = table === auditSchedules && typeof record.status === 'string' && record.status.trim().startsWith('{')
    ? (() => { try { return JSON.parse(record.status) as Record<string, unknown>; } catch { return {}; } })()
    : {};
  if (event.eventType.startsWith('audit.') && active.some(d => d.sourceKey === 'audit_project_name')) {
    let projectId: unknown = record.projectId;
    if (!projectId && typeof record.auditId === 'string' && /^[0-9a-f-]{36}$/i.test(record.auditId)) {
      const [parentAudit] = await database.select({ projectId: audits.projectId }).from(audits).where(and(
        eq(audits.id, record.auditId), eq(audits.organizationId, organizationId), isNull(audits.deletedAt),
      )).limit(1);
      projectId = parentAudit?.projectId;
    }
    if (!projectId && typeof record.auditFindingId === 'string' && /^[0-9a-f-]{36}$/i.test(record.auditFindingId)) {
      const [findingRow] = await database.select({ projectId: audits.projectId }).from(auditFindings)
        .innerJoin(audits, eq(audits.id, auditFindings.auditId))
        .where(and(eq(auditFindings.id, record.auditFindingId), eq(auditFindings.organizationId, organizationId), isNull(auditFindings.deletedAt)))
        .limit(1);
      projectId = findingRow?.projectId;
    }
    if (typeof projectId === 'string' && /^[0-9a-f-]{36}$/i.test(projectId)) {
      const [project] = await database.select({ name: projects.name }).from(projects).where(and(
        eq(projects.id, projectId), eq(projects.organizationId, organizationId), isNull(projects.deletedAt),
      )).limit(1);
      auditProjectName = project?.name;
    }
    if (!auditProjectName && typeof auditScheduleMeta.departmentProject === 'string' && auditScheduleMeta.departmentProject.trim()) {
      auditProjectName = auditScheduleMeta.departmentProject.trim();
    }
  }
  const formatAuditDateRange = (start: unknown, end: unknown) => {
    const clean = (v: unknown) => {
      if (typeof v !== 'string' || !v.trim()) return undefined;
      const iso = /^(\d{4}-\d{2}-\d{2})(?:$|T|\s)/.exec(v.trim())?.[1];
      return formatDate(iso ?? v.trim());
    };
    const from = clean(start), to = clean(end);
    return from && to ? `${from} to ${to}` : (from ?? to);
  };
  const renderCustomValues = (recipient: { name?: string | null; email: string }) =>
    renderCustomPlaceholderValues(definitions, event.eventType, d => {
    const source = findSource(d.workspace, d.sourceKey)!;
    if (source.key === 'audit_project_name') return event.eventType.startsWith('audit.') ? auditProjectName : undefined;
    if (source.key === 'audit_schedule_original_planned_dates') {
      return table === auditSchedules
        ? formatAuditDateRange(
            auditScheduleMeta.originalPlannedStartDate ?? auditScheduleMeta.plannedStartDate ?? auditScheduleMeta.fromDate,
            auditScheduleMeta.originalPlannedEndDate ?? auditScheduleMeta.plannedEndDate ?? auditScheduleMeta.toDate,
          )
        : undefined;
    }
    if (source.key === 'audit_schedule_revised_dates') {
      return table === auditSchedules && auditScheduleMeta.feasibilityDecision === 'reschedule'
        ? formatAuditDateRange(auditScheduleMeta.plannedStartDate, auditScheduleMeta.plannedEndDate)
        : undefined;
    }
    if (source.key === 'audit_schedule_reschedule_reason') {
      return table === auditSchedules && auditScheduleMeta.feasibilityDecision === 'reschedule'
        ? (typeof auditScheduleMeta.feasibilityFeedback === 'string' ? auditScheduleMeta.feasibilityFeedback.trim() || undefined : undefined)
        : undefined;
    }
    if (source.key.startsWith('daily_report_')) {
      if (reportType !== 'daily' || record.reportType !== 'daily') return undefined;
      if (source.key === 'daily_report_project_name') return reportProjectName;
      if (source.key === 'daily_report_created_by') return dailyCreatorName;
      if (source.key === 'daily_report_send_back_comments')
        return event.eventType === 'qaqc.daily_report.send_back' && record.state === 'sent_back' ? record.reviewComments : undefined;
    }
    if (source.key.startsWith('monthly_report_')) {
      if (reportType !== 'monthly' || record.reportType !== 'monthly') return undefined;
      if (source.key === 'monthly_report_project_name') return reportProjectName;
      if (source.key === 'monthly_report_send_back_comments')
        return event.eventType === 'qaqc.monthly_report.send_back' && record.state === 'sent_back' ? record.reviewComments : undefined;
      if (source.key === 'monthly_report_period') {
        const value = typeof record.period === 'string' ? record.period : '';
        if (!/^\d{4}-\d{2}-01$/.test(value)) return undefined;
        const date = new Date(`${value}T00:00:00Z`);
        if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) return undefined;
        return new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date).replace(/ (\d{4})$/, ', $1');
      }
    }
    if (source.origin === 'system') {
      return ({ recipient_full_name: recipient.name ?? recipient.email, recipient_email: recipient.email, actor_full_name: actorName, creator_full_name: creatorName, approver_full_name: approverName, system_name: 'QMS360' } as Record<string, unknown>)[source.key];
    }
    const parts = source.schemaRef.split('.');
    const sourceTable = EMAIL_PLACEHOLDER_TABLES[parts.slice(0, -1).join('.')];
    // Also assert source table equals event table; no cross-entity field resolution.
    if (sourceTable !== table) return undefined;
    // reviewedAt also records send-backs; only a recorded approval is an approval date.
    if (source.key === 'lesson_form_approved_at' && record.reviewDecision !== 'approve') return undefined;
    if (source.key === 'lesson_form_approval_remarks' && record.reviewDecision !== 'approve') return undefined;
    if (source.key === 'lesson_form_send_back_remarks' && record.reviewDecision !== 'send_back') return undefined;
    const key = Object.entries(getTableColumns(sourceTable)).find(([, column]) => column.name === parts.at(-1))?.[0];
    return key ? record[key] : undefined;
    });
  return (recipient: { name?: string | null; email: string }) => ({
    ...(usesAppLink ? { app_link: appLink ?? 'Not available' } : {}),
    ...renderCustomValues(recipient),
  });
}
