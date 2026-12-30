import { and, eq, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { db, organizationSettings, outboundEmails, users } from "@workspace/db";
import { deliverEmail, type EmailDeliveryInput, type EmailDeliveryResult, type EmailReportAttachment } from "./email";
import { removeEmailPdfAttachment } from "./email-attachments";
import { logger } from "./logger";
import { renderEmailRuleTemplate, validEmailReportSelection, validEmailReportSelections, selectedEmailReports, requiredEmailReportSelections, type EmailRuleTemplate } from "@workspace/field-controls";
import type { EmailReportRequest } from "./email-report-generator";
import { prepareCustomPlaceholderValues, type PlaceholderEventContext } from "./email-placeholder-values";

type Database = typeof db;
export type EmailDeliveryPolicy = {
  retentionDays: number;
  maxRetries: number;
  retryDelayMinutes: number;
};

export const DEFAULT_EMAIL_DELIVERY_POLICY: EmailDeliveryPolicy = {
  retentionDays: 90,
  maxRetries: 3,
  retryDelayMinutes: 15,
};

export async function getEmailDeliveryPolicy(database: Database, organizationId: string): Promise<EmailDeliveryPolicy> {
  const [row] = await database.select({ policy: organizationSettings.emailDeliveryPolicy })
    .from(organizationSettings)
    .where(and(eq(organizationSettings.organizationId, organizationId), isNull(organizationSettings.deletedAt)))
    .limit(1);
  return { ...DEFAULT_EMAIL_DELIVERY_POLICY, ...(row?.policy ?? {}) };
}

function applicationFromContext(context?: Record<string, unknown>): "qaqc" | "lessons" | "audit" | "platform" {
  const app = typeof context?.app === "string" ? context.app
    : typeof context?.eventType === "string" ? context.eventType.split(".")[0] : "";
  return app === "qaqc" || app === "lessons" || app === "audit" ? app : "platform";
}

/** Old queued messages have only a scalar To address and remain deliverable. */
export function queuedToRecipients(row: Pick<typeof outboundEmails.$inferSelect, "context" | "recipientEmail" | "recipientName">) {
  const stored = row.context.emailToRecipients;
  if (Array.isArray(stored) && stored.length && stored.every(item =>
    item && typeof item === "object" && typeof item.email === "string"
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item.email)
    && (item.name == null || typeof item.name === "string"))) {
    return stored as Array<{ email: string; name?: string | null }>;
  }
  return [{ email: row.recipientEmail, name: row.recipientName }];
}

