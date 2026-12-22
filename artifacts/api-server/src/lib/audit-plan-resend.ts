import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { createHash } from "node:crypto";
import {
  db, auditPlans, auditSchedules, auditWorkspaceRoles, auditUserWorkspaceRoles, users, outboundEmails,
} from "@workspace/db";
import type { AuditPlanResendInput } from "@workspace/api-zod";
import { enqueueEmail } from "./email-queue";
import { HttpError, writeAuditLog } from "./workspace";
import { participantAssignmentMatches, type ParticipantContext } from "./audit-participant-scope";

type Plan = typeof auditPlans.$inferSelect;
type Meta = { circulationRoleIds?: string[]; informedRoleIds?: string[]; resentRoleIds?: string[] };
export function resendPlanMeta(plan: Pick<Plan, "status">): Meta {
  try { return JSON.parse(plan.status ?? "{}") ?? {}; } catch { return {}; }
}
export function selectedCirculationRoles(plan: Pick<Plan, "status">): string[] {
  const meta = resendPlanMeta(plan);
  return [...new Set([...(meta.circulationRoleIds ?? []), ...(meta.informedRoleIds ?? []), ...(meta.resentRoleIds ?? [])])];
}
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
// Bare addresses only: reject header injection, display-name syntax and malformed domains.
export function validResendEmail(value: string): boolean {
  return value.length <= 254 && /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?)+$/.test(value)
    && !value.startsWith(".") && !value.includes("..") && !value.includes(".@");
}
export function validateResendInput(input: AuditPlanResendInput) {
  if (!uuid.test(input.requestId) || input.roleIds.some(id => !uuid.test(id))) throw new HttpError(422, "Invalid resend request or circulation role.");
  for (const [label, emails] of [["To", input.toEmails], ["CC", input.ccEmails]] as const) {
    const invalid = emails.find(email => !validResendEmail(email.trim()));
    if (invalid !== undefined) throw new HttpError(422, `${label}: enter only valid email addresses. Invalid address: ${invalid.slice(0, 100)}`);
  }
  if (!input.toEmails.length && !input.roleIds.length) throw new HttpError(422, "Enter at least one To email address or select a new circulation role.");
  if (!input.subject.trim() || /[\r\n]/.test(input.subject)) throw new HttpError(422, "Enter a subject on a single line.");
  if (!input.message.trim()) throw new HttpError(422, "Enter a message.");
}
const active = (table: typeof auditPlans | typeof auditSchedules | typeof auditWorkspaceRoles, organizationId: string) =>
  and(eq(table.organizationId, organizationId), isNull(table.deletedAt));

export async function loadResendPlan(organizationId: string, planId: string, database: Pick<typeof db, "select"> = db, lock = false) {
  const planQuery = database.select().from(auditPlans).where(and(active(auditPlans, organizationId), eq(auditPlans.id, planId)));
  const [plan] = await (lock ? planQuery.for("update") : planQuery);
  if (!plan) throw new HttpError(404, "Audit plan not found.");
  if (plan.workflowState.toLowerCase() !== "shared") throw new HttpError(409, "Only already-shared Audit Plans can be resent.");
  const scheduleQuery = database.select().from(auditSchedules).where(and(
    active(auditSchedules, organizationId), eq(auditSchedules.id, plan.auditScheduleId!),
  ));
  const [schedule] = await (lock ? scheduleQuery.for("share") : scheduleQuery);
  if (!schedule || schedule.workflowState !== "approved") throw new HttpError(409, "The linked Audit Schedule must be approved before resending.");
  return plan;
}

export async function resendRoleOptions(organizationId: string, plan: Plan) {
  const selected = new Set(selectedCirculationRoles(plan));
  const roles = await db.select({id: auditWorkspaceRoles.id, name: auditWorkspaceRoles.name}).from(auditWorkspaceRoles).where(and(
    active(auditWorkspaceRoles, organizationId), eq(auditWorkspaceRoles.status, "active"),
  )).orderBy(auditWorkspaceRoles.name);
  return roles.map(role => ({...role, alreadySelected:selected.has(role.id)}));
}

export async function resendAuditUserOptions(organizationId: string) {
  const rows = await db.select({
    id: users.id,
    fullName: users.fullName,
    email: users.email,
  }).from(auditUserWorkspaceRoles)
    .innerJoin(auditWorkspaceRoles, and(
      eq(auditWorkspaceRoles.id, auditUserWorkspaceRoles.workspaceRoleId),
      eq(auditWorkspaceRoles.organizationId, organizationId),
      eq(auditWorkspaceRoles.status, "active"),
      isNull(auditWorkspaceRoles.deletedAt),
    ))
    .innerJoin(users, and(
      eq(users.id, auditUserWorkspaceRoles.userId),
      eq(users.organizationId, organizationId),
    ))
    .where(and(
      eq(auditUserWorkspaceRoles.organizationId, organizationId),
      eq(auditUserWorkspaceRoles.status, "active"),
      isNull(auditUserWorkspaceRoles.deletedAt),
      eq(users.status, "active"),
      eq(users.accessStatus, "active"),
      isNull(users.deletedAt),
    ));
  const byEmail = new Map<string, { id: string; fullName: string; email: string }>();
  for (const row of rows) {
    const email = row.email.trim();
    if (!validResendEmail(email)) continue;
    const key = email.toLowerCase();
    if (!byEmail.has(key)) byEmail.set(key, { id: row.id, fullName: row.fullName.trim(), email });
  }
  return [...byEmail.values()].sort((a, b) =>
    a.fullName.localeCompare(b.fullName, undefined, { sensitivity: "base" })
    || a.email.localeCompare(b.email, undefined, { sensitivity: "base" }),
  );
}

