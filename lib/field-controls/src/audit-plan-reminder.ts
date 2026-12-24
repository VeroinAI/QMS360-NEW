export const AUDIT_PLAN_REMINDER_ACTION = "audit_plan_missing_reminder";
export const AUDIT_PLAN_REMINDER_EVENT = `audit.audit_schedule.${AUDIT_PLAN_REMINDER_ACTION}` as const;
export const AUDIT_PLAN_REMINDER_DAYS = 10;
export const AUDIT_PLAN_REMINDER_CUSTOM_MODES = ["internal_user", "external_email", "workspace_role"] as const;
export function isAuditPlanReminderCustomMode(mode: string) {
  return AUDIT_PLAN_REMINDER_CUSTOM_MODES.some(value => value === mode);
}

export function validAuditPlanReminderDays(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= 365;
}