export async function enqueueEmail(database: Database, input: EmailDeliveryInput & {
  ruleTemplate?: EmailRuleTemplate; templateValues?: Record<string, unknown>; placeholderEvent?: PlaceholderEventContext;
}): Promise<{ queued: number }> {
  const recipientIds = [...new Set(input.recipientIds)].filter(Boolean);
  const internal = recipientIds.length ? await database.select({ email: users.email, name: users.fullName })
    .from(users).where(and(
      eq(users.organizationId, input.organizationId),
      inArray(users.id, recipientIds),
      eq(users.accessStatus, "active"),
      isNull(users.deletedAt),
    )) : [];
  const explicit = (input.recipients ?? []).filter((recipient) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient.email));
  const recipientMap = new Map([...internal, ...explicit]
    .map((recipient) => [recipient.email.trim().toLowerCase(), { email: recipient.email.trim().toLowerCase(), name: recipient.name ?? null }]));
  const ccRecipients = [...new Map((input.ccRecipients ?? [])
    .filter((recipient) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient.email))
    .map((recipient) => [recipient.email.trim().toLowerCase(), { email: recipient.email.trim().toLowerCase(), name: recipient.name ?? null }]))
    .values()].filter((recipient) => !recipientMap.has(recipient.email));
  const recipients = [...recipientMap.values()];
  if (!recipients.length) return { queued: 0 };

  const policy = await getEmailDeliveryPolicy(database, input.organizationId);
  const context: Record<string, unknown> = { ...(input.context ?? {}) };
  // Persist the complete MIME audience on one queue item. The scalar columns
  // remain the primary contact for compatibility with existing queue records.
  context.emailToRecipients = recipients;
  delete context.retryEnvelopeRecipients;
  delete context.emailAttachments;
  if (input.attachments?.length) context.emailAttachments = input.attachments;
  if (context.kind === "email_event_rule") {
    // Explicit No attachment suppresses optional reports, but Audit Report
    // events always include their required plan, attendance, evidence and checklist files.
    delete context.emailAttachments;
    delete context.emailReportRequest;
    delete context.emailReportRequests;
    const eventType = String(context.eventType ?? "");
    if (!validEmailReportSelection(eventType, input.ruleTemplate?.reportAttachment)
      || !validEmailReportSelections(eventType, input.ruleTemplate?.reportAttachments))
      throw new Error("Report does not belong to this email event");
    const selections = [...new Set([
      ...selectedEmailReports(input.ruleTemplate),
      ...requiredEmailReportSelections(eventType),
    ])];
    const requests: EmailReportRequest[] = [];
    for (const selection of selections) {
      if (selection === "audit_schedule_pdf" && input.attachments?.length) context.emailAttachments = input.attachments;
      else {
        if (typeof context.entityId !== "string") throw new Error("The event has no report record");
        requests.push({ selection, eventType, entityId: context.entityId });
      }
    }
    if ((input.ruleTemplate?.reportAttachments !== undefined || requests.length > 1) && requests.length)
      context.emailReportRequests = requests;
    else if (requests.length) context.emailReportRequest = requests[0];
  }
  const eventType = typeof context.eventType === "string" ? context.eventType : null;
  const ruleId = context.kind === "email_event_rule" && typeof context.ruleId === "string" ? context.ruleId : null;
  const entityId = typeof context.entityId === "string" ? context.entityId : null;
  if (eventType === "lessons.lesson_form.approve" && input.ruleTemplate?.templateMode === "lesson_learned_visual" && entityId) {
    context.lessonVisualEmail = {
      lessonId: entityId,
      actorId: typeof context.actorId === "string" ? context.actorId : null,
    };
  }
  const customValues = input.ruleTemplate && eventType
    ? await prepareCustomPlaceholderValues(database, input.organizationId, input.placeholderEvent ?? {
      eventType, entityId, actorId: typeof context.actorId === "string" ? context.actorId : null,
    }, input.ruleTemplate)
    : () => ({});
  const findingRows = Array.isArray(input.placeholderEvent?.record?.findingRegister)
    ? input.placeholderEvent.record.findingRegister : [];
  const recipient = recipients[0]!;
  const audience = {
    name: recipients.map(item => item.name || item.email).join(", "),
    email: recipients.map(item => item.email).join(", "),
  };
  const message = renderEmailRuleTemplate(input.ruleTemplate, input, {
    system_name: "QMS360", ...input.templateValues,
    recipient_name: audience.name, recipient_email: audience.email,
    ...customValues(audience),
    audit_finding_rows: findingRows,
  });
  await database.insert(outboundEmails).values([{
    organizationId: input.organizationId,
    app: applicationFromContext(context),
    eventType,
    ruleId,
    entityId,
    recipientEmail: recipient.email,
    recipientName: recipient.name,
    ccRecipients,
    senderEmail: input.sender?.email ?? null,
    senderName: input.sender?.name ?? null,
    subject: message.subject,
    bodyText: message.text,
    bodyHtml: message.html ?? (input.ruleTemplate?.bodyTemplate?.trim() ? null : input.html ?? null),
    context,
    deliveryStatus: "queued",
    attemptCount: 0,
    maxAttempts: policy.maxRetries + 1,
    nextAttemptAt: new Date(),
  }]);
  // Existing callers use this as the number of addressed To recipients.
  return { queued: recipients.length };
}