export async function resendSharedAuditPlan(input: {
  organizationId: string; actorId: string; planId: string; data: AuditPlanResendInput;
  context: ParticipantContext;
}) {
  const { organizationId, actorId, planId, data } = input;
  validateResendInput(data);
  const requestFingerprint = createHash("sha256").update(JSON.stringify({
    to:[...new Set(data.toEmails.map(value=>value.trim().toLowerCase()))].sort(),
    cc:[...new Set(data.ccEmails.map(value=>value.trim().toLowerCase()))].sort(),
    roles:[...new Set(data.roleIds)].sort(), subject:data.subject.trim(), message:data.message.trim(),
  })).digest("hex");
  return db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${organizationId}), hashtext(${planId}))`);
    const plan = await loadResendPlan(organizationId, planId, tx, true);
    const [previous] = await tx.select({id:outboundEmails.id,context:outboundEmails.context}).from(outboundEmails).where(and(
      eq(outboundEmails.organizationId, organizationId), eq(outboundEmails.entityId, planId),
      sql`${outboundEmails.context}->>'kind' = 'audit_plan_resend'`,
      sql`${outboundEmails.context}->>'requestId' = ${data.requestId}`,
    )).limit(1);
    if (previous) {
      if (previous.context.requestFingerprint !== requestFingerprint) throw new HttpError(409, "This resend request was already queued with different content. Close and reopen Resend for Audit to send a new message.");
      return {queued:true, alreadyQueued:true};
    }
    const roleIds = [...new Set(data.roleIds)];
    const alreadySelected = new Set(selectedCirculationRoles(plan));
    if (roleIds.some(id => alreadySelected.has(id))) throw new HttpError(409, "A selected circulation role has already received this plan. Refresh and select a different role.");
    let roleRecipients: {email:string; name:string}[] = [];
    if (roleIds.length) {
      const roles = await tx.select({id:auditWorkspaceRoles.id}).from(auditWorkspaceRoles).where(and(
        active(auditWorkspaceRoles, organizationId), eq(auditWorkspaceRoles.status, "active"), inArray(auditWorkspaceRoles.id, roleIds),
      ));
      if (roles.length !== roleIds.length) throw new HttpError(422, "Select only active Audit circulation roles in this organization.");
      const assignments = await tx.select({
        roleId:auditUserWorkspaceRoles.workspaceRoleId, email:users.email, name:users.fullName,
        projectIds:auditUserWorkspaceRoles.projectIds, departmentIds:auditUserWorkspaceRoles.departmentIds,
        businessUnitIds:auditUserWorkspaceRoles.businessUnitIds,
      }).from(auditUserWorkspaceRoles).innerJoin(users, and(
        eq(users.id,auditUserWorkspaceRoles.userId), eq(users.organizationId,organizationId),
      )).where(and(
        eq(auditUserWorkspaceRoles.organizationId,organizationId), inArray(auditUserWorkspaceRoles.workspaceRoleId,roleIds),
        eq(auditUserWorkspaceRoles.status,"active"), isNull(auditUserWorkspaceRoles.deletedAt),
        eq(users.status,"active"), eq(users.accessStatus,"active"), isNull(users.deletedAt),
      ));
      const eligible = assignments.filter(row => participantAssignmentMatches(row, input.context) && validResendEmail(row.email.trim()));
      if (roleIds.some(id => !eligible.some(row=>row.roleId===id))) throw new HttpError(422, "One or more selected roles have no active users with valid email addresses in this audit's scope.");
      roleRecipients = eligible.map(row=>({email:row.email.trim(), name:row.name}));
    }
    const result = await enqueueEmail(tx as unknown as typeof db, {
      organizationId, recipientIds:[], recipients:[
        ...data.toEmails.map(email=>({email:email.trim(),name:null})), ...roleRecipients,
      ],
      ccRecipients:data.ccEmails.map(email=>({email:email.trim(),name:null})),
      subject:data.subject.trim(), text:data.message.trim(),
      context:{
        kind:"audit_plan_resend", app:"audit", eventType:"audit.audit_plan.send_for_audit",
        entityId:planId, actorId, requestId:data.requestId, requestFingerprint,
        emailReportRequests:[{selection:"audit_plan_pdf",eventType:"audit.audit_plan.send_for_audit",entityId:planId}],
      },
    });
    if (!result.queued) throw new HttpError(422, "No valid To recipients were found.");
    await tx.update(auditPlans).set({
      status:JSON.stringify({...resendPlanMeta(plan), resentRoleIds:[...new Set([...(resendPlanMeta(plan).resentRoleIds??[]),...roleIds])]}),
      updatedAt:new Date(),
    }).where(and(active(auditPlans,organizationId),eq(auditPlans.id,planId)));
    await writeAuditLog(tx as unknown as typeof db,"audit",{
      organizationId, actorId, action:"resend", entityType:"audit_plan", entityId:planId,
      after:{requestId:data.requestId,roleIds,toEmails:data.toEmails,ccEmails:data.ccEmails,subject:data.subject},
    },{dispatch:false});
    return {queued:true, alreadyQueued:false};
  });
}
