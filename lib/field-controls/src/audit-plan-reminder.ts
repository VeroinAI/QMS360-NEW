export const AUDIT_PLAN_REMINDER_ACTION = "audit_plan_missing_reminder";
export const AUDIT_PLAN_REMINDER_EVENT = `audit.audit_schedule.${AUDIT_PLAN_REMINDER_ACTION}` as const;
export const AUDIT_PLAN_REMINDER_DAYS = 10;
/** Sent once when the planned start arrives and there is still no Audit Plan. */
export const AUDIT_PLAN_OVERDUE_ACTION = "audit_plan_overdue_cancel_reschedule";
export const AUDIT_PLAN_OVERDUE_EVENT = `audit.audit_schedule.${AUDIT_PLAN_OVERDUE_ACTION}` as const;
/** Both scheduler-driven events share recipient rules and cannot be simulated. */
export function isAuditPlanReminderEvent(eventType: string) {
  return eventType === AUDIT_PLAN_REMINDER_EVENT || eventType === AUDIT_PLAN_OVERDUE_EVENT;
}
export const AUDIT_PLAN_REMINDER_CUSTOM_MODES = ["internal_user", "external_email", "workspace_role"] as const;
export function isAuditPlanReminderCustomMode(mode: string) {
  return AUDIT_PLAN_REMINDER_CUSTOM_MODES.some(value => value === mode);
}

export function validAuditPlanReminderDays(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= 365;
}