async function claimDueEmails(database: Database) {
  const now = new Date();
  const staleLock = new Date(now.getTime() - 5 * 60_000);
  const due = or(
    and(inArray(outboundEmails.deliveryStatus, ["queued", "retrying"]), lte(outboundEmails.nextAttemptAt, now)),
    and(eq(outboundEmails.deliveryStatus, "sending"), lt(outboundEmails.lockedAt, staleLock)),
  );
  const candidates = await database.select({ id: outboundEmails.id }).from(outboundEmails)
    .where(and(isNull(outboundEmails.deletedAt), due))
    .orderBy(outboundEmails.nextAttemptAt)
    .limit(20);
  if (!candidates.length) return [];
  return database.update(outboundEmails).set({
    deliveryStatus: "sending",
    lockedAt: now,
    updatedAt: now,
  }).where(and(inArray(outboundEmails.id, candidates.map((row) => row.id)), isNull(outboundEmails.deletedAt), due)).returning();
}

export async function processClaimedEmail(database: Database, row: typeof outboundEmails.$inferSelect) {
  const attemptedAt = new Date();
  const retryEnvelopeRecipients = Array.isArray(row.context.retryEnvelopeRecipients)
    ? row.context.retryEnvelopeRecipients.filter((email): email is string => typeof email === "string")
    : undefined;
  let result: EmailDeliveryResult;
  try {
    // Persist each generated selection before starting the next, so SMTP retries
    // reuse private snapshots and a failed multi-file selection is never partial.
    while (Array.isArray(row.context.emailReportRequests) && row.context.emailReportRequests.length) {
      const requests = row.context.emailReportRequests as EmailReportRequest[];
      const { generateEmailReport } = await import("./email-report-generator");
      const generated = await generateEmailReport(row.organizationId, requests[0]!);
      const attachments = Array.isArray(generated) ? generated : [generated];
      const context = { ...row.context,
        emailAttachments: [...(row.context.emailAttachments as EmailReportAttachment[] ?? []), ...attachments],
        emailReportRequests: requests.slice(1),
      };
      try {
        await database.update(outboundEmails).set({ context, updatedAt: new Date() })
          .where(and(eq(outboundEmails.id, row.id), eq(outboundEmails.organizationId, row.organizationId)));
      } catch (error) {
        await Promise.allSettled(attachments.map(attachment => removeEmailPdfAttachment(row.organizationId, attachment.objectPath)));
        throw error;
      }
      row.context = context;
    }
    if (row.context.emailReportRequest && !row.context.emailAttachments) {
      const { generateEmailReport } = await import("./email-report-generator");
      const generated = await generateEmailReport(row.organizationId, row.context.emailReportRequest as EmailReportRequest);
      const attachments = Array.isArray(generated) ? generated : [generated];
      const context = { ...row.context, emailAttachments: attachments };
      try {
        await database.update(outboundEmails).set({ context, updatedAt: new Date() })
          .where(and(eq(outboundEmails.id, row.id), eq(outboundEmails.organizationId, row.organizationId)));
      } catch (error) {
        await Promise.allSettled(attachments.map(attachment => removeEmailPdfAttachment(row.organizationId, attachment.objectPath)));
        throw error;
      }
      row.context = context;
    }
    if (row.context.lessonVisualEmail && !row.context.lessonVisualEmailPrepared) {
      const visualReq = row.context.lessonVisualEmail as { lessonId?: string; actorId?: string | null };
      if (typeof visualReq.lessonId === "string") {
        const { prepareLessonLearnedVisualEmail } = await import("./lesson-learned-email");
        const prepared = await prepareLessonLearnedVisualEmail(
          database,
          row.organizationId,
          visualReq.lessonId,
          visualReq.actorId ?? null,
        );
        if (prepared) {
          const existingAttachments = (row.context.emailAttachments as EmailReportAttachment[] | undefined) ?? [];
          const mergedAttachments = [...prepared.inlineAttachments, ...existingAttachments];
          const context = {
            ...row.context,
            emailAttachments: mergedAttachments,
            lessonVisualEmailPrepared: true,
            lessonVisualEmailFallbacks: prepared.fallbacks,
          };
          try {
            await database.update(outboundEmails).set({
              subject: prepared.subject,
              bodyHtml: prepared.html,
              bodyText: prepared.text,
              context,
              updatedAt: new Date(),
            }).where(and(eq(outboundEmails.id, row.id), eq(outboundEmails.organizationId, row.organizationId)));
          } catch (error) {
            await Promise.allSettled(prepared.inlineAttachments.map((att) => removeEmailPdfAttachment(row.organizationId, att.objectPath)));
            throw error;
          }
          row.subject = prepared.subject;
          row.bodyHtml = prepared.html;
          row.bodyText = prepared.text;
          row.context = context;
        } else {
          // Render failed due to missing required record field: fall back to the rule's plain email + PDF.
          const context = { ...row.context, lessonVisualEmailPrepared: true, lessonVisualEmailFallbackToPlain: true };
          await database.update(outboundEmails).set({ context, updatedAt: new Date() })
            .where(and(eq(outboundEmails.id, row.id), eq(outboundEmails.organizationId, row.organizationId)));
          row.context = context;
        }
      }
    }
    result = await deliverEmail(database, {
    organizationId: row.organizationId,
    recipientIds: [],
    recipients: queuedToRecipients(row),
    ccRecipients: row.ccRecipients,
    envelopeRecipients: retryEnvelopeRecipients,
    sender: row.senderEmail ? { email: row.senderEmail, name: row.senderName } : undefined,
    subject: row.subject,
    text: row.bodyText,
    html: row.bodyHtml ?? undefined,
    attachments: row.context.emailAttachments === undefined
      ? undefined
      : row.context.emailAttachments as EmailReportAttachment[],
    context: { ...row.context, queueId: row.id, queueAttempt: row.attemptCount + 1 },
    });
  } catch (error) {
    // Never send an incomplete email when its selected report cannot be built.
    result = { attempted: true, sent: 0, failed: 1, failedRecipients: queuedToRecipients(row),
      error: `Selected attachment / email preparation failed: ${error instanceof Error ? error.message : String(error)}` };
  }
  const attemptCount = row.attemptCount + 1;
  const succeeded = result.attempted && result.failed === 0;
  if (succeeded) {
    await database.update(outboundEmails).set({
      deliveryStatus: "sent", attemptCount, lastAttemptAt: attemptedAt, sentAt: new Date(),
      lastError: null, lockedAt: null, updatedAt: new Date(),
    }).where(eq(outboundEmails.id, row.id));
    return;
  }
  const error = result.attempted ? result.error ?? "SMTP delivery failed" : `Delivery not attempted: ${result.reason}`;
  const exhausted = attemptCount >= row.maxAttempts;
  const policy = await getEmailDeliveryPolicy(database, row.organizationId);
  await database.update(outboundEmails).set({
    deliveryStatus: exhausted ? "failed" : "retrying",
    attemptCount,
    lastAttemptAt: attemptedAt,
    lastError: error,
    context: result.attempted && result.rejectedEnvelopeRecipients?.length
      ? { ...row.context, retryEnvelopeRecipients: result.rejectedEnvelopeRecipients }
      : row.context,
    nextAttemptAt: exhausted ? attemptedAt : new Date(attemptedAt.getTime() + policy.retryDelayMinutes * 60_000),
    lockedAt: null,
    updatedAt: new Date(),
  }).where(eq(outboundEmails.id, row.id));
}

export async function purgeExpiredEmailLogs(database: Database) {
  const orgRows = await database.selectDistinct({ organizationId: outboundEmails.organizationId })
    .from(outboundEmails).where(isNull(outboundEmails.deletedAt));
  for (const { organizationId } of orgRows) {
    const policy = await getEmailDeliveryPolicy(database, organizationId);
    const cutoff = new Date(Date.now() - policy.retentionDays * 86_400_000);
    const expiryCondition = and(
      eq(outboundEmails.organizationId, organizationId),
      inArray(outboundEmails.deliveryStatus, ["sent", "failed"]),
      lt(outboundEmails.updatedAt, cutoff),
      isNull(outboundEmails.deletedAt),
    );
    const expiredRows = await database.select({
      id: outboundEmails.id,
      context: outboundEmails.context,
    }).from(outboundEmails).where(expiryCondition);
    if (!expiredRows.length) continue;

    const referencedRows = await database.select({
      id: outboundEmails.id,
      context: outboundEmails.context,
    }).from(outboundEmails).where(and(
      eq(outboundEmails.organizationId, organizationId),
      isNull(outboundEmails.deletedAt),
      sql`${outboundEmails.context} ? 'emailAttachments'`,
    ));
    const expiredIds = new Set(expiredRows.map((row) => row.id));
    const attachmentsByRow = new Map<string, { paths: string[]; malformed: boolean }>();
    const rowsByPath = new Map<string, Set<string>>();
    for (const row of referencedRows) {
      const value = row.context.emailAttachments;
      if (value === undefined) continue;
      const paths: string[] = [];
      let malformed = !Array.isArray(value);
      if (Array.isArray(value)) {
        for (const attachment of value) {
          if (attachment && typeof attachment === "object" && typeof attachment.objectPath === "string") {
            paths.push(attachment.objectPath);
          } else {
            malformed = true;
          }
        }
      }
      attachmentsByRow.set(row.id, { paths: [...new Set(paths)], malformed });
      for (const path of paths) {
        const references = rowsByPath.get(path) ?? new Set<string>();
        references.add(row.id);
        rowsByPath.set(path, references);
      }
    }

    const removalFailedPaths = new Set<string>();
    const unknownReferencesExist = [...attachmentsByRow.values()].some((attachments) => attachments.malformed);
    if (unknownReferencesExist) {
      logger.warn("Email PDF attachment metadata is invalid; retaining queue metadata and skipping attachment cleanup");
    }
    const candidatePaths = new Set(expiredRows.flatMap((row) => attachmentsByRow.get(row.id)?.paths ?? []));
    for (const path of candidatePaths) {
      if (unknownReferencesExist) continue;
      const references = rowsByPath.get(path) ?? new Set<string>();
      // Keep objects while any non-expired, non-deleted queue row still has
      // live metadata pointing at them.
      if ([...references].some((id) => !expiredIds.has(id) || attachmentsByRow.get(id)?.malformed)) continue;
      try {
        await removeEmailPdfAttachment(organizationId, path);
      } catch {
        // Do not log object paths or provider errors; retaining queue metadata
        // lets the next sweep retry the deletion safely.
        logger.warn("Email PDF attachment cleanup failed; retaining queue metadata for retry");
        removalFailedPaths.add(path);
      }
    }

    const deletableIds = expiredRows.filter((row) => {
      const attachments = attachmentsByRow.get(row.id);
      return !attachments?.malformed
        && !(unknownReferencesExist && attachments?.paths.length)
        && !attachments?.paths.some((path) => removalFailedPaths.has(path));
    }).map((row) => row.id);
    if (deletableIds.length) {
      await database.delete(outboundEmails).where(and(
        eq(outboundEmails.organizationId, organizationId),
        inArray(outboundEmails.id, deletableIds),
        isNull(outboundEmails.deletedAt),
      ));
    }
  }
}

let sweepRunning = false;
export async function runEmailQueueSweep(database: Database = db) {
  if (sweepRunning) return;
  sweepRunning = true;
  try {
    const rows = await claimDueEmails(database);
    await Promise.allSettled(rows.map((row) => processClaimedEmail(database, row)));
    await purgeExpiredEmailLogs(database);
  } catch (error) {
    logger.error({ error }, "Email queue sweep failed");
  } finally {
    sweepRunning = false;
  }
}

export function startEmailQueueScheduler() {
  const run = () => void runEmailQueueSweep();
  const initial = setTimeout(run, 1_000);
  const interval = setInterval(run, 30_000);
  initial.unref();
  interval.unref();
  return () => { clearTimeout(initial); clearInterval(interval); };
}