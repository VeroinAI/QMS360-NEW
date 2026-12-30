import { formatDate, formatDateInTimeZone, formatPresentationData } from "@workspace/spreadsheet-dates";
import { buildAuditReportTable, reportKeys, type ReportKey } from "../lib/audit-report-tables";
import { auditExecutionSummaries } from "../lib/audit-execution-summary";
import { auditPlanProjectManager } from "../lib/audit-plan-project-manager";
import { auditFindingRegisterRows } from "../lib/audit-finding-register";
import {
  applyChecklistFieldRules,
  auditFindingAnswerError,
  applyLiveMasterQuestionStatuses,
  buildImportedChecklistItems,
  CHECKLIST_YES_NO_NA_VALUES,
  filterChecklistGroupsByAuditTypes,
  isRiskExemptAuditFinding,
  normalizeAuditTypes,
  syncChecklistFindingDate,
} from "../lib/audit-checklist-master-import";
import { roleDepartments, validateRoleDepartments } from "../lib/role-departments";
import { auditeeAssignmentMatches, auditPlanAuditeeSelectionError, meetingAttendeeAssignmentMatches, participantAssignmentMatches, processOwnerAssignmentMatches, processTeamAssignmentMatches, type ParticipantContext } from "../lib/audit-participant-scope";
import { standardAuditCategories } from "../lib/audit-category-rule";
import { auditDepartmentId, processDepartmentAllowed, intersectAuditScopes } from "../lib/audit-department-scope";
import { visibleAdminUsers, searchAdminUsers } from "../lib/admin-user-discovery";
import { auditOverviewContext } from "../lib/audit-overview-context";
import {
  deduplicateMemoDirectors,
  directorAssignmentCutovers,
  directorScopeKey,
  normalizeBulkDirectorScopes,
  planBulkDirectorAssignments,
  type ScopedExistingDirectorAssignment,
} from "../lib/audit-director-assignment-timeline";
import { auditScheduleApprovalPermission } from "@workspace/field-controls";
import { reportReviewers, submitReportApproval, canReviewReport, reviewReportApproval, reportContentLocked, reportApprovalSummary, type AuditReportApprovalState } from "../lib/audit-report-approval";
import { Router, type Request, type Response } from "express";
import { randomUUID } from "node:crypto";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { and, asc, desc, eq, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { getUserContext } from "../lib/auth";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import * as Api from "@workspace/api-zod";
import { allocateReferenceNumber, hasNumberingPattern } from "../lib/numbering";
import { scheduleActivityEntry } from "../lib/audit-schedule-activity";
import { historicalPostApprovalAddition, scheduleApprovalAt, type AuditPostApprovalAddition } from "../lib/audit-post-approval-addition";
import { auditPlanDateFields, validateAuditPlanDates, meetingDateError } from "@workspace/field-controls";
import {
  applicationAccess,
  auditAuditLogEntries,
  auditDelegations,
  auditEscalationInstances,
  auditEscalationRules,
  auditEvidenceFiles,
  auditFindings,
  auditNotificationTemplates,
  auditNotifications,
  outboundEmails,
  auditPlans,
  auditPermissions,
  auditSchedules,
  auditDirectorAssignments,
  auditWorkspaceRolePermissions,
  auditUserWorkspaceRoles,
  auditWorkspaceRoles,
  audits,
  correctiveActionReports,
  db,
  masterDataGroups,
  masterDataValues,
  organizationSettings,
  platformRoles,
  projects,
  users,
} from "@workspace/db";
import { requireAuth } from "../middlewares/auth";
import { assertCanManageAssignmentScope, assertProjectAccess, canManageAssignmentScope, getAppAdminScope, getAuthorizedProjectScope, getAuthorizedFullProjectScope, requireAppAccess, requireAppAdmin, requirePermission, type EffectiveProjectScope } from "../middlewares/rbac";
import { assertProjectInOrg, assertProjectScopeInOrg } from "../lib/tenancy";
import { assertLovValue, getLovValues } from "../lib/lov";
import { assertFieldAccess } from "../lib/field-access";
import { getObject, storeObject } from "../lib/objectStorage";
import { isRemoteStorageKey, toStorageKey } from "../lib/storage-config";
import { assertFieldControls, assertKnownFieldControlKeys, readFieldControls, writeFieldControls, type FieldControlsMatrix } from "../lib/field-controls";
import { confirmEvidence, createEvidenceIntent, listEvidence } from "../lib/evidence";
import { asyncHandler, HttpError, listNotifications, notify, paginated, pagination, staffedRoleNames, writeAuditLog } from "../lib/workspace";
import { formatAuditNumber, formatQaqcReference, getScheduleNumbering, lockScheduleNumbering, type ScheduleNumbering } from "../lib/audit-schedule-numbering";
import { allocatePlanNumber, getPlanNumberDepartments, previewPlanNumber, readPlanNumberState, savePlanNumbering, type PlanNumberPattern } from "../lib/audit-plan-numbering";
import { allocateReportNumber, readReportNumberState, saveReportNumbering } from "../lib/audit-report-numbering";
import { lockNumberedCarResponse, readCarNumberState, saveCarNumbering, type CarNumberRange } from "../lib/audit-car-numbering";
import { carDueDate, findingDateValue, validFindingDate, hasSavedCarResponse } from "../lib/car-dates";
import { allocateFindingNumber, numberedFindingTypes, readFindingNumberState, saveFindingNumbering, type FindingNumberPattern, type FindingNumberRange } from "../lib/audit-finding-numbering";
import { numberSubmittedFindings, unnumberedFindingType } from "../lib/audit-submit-finding-numbers";
import { preserveFindingNumber } from "../lib/audit-finding-number-repair";
import { auditProjectNumberSourceValue, auditDepartmentNumberSourceValue } from "../lib/audit-number-source";
import { auditApprovalAttachmentEnabled, auditApprovalEmailEnabled, auditScheduleSendBackCcIds, dispatchEmailRule, queueAuditApprovalEmail } from "../lib/email-rules";
import { renderAuditScheduleApprovalPdf, type AuditScheduleApprovalPdfInput } from "../lib/audit-schedule-approval-pdf";
import { removeEmailPdfAttachment, storeEmailPdfAttachment } from "../lib/email-attachments";
import { auditPlanReportData } from "../lib/audit-plan-report-data";
import { loadResendPlan, resendAuditUserOptions, resendRoleOptions, resendSharedAuditPlan } from "../lib/audit-plan-resend";
import { auditAreaLabelsQuery, auditPlanActivityLabelsQuery } from "../lib/audit-plan-activity-labels";
import { renderAuditPlanPdf } from "../lib/audit-plan-pdf";
import { readAuditPlanSignature } from "../lib/audit-plan-signatures";
import { auditPptxSignoff, applyAuditPptxSignoff } from "../lib/audit-pptx-signoff";
import { organizationDateFormat } from "../lib/date-format";
import { ChecklistImportError, mergeAuditChecklistImport } from "../lib/audit-checklist-import";
import { checklistDeletionBlockReason } from "@workspace/field-controls";
import { normalizeProjectProgress, projectProgressVariance } from "@workspace/field-controls";
import { requireFindingPriorityAction } from "@workspace/field-controls";
import { auditIsComplete, buildConsolidatedAuditReport } from "../lib/audit-consolidated-report";
import { AUDIT_PPTX_MIME, renderConsolidatedAuditPptx } from "../lib/audit-consolidated-pptx";
import { auditPptxReportLayout } from "../lib/audit-pptx-report-layout";
import { buildAuditChecklistXlsx } from "../lib/audit-checklist-xlsx";
import { convertPptxToPdf } from "../lib/pptx-to-pdf";
import { findingCreationDates } from "../lib/audit-photo-finding-metadata";
import { renderConsolidatedAuditPdf } from "../lib/audit-consolidated-pdf";
import { auditReportDetailsErrors, type AuditReportDetailsData } from "@workspace/field-controls";
import { auditModulePermissionCatalog, datedActivities, auditPlanDateErrors, plannedDate, auditPlanReplayMatches, type DatedActivity } from "@workspace/field-controls";
import { activeAuditCapabilities } from "../lib/audit-capabilities";
import { normalizeActivityAssignments, resolveActivityAssignments, type ActivityRoleAssignment } from "../lib/audit-activity-assignments";
import {
  auditActivityAuditeeIds, duplicateAuditPlanActivitySections,
  hasAuditActivityAuditeeSelection,
} from "@workspace/field-controls";
import { auditModuleReadMatches, auditModulePermissionMatches } from "@workspace/field-controls";
import { actionableFinding, carAuditContext, carContext as baseCarContext, carJson, carRegister, carLeadMarker } from "../lib/car-register";
import { carWordReportData, carWordReportDataById } from "../lib/car-word-report-data";
import { carReviewers, submitCarApproval, canReviewCar, reviewCarApproval, eligibleCarReviewers, carApprovalSummary, type CarApprovalState } from "../lib/car-approval";
import { CAR_WORD_MIME, renderCarWordReport } from "../lib/car-word-report";
import { ATTENDANCE_REGISTER_MIME, attendanceIdentities, isAttendanceUserId, renderAuditAttendanceRegister } from "../lib/audit-attendance-register";

import { captureCarSignature, checklistSignatureStatus } from "../lib/car-signature-evidence";
import { draftAuditConclusion, AiUnavailableError } from "../lib/ai";
import { logger } from "../lib/logger";

const router = Router();
const requireAuditAdmin = requireAppAdmin("audit");
router.use(requireAuth);
router.use(requireAppAccess("audit"));
router.get("/capabilities", asyncHandler(async (req, res) => res.json(await activeAuditCapabilities(req))));
router.use("/dashboard", requirePermission("audit", "dashboard", "select"));
router.use("/reports", requirePermission("audit", "reports", "select"), auditExportGuard("reports"));
const auditModules: Array<[string, string]> = [
  ["/programmes", "schedules"], ["/schedules", "schedules"], ["/plans", "plans"], ["/audits", "audits"],
  ["/findings", "findings"], ["/finding-register", "findings"], ["/cars", "cars"], ["/car-register", "cars"],
];
for (const [path, module] of auditModules) {
  router.use(path, (req, res, next) => {
    // Source selectors inherit Plan scope; they do not grant Schedule mutations.
    if (req.method === "GET" && req.path === "/" && req.query.context === "plan" && ["/programmes", "/schedules"].includes(path)) {
      return requirePermission("audit", "plans", "select")(req, res, next);
    }
    if (path === "/cars" && req.method === "POST" && /^\/[^/]+\/review\/?$/.test(req.path)) {
      return asyncHandler(async (req, _res, next) => {
        const readScope = await getAuthorizedProjectScope(req, "audit", { module: "cars", action: "select" });
        if (!readScope.unrestricted && !readScope.projectIds.length && !readScope.processAuditsAllowed && !readScope.allDepartmentsAllowed && !readScope.departmentIds?.length) {
          throw new HttpError(403, "CAR read access is required to review a response");
        }
        req.permissionProjectScope = readScope;
        req.permissionFullProjectScope = await getAuthorizedFullProjectScope(req, "audit", { module: "cars", action: "select" });
        next();
      })(req, res, next);
    }
    // This single mutation uses the Audit Program Manager marker, not create/edit.
    if (path === "/programmes" && req.method === "PATCH" && /\/programmes\/[^/]+\/team-leads\/?(?:\?|$)/.test(req.originalUrl)) return next();
    // Withdrawal is an owner action, not an approval or a general editing grant.
    if (path === "/programmes" && req.method === "POST" && /^\/[^/]+\/withdraw\/?$/.test(req.path)) {
      return requirePermission("audit", "schedules", "select")(req, res, next);
    }
    const programmeCreate = path === "/programmes" && req.method === "POST" && req.path === "/";
    // The Audit role editor stores "Create / edit schedules" as data_entry.
    // Honor it only on the schedule create/update endpoints, not programme,
    // approval, feasibility or delete mutations that also live under schedules.
    const scheduleWrite = path === "/schedules" && (
      (req.method === "POST" && req.path === "/")
      || (req.method === "PUT" && /^\/[^/]+\/?$/.test(req.path))
    );
    const targetModule = path === "/audits" && /^\/[^/]+\/(finding-items|checklist\/[^/]+\/action-taker)(?:\/|$)/.test(req.path) ? "findings"
      : path === "/schedules" && /^\/[^/]+\/feasibility\/?$/.test(req.path) ? "plans"
      : path === "/findings" && /^\/[^/]+\/cars\/?$/.test(req.path) ? "cars" : module;
    return requirePermission("audit", targetModule, req.method === "GET" ? "select" : "full", {
      allowAuditScheduleDataEntry: scheduleWrite,
      allowAuditProgrammeCreate: programmeCreate,
    })(req, res, () => auditExportGuard(module)(req, res, next));
  });
}
function auditExportGuard(module: string) {
  return asyncHandler(async (req, _res, next) => {
    const isAttendance = module === "audits" && /^\/[^/]+\/attendance-register\.docx\/?$/i.test(req.path);
    const isExport = (req.method === "HEAD" && isAttendance) || req.method === "GET" && (
      req.path.endsWith("/report.pdf") || req.path.endsWith("/report.docx") || req.path.endsWith("/report/pdf") || req.path.endsWith("/report/pptx")
      || isAttendance
      || (module === "plans" && /^\/[^/]+\/report\/?$/.test(req.path))
      || String(req.query.format ?? "").toLowerCase() === "csv"
      || req.accepts(["json", "text/csv"]) === "text/csv"
    );
    if (!isExport || req.permissionAdminBypass) return next();
    const exportScope = await getAuthorizedProjectScope(req, "audit", { module, action: "select", operation: "export" });
    const intersect = intersectAuditScopes;
    const readScope = req.permissionProjectScope ?? { unrestricted: false, projectIds: [] };
    const scope = intersect(readScope, exportScope);
    if (!scope.unrestricted && !scope.projectIds.length && !scope.processAuditsAllowed && !scope.allDepartmentsAllowed && !scope.departmentIds?.length) throw new HttpError(403, "Export is not permitted for your role in this scope");
    req.permissionProjectScope = scope;
    req.permissionFullProjectScope = intersect(req.permissionFullProjectScope ?? { unrestricted: false, projectIds: [] }, exportScope);
    next();
  });
}
const auditEvidenceModules: Record<string, string> = {
  audit_schedule: "schedules",
  audit: "audits", audit_execution: "audits",
  audit_finding: "findings", finding: "findings",
  corrective_action_report: "cars", car: "cars",
};
router.use("/evidence", asyncHandler(async (req, res, next) => {
  let category = typeof req.body?.category === "string" ? req.body.category : null;
  let recordType = typeof req.body?.recordType === "string" ? req.body.recordType
    : typeof req.query.recordType === "string" ? req.query.recordType : null;
  if (!recordType) {
    const evidenceId = req.path.split("/").filter(Boolean)[0];
    const [stored] = evidenceId ? await db.select({ recordType: auditEvidenceFiles.recordType, category: auditEvidenceFiles.category }).from(auditEvidenceFiles).where(and(
      eq(auditEvidenceFiles.id, evidenceId), eq(auditEvidenceFiles.organizationId, req.currentUser!.organizationId), isNull(auditEvidenceFiles.deletedAt),
    )).limit(1) : [];
    recordType = stored?.recordType ?? null;
    category = stored?.category ?? null;
  }
  const module = recordType === "audit" && category === "finding_evidence" ? "findings" : recordType ? auditEvidenceModules[recordType] : null;
  if (!module) throw new HttpError(422, "Unsupported audit evidence record type");
  await requirePermission("audit", module, req.method === "GET" ? "select" : "full", {
    allowAuditScheduleDataEntry: recordType === "audit_schedule" && (
      (req.method === "POST" && req.path === "/")
      || (req.method === "PUT" && /^\/[^/]+\/confirm\/?$/.test(req.path))
    ),
  })(req, res, next);
}));
router.use(asyncHandler(async (req, _res, next) => {
  // Process scope comes from the selected Plan, not an empty project UUID.
  if (req.method !== "GET" && /^\/audits(?:\/|$)/.test(req.path) && req.body?.projectId === "") req.body.projectId = null;
  if (req.method !== "GET" && typeof req.body?.projectId === "string") {
    await assertProjectInOrg(db, actor(req).organizationId, req.body.projectId);
    await assertProjectAccess(req, req.body.projectId);
  }
  next();
}));

type AnyRow = Record<string, any>;
const active = (table: AnyRow, organizationId: string) =>
  and(eq(table.organizationId, organizationId), isNull(table.deletedAt));
const actor = (req: Request) => req.currentUser!;
const body = <T>(schema: { safeParse: (value: unknown) => any }, req: Request): T => {
  const result = schema.safeParse(req.body);
  if (!result.success) throw new HttpError(422, result.error.issues.map((i: any) => {
    if (i.path?.includes("heldAt")) {
      const kind = i.path.includes("closingMeeting") || req.path?.endsWith("/closing-meeting") ? "Closing Meeting"
        : i.path.includes("openingMeeting") || req.path?.endsWith("/opening-meeting") ? "Opening meeting" : null;
      if (kind) return `${kind} Held at: enter a valid date and time.`;
    }
    return i.message;
  }).join("; "));
  return result.data as T;
};
const auditLog = (req: Request, action: string, entityType: string, entityId: string, before?: AnyRow, after?: AnyRow, database: typeof db = db) =>
  writeAuditLog(database, "audit", {
    organizationId: actor(req).organizationId, actorId: actor(req).id, action, entityType, entityId,
    before, after: ["audit_programme", "audit_schedule", "evidence"].includes(entityType)
      ? { ...after, _auditContext: {
        actorName: actor(req).fullName, requestId: String(req.id ?? ""),
        reason: typeof req.body?.comments === "string" ? req.body.comments
          : typeof req.body?.feedback === "string" ? req.body.feedback : null,
      }, ...(req.auditDelegatedFor ? { _delegatedForId: req.auditDelegatedFor } : {}) }
      : req.auditDelegatedFor ? { ...after, _delegatedForId: req.auditDelegatedFor } : after, ipAddress: req.ip,
  }, { dispatch: database === db && !(["audit_programme", "audit_schedule"].includes(entityType) && ["submit", "resubmit", "approve"].includes(action)) });
async function assertAuditUserManagementScope(req: Request, userId: string) {
  if (req.permissionAdminBypass || userId === actor(req).id) return;
  const assignments = await db.select({
    projectIds: auditUserWorkspaceRoles.projectIds,
    businessUnitIds: auditUserWorkspaceRoles.businessUnitIds,
    departmentIds: auditUserWorkspaceRoles.departmentIds,
  }).from(auditUserWorkspaceRoles).where(and(
    eq(auditUserWorkspaceRoles.organizationId, actor(req).organizationId),
    eq(auditUserWorkspaceRoles.userId, userId),
    isNull(auditUserWorkspaceRoles.deletedAt),
  ));
  if (!assignments.some(assignment => canManageAssignmentScope(req, assignment.projectIds, assignment.businessUnitIds, assignment.departmentIds))) {
    throw new HttpError(403, "You do not have access to manage this user's Audit profile");
  }
}

const MAX_SIGNATURE_DIMENSION = 4096;
const MAX_SIGNATURE_PIXELS = 16_000_000;
function assertImageDimensions(width: number, height: number) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1
    || width > MAX_SIGNATURE_DIMENSION || height > MAX_SIGNATURE_DIMENSION
    || width * height > MAX_SIGNATURE_PIXELS) {
    throw new HttpError(422, "Signature image dimensions are invalid or too large");
  }
}
function readWebpDimensions(bytes: Buffer) {
  if (bytes.length < 26 || bytes.toString("ascii", 0, 4) !== "RIFF"
    || bytes.toString("ascii", 8, 12) !== "WEBP" || bytes.readUInt32LE(4) + 8 !== bytes.length) {
    throw new HttpError(422, "Signature image bytes do not match the declared MIME type");
  }
  let offset = 12;
  let dimensions: { width: number; height: number } | null = null;
  let validFrame = false;
  while (offset + 8 <= bytes.length) {
    const type = bytes.toString("ascii", offset, offset + 4);
    const size = bytes.readUInt32LE(offset + 4);
    const start = offset + 8;
    const end = start + size;
    if (end > bytes.length) throw new HttpError(422, "Signature image is malformed");
    if (type === "VP8 " && size >= 10 && bytes[start + 3] === 0x9d
      && bytes[start + 4] === 0x01 && bytes[start + 5] === 0x2a) {
      dimensions = { width: bytes.readUInt16LE(start + 6) & 0x3fff, height: bytes.readUInt16LE(start + 8) & 0x3fff };
      validFrame = true;
    } else if (type === "VP8L" && size >= 5 && bytes[start] === 0x2f) {
      const b1 = bytes[start + 1]!, b2 = bytes[start + 2]!, b3 = bytes[start + 3]!, b4 = bytes[start + 4]!;
      dimensions = { width: 1 + b1 + ((b2 & 0x3f) << 8), height: 1 + ((b2 >> 6) | (b3 << 2) | ((b4 & 0x0f) << 10)) };
      validFrame = true;
    }
    offset = end + (size & 1);
  }
  if (offset !== bytes.length || !validFrame || !dimensions) throw new HttpError(422, "Signature image is malformed");
  assertImageDimensions(dimensions.width, dimensions.height);
}
async function validateSignatureImage(bytes: Buffer, mimeType: string) {
  try {
    if (mimeType === "image/webp") {
      readWebpDimensions(bytes);
      return;
    }
    const document = await PDFDocument.create();
    const image = mimeType === "image/png" ? await document.embedPng(bytes) : await document.embedJpg(bytes);
    assertImageDimensions(image.width, image.height);
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(422, "Signature must be a valid PNG, JPEG or WebP image");
  }
}
const dateOnly = (value: Date | string | null | undefined) => value ? new Date(value).toISOString().slice(0, 10) : null;
const parseJson = <T>(value: string | null | undefined, fallback: T): T => {
  if (!value) return fallback;
  try { return JSON.parse(value) as T; } catch { return fallback; }
};
const csv = (res: Response, name: string, rows: AnyRow[]) => {
  const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const escape = (value: unknown) => `"${String(value ?? "").replaceAll("\"", "\"\"")}"`;
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${name}.csv"`);
  res.send([keys.map(escape).join(","), ...rows.map((row) => {
    const formatted = formatPresentationData(row);
    return keys.map((key) => escape(typeof formatted[key] === "object" ? JSON.stringify(formatted[key]) : formatted[key])).join(",");
  })].join("\n"));
};
const maybeCsv = (req: Request, res: Response, name: string, rows: AnyRow[]) => {
  if (String(req.query.format ?? "").toLowerCase() === "csv" || req.accepts(["json", "text/csv"]) === "text/csv") {
    csv(res, name, rows);
    return true;
  }
  return false;
};

type ScheduleMeta = {
  activityRoleAssignments?: ActivityRoleAssignment[];
  programme?: boolean; parentId?: string | null; fromDate?: string; toDate?: string;
  lastApprovedAt?: string;
  postApprovalAddition?: AuditPostApprovalAddition | null;
  teamLeadIds?: string[];
  approvalRoles?: Array<{ id: string; name: string }>; approvalIndex?: number;
  autoPromotedChildIds?: string[];
  submissionToken?: string;
  beforeSubmission?: { workflowState: "draft" | "sent_back"; reviewComments?: string | null };
  submissionReference?: string; submissionFrom?: string; submissionTo?: string;
  submissionDate?: string;
  submissionSubject?: string; submissionMailBody?: string;
  submissionUserId?: string; approvalParticipantIds?: string[];
  projectIds?: string[]; auditTypes?: string[]; plannedStartDate?: string;
  plannedEndDate?: string; reviewComments?: string | null;
  auditCategory?: string; departmentProject?: string; location?: string;
  gpsLat?: number | null; gpsLng?: number | null;
  processProductOwner?: string; qaqcReference?: string; auditNumber?: string;
  auditNumberScope?: string; auditNumberYear?: number; auditNumberSequence?: number;
  auditNumberHistory?: Array<{ scope: string; year: number; sequence: number }>;
  qaqcReferenceYear?: number; qaqcReferenceSequence?: number;
  qaqcScope?: string; qaqcClauses?: string; remarks?: string | null;
  l1Name?: string; l1ReviewStatus?: string; l1ReviewComments?: string | null; l1Attachments?: string[];
  l2Name?: string; l2ReviewStatus?: string; l2ReviewComments?: string | null; l2Attachments?: string[];
  memoDescription?: string; memoCirculation?: string;
  memoDirectorSnapshots?: AuditDirectorSnapshot[];
  originalPlannedStartDate?: string | null;
  originalPlannedEndDate?: string | null;
  feasibilityDecision?: "cancelled" | "reschedule" | null;
  feasibilityFeedback?: string | null;
  feasibilityRecordedAt?: string | null;
};
const PROCESS_AUDIT_TYPE = "Quality Internal Process Audit";
const processPlansByRequest = new WeakMap<Request, Map<EffectiveProjectScope, Promise<string[]>>>();
const departmentsByRequest = new WeakMap<Request, ReturnType<typeof roleDepartments>>();
async function processScheduleAllowed(req: Request, row: AnyRow, scope?: EffectiveProjectScope) {
  if (!isProcessAuditSchedule(row)) return false;
  const authorized = scope ?? await getAuthorizedProjectScope(req, "audit");
  let departments = departmentsByRequest.get(req);
  if (!departments) { departments = roleDepartments(actor(req).organizationId); departmentsByRequest.set(req, departments); }
  return processDepartmentAllowed(authorized, auditDepartmentId(scheduleMeta(row).departmentProject, await departments));
}
async function processPlanCondition(req: Request, planId: AnyPgColumn, scope: EffectiveProjectScope) {
  let cache = processPlansByRequest.get(req);
  if (!cache) { cache = new Map(); processPlansByRequest.set(req, cache); }
  let ids = cache.get(scope);
  if (!ids) {
    ids = (async () => {
      const schedules = await db.select({ id: auditSchedules.id, status: auditSchedules.status })
        .from(auditSchedules).where(active(auditSchedules, actor(req).organizationId));
      // Use the same safe legacy JSON parser as detail authorization. Never cast
      // arbitrary historical status text to JSON in a database WHERE clause.
      const scheduleIds = (await Promise.all(schedules.map(async row => await processScheduleAllowed(req, row, scope) ? row.id : null))).filter((id): id is string => !!id);
      if (!scheduleIds.length) return [];
      const plans = await db.select({ id: auditPlans.id }).from(auditPlans).where(and(
        active(auditPlans, actor(req).organizationId), inArray(auditPlans.auditScheduleId, scheduleIds),
      ));
      return plans.map(row => row.id);
    })();
    cache.set(scope, ids);
  }
  return inArray(planId, await ids);
}
async function auditProjectCondition(req: Request, scope: EffectiveProjectScope) {
  if (scope.unrestricted) return undefined;
  return or(inArray(audits.projectId, scope.projectIds),
    and(isNull(audits.projectId), await processPlanCondition(req, audits.auditPlanId, scope)));
}
const PRODUCT_AUDIT_TYPE = "Quality Internal Product Audit";
const isProcessAuditSchedule = (row: AnyRow) => scheduleMeta(row).auditTypes?.includes(PROCESS_AUDIT_TYPE) ?? false;
const scheduleMeta = (row: AnyRow): ScheduleMeta => parseJson(row.status, {});
const isProgramme = (row: AnyRow) => Boolean(scheduleMeta(row).programme);
async function isProcessScheduleId(req: Request, scheduleId: string | null | undefined, scope?: EffectiveProjectScope) {
  if (!scheduleId) return false;
  const [schedule] = await db.select({ status: auditSchedules.status }).from(auditSchedules).where(and(
    active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, scheduleId),
  ));
  return schedule ? processScheduleAllowed(req, schedule, scope) : false;
}
async function isProcessPlanId(req: Request, planId: string | null | undefined, scope?: EffectiveProjectScope) {
  if (!planId) return false;
  const [plan] = await db.select({ scheduleId: auditPlans.auditScheduleId }).from(auditPlans).where(and(
    active(auditPlans, actor(req).organizationId), eq(auditPlans.id, planId),
  ));
  return isProcessScheduleId(req, plan?.scheduleId, scope);
}
async function planDepartmentId(req: Request, planId: string | null | undefined) {
  if (!planId) return null;
  const [row] = await db.select({ status: auditSchedules.status }).from(auditPlans)
    .innerJoin(auditSchedules, eq(auditPlans.auditScheduleId, auditSchedules.id))
    .where(and(active(auditPlans, actor(req).organizationId), active(auditSchedules, actor(req).organizationId), eq(auditPlans.id, planId)));
  return row && isProcessAuditSchedule(row)
    ? auditDepartmentId(scheduleMeta(row).departmentProject, await roleDepartments(actor(req).organizationId)) : null;
}
async function assertChildSchedule(row: AnyRow | undefined): Promise<AnyRow> {
  if (!row) throw new HttpError(404, "Audit schedule not found");
  if (isProgramme(row)) throw new HttpError(404, "Audit programme is not a child schedule");
  return row;
}
async function assertValidParent(organizationId: string, parentId: unknown) {
  if (parentId == null || parentId === "") return null;
  if (parentId === "legacy") throw new HttpError(422, "Legacy schedules cannot be assigned to a programme");
  const [parent] = await db.select().from(auditSchedules).where(and(
    active(auditSchedules, organizationId), eq(auditSchedules.id, String(parentId)),
  ));
  if (!parent || !isProgramme(parent)) throw new HttpError(422, "parentId must identify an active audit programme");
  return parent.id;
}
async function scheduleInScope(req: Request, row: AnyRow): Promise<boolean> {
  if (isProgramme(row)) {
    if (req.permissionAdminBypass || row.ownerId === actor(req).id) return true;
    return (await programmeChildren(req, row.id)).length > 0;
  }
  const scope = await getAuthorizedProjectScope(req, "audit");
  if (scope.unrestricted) return true;
  const ids = scheduleMeta(row).projectIds ?? (row.projectId ? [row.projectId] : []);
  if (ids.length === 0 && isProcessAuditSchedule(row)) return processScheduleAllowed(req, row, scope);
  return ids.length > 0 && ids.every((id) => scope.projectIds.includes(id));
}
async function assertAuditProject(req: Request, projectId: string | null | undefined, processPlanId?: string | null) {
  if (req.permissionAdminBypass) return;
  const scope = await getAuthorizedProjectScope(req, "audit");
  if (!projectId) {
    if (!scope.unrestricted && !await isProcessPlanId(req, processPlanId, scope)) {
      throw new HttpError(403, "You do not have access to this Audit department or its source Process schedule");
    }
    return;
  }
  if (!scope.unrestricted && !scope.projectIds.includes(projectId)) throw new HttpError(403, "You do not have access to this project");
}

async function assertAuditRecordAccess(req: Request, recordType: string, recordId: string) {
  let projectId: string | null | undefined;
  if (recordType === "audit_schedule") {
    const [row] = await db.select().from(auditSchedules)
      .where(and(active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, recordId)));
    await assertChildSchedule(row);
    if (!await scheduleInScope(req, row)) throw new HttpError(403, "You do not have access to this project");
    return;
  } else if (recordType === "audit" || recordType === "audit_execution") {
    const [row] = await db.select({ projectId: audits.projectId, planId: audits.auditPlanId, status: audits.status }).from(audits)
      .where(and(active(audits, actor(req).organizationId), eq(audits.id, recordId)));
    projectId = row?.projectId;
    if (row && !["GET", "HEAD", "OPTIONS"].includes(req.method) && /\/evidence(?:\/|$)/.test(req.originalUrl.split("?")[0])) assertAuditReportEditable(row);
    // Internal Process audits are department-scoped, not project-scoped. Match
    // the parent-chain check already used for /audits/:id detail routes.
    if (row && !projectId && await isProcessPlanId(req, row.planId)) return;
  } else if (recordType === "audit_finding" || recordType === "finding") {
    const [row] = await db.select({ projectId: audits.projectId, planId: audits.auditPlanId, status: audits.status }).from(auditFindings)
      .innerJoin(audits, eq(auditFindings.auditId, audits.id))
      .where(and(eq(auditFindings.id, recordId), active(auditFindings, actor(req).organizationId), isNull(audits.deletedAt)));
    projectId = row?.projectId;
    if (row && !["GET", "HEAD", "OPTIONS"].includes(req.method) && /\/evidence(?:\/|$)/.test(req.originalUrl.split("?")[0])) assertAuditReportEditable(row);
    if (row && !projectId && await isProcessPlanId(req, row.planId)) return;
  } else if (recordType === "corrective_action_report" || recordType === "car") {
    const [row] = await db.select({ projectId: audits.projectId, planId: audits.auditPlanId }).from(correctiveActionReports)
      .innerJoin(auditFindings, eq(correctiveActionReports.auditFindingId, auditFindings.id))
      .innerJoin(audits, eq(auditFindings.auditId, audits.id))
      .where(and(
        eq(correctiveActionReports.id, recordId),
        active(correctiveActionReports, actor(req).organizationId),
        eq(auditFindings.organizationId, actor(req).organizationId),
        isNull(auditFindings.deletedAt),
        eq(audits.organizationId, actor(req).organizationId),
        isNull(audits.deletedAt),
      ));
    projectId = row?.projectId;
    if (!projectId && row?.planId && await isProcessPlanId(req, row.planId)) {
      // The detail route has already passed the router-wide parent-chain scope guard.
      // That guard explicitly permits scoped process-audit records without project IDs.
      if (req.path === `/cars/${recordId}`) return;
      const scope = await getAuthorizedProjectScope(req, "audit");
      if (scope.unrestricted || scope.projectIds.length > 0 || scope.processAuditsAllowed || scope.allDepartmentsAllowed || scope.departmentIds?.length) return;
      throw new HttpError(403, "You do not have access to this project");
    }
  } else {
    throw new HttpError(422, "Unsupported audit evidence record type");
  }
  if (!projectId) throw new HttpError(404, "Audit evidence record not found");
  await assertAuditProject(req, projectId);
}

// Resolve the project through audit's parent chain before every detail,
// workflow, evidence, and export operation. This keeps authorization intact
// even where the child table does not store a project column.
router.use(asyncHandler(async (req, _res, next) => {
  // This read-only endpoint checks kind, tenancy and scope against retained
  // rows itself, allowing authorized access to a deleted child's history.
  if (req.method === "GET" && /^\/schedules\/[^/]+\/activity$/.test(req.path)) return next();
  const match = /^\/(schedules|plans|audits|findings|cars)(?:\/([^/]+))?/i.exec(req.path);
  let projectIds: string[] = [];
  let recordFound = false;
  let allowProjectless = false;
  const id = match?.[2];
  const routeType = match?.[1]?.toLowerCase();
  if (routeType === "schedules" && id) {
    const [row] = await db.select().from(auditSchedules).where(and(active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, id)));
    if (row) {
      if (isProgramme(row)) throw new HttpError(404, "Audit programme is not a child schedule");
      recordFound = true; projectIds = scheduleMeta(row).projectIds ?? (row.projectId ? [row.projectId] : []);
      allowProjectless = await processScheduleAllowed(req, row);
    }
  } else if (routeType === "plans" && id) {
    const [row] = await db.select({ projectId: auditPlans.projectId, scheduleId: auditPlans.auditScheduleId }).from(auditPlans).where(and(active(auditPlans, actor(req).organizationId), eq(auditPlans.id, id)));
    if (row) { recordFound = true; if (row.projectId) projectIds = [row.projectId]; else allowProjectless = await isProcessScheduleId(req, row.scheduleId); }
  } else if (routeType === "audits" && id) {
    const [row] = await db.select({ projectId: audits.projectId, planId: audits.auditPlanId }).from(audits).where(and(active(audits, actor(req).organizationId), eq(audits.id, id)));
    if (row) { recordFound = true; if (row.projectId) projectIds = [row.projectId]; else allowProjectless = await isProcessPlanId(req, row.planId); }
  } else if (routeType === "findings" && id) {
    const [row] = await db.select({ projectId: audits.projectId, planId: audits.auditPlanId }).from(auditFindings)
      .innerJoin(audits, eq(auditFindings.auditId, audits.id))
      .where(and(eq(auditFindings.id, id), eq(audits.organizationId, actor(req).organizationId), isNull(auditFindings.deletedAt)));
    if (row) { recordFound = true; if (row.projectId) projectIds = [row.projectId]; else allowProjectless = await isProcessPlanId(req, row.planId); }
  } else if (routeType === "cars" && id) {
    const [row] = await db.select({ projectId: audits.projectId, planId: audits.auditPlanId }).from(correctiveActionReports)
      .innerJoin(auditFindings, eq(correctiveActionReports.auditFindingId, auditFindings.id))
      .innerJoin(audits, eq(auditFindings.auditId, audits.id))
      .where(and(
        eq(correctiveActionReports.id, id),
        eq(correctiveActionReports.organizationId, actor(req).organizationId),
        isNull(correctiveActionReports.deletedAt),
        eq(auditFindings.organizationId, actor(req).organizationId),
        isNull(auditFindings.deletedAt),
        eq(audits.organizationId, actor(req).organizationId),
        isNull(audits.deletedAt),
      ));
    if (row) { recordFound = true; if (row.projectId) projectIds = [row.projectId]; else allowProjectless = await isProcessPlanId(req, row.planId); }
  }
  if (recordFound) {
    const scope = await getAuthorizedProjectScope(req, "audit");
    if (!scope.unrestricted && ((!projectIds.length && !allowProjectless) || projectIds.some((projectId) => !scope.projectIds.includes(projectId)))) {
      throw new HttpError(403, "You do not have access to this project");
    }
  }
  next();
}));
const scheduleDto = (row: AnyRow, canReview = false, hasPlan = false, teamLeadIds: string[] | null = null, historicalAddition?: AuditPostApprovalAddition) => {
  const meta = scheduleMeta(row);
  const currentApprovalRole = row.workflowState === "submitted"
    ? (meta.approvalRoles ?? [])[meta.approvalIndex ?? 0]?.name ?? null
    : null;
  return {
    id: row.id, parentId: meta.parentId ?? null, teamLeadIds, year: row.year, title: row.title, projectIds: meta.projectIds ?? (row.projectId ? [row.projectId] : []),
    activityRoleAssignments: meta.activityRoleAssignments ?? [],
    auditTypes: meta.auditTypes ?? [], plannedStartDate: new Date(meta.plannedStartDate ?? `${row.year}-01-01`),
    plannedEndDate: new Date(meta.plannedEndDate ?? `${row.year}-12-31`), ownerId: row.ownerId ?? undefined,
    workflowState: ({ draft: "Draft", submitted: "Submitted", approved: "Approved", sent_back: "Sent Back" } as AnyRow)[row.workflowState] ?? "Draft",
    reviewComments: meta.reviewComments ?? null,
    auditCategory: meta.auditCategory ?? "", departmentProject: meta.departmentProject ?? "",
    location: meta.location ?? "", processProductOwner: meta.processProductOwner ?? "",
    gpsLat: meta.gpsLat ?? null, gpsLng: meta.gpsLng ?? null,
    qaqcReference: meta.qaqcReference ?? "", auditNumber: meta.auditNumber ?? "",
    qaqcScope: meta.qaqcScope ?? "System and Process audits against ISO 9001:2015",
    qaqcClauses: meta.qaqcClauses ?? "ISO 9001 — All clauses", remarks: meta.remarks ?? null,
    l1Name: meta.l1Name ?? "", l1ReviewStatus: meta.l1ReviewStatus ?? "Pending",
    l1ReviewComments: meta.l1ReviewComments ?? null, l1Attachments: meta.l1Attachments ?? [],
    l2Name: meta.l2Name ?? "", l2ReviewStatus: meta.l2ReviewStatus ?? "Pending",
    l2ReviewComments: meta.l2ReviewComments ?? null, l2Attachments: meta.l2Attachments ?? [],
    memoDescription: meta.memoDescription ?? "", memoCirculation: meta.memoCirculation ?? "",
    feasibilityDecision: meta.feasibilityDecision ?? null,
    feasibilityFeedback: meta.feasibilityFeedback ?? null,
    feasibilityRecordedAt: meta.feasibilityRecordedAt ?? null,
    currentApprovalRole, approvalRoles: (meta.approvalRoles ?? []).map(role => role.name), canReview, hasPlan,
    postApprovalAddition: meta.postApprovalAddition ?? historicalAddition,
  };
};
const scheduleValues = (data: AnyRow) => ({
  id: data.id, year: data.year, title: data.title, projectId: data.projectIds[0] ?? null,
  ownerId: data.ownerId || null,
  workflowState: ({ Draft: "draft", Submitted: "submitted", Approved: "approved", "Sent Back": "sent_back", Deleted: "deleted" } as AnyRow)[data.workflowState],
  status: JSON.stringify({
    parentId: data.parentId ?? null,
    activityRoleAssignments: data.activityRoleAssignments ?? [],
    projectIds: data.projectIds, auditTypes: data.auditTypes ?? [], plannedStartDate: dateOnly(data.plannedStartDate),
    plannedEndDate: dateOnly(data.plannedEndDate), reviewComments: data.reviewComments ?? null,
    auditCategory: data.auditCategory, departmentProject: data.departmentProject, location: data.location,
    gpsLat: data.gpsLat ?? null, gpsLng: data.gpsLng ?? null,
    processProductOwner: data.processProductOwner, qaqcReference: data.qaqcReference, auditNumber: data.auditNumber,
    feasibilityDecision: data.feasibilityDecision ?? null,
    feasibilityFeedback: data.feasibilityFeedback ?? null,
    feasibilityRecordedAt: data.feasibilityRecordedAt ?? null,
    qaqcScope: data.qaqcScope, qaqcClauses: data.qaqcClauses, remarks: data.remarks ?? null,
    l1Name: data.l1Name, l1ReviewStatus: data.l1ReviewStatus, l1ReviewComments: data.l1ReviewComments ?? null,
    l1Attachments: data.l1Attachments ?? [], l2Name: data.l2Name, l2ReviewStatus: data.l2ReviewStatus,
    l2ReviewComments: data.l2ReviewComments ?? null, l2Attachments: data.l2Attachments ?? [],
    memoDescription: data.memoDescription, memoCirculation: data.memoCirculation,
  }),
});
const isMatchingScheduleCreate = (row: AnyRow, values: ReturnType<typeof scheduleValues>) =>
  row.year === values.year
  && row.title === values.title
  && row.projectId === values.projectId
  && (row.ownerId ?? null) === (values.ownerId ?? null)
  && row.workflowState === values.workflowState
  && isDeepStrictEqual(parseJson(row.status, row.status), parseJson(values.status, values.status));

/** Validate schedule fields against audit-scope master data; blank values are allowed (field controls govern requiredness). */
async function assertScheduleLovs(organizationId: string, data: AnyRow, legacy?: ScheduleMeta) {
  const ownerName = typeof data.processProductOwner === "string" ? data.processProductOwner.trim() : "";
  if (ownerName && ownerName !== legacy?.processProductOwner?.trim()) {
    const ctx = await participantContext(organizationId, data);
    const hasScopeTarget = ctx.process ? Boolean(ctx.departmentId) : ctx.projectIds.length > 0;
    const eligibleOwners = await auditUsersWithMarker(
      organizationId,
      "product_process_owner",
      hasScopeTarget ? ctx : undefined,
    );
    if (!eligibleOwners.some(user => user.fullName === ownerName)) {
      throw new HttpError(
        422,
        hasScopeTarget
          ? "Select an active Audit user with Product / Process Owner authorization linked to this project/department or organization-wide"
          : "Select an active Audit user with Product / Process Owner authorization",
      );
    }
  }
  data.processProductOwner = ownerName;
  const checks: Array<[string, unknown, string | null | undefined]> = [];
  if ((data.auditTypes ?? []).includes(PROCESS_AUDIT_TYPE)) {
    checks.push(["departments", data.departmentProject, legacy?.departmentProject]);
  }
  for (const [group, value, legacyValue] of checks) {
    if (typeof value === "string" && value.trim()) {
      await assertLovValue(db, organizationId, group, value, { allowLegacy: legacyValue });
    }
  }
}

/** Enforce category/type metadata only after at least one active category defines a mapping. */
async function assertScheduleCategoryTypes(
  organizationId: string,
  category: string,
  auditTypes: string[],
  previous?: ScheduleMeta,
) {
  const previousTypes = previous?.auditTypes ?? [];
  const sortedPreviousTypes = [...previousTypes].sort();
  const unchangedTypes = auditTypes.length === previousTypes.length
    && [...auditTypes].sort().every((value, index) => value === sortedPreviousTypes[index]);
  if (previous?.auditCategory === category && unchangedTypes) return;

  for (const type of auditTypes) {
    const allowed = standardAuditCategories(type);
    if (allowed && !allowed.includes(category.trim().toLowerCase())) {
      throw new HttpError(422, `Audit category "${category}" is not allowed for "${type}". Select ${allowed.join(", ")}.`);
    }
  }
  const configurableTypes = auditTypes.filter(type => !standardAuditCategories(type));
  if (!configurableTypes.length) return;

  const categoryRows = await db.select({
    value: masterDataValues.value,
    metadata: masterDataValues.metadata,
  }).from(masterDataValues)
    .innerJoin(masterDataGroups, eq(masterDataGroups.id, masterDataValues.groupId))
    .where(and(
      eq(masterDataGroups.organizationId, organizationId),
      eq(masterDataGroups.code, "audit_categories"),
      eq(masterDataGroups.status, "active"),
      isNull(masterDataGroups.deletedAt),
      eq(masterDataValues.organizationId, organizationId),
      eq(masterDataValues.active, true),
      eq(masterDataValues.status, "active"),
      isNull(masterDataValues.deletedAt),
    ));
  const mappings = new Map(categoryRows.map(row => {
    const configured = row.metadata.auditTypeValues;
    const values = Array.isArray(configured)
      ? configured.filter((value): value is string => typeof value === "string" && value.length > 0)
      : [];
    return [row.value, values];
  }));
  if (![...mappings.values()].some(values => values.length > 0)) return;

  const allowedTypes = mappings.get(category) ?? [];
  const incompatible = configurableTypes.filter(value => !allowedTypes.includes(value));
  if (incompatible.length) {
    throw new HttpError(422, `Audit category "${category}" is not configured for selected audit type(s): ${incompatible.join(", ")}`);
  }
}

/** Business rule: the To date may not be before the From date. Inputs may be ISO strings or zod-coerced Dates. */
function assertScheduleDates(data: AnyRow) {
  const from = data.plannedStartDate ? new Date(data.plannedStartDate) : null;
  const to = data.plannedEndDate ? new Date(data.plannedEndDate) : null;
  if (from && to && !Number.isNaN(from.getTime()) && !Number.isNaN(to.getTime()) && to.getTime() < from.getTime()) {
    throw new HttpError(422, "To Date must be on or after From Date");
  }
}

async function assertScheduleParentDates(organizationId: string, parentId: unknown, data: AnyRow) {
  if (!parentId || parentId === "legacy") return;
  const parent = await assertValidParent(organizationId, parentId);
  if (!parent) return;
  const [row] = await db.select().from(auditSchedules).where(and(
    active(auditSchedules, organizationId), eq(auditSchedules.id, parent),
  ));
  if (!row) return;
  const meta = scheduleMeta(row);
  const start = dateOnly(data.plannedStartDate);
  const end = dateOnly(data.plannedEndDate);
  const parentStart = meta.fromDate?.slice(0, 10);
  const parentEnd = meta.toDate?.slice(0, 10);
  if (start && parentStart && start < parentStart) {
    throw new HttpError(422, `From Date must be on or after the Audit Schedule start date (${formatDate(parentStart)})`);
  }
  if (start && parentEnd && start > parentEnd) {
    throw new HttpError(422, `From Date must be on or before the Audit Schedule end date (${formatDate(parentEnd)})`);
  }
  if (end && parentStart && end < parentStart) {
    throw new HttpError(422, `To Date must be on or after the Audit Schedule start date (${formatDate(parentStart)})`);
  }
  if (end && parentEnd && end > parentEnd) {
    throw new HttpError(422, `To Date must be on or before the Audit Schedule end date (${formatDate(parentEnd)})`);
  }
}

const programmeSubmissionToken = (row: AnyRow): string => {
  const meta = scheduleMeta(row);
  return meta.submissionToken ?? meta.submissionDate ?? new Date(row.updatedAt).toISOString();
};

const programmeDto = (row: AnyRow, childCount = 0) => {
  const meta = scheduleMeta(row);
  const roles = meta.approvalRoles ?? [];
  return {
    id: row.id, title: row.title, teamLeadIds: meta.teamLeadIds ?? [], fromDate: meta.fromDate ?? `${row.year}-01-01`,
    toDate: meta.toDate ?? `${row.year}-12-31`,
    workflowState: ({ draft: "Draft", submitted: "Submitted", approved: "Approved", sent_back: "Sent Back" } as AnyRow)[row.workflowState] ?? "Draft",
    childCount, ownerId: row.ownerId ?? null,
    currentApprovalRole: row.workflowState === "submitted" ? roles[meta.approvalIndex ?? 0]?.name ?? null : null,
    approvalRoles: roles.map(role => role.name),
    submissionReference: meta.submissionReference ?? null,
    submissionFrom: meta.submissionFrom ?? null,
    submissionTo: meta.submissionTo ?? null,
    submissionSubject: meta.submissionSubject ?? null,
    submissionMailBody: meta.submissionMailBody ?? null,
    submissionToken: row.workflowState === "submitted" ? programmeSubmissionToken(row) : null,
  };
};

function programmeSubmissionMemo(meta: ScheduleMeta) {
  const headings = [
    meta.submissionReference && `Reference: ${meta.submissionReference}`,
    meta.submissionFrom && `From: ${meta.submissionFrom}`,
    meta.submissionTo && `To: ${meta.submissionTo}`,
    meta.submissionSubject && `Subject: ${meta.submissionSubject}`,
  ].filter((line): line is string => Boolean(line));
  return [...headings, "", meta.submissionMailBody ?? ""].join("\n");
}

async function programmeChildren(req: Request, parentId: string): Promise<AnyRow[]> {
  const rows = await db.select().from(auditSchedules).where(active(auditSchedules, actor(req).organizationId));
  const candidates = rows.filter(row => {
    const meta = scheduleMeta(row);
    return !meta.programme && (parentId === "legacy" ? !meta.parentId : meta.parentId === parentId);
  });
  const [parent] = parentId === "legacy" ? [] : rows.filter(row => row.id === parentId && isProgramme(row));
  if (parent && (req.permissionAdminBypass || parent.ownerId === actor(req).id)) return candidates;
  return (await Promise.all(candidates.map(async row => (await scheduleInScope(req, row)) ? row : null))).filter(Boolean) as AnyRow[];
}

async function assertProgrammeMutationAccess(req: Request, parent: AnyRow, childRows?: AnyRow[]) {
  if (req.permissionAdminBypass) return;
  const children = childRows ?? (await db.select().from(auditSchedules).where(active(auditSchedules, actor(req).organizationId)))
    .filter(row => !isProgramme(row) && scheduleMeta(row).parentId === parent.id);
  const visible = await Promise.all(children.map(row => scheduleInScope(req, row)));
  if (visible.some(inScope => !inScope)) throw new HttpError(403, "You do not have access to every child audit in this programme");
}

async function programmeManagementChildren(req: Request, parent: AnyRow) {
  const rows = await db.select().from(auditSchedules).where(active(auditSchedules, actor(req).organizationId));
  return rows.filter(row => !isProgramme(row) && scheduleMeta(row).parentId === parent.id);
}

async function hasProgrammeManagerMarker(req: Request, children: AnyRow[]) {
  const assignments = await db.select({
    projectIds: auditUserWorkspaceRoles.projectIds,
    businessUnitIds: auditUserWorkspaceRoles.businessUnitIds,
    departmentIds: auditUserWorkspaceRoles.departmentIds,
  }).from(auditUserWorkspaceRoles)
    .innerJoin(auditWorkspaceRoles, and(
      eq(auditWorkspaceRoles.id, auditUserWorkspaceRoles.workspaceRoleId),
      eq(auditWorkspaceRoles.organizationId, actor(req).organizationId),
      eq(auditWorkspaceRoles.status, "active"), isNull(auditWorkspaceRoles.deletedAt),
    ))
    .innerJoin(auditWorkspaceRolePermissions, and(
      eq(auditWorkspaceRolePermissions.workspaceRoleId, auditWorkspaceRoles.id),
      eq(auditWorkspaceRolePermissions.organizationId, actor(req).organizationId),
      isNull(auditWorkspaceRolePermissions.deletedAt),
    ))
    .innerJoin(auditPermissions, and(
      eq(auditPermissions.id, auditWorkspaceRolePermissions.permissionId),
      eq(auditPermissions.organizationId, actor(req).organizationId),
      eq(auditPermissions.key, "audit_program_manager"), isNull(auditPermissions.deletedAt),
    ))
    .where(and(
      eq(auditUserWorkspaceRoles.organizationId, actor(req).organizationId),
      eq(auditUserWorkspaceRoles.userId, actor(req).id),
      eq(auditUserWorkspaceRoles.status, "active"), isNull(auditUserWorkspaceRoles.deletedAt),
    ));
  if (!assignments.length) return false;
  if (assignments.some(row => !row.projectIds?.length && !row.businessUnitIds?.length && !row.departmentIds?.length)) return true;
  const allowed = new Set(assignments.flatMap(row => row.projectIds ?? []));
  const departmentIds = new Set(assignments.flatMap(row => row.departmentIds ?? []));
  const departments = await roleDepartments(actor(req).organizationId);
  return children.every(child => {
    const ids = scheduleMeta(child).projectIds ?? (child.projectId ? [child.projectId] : []);
    if (!ids.length && isProcessAuditSchedule(child)) return departmentIds.has(auditDepartmentId(scheduleMeta(child).departmentProject, departments) ?? "");
    return ids.length > 0 && ids.every(id => allowed.has(id));
  });
}

async function canManageProgrammeLeads(req: Request, row: AnyRow, children: AnyRow[]) {
  if (row.workflowState !== "approved" || !await hasProgrammeManagerMarker(req, children)) return false;
  if (req.permissionAdminBypass) return true;
  return (await Promise.all(children.map(child => scheduleInScope(req, child)))).every(Boolean);
}

// Publish applies schema differences but not data migrations. Convert pre-existing
// L1/L2 approval roles once so their next submission uses a stored level.
async function backfillLegacyApprovalLevels(organizationId: string) {
  await db.execute(sql`
    UPDATE app3_audit.workspace_roles AS role
    SET role_authorization_level = substring(role.name from '\\m[Ll]([0-9]{1,9})\\M')::integer
    WHERE role.organization_id = ${organizationId}
      AND role.role_authorization_level IS NULL
      AND role.name ~ '\\m[Ll][0-9]{1,9}\\M'
      AND substring(role.name from '\\m[Ll]([0-9]{1,9})\\M')::bigint BETWEEN 1 AND 2147483647
      AND EXISTS (
        SELECT 1 FROM app3_audit.workspace_role_permissions AS rp
        JOIN app3_audit.permissions AS permission ON permission.id = rp.permission_id
        WHERE rp.workspace_role_id = role.id AND rp.deleted_at IS NULL
          AND permission.deleted_at IS NULL AND rp.grant = 'full'
          AND permission.key IN ('approve_reject', 'schedules.approve_reject', 'schedules')
      )
  `);
}

async function approvalRoleChain(organizationId: string) {
  await backfillLegacyApprovalLevels(organizationId);
  const rows = await db.select({
    id: auditWorkspaceRoles.id, name: auditWorkspaceRoles.name, level: auditWorkspaceRoles.roleAuthorizationLevel, key: auditPermissions.key,
  }).from(auditWorkspaceRoles)
    .innerJoin(auditWorkspaceRolePermissions, and(
      eq(auditWorkspaceRolePermissions.workspaceRoleId, auditWorkspaceRoles.id),
      isNull(auditWorkspaceRolePermissions.deletedAt),
    ))
    .innerJoin(auditPermissions, and(
      eq(auditPermissions.id, auditWorkspaceRolePermissions.permissionId),
      isNull(auditPermissions.deletedAt),
    ))
    .where(and(
      eq(auditWorkspaceRoles.organizationId, organizationId), eq(auditWorkspaceRoles.status, "active"),
      isNull(auditWorkspaceRoles.deletedAt), eq(auditWorkspaceRolePermissions.organizationId, organizationId),
      or(eq(auditPermissions.key, "schedules.approve_reject"), eq(auditPermissions.key, "approve_reject"), eq(auditPermissions.key, "schedules"), eq(auditPermissions.key, "audit.schedules.approve_reject"), eq(auditPermissions.key, "audit.audits.approve_reject"), eq(auditPermissions.key, "audit.cars.approve_reject")),
      eq(auditWorkspaceRolePermissions.grant, "full"),
    ));
  const unique = [...new Map(rows.map(row => [row.id, row])).values()]
    .filter(role => role.level !== null && role.level > 0
      && auditScheduleApprovalPermission(rows.filter(row => row.id === role.id).map(row => row.key)));
  return unique.sort((a, b) => a.level! - b.level! || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

async function roleUserIds(organizationId: string, roleId: string) {
  const rows = await db.select({ id: users.id }).from(auditUserWorkspaceRoles)
    .innerJoin(users, eq(users.id, auditUserWorkspaceRoles.userId))
    .where(and(
      eq(auditUserWorkspaceRoles.organizationId, organizationId), eq(auditUserWorkspaceRoles.workspaceRoleId, roleId),
      eq(auditUserWorkspaceRoles.status, "active"), isNull(auditUserWorkspaceRoles.deletedAt),
      eq(users.accessStatus, "active"), isNull(users.deletedAt),
    ));
  return rows.map(row => row.id);
}

async function roleUserNames(organizationId: string, roleId: string) {
  return (await roleUserOptions(organizationId, roleId)).map(user => user.fullName);
}

async function roleUserOptions(organizationId: string, roleId: string) {
  const rows = await db.select({ id: users.id, fullName: users.fullName, email: users.email }).from(auditUserWorkspaceRoles)
    .innerJoin(users, eq(users.id, auditUserWorkspaceRoles.userId))
    .where(and(
      eq(auditUserWorkspaceRoles.organizationId, organizationId), eq(auditUserWorkspaceRoles.workspaceRoleId, roleId),
      eq(auditUserWorkspaceRoles.status, "active"), isNull(auditUserWorkspaceRoles.deletedAt),
      eq(users.accessStatus, "active"), isNull(users.deletedAt),
    ));
  return rows;
}

async function canReviewApproval(req: Request, row: AnyRow) {
  if (row.workflowState !== "submitted") return false;
  const meta = scheduleMeta(row);
  const role = (meta.approvalRoles ?? [])[meta.approvalIndex ?? 0];
  return Boolean(role && await scheduleReviewAuthority(req, row, role.id));
}

type MyActionKind = "programme" | "schedule" | "plan" | "audit" | "car";
type MyActionItem = {
  kind: MyActionKind; id: string; title: string; action: string;
  status: string; href: string; dueDate: string | null;
  delegationProjectId?: string | null; delegationDepartmentId?: string | null; delegationStage?: string;
  delegationExcludedUserId?: string | null;
};

type DelegationTarget = { projectId?: string | null; departmentId?: string | null };
const normalizeDelegationTarget = (target: string | null | DelegationTarget): DelegationTarget =>
  typeof target === "string" || target == null ? { projectId: target, departmentId: null } : target;
const hasDelegationTarget = (target: DelegationTarget) => Boolean(target.projectId || target.departmentId);
const delegationTargetMatchesScope = (scope: AuditDelegationScope, target: DelegationTarget) =>
  target.projectId ? scope.projectId === target.projectId : Boolean(target.departmentId && scope.departmentId === target.departmentId);
const scopeCoversDelegationTarget = (scope: EffectiveProjectScope, target: DelegationTarget) =>
  target.projectId
    ? scope.unrestricted || scope.projectIds.includes(target.projectId)
    : Boolean(target.departmentId && (scope.unrestricted || scope.allDepartmentsAllowed === true || scope.departmentIds?.includes(target.departmentId)));

const delegationKey = (item: MyActionItem) => `${item.kind}:${item.id}`;
const scheduleDelegationReviewStage = (row: AnyRow) =>
  `schedule:${new Date(row.updatedAt).toISOString()}:${scheduleMeta(row).approvalIndex ?? 0}`;
const scheduleDelegationProject = (row: AnyRow): string | null => {
  const meta = scheduleMeta(row);
  return !isProcessAuditSchedule(row) && row.projectId && (meta.projectIds ?? []).every(id => id === row.projectId)
    ? row.projectId : null;
};
function programmeDelegationProject(children: AnyRow[]) {
  const first = children[0] ? scheduleDelegationProject(children[0]) : null;
  return first && children.every(child => scheduleDelegationProject(child) === first) ? first : null;
}
function programmeDelegationDepartment(children: AnyRow[], resolveDepartmentId: (row: AnyRow) => string | null) {
  const first = children[0] && isProcessAuditSchedule(children[0]) ? resolveDepartmentId(children[0]) : null;
  return first && children.every(child => isProcessAuditSchedule(child) && resolveDepartmentId(child) === first) ? first : null;
}
async function assertActiveAuditDelegation(req: Request, kind: MyActionKind, recordId: string, target: string | null | DelegationTarget, stage: string, tx: Pick<typeof db, "select">) {
  if (req.auditDelegatedFor && !await auditDelegationPrincipal(req, [req.auditDelegatedFor], kind, recordId, target, stage, tx))
    throw new HttpError(403, "This Audit delegation no longer applies to the current task.");
}
const carReviewStage = (row: AnyRow) => {
  const state = carMeta(row).carApproval;
  return state ? `car:${state.submittedAt}:${state.index}` : `car:legacy:${new Date(row.updatedAt).toISOString()}`;
};
const carResponseStage = (row: AnyRow) => `response:${carMeta(row).carApproval?.cycle ?? 0}`;

type DelegationTask = { key: string; stage: string };
type AuditDelegationScope = { projectId?: string; departmentId?: string; auditType?: string; tasks?: DelegationTask[] };
const appModuleForTask = (kind: MyActionKind) => ({ programme: "schedules", schedule: "schedules", plan: "plans", audit: "audits", car: "cars" })[kind];
declare global { namespace Express { interface Request { auditDelegatedFor?: string } } }

async function activeScopedAuditDelegations(req: Request, database: Pick<typeof db, "select"> = db, lock = false) {
  const user = actor(req), now = new Date();
  const query = database.select({ delegation: auditDelegations }).from(auditDelegations)
    .innerJoin(users, and(eq(users.id, auditDelegations.delegatorId),
      eq(users.organizationId, user.organizationId), eq(users.accessStatus, "active"), isNull(users.deletedAt)))
    .where(and(active(auditDelegations, user.organizationId), eq(auditDelegations.delegateId, user.id),
      inArray(auditDelegations.status, ["active", "pending"]), lte(auditDelegations.startsAt, now), gte(auditDelegations.endsAt, now)));
  return lock ? query.for("share") : query;
}

async function auditDelegationPrincipal(req: Request, ids: string[], kind: MyActionKind, recordId: string, rawTarget: string | null | DelegationTarget, stage: string, transaction?: Pick<typeof db, "select">) {
  const target = normalizeDelegationTarget(rawTarget);
  if (!hasDelegationTarget(target) || !ids.length) return null;
  const rows = await activeScopedAuditDelegations(req, transaction, !!transaction);
  const candidates = rows.filter(({ delegation }) => {
    const scope = delegation.scope as AuditDelegationScope;
    return ids.includes(delegation.delegatorId) && delegationTargetMatchesScope(scope, target)
      && scope.tasks?.some(task => task.key === `${kind}:${recordId}` && task.stage === stage);
  });
  const module = appModuleForTask(kind);
  const covers = (scope: EffectiveProjectScope) => scopeCoversDelegationTarget(scope, target);
  for (const { delegation } of candidates) {
    const principal = await requestForAuditDelegator(req, delegation.delegatorId);
    if (!principal || !covers(await moduleSelectScope(principal, module))) continue;
    const review = /^(report:|car:|schedule:)/.test(stage);
    const operation = review ? "review" : kind === "programme" ? "submit" : undefined;
    if (covers(await moduleFullScope(principal, module, operation))
      || (kind === "car" && stage.startsWith("car:legacy:") && await carLeadMarker(actor(req).organizationId, delegation.delegatorId))) {
      return delegation.delegatorId;
    }
  }
  return null;
}

async function scheduleReviewAuthority(req: Request, row: AnyRow, roleId: string) {
  const actorId = actor(req).id;
  const ids = await roleUserIds(actor(req).organizationId, roleId);
  if (ids.includes(actorId)) return actorId;
  const meta = scheduleMeta(row);
  if (actorId === (meta.submissionUserId ?? row.ownerId)) return null;
  const kind = isProgramme(row) ? "programme" : "schedule";
  const depts = await roleDepartments(actor(req).organizationId);
  const deptOf = (schedule: AnyRow) => auditDepartmentId(scheduleMeta(schedule).departmentProject, depts);
  let target: DelegationTarget = isProcessAuditSchedule(row)
    ? { departmentId: deptOf(row) }
    : { projectId: scheduleDelegationProject(row) };
  if (kind === "programme") {
    // A project/department delegation must never grant approval over other projects/departments.
    const children = await programmeManagementChildren(req, row);
    target = { projectId: programmeDelegationProject(children), departmentId: programmeDelegationDepartment(children, deptOf) };
  }
  if (!hasDelegationTarget(target) || !await delegateScopeCoversTask(req, target, { kind, delegationStage: scheduleDelegationReviewStage(row) } as MyActionItem)) return null;
  return auditDelegationPrincipal(req, ids, kind, row.id, target, scheduleDelegationReviewStage(row));
}

async function delegatedProgrammeOwner(req: Request, row: AnyRow) {
  if (!row.ownerId || row.ownerId === actor(req).id) return null;
  const children = await programmeManagementChildren(req, row);
  const depts = await roleDepartments(actor(req).organizationId);
  const deptOf = (schedule: AnyRow) => auditDepartmentId(scheduleMeta(schedule).departmentProject, depts);
  const target: DelegationTarget = {
    projectId: programmeDelegationProject(children),
    departmentId: programmeDelegationDepartment(children, deptOf),
  };
  if (!hasDelegationTarget(target)) return null;
  const submitScope = await moduleFullScope(req, "schedules", "submit");
  if (!scopeCoversDelegationTarget(submitScope, target)) return null;
  return auditDelegationPrincipal(req, [row.ownerId], "programme", row.id, target, `work:${row.workflowState}`);
}

async function requestForAuditDelegator(req: Request, userId: string) {
  const user = await getUserContext(userId);
  if (!user || user.organizationId !== actor(req).organizationId) return null;
  return Object.assign(Object.create(req), {
    currentUser: user, permissionAdminBypass: false, permissionProjectScope: undefined, permissionFullProjectScope: undefined,
  }) as Request;
}

async function delegateScopeCoversTask(req: Request, rawTarget: string | DelegationTarget, item: MyActionItem) {
  const target = normalizeDelegationTarget(rawTarget);
  if (!hasDelegationTarget(target)) return false;
  const module = appModuleForTask(item.kind);
  const covers = (scope: EffectiveProjectScope) => scopeCoversDelegationTarget(scope, target);
  const review = /^(report:|car:|schedule:)/.test(item.delegationStage ?? "");
  return covers(await (item.kind === "car" ? getAuthorizedFullProjectScope(req, "audit", { module, action: "select" }) : moduleSelectScope(req, module)))
    && covers(await moduleFullScope(req, module, review ? "review" : undefined))
    && (review || !["programme", "schedule", "plan", "car"].includes(item.kind) || covers(await moduleFullScope(req, module, "submit")));
}

async function reportReviewAuthority(req: Request, row: AnyRow, reviewers: Awaited<ReturnType<typeof reportReviewers>>, transaction?: Pick<typeof db, "select">) {
  const state = auditMeta(row).reportApproval, userId = actor(req).id;
  if (canReviewReport(state, reviewers, userId)) return userId;
  const departmentId = row.projectId ? null : await planDepartmentId(req, row.auditPlanId);
  const target: DelegationTarget = { projectId: row.projectId, departmentId };
  if (!state || !hasDelegationTarget(target) || state.submittedById === userId || !await delegateScopeCoversTask(req, target, { kind: "audit", delegationStage: "report:" } as MyActionItem)) return null;
  return auditDelegationPrincipal(req, reviewers.filter(user => canReviewReport(state, reviewers, user.userId)).map(user => user.userId),
    "audit", row.id, target, `report:${state.submittedAt}:${state.index}`, transaction);
}

async function carContext(req: Request, carId: string, allowInactiveSource = false) {
  const context = await baseCarContext(req, carId, allowInactiveSource);
  const { car, audit, ownerId } = context;
  const target: DelegationTarget = { projectId: audit.projectId, departmentId: audit.projectId ? null : context.departmentId };
  if (!hasDelegationTarget(target) || (context.item && !actionableFinding(context.item))) return { ...context, delegatedReviewer: null, delegatedOwner: null };
  const route = carMeta(car).carApproval;
  const check = (stage: string) => delegateScopeCoversTask(req, target, { kind: "car", delegationStage: stage } as MyActionItem);
  let delegatedReviewer: string | null = null, delegatedOwner: string | null = null;
  if (!context.canReview && car.workflowState === "submitted" && actor(req).id !== (route?.submittedById ?? ownerId) && await check("car:")) {
    const reviewers = route ? eligibleCarReviewers(route, await carReviewers(db, actor(req).organizationId, audit.projectId, context.departmentId)).map(user => user.userId)
      : context.leadId && await carLeadMarker(actor(req).organizationId, context.leadId) ? [context.leadId] : [];
    delegatedReviewer = await auditDelegationPrincipal(req, reviewers, "car", car.id, target, carReviewStage(car));
  }
  if (!context.canRespond && ownerId && ["open", "draft", "rejected"].includes(car.workflowState) && await check(carResponseStage(car))) {
    delegatedOwner = await auditDelegationPrincipal(req, [ownerId], "car", car.id, target, carResponseStage(car));
  }
  return { ...context, delegatedReviewer, delegatedOwner, canReview: context.canReview || !!delegatedReviewer,
    canRespond: context.canRespond || !!delegatedOwner, canEditResponse: context.canEditResponse || !!delegatedOwner };
}

async function delegatedAuditActions(req: Request) {
  const result: MyActionItem[] = [];
  for (const { delegation } of await activeScopedAuditDelegations(req)) {
    const scope = delegation.scope as AuditDelegationScope;
    const target: DelegationTarget = { projectId: scope.projectId ?? null, departmentId: scope.departmentId ?? null };
    if (!hasDelegationTarget(target) || !scope.tasks?.length) continue;
    const principal = await requestForAuditDelegator(req, delegation.delegatorId);
    if (!principal) continue;
    for (const item of await collectAuditMyActions(principal, true)) {
      const itemMatches = target.projectId
        ? item.delegationProjectId === target.projectId
        : Boolean(target.departmentId && item.delegationDepartmentId === target.departmentId);
      if (!itemMatches || !scope.tasks.some(task => task.key === delegationKey(item) && task.stage === item.delegationStage)) continue;
      if (item.delegationExcludedUserId === actor(req).id) continue;
      if (await delegateScopeCoversTask(req, target, item)) result.push({ ...item, action: `${item.action} (delegated)` });
    }
  }
  return result;
}

const moduleSelectScope = (req: Request, module: string) =>
  getAuthorizedProjectScope(req, "audit", { module, action: "select" });
const moduleFullScope = (req: Request, module: string, operation?: "review" | "submit") =>
  getAuthorizedProjectScope(req, "audit", { module, action: "full", operation });
const scopeHasSelectAccess = (scope: Awaited<ReturnType<typeof moduleSelectScope>>) =>
  scope.unrestricted || scope.projectIds.length > 0 || scope.processAuditsAllowed === true || scope.allDepartmentsAllowed === true || !!scope.departmentIds?.length;
const hasActionPermission = (
  selectScope: Awaited<ReturnType<typeof moduleSelectScope>>,
  fullScope: Awaited<ReturnType<typeof moduleFullScope>>,
) => scopeHasSelectAccess(selectScope) && scopeHasSelectAccess(fullScope);
function myActionProjectInScope(projectId: string | null | undefined,
  selectScope: Awaited<ReturnType<typeof moduleSelectScope>>,
  fullScope: Awaited<ReturnType<typeof moduleFullScope>>,
  effectiveScope: Awaited<ReturnType<typeof moduleSelectScope>>,
  allowProjectless = false, departmentId: string | null = null) {
  if (!scopeHasSelectAccess(selectScope) || !scopeHasSelectAccess(fullScope) || !scopeHasSelectAccess(effectiveScope)) return false;
  if (!projectId) return allowProjectless && [selectScope, fullScope, effectiveScope].every(scope => processDepartmentAllowed(scope, departmentId));
  return (selectScope.unrestricted || selectScope.projectIds.includes(projectId))
    && (fullScope.unrestricted || fullScope.projectIds.includes(projectId))
    && (effectiveScope.unrestricted || effectiveScope.projectIds.includes(projectId));
}
const myActionDate = (value: unknown) => {
  if (!value) return null;
  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString().slice(0, 10);
};

async function programmeResponse(req: Request, row: AnyRow, childCount: number) {
  const meta = scheduleMeta(row);
  const currentRole = row.workflowState === "submitted"
    ? (meta.approvalRoles ?? [])[meta.approvalIndex ?? 0]
    : null;
  const selectedIds = meta.teamLeadIds ?? [];
  const selectedUsers = selectedIds.length ? await db.select({ id: users.id, fullName: users.fullName, email: users.email })
    .from(users).where(and(eq(users.organizationId, actor(req).organizationId), inArray(users.id, selectedIds))) : [];
  const namesById = new Map(selectedUsers.map(user => [user.id, user.fullName]));
  return {
    ...programmeDto(row, childCount),
    teamLeadNames: selectedIds.map(id => namesById.get(id) ?? `User unavailable (${id.slice(0, 8)})`),
    teamLeadUsers: selectedUsers,
    currentApproverNames: currentRole ? await roleUserNames(actor(req).organizationId, currentRole.id) : [],
    currentApproverUsers: currentRole ? await roleUserOptions(actor(req).organizationId, currentRole.id) : [],
    canReview: await canReviewApproval(req, row),
    canWithdraw: row.workflowState === "submitted" && row.ownerId === actor(req).id,
    canSubmit: ["draft", "sent_back"].includes(row.workflowState) && (row.ownerId === actor(req).id || req.permissionAdminBypass
      || !!await delegatedProgrammeOwner(req, row)),
    canManageTeamLeads: row.workflowState === "approved" && await canManageProgrammeLeads(req, row, await programmeManagementChildren(req, row)),
  };
}

function programmeWorkflowHistory(database: Pick<typeof db, "select">, orgId: string, parentIds: string[]) {
  return database.select().from(auditAuditLogEntries).where(and(
    eq(auditAuditLogEntries.organizationId, orgId), eq(auditAuditLogEntries.entityType, "audit_programme"),
    inArray(auditAuditLogEntries.entityId, parentIds), inArray(auditAuditLogEntries.action, ["approve", "submit", "resubmit", "send_back", "withdraw"]),
  )).orderBy(asc(auditAuditLogEntries.createdAt), asc(auditAuditLogEntries.id));
}

async function historicalAdditions(orgId: string, rows: AnyRow[]) {
  const result = new Map<string, AuditPostApprovalAddition>();
  const candidates = rows.filter(row => scheduleMeta(row).parentId && scheduleMeta(row).postApprovalAddition === undefined);
  if (!candidates.length) return result;
  const [creations, history] = await Promise.all([
    db.select().from(auditAuditLogEntries).where(and(eq(auditAuditLogEntries.organizationId, orgId),
      eq(auditAuditLogEntries.entityType, "audit_schedule"), eq(auditAuditLogEntries.action, "create"),
      inArray(auditAuditLogEntries.entityId, candidates.map(row => row.id)))),
    programmeWorkflowHistory(db, orgId, [...new Set(candidates.map(row => scheduleMeta(row).parentId!))]),
  ]);
  const group = <T extends { entityId: string | null }>(entries: T[]) => {
    const byId = new Map<string, T[]>();
    for (const entry of entries) {
      if (!entry.entityId) continue;
      const existing = byId.get(entry.entityId);
      if (existing) existing.push(entry);
      else byId.set(entry.entityId, [entry]);
    }
    return byId;
  };
  const creationsById = group(creations);
  const historyById = group(history);
  for (const row of candidates) {
    const parentId = scheduleMeta(row).parentId!;
    const recorded = creationsById.get(row.id);
    const addition = recorded?.length === 1 ? historicalPostApprovalAddition(recorded[0], parentId, historyById.get(parentId) ?? []) : undefined;
    if (addition) result.set(row.id, addition);
  }
  return result;
}

async function scheduleResponse(req: Request, row: AnyRow, hasPlan = false, parent?: AnyRow, additions?: Map<string, AuditPostApprovalAddition>) {
  const parentId = scheduleMeta(row).parentId;
  if (parentId && !parent) {
    [parent] = await db.select({ status: auditSchedules.status }).from(auditSchedules).where(and(
      active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, parentId),
    )).limit(1);
  }
  const historical = (additions ?? await historicalAdditions(actor(req).organizationId, [row])).get(row.id);
  return scheduleDto(row, await canReviewApproval(req, row), hasPlan, parent && isProgramme(parent) ? scheduleMeta(parent).teamLeadIds ?? null : null, historical);
}

async function auditUsersWithMarker(organizationId: string, permissionKey: "audit_team_lead" | "product_process_owner", context?: ParticipantContext) {
  const rows = await db.select({
    id: users.id, fullName: users.fullName, designation: users.designation,
    projectIds: auditUserWorkspaceRoles.projectIds, businessUnitIds: auditUserWorkspaceRoles.businessUnitIds,
    departmentIds: auditUserWorkspaceRoles.departmentIds,
    email: users.email,
  }).from(users)
    .innerJoin(auditUserWorkspaceRoles, and(
      eq(auditUserWorkspaceRoles.userId, users.id), eq(auditUserWorkspaceRoles.organizationId, organizationId),
      eq(auditUserWorkspaceRoles.status, "active"), isNull(auditUserWorkspaceRoles.deletedAt),
    ))
    .innerJoin(auditWorkspaceRoles, and(
      eq(auditWorkspaceRoles.id, auditUserWorkspaceRoles.workspaceRoleId), eq(auditWorkspaceRoles.organizationId, organizationId),
      eq(auditWorkspaceRoles.status, "active"), isNull(auditWorkspaceRoles.deletedAt),
    ))
    .innerJoin(auditWorkspaceRolePermissions, and(
      eq(auditWorkspaceRolePermissions.workspaceRoleId, auditWorkspaceRoles.id),
      eq(auditWorkspaceRolePermissions.organizationId, organizationId),
      isNull(auditWorkspaceRolePermissions.deletedAt),
    ))
    .innerJoin(auditPermissions, and(
      eq(auditPermissions.id, auditWorkspaceRolePermissions.permissionId),
      eq(auditPermissions.organizationId, organizationId),
      eq(auditPermissions.key, permissionKey), isNull(auditPermissions.deletedAt),
    ))
    .where(and(eq(users.organizationId, organizationId), eq(users.accessStatus, "active"), isNull(users.deletedAt)))
    .orderBy(asc(users.fullName));
  const matcher = permissionKey === "product_process_owner" ? processOwnerAssignmentMatches : participantAssignmentMatches;
  return [...new Map(rows.filter(row => !context || matcher(row, context))
    .map(({ projectIds, businessUnitIds, departmentIds, ...row }) => [row.id, row] as const)).values()];
}

async function eligibleMeetingAttendees(organizationId: string, context?: ParticipantContext) {
  const rows = await db.selectDistinct({
    id: users.id, fullName: users.fullName, email: users.email, designation: users.designation,
    projectIds: auditUserWorkspaceRoles.projectIds, businessUnitIds: auditUserWorkspaceRoles.businessUnitIds,
    departmentIds: auditUserWorkspaceRoles.departmentIds,
  }).from(users)
    .innerJoin(auditUserWorkspaceRoles, and(
      eq(auditUserWorkspaceRoles.userId, users.id), eq(auditUserWorkspaceRoles.organizationId, organizationId),
      eq(auditUserWorkspaceRoles.status, "active"), isNull(auditUserWorkspaceRoles.deletedAt),
    ))
    .innerJoin(auditWorkspaceRoles, and(
      eq(auditWorkspaceRoles.id, auditUserWorkspaceRoles.workspaceRoleId),
      eq(auditWorkspaceRoles.organizationId, organizationId),
      eq(auditWorkspaceRoles.status, "active"), isNull(auditWorkspaceRoles.deletedAt),
    ))
    .where(and(eq(users.organizationId, organizationId), eq(users.accessStatus, "active"), isNull(users.deletedAt)))
    .orderBy(asc(users.fullName));
  return [...new Map(rows.filter(row => !context || meetingAttendeeAssignmentMatches(row, context))
    .map(({ projectIds, businessUnitIds, departmentIds, ...user }) => [user.id, user] as const)).values()];
}

async function meetingParticipantContext(req: Request, audit: Pick<AnyRow, "projectId" | "auditPlanId">): Promise<ParticipantContext> {
  if (audit.projectId) return { projectIds: [audit.projectId] };
  const process = await isProcessPlanId(req, audit.auditPlanId);
  return {
    projectIds: [],
    process,
    departmentId: process ? await planDepartmentId(req, audit.auditPlanId) : null,
  };
}

const auditTeamLeadUsers = (organizationId: string) => auditUsersWithMarker(organizationId, "audit_team_lead");

router.get("/team-leads", requirePermission("audit", "schedules", "select"), asyncHandler(async (req, res) => {
  res.json(await auditTeamLeadUsers(actor(req).organizationId));
}));
router.get("/process-product-owners", requirePermission("audit", "schedules", "select"), asyncHandler(async (req, res) => {
  const organizationId = actor(req).organizationId;
  const projectId = typeof req.query.projectId === "string" ? req.query.projectId.trim() : "";
  const department = typeof req.query.department === "string" ? req.query.department.trim() : "";
  if (projectId) {
    res.json(await auditUsersWithMarker(organizationId, "product_process_owner", { projectIds: [projectId] }));
    return;
  }
  if (department) {
    const departmentId = auditDepartmentId(department, await roleDepartments(organizationId));
    res.json(departmentId ? await auditUsersWithMarker(organizationId, "product_process_owner", { projectIds: [], process: true, departmentId }) : []);
    return;
  }
  res.json(await auditUsersWithMarker(organizationId, "product_process_owner"));
}));
router.get("/programmes", asyncHandler(async (req, res) => {
  const { page, limit } = pagination(req);
  const rows = await db.select().from(auditSchedules).where(active(auditSchedules, actor(req).organizationId)).orderBy(desc(auditSchedules.year), desc(auditSchedules.updatedAt));
  const programmes = rows.filter(row => scheduleMeta(row).programme);
  const legacyCandidates = rows.filter(row => !isProgramme(row) && !scheduleMeta(row).parentId);
  const legacy = (await Promise.all(legacyCandidates.map(async row => (await scheduleInScope(req, row)) ? row : null))).filter(Boolean) as AnyRow[];
  const visibleProgrammes = (await Promise.all(programmes.map(async row => (await scheduleInScope(req, row)) ? row : null))).filter(Boolean) as AnyRow[];
  const items = await Promise.all(visibleProgrammes.map(async row => programmeResponse(req, row, (await programmeChildren(req, row.id)).length)));
  if (legacy.length) items.push({ id: "legacy", title: "Existing audit schedules", teamLeadIds: [], teamLeadNames: [], teamLeadUsers: [], fromDate: `${new Date().getFullYear()}-01-01`, toDate: `${new Date().getFullYear()}-12-31`, workflowState: "Draft", childCount: legacy.length, ownerId: null, currentApprovalRole: null, currentApproverNames: [], currentApproverUsers: [], approvalRoles: [], canReview: false, canSubmit: false, canWithdraw: false, submissionToken: null, canManageTeamLeads: false, submissionReference: null, submissionFrom: null, submissionTo: null, submissionSubject: null, submissionMailBody: null });
  const offset = (page - 1) * limit;
  res.json(paginated(items.slice(offset, offset + limit), items.length, page, limit));
}));

router.post("/programmes", asyncHandler(async (req, res) => {
  const data = body<AnyRow>(Api.CreateAuditProgrammeBody, req);
  if (new Date(data.toDate).getTime() < new Date(data.fromDate).getTime()) throw new HttpError(422, "To Date must be on or after From Date");
  const selectedIds = [...new Set(data.teamLeadIds as string[])];
  const eligibleIds = new Set((await auditTeamLeadUsers(actor(req).organizationId)).map(user => user.id));
  if (selectedIds.some(id => !eligibleIds.has(id))) throw new HttpError(422, "Select active users assigned an Audit Team Lead role");
  const id = data.id ?? randomUUID();
  const [row] = await db.insert(auditSchedules).values({
    id, organizationId: actor(req).organizationId, year: new Date(data.fromDate).getUTCFullYear(),
    title: data.title.trim(), ownerId: actor(req).id, workflowState: "draft",
    status: JSON.stringify({ programme: true, fromDate: data.fromDate, toDate: data.toDate, teamLeadIds: selectedIds }),
  }).returning();
  await auditLog(req, "create", "audit_programme", row.id, undefined, row);
  res.status(201).json(await programmeResponse(req, row, 0));
}));

async function scheduleActivity(req: Request, res: Response, programme: boolean) {
  const id = String(req.params.id);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new HttpError(422, "Invalid schedule ID");
  const parsed = (programme ? Api.ListAuditProgrammeActivityQueryParams : Api.ListAuditScheduleActivityQueryParams).safeParse(req.query);
  if (!parsed.success || !Number.isSafeInteger(parsed.data.page) || !Number.isSafeInteger(parsed.data.limit)) {
    throw new HttpError(422, "Invalid audit log pagination");
  }
  const organizationId = actor(req).organizationId;
  // Include soft-deleted records so their retained history remains readable by authorized users.
  const [record] = await db.select().from(auditSchedules).where(and(
    eq(auditSchedules.organizationId, organizationId), eq(auditSchedules.id, id),
  ));
  if (!record || isProgramme(record) !== programme) throw new HttpError(404, "Audit schedule not found");
  if (!(await scheduleInScope(req, record))) throw new HttpError(403, "You do not have access to this audit schedule");
  const candidates = programme ? await db.select().from(auditSchedules).where(and(
    eq(auditSchedules.organizationId, organizationId),
    sql`${auditSchedules.status} LIKE ${`%${id}%`}`,
  )) : [record];
  const visible = (await Promise.all(candidates.filter(row => !isProgramme(row)
    && (!programme || scheduleMeta(row).parentId === id))
    .map(async row => await scheduleInScope(req, row) ? row : null))).filter(Boolean) as AnyRow[];
  const auditIds = visible.map(row => row.id);
  const recordIds = [id, ...auditIds];
  const where = and(eq(auditAuditLogEntries.organizationId, organizationId), or(
    and(eq(auditAuditLogEntries.entityType, programme ? "audit_programme" : "audit_schedule"), eq(auditAuditLogEntries.entityId, id)),
    auditIds.length ? and(eq(auditAuditLogEntries.entityType, "audit_schedule"), inArray(auditAuditLogEntries.entityId, auditIds)) : undefined,
    and(eq(auditAuditLogEntries.entityType, "evidence"), or(
      and(sql`${auditAuditLogEntries.after}->>'recordType' = 'audit_schedule'`,
        inArray(sql<string>`${auditAuditLogEntries.after}->>'recordId'`, recordIds)),
      and(sql`${auditAuditLogEntries.before}->>'recordType' = 'audit_schedule'`,
        inArray(sql<string>`${auditAuditLogEntries.before}->>'recordId'`, recordIds)),
    )),
  ));
  const { page, limit } = parsed.data;
  const offset = (page - 1) * limit;
  const [rows, [{ count }]] = await Promise.all([
    db.select().from(auditAuditLogEntries).where(where).orderBy(desc(auditAuditLogEntries.createdAt), desc(auditAuditLogEntries.id)).limit(limit).offset(offset),
    db.select({ count: sql<number>`count(*)::int` }).from(auditAuditLogEntries).where(where),
  ]);
  const actorIds = [...new Set(rows.flatMap(row => row.actorId ? [row.actorId] : []))];
  const people = actorIds.length ? await db.select({ id: users.id, fullName: users.fullName, email: users.email }).from(users)
    .where(and(eq(users.organizationId, organizationId), inArray(users.id, actorIds))) : [];
  const peopleById = new Map(people.map(person => [person.id, person]));
  const titles = new Map([record, ...visible].map(row => [row.id, row.title]));
  res.setHeader("Cache-Control", "private, no-store");
  res.json(paginated(rows.map(row => {
    const person = row.actorId ? peopleById.get(row.actorId) : undefined;
    return scheduleActivityEntry(row, person?.fullName, titles.get(row.entityId ?? ""), person?.email);
  }), count, page, limit));
}
router.get("/programmes/:id/activity", asyncHandler(async (req, res) => scheduleActivity(req, res, true)));
router.get("/schedules/:id/activity", asyncHandler(async (req, res) => scheduleActivity(req, res, false)));
router.get("/programmes/:id", asyncHandler(async (req, res) => {
  if (String(req.params.id) === "legacy") {
    const children = await programmeChildren(req, "legacy");
    if (!children.length) throw new HttpError(404, "Audit programme not found");
    res.json({ id: "legacy", title: "Existing audit schedules", teamLeadIds: [], teamLeadNames: [], fromDate: `${new Date().getFullYear()}-01-01`, toDate: `${new Date().getFullYear()}-12-31`, workflowState: "Draft", childCount: children.length, ownerId: null, currentApprovalRole: null, currentApproverNames: [], approvalRoles: [], canReview: false, canSubmit: false, canWithdraw: false, submissionToken: null, canManageTeamLeads: false, submissionReference: null, submissionFrom: null, submissionTo: null, submissionSubject: null, submissionMailBody: null });
    return;
  }
  const [row] = await db.select().from(auditSchedules).where(and(active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, String(req.params.id))));
  if (!row || !scheduleMeta(row).programme) throw new HttpError(404, "Audit programme not found");
  if (!await scheduleInScope(req, row)) throw new HttpError(403, "You do not have access to this programme");
  res.json(await programmeResponse(req, row, (await programmeChildren(req, row.id)).length));
}));

router.patch("/programmes/:id/team-leads", asyncHandler(async (req, res) => {
  const data = body<{ teamLeadIds: string[] }>(Api.UpdateAuditProgrammeTeamLeadsBody, req);
  if (!data.teamLeadIds.length || new Set(data.teamLeadIds).size !== data.teamLeadIds.length) {
    throw new HttpError(422, "Select at least one distinct Audit Team Lead");
  }
  const eligibleIds = new Set((await auditTeamLeadUsers(actor(req).organizationId)).map(user => user.id));
  const id = String(req.params.id);
  const updated = await db.transaction(async tx => {
    const [before] = await tx.select().from(auditSchedules).where(and(
      active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, id),
    )).for("update");
    if (!before || !isProgramme(before)) throw new HttpError(404, "Audit schedule not found");
    if (before.workflowState !== "approved") throw new HttpError(409, "Only approved Audit Schedules can have their Team Leads changed");
    const children = await programmeManagementChildren(req, before);
    if (!await canManageProgrammeLeads(req, before, children)) throw new HttpError(403, "Audit Program Manager permission and access to all child audits required");
    await assertProgrammeMutationAccess(req, before, children);
    const previous = scheduleMeta(before).teamLeadIds ?? [];
    if (data.teamLeadIds.some(userId => !previous.includes(userId) && !eligibleIds.has(userId))) {
      throw new HttpError(422, "New Team Leads must be active users assigned an Audit Team Lead role");
    }
    const removed = previous.filter(userId => !data.teamLeadIds.includes(userId));
    if (removed.length && children.length) {
      const plans = await tx.select().from(auditPlans)
        .where(and(active(auditPlans, actor(req).organizationId), inArray(auditPlans.auditScheduleId, children.map(child => child.id))));
      if (plans.some(plan => removed.includes(planMeta(plan).leadAuditorId ?? plan.teamMemberIds[0] ?? ""))) {
        throw new HttpError(409, "A selected Team Lead is already assigned to an active Audit Plan");
      }
    }
    const [row] = await tx.update(auditSchedules).set({
      status: JSON.stringify({ ...scheduleMeta(before), teamLeadIds: data.teamLeadIds }), updatedAt: new Date(),
    }).where(eq(auditSchedules.id, id)).returning();
    return { before, row, childCount: children.length };
  });
  await auditLog(req, "update_team_leads", "audit_programme", id, updated.before, updated.row);
  res.json(await programmeResponse(req, updated.row, updated.childCount));
}));

router.get("/programmes/:id/signatories", asyncHandler(async (req, res) => {
  const [programme] = await db.select().from(auditSchedules).where(and(
    active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, String(req.params.id)),
  ));
  if (!programme || !isProgramme(programme)) throw new HttpError(404, "Audit programme not found");
  if (!await scheduleInScope(req, programme)) throw new HttpError(403, "You do not have access to this programme");
  await assertProgrammeMutationAccess(req, programme);

  const history = await db.select().from(auditAuditLogEntries).where(and(
    eq(auditAuditLogEntries.organizationId, actor(req).organizationId),
    eq(auditAuditLogEntries.entityType, "audit_programme"),
    eq(auditAuditLogEntries.entityId, programme.id),
  )).orderBy(asc(auditAuditLogEntries.createdAt), asc(auditAuditLogEntries.id));
  let latestSubmitIndex = -1;
  for (let index = 0; index < history.length; index += 1) {
    if (history[index]!.action === "submit") latestSubmitIndex = index;
  }

  const cycle = latestSubmitIndex < 0 ? [] : history.slice(latestSubmitIndex);
  const submissionMeta = parseJson<ScheduleMeta>(
    (cycle[0]?.after as AnyRow | null)?.status as string | undefined, {},
  );
  const approvalRoles = submissionMeta.approvalRoles ?? [];
  const approvals = cycle.filter(entry => entry.action === "approve" && entry.actorId);
  const cycleEndedWithoutApproval = cycle.some(entry => entry.action === "send_back" || entry.action === "withdraw");
  const intermediateApprovals = cycleEndedWithoutApproval ? [] : approvals.filter(entry => {
    const before = entry.before as AnyRow | null;
    const meta = parseJson<ScheduleMeta>(before?.status, {});
    const index = meta.approvalIndex;
    return Number.isInteger(index) && index! >= 0 && index! < approvalRoles.length - 1;
  });
  const finalApproval = programme.workflowState === "approved" && !cycleEndedWithoutApproval
    ? approvals.find(entry => {
      const meta = parseJson<ScheduleMeta>((entry.before as AnyRow | null)?.status, {});
      return meta.approvalIndex === approvalRoles.length - 1 && approvalRoles.length > 0;
    })
    : undefined;

  const signerIds = [...new Set([
    programme.ownerId,
    ...intermediateApprovals.map(entry => entry.actorId!),
    ...(finalApproval?.actorId ? [finalApproval.actorId] : []),
  ].filter((id): id is string => Boolean(id)))];
  const signerRows = signerIds.length ? await db.select({
    id: users.id, fullName: users.fullName, designation: users.designation, signaturePath: users.signaturePath,
  }).from(users).where(and(
    eq(users.organizationId, actor(req).organizationId), inArray(users.id, signerIds),
  )) : [];
  const signerById = new Map(signerRows.map(user => [user.id, user]));
  const activeAssignments = signerIds.length ? await db.select({
    userId: auditUserWorkspaceRoles.userId, roleName: auditWorkspaceRoles.name,
  }).from(auditUserWorkspaceRoles).innerJoin(auditWorkspaceRoles, and(
    eq(auditWorkspaceRoles.id, auditUserWorkspaceRoles.workspaceRoleId),
    eq(auditWorkspaceRoles.organizationId, actor(req).organizationId),
    eq(auditWorkspaceRoles.status, "active"), isNull(auditWorkspaceRoles.deletedAt),
  )).where(and(
    eq(auditUserWorkspaceRoles.organizationId, actor(req).organizationId),
    inArray(auditUserWorkspaceRoles.userId, signerIds),
    eq(auditUserWorkspaceRoles.status, "active"), isNull(auditUserWorkspaceRoles.deletedAt),
  )).orderBy(asc(auditWorkspaceRoles.name)) : [];
  const roleByUser = new Map<string, string>();
  for (const assignment of activeAssignments) {
    if (!roleByUser.has(assignment.userId)) roleByUser.set(assignment.userId, assignment.roleName);
  }
  const signatureDataUrl = async (userId: string) => {
    const path = signerById.get(userId)?.signaturePath;
    if (!path) return null;
    const object = await getObject(path.startsWith("gcs:") ? path.slice(4) : path);
    const mimeType = object.headers.get("content-type");
    if (!mimeType?.startsWith("image/")) throw new HttpError(500, "Stored signature has an invalid content type");
    return `data:${mimeType};base64,${Buffer.from(await object.arrayBuffer()).toString("base64")}`;
  };
  const makeSignatory = async (userId: string, role: string): Promise<AnyRow | null> => {
    const user = signerById.get(userId);
    if (!user) return null;
    return {
      userId: user.id, name: user.fullName, designation: user.designation,
      role, signatureDataUrl: await signatureDataUrl(userId),
    };
  };
  const preparedBy = programme.ownerId
    ? await makeSignatory(programme.ownerId, roleByUser.get(programme.ownerId) ?? "Prepared by")
    : null;
  const reviewedBy = (await Promise.all(intermediateApprovals.map(async entry => {
    const before = entry.before as AnyRow | null;
    const meta = parseJson<ScheduleMeta>(before?.status, {});
    const role = Number.isInteger(meta.approvalIndex) ? approvalRoles[meta.approvalIndex!]?.name : undefined;
    return makeSignatory(entry.actorId!, role ?? "Reviewed by");
  }))).filter(Boolean);
  const approvedBy = finalApproval?.actorId
    ? await makeSignatory(finalApproval.actorId, approvalRoles[approvalRoles.length - 1]?.name ?? "Approved by")
    : null;
  res.json({ preparedBy, reviewedBy, approvedBy });
}));

/** Build the signatory strip for the approval that is about to become final.
 * The final review is not yet in the audit log, so include the current reviewer. */
async function finalProgrammePdfSignatories(
  organizationId: string, programme: AnyRow, finalReviewerId: string,
): Promise<NonNullable<AuditScheduleApprovalPdfInput["signatories"]>> {
  const meta = scheduleMeta(programme);
  const roles = meta.approvalRoles ?? [];
  const history = await db.select({
    action: auditAuditLogEntries.action,
    actorId: auditAuditLogEntries.actorId,
    before: auditAuditLogEntries.before,
  }).from(auditAuditLogEntries).where(and(
    eq(auditAuditLogEntries.organizationId, organizationId),
    eq(auditAuditLogEntries.entityType, "audit_programme"),
    eq(auditAuditLogEntries.entityId, programme.id),
  )).orderBy(asc(auditAuditLogEntries.createdAt), asc(auditAuditLogEntries.id));
  let latestSubmit = -1;
  for (const [index, entry] of history.entries()) {
    if (entry.action === "submit") latestSubmit = index;
  }
  const reviews = history.slice(latestSubmit + 1).filter(entry => entry.action === "approve" && entry.actorId)
    .map(entry => ({
      id: entry.actorId!,
      index: parseJson<ScheduleMeta>((entry.before as AnyRow | null)?.status, {}).approvalIndex ?? -1,
    })).filter(entry => entry.index >= 0 && entry.index < roles.length - 1);
  const ids = [...new Set([
    programme.ownerId, ...reviews.map(review => review.id), finalReviewerId,
  ].filter((id): id is string => Boolean(id)))];
  const people = ids.length ? await db.select({
    id: users.id, name: users.fullName, designation: users.designation, signaturePath: users.signaturePath,
  }).from(users).where(and(eq(users.organizationId, organizationId), inArray(users.id, ids))) : [];
  const byId = new Map(people.map(person => [person.id, person]));
  const [ownerRole] = programme.ownerId ? await db.select({ name: auditWorkspaceRoles.name })
    .from(auditUserWorkspaceRoles).innerJoin(auditWorkspaceRoles, and(
      eq(auditWorkspaceRoles.id, auditUserWorkspaceRoles.workspaceRoleId),
      eq(auditWorkspaceRoles.organizationId, organizationId),
      eq(auditWorkspaceRoles.status, "active"), isNull(auditWorkspaceRoles.deletedAt),
    )).where(and(
      eq(auditUserWorkspaceRoles.organizationId, organizationId),
      eq(auditUserWorkspaceRoles.userId, programme.ownerId),
      eq(auditUserWorkspaceRoles.status, "active"), isNull(auditUserWorkspaceRoles.deletedAt),
    )).orderBy(asc(auditWorkspaceRoles.name)).limit(1) : [];
  const make = async (id: string, role: string) => {
    const person = byId.get(id);
    if (!person) return null;
    let signatureDataUrl: string | null = null;
    if (person.signaturePath) {
      const object = await getObject(person.signaturePath.startsWith("gcs:")
        ? person.signaturePath.slice(4) : person.signaturePath);
      const mime = object.headers.get("content-type");
      if (mime === "image/png" || mime === "image/jpeg") {
        signatureDataUrl = `data:${mime};base64,${Buffer.from(await object.arrayBuffer()).toString("base64")}`;
      } else if (mime === "image/webp") {
        const jpeg = await sharp(Buffer.from(await object.arrayBuffer()))
          .flatten({ background: "#fff" })
          .resize(180, 59, { fit: "contain", background: "#fff" })
          .jpeg({ quality: 92 }).toBuffer();
        signatureDataUrl = `data:image/jpeg;base64,${jpeg.toString("base64")}`;
      } else {
        throw new HttpError(500, "Stored signature has an invalid content type");
      }
    }
    return { name: person.name, designation: person.designation, role, signatureDataUrl };
  };
  return {
    preparedBy: programme.ownerId ? await make(programme.ownerId, ownerRole?.name ?? "Prepared by") : null,
    reviewedBy: (await Promise.all(reviews.map(review =>
      make(review.id, roles[review.index]?.name ?? "Reviewed by"))))
      .filter((person): person is NonNullable<typeof person> => person !== null),
    approvedBy: await make(finalReviewerId, roles.at(-1)?.name ?? "Approved by"),
  };
}

router.delete("/programmes/:id", asyncHandler(async (req, res) => {
  const [before] = await db.select().from(auditSchedules).where(and(
    active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, String(req.params.id)),
  ));
  if (!before || !isProgramme(before)) throw new HttpError(404, "Audit programme not found");
  if (before.workflowState === "approved") throw new HttpError(409, "Approved audit schedules cannot be deleted");
  await assertProgrammeMutationAccess(req, before);
  const candidates = await db.select().from(auditSchedules).where(active(auditSchedules, actor(req).organizationId));
  const hasChildren = candidates.some(candidate => !isProgramme(candidate) && scheduleMeta(candidate).parentId === before.id);
  if (hasChildren) throw new HttpError(409, "Audit schedules with child audits cannot be deleted");
  const [row] = await db.update(auditSchedules).set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(and(active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, before.id))).returning();
  if (!row) throw new HttpError(404, "Audit programme not found");
  await auditLog(req, "delete", "audit_programme", row.id, before, row);
  res.status(204).end();
}));

router.post("/programmes/:id/submit", asyncHandler(async (req, res) => {
  const data = body<AnyRow>(Api.SubmitAuditProgrammeBody, req);
  const [before] = await db.select().from(auditSchedules).where(and(active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, String(req.params.id))));
  if (!before || !scheduleMeta(before).programme) throw new HttpError(404, "Audit programme not found");
  if (!["draft", "sent_back"].includes(before.workflowState)) throw new HttpError(409, "Programme is not eligible for submission");
  const delegatedOwner = await delegatedProgrammeOwner(req, before);
  if (delegatedOwner) req.auditDelegatedFor = delegatedOwner;
  const roles = await approvalRoleChain(actor(req).organizationId);
  if (!roles.length) throw new HttpError(422, "No active Audit approval roles are configured");
  const unstaffed = (await Promise.all(roles.map(async role => (await roleUserIds(actor(req).organizationId, role.id)).length ? null : role.name))).filter(Boolean);
  if (unstaffed.length) throw new HttpError(422, `Approval role has no active users: ${unstaffed.join(", ")}`);
  const firstApprovers = await roleUserIds(actor(req).organizationId, roles[0].id);
  const { row, childCount } = await db.transaction(async tx => {
    // Lock numbering before the parent, matching the order in child creation.
    const { config } = await lockScheduleNumbering(tx, actor(req).organizationId);
    const [current] = await tx.select().from(auditSchedules).where(and(
      active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, before.id),
    )).for("update");
    if (!current || current.workflowState !== before.workflowState || current.status !== before.status) {
      throw new HttpError(409, "Programme changed while it was being submitted");
    }
    if (!["draft", "sent_back"].includes(current.workflowState)) throw new HttpError(409, "Programme is not eligible for submission");
    const schedules = await tx.select().from(auditSchedules).where(active(auditSchedules, actor(req).organizationId));
    const children = schedules.filter(candidate => !isProgramme(candidate) && scheduleMeta(candidate).parentId === current.id);
    if (!children.length) throw new HttpError(422, "Add at least one audit before submitting this programme");
    await assertProgrammeMutationAccess(req, current, children);
    await assertActiveAuditDelegation(req, "programme", current.id, programmeDelegationProject(children), `work:${current.workflowState}`, tx);
    if (children.length > config.qaqcReference.end) throw new HttpError(409, "QA/QC Reference range is too small for this Audit Schedule");
    const sorted = [...children].sort((a, b) =>
      String(scheduleMeta(a).plannedStartDate ?? "").localeCompare(String(scheduleMeta(b).plannedStartDate ?? ""))
      || a.id.localeCompare(b.id));
    for (const [index, child] of sorted.entries()) {
      const fromDate = scheduleMeta(child).plannedStartDate;
      if (!fromDate || !/^\d{4}-\d{2}-\d{2}$/.test(fromDate)) throw new HttpError(422, "All audits need a valid From Date before submission");
      const [renumbered] = await tx.update(auditSchedules).set({
        status: JSON.stringify({
          ...scheduleMeta(child),
          qaqcReference: formatQaqcReference(config.qaqcReference, fromDate, index + 1),
          qaqcReferenceYear: Number(fromDate.slice(0, 4)), qaqcReferenceSequence: index + 1,
        }), updatedAt: new Date(),
      }).where(eq(auditSchedules.id, child.id)).returning();
      if (renumbered && scheduleMeta(child).qaqcReference !== scheduleMeta(renumbered).qaqcReference) {
        await auditLog(req, "assign_reference", "audit_schedule", child.id, child, renumbered, tx as unknown as typeof db);
      }
    }
    const meta = scheduleMeta(current);
    const draftIds = children.filter(child => child.workflowState === "draft").map(child => child.id);
    const promoted = draftIds.length ? await tx.update(auditSchedules).set({
      workflowState: "submitted", updatedAt: new Date(),
    }).where(and(
      eq(auditSchedules.organizationId, actor(req).organizationId),
      inArray(auditSchedules.id, draftIds),
      eq(auditSchedules.workflowState, "draft"),
    )).returning() : [];
    for (const child of promoted) await auditLog(req, "programme_submit", "audit_schedule", child.id,
      { ...child, workflowState: "draft" }, child, tx as unknown as typeof db);
    const promotedIds = promoted.map(child => child.id);
    const [updated] = await tx.update(auditSchedules).set({
      workflowState: "submitted",
      status: JSON.stringify({
        ...meta,
        approvalRoles: roles,
        approvalIndex: 0,
        autoPromotedChildIds: promotedIds,
        submissionToken: randomUUID(),
        beforeSubmission: { workflowState: current.workflowState as "draft" | "sent_back", reviewComments: meta.reviewComments ?? null },
        reviewComments: null,
        submissionReference: data.reference?.trim() ?? "",
        submissionFrom: data.from?.trim() ?? "",
        submissionTo: data.to?.trim() ?? "",
        submissionDate: new Date().toISOString(),
        submissionSubject: data.subject.trim(),
        submissionMailBody: data.mailBody.trim(),
        submissionUserId: actor(req).id,
        approvalParticipantIds: [],
      }),
      updatedAt: new Date(),
    }).where(and(
      eq(auditSchedules.id, current.id),
      eq(auditSchedules.workflowState, current.workflowState),
      eq(auditSchedules.status, current.status),
    )).returning();
    if (!updated) throw new HttpError(409, "Programme changed while it was being submitted");
    await queueAuditApprovalEmail(tx as unknown as typeof db, {
      organizationId: actor(req).organizationId, actorId: actor(req).id,
      entityType: "audit_programme", entityId: updated.id, action: "submit",
      record: updated, templateValues: { next_approval_level: roles[0].level },
      recipientIds: firstApprovers, recipientRoleIds: [roles[0].id], subject: data.subject.trim(),
      text: `${programmeSubmissionMemo(scheduleMeta(updated))}\n\nAudit Schedule "${updated.title}" is awaiting your approval at level ${roles[0].level}. Open QMS360 QMS Audit to review it.`,
    });
    // Preserve the canonical submit event consumed by approval-cycle/PDF history;
    // the activity projection labels a Sent Back -> Submitted transition Resubmitted.
    await auditLog(req, "submit",
      "audit_programme", updated.id, current, updated, tx as unknown as typeof db);
    return { row: updated, childCount: children.length };
  });
  const recipients = await roleUserIds(actor(req).organizationId, roles[0].id);
  await Promise.all(recipients.filter(id => id !== actor(req).id).map(userId => notify(db, "audit", { organizationId: actor(req).organizationId, userId, type: "programme_submitted", title: "Audit programme awaiting approval", body: row.title, entityType: "audit_programme", entityId: row.id })));
  res.json(await programmeResponse(req, row, childCount));
}));

router.post("/programmes/:id/withdraw", asyncHandler(async (req, res) => {
  const { submissionToken } = body<{ submissionToken: string }>(Api.WithdrawAuditProgrammeBody, req);
  const { id: userId, organizationId } = actor(req);
  const id = String(req.params.id);
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) throw new HttpError(404, "Audit programme not found");
  const row = await db.transaction(async tx => {
    // The reviewer takes the same row lock: whoever commits first determines the
    // state. If final approval has committed, this action cannot undo it.
    const [current] = await tx.select().from(auditSchedules)
      .where(and(active(auditSchedules, organizationId), eq(auditSchedules.id, id))).for("update");
    if (!current || !isProgramme(current)) throw new HttpError(404, "Audit programme not found");
    if (current.ownerId !== userId) throw new HttpError(403, "Only the creator can withdraw this schedule.");
    if (current.workflowState !== "submitted") throw new HttpError(409, "This schedule is no longer awaiting approval.");
    if (submissionToken !== programmeSubmissionToken(current)) throw new HttpError(409, "The submission changed. Refresh the schedule before trying again.");
    const children = (await tx.select().from(auditSchedules).where(active(auditSchedules, organizationId)))
      .filter(child => !isProgramme(child) && scheduleMeta(child).parentId === id);
    await assertProgrammeMutationAccess(req, current, children);
    const meta = scheduleMeta(current);
    let original = meta.beforeSubmission;
    if (!original) {
      // Old pending submissions already have canonical before/after audit
      // snapshots. Use the recorded pre-submit state; never guess Draft.
      const history = await programmeWorkflowHistory(tx, organizationId, [id]);
      const latest = history.at(-1);
      const submission = history.filter(event => event.action === "submit" || event.action === "resubmit").at(-1);
      const before = submission?.before as AnyRow | null;
      const after = submission?.after as AnyRow | null;
      if (latest?.after?.workflowState === "submitted" && after?.workflowState === "submitted"
        && (!meta.submissionDate || scheduleMeta(after).submissionDate === meta.submissionDate)
        && (before?.workflowState === "draft" || before?.workflowState === "sent_back")) {
        original = { workflowState: before.workflowState, reviewComments: scheduleMeta(before).reviewComments ?? null };
      }
    }
    if (original?.workflowState !== "draft" && original?.workflowState !== "sent_back") {
      throw new HttpError(409, "The status before submission was not recorded, so this schedule cannot be safely withdrawn.");
    }
    const now = new Date();
    const promotedIds = children.filter(child => (meta.autoPromotedChildIds ?? []).includes(child.id)).map(child => child.id);
    if (promotedIds.length) {
      const reverted = await tx.update(auditSchedules).set({ workflowState: "draft", updatedAt: now })
        .where(and(active(auditSchedules, organizationId), inArray(auditSchedules.id, promotedIds), eq(auditSchedules.workflowState, "submitted"))).returning();
      for (const child of reverted) await auditLog(req, "programme_withdraw", "audit_schedule", child.id, { ...child, workflowState: "submitted" }, child, tx as unknown as typeof db);
    }
    const [updated] = await tx.update(auditSchedules).set({
      workflowState: original.workflowState, updatedAt: now,
      status: JSON.stringify({ ...meta, approvalRoles: [], approvalIndex: 0, approvalParticipantIds: [],
        autoPromotedChildIds: [], beforeSubmission: undefined, submissionToken: undefined,
        reviewComments: original.reviewComments ?? null }),
    }).where(and(active(auditSchedules, organizationId), eq(auditSchedules.id, id))).returning();
    await tx.update(outboundEmails).set({ deliveryStatus: "cancelled", lastError: "Audit schedule withdrawn by its creator", updatedAt: now })
      .where(and(active(outboundEmails, organizationId), eq(outboundEmails.app, "audit"), eq(outboundEmails.entityId, id),
        inArray(outboundEmails.eventType, ["audit.audit_programme.submit", "audit.audit_programme.approve"]),
        inArray(outboundEmails.deliveryStatus, ["queued", "retrying"])));
    await auditLog(req, "withdraw", "audit_programme", id, current, updated, tx as unknown as typeof db);
    return updated;
  });
  void dispatchEmailRule({
    organizationId, app: "audit", entityType: "audit_programme", action: "withdraw",
    actorId: userId, entityId: id, record: row,
  });
  res.json(await programmeResponse(req, row, (await programmeChildren(req, id)).length));
}));

router.post("/programmes/:id/review", asyncHandler(async (req, res) => {
  const data = body<AnyRow>(Api.ReviewAuditProgrammeBody, req);
  if (data.decision === "send_back" && !data.comments?.trim()) throw new HttpError(422, "Comments are required when sending back");
  const [before] = await db.select().from(auditSchedules).where(and(active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, String(req.params.id))));
  if (!before || !scheduleMeta(before).programme) throw new HttpError(404, "Audit programme not found");
  if (before.workflowState !== "submitted") throw new HttpError(409, "Only submitted programmes may be reviewed");
  if (data.submissionToken && data.submissionToken !== programmeSubmissionToken(before)) {
    throw new HttpError(409, "The submission changed. Refresh the schedule before reviewing it.");
  }
  const meta = scheduleMeta(before); const role = (meta.approvalRoles ?? [])[meta.approvalIndex ?? 0];
  await assertProgrammeMutationAccess(req, before);
  const allowed = role ? await scheduleReviewAuthority(req, before, role.id) : null;
  if (!allowed) {
    const wasApprovalParticipant = (await Promise.all((meta.approvalRoles ?? []).map(candidate => roleUserIds(actor(req).organizationId, candidate.id))))
      .some(ids => ids.includes(actor(req).id));
    if (wasApprovalParticipant) throw new HttpError(409, "Programme approval advanced before this review was applied");
  }
  if (!allowed) throw new HttpError(403, "Only the current approval role may review this programme");
  if (allowed !== actor(req).id) req.auditDelegatedFor = allowed;
  const nextIndex = (meta.approvalIndex ?? 0) + 1; const complete = data.decision === "approve" && nextIndex >= (meta.approvalRoles ?? []).length;
  const participants = [...new Set([meta.submissionUserId ?? before.ownerId, ...(meta.approvalParticipantIds ?? []), actor(req).id].filter((id): id is string => Boolean(id)))];
  const finalEmailEnabled = complete && await auditApprovalEmailEnabled(db, {
    organizationId: actor(req).organizationId, actorId: actor(req).id, entityType: "audit_programme",
  });
  const attachFinalPdf = finalEmailEnabled && await auditApprovalAttachmentEnabled(db, {
    organizationId: actor(req).organizationId, actorId: actor(req).id, entityType: "audit_programme",
  });
  const childrenForApproval = complete ? await programmeChildren(req, before.id) : [];
  const memoDirectorSnapshots = complete
    ? await resolveScheduleMemoDirectors(actor(req).organizationId, childrenForApproval, { requireComplete: true })
    : undefined;
  const pdfAttachment = attachFinalPdf ? await storeEmailPdfAttachment(
    actor(req).organizationId, before.id,
    await renderAuditScheduleApprovalPdf({
      title: before.title, reference: meta.submissionReference, from: meta.submissionFrom, to: meta.submissionTo,
      approvalDate: new Date().toISOString(),
      subject: meta.submissionSubject ?? before.title, memo: meta.submissionMailBody ?? "",
      memoDirectors: memoDirectorSnapshots?.map(({ name, designation, signatureDataUrl }) => ({
        name, designation, signatureDataUrl,
      })),
      signatories: await finalProgrammePdfSignatories(actor(req).organizationId, before, actor(req).id),
      rows: childrenForApproval.map(child => {
        const detail = scheduleMeta(child);
        return {
          title: child.title, fromDate: detail.plannedStartDate ?? "", toDate: detail.plannedEndDate ?? "",
          auditCategory: detail.auditCategory ?? "", departmentProject: detail.departmentProject ?? "",
          ownerName: detail.processProductOwner ?? "", auditNumber: detail.auditNumber ?? "",
          qaqcReference: detail.qaqcReference ?? "", scope: detail.qaqcScope ?? "",
          clauses: detail.qaqcClauses ?? "", remarks: detail.remarks ?? "",
        };
      }),
    }),
  ) : undefined;
  let finalPdfQueued = false;
  const row = await db.transaction(async tx => {
    const [current] = await tx.select().from(auditSchedules).where(and(
      active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, before.id),
    )).for("update");
    if (!current || current.workflowState !== before.workflowState || current.status !== before.status) {
      throw new HttpError(409, "Programme changed while it was being reviewed");
    }
    if (req.auditDelegatedFor) {
      const children = (await tx.select().from(auditSchedules).where(active(auditSchedules, actor(req).organizationId)))
        .filter(child => !isProgramme(child) && scheduleMeta(child).parentId === current.id);
      await assertActiveAuditDelegation(req, "programme", current.id, programmeDelegationProject(children), scheduleDelegationReviewStage(current), tx);
    }
    const reviewedAt = new Date();
    const [updated] = await tx.update(auditSchedules).set({
      workflowState: data.decision === "send_back" ? "sent_back" : complete ? "approved" : "submitted",
      status: JSON.stringify({
        ...meta,
        ...(complete ? { lastApprovedAt: reviewedAt.toISOString(), memoDirectorSnapshots } : {}),
        approvalIndex: data.decision === "send_back" ? 0 : nextIndex,
        autoPromotedChildIds: data.decision === "send_back" ? [] : meta.autoPromotedChildIds ?? [],
        reviewComments: data.comments ?? null,
        approvalParticipantIds: data.decision === "approve" ? participants.filter(id => id !== (meta.submissionUserId ?? before.ownerId)) : meta.approvalParticipantIds ?? [],
      }),
      updatedAt: reviewedAt,
    }).where(eq(auditSchedules.id, before.id)).returning();
    if (!updated) throw new HttpError(409, "Programme changed while it was being reviewed");
    if (data.decision === "send_back") {
      const autoPromotedIds = meta.autoPromotedChildIds ?? [];
      if (autoPromotedIds.length) {
        const returned = await tx.update(auditSchedules).set({ workflowState: "draft", updatedAt: new Date() })
          .where(and(
            eq(auditSchedules.organizationId, actor(req).organizationId),
            inArray(auditSchedules.id, autoPromotedIds),
            eq(auditSchedules.workflowState, "submitted"),
            isNull(auditSchedules.deletedAt),
          )).returning();
        for (const child of returned) await auditLog(req, "programme_send_back", "audit_schedule", child.id,
          { ...child, workflowState: "submitted" }, child, tx as unknown as typeof db);
      }
    }
    if (complete) {
      const candidates = await tx.select().from(auditSchedules).where(active(auditSchedules, actor(req).organizationId));
      const childIds = candidates
        .filter(candidate => !isProgramme(candidate) && scheduleMeta(candidate).parentId === before.id)
        .map(candidate => candidate.id);
      if (childIds.length) {
        const approved = await tx.update(auditSchedules).set({ workflowState: "approved", updatedAt: new Date() })
          .where(and(eq(auditSchedules.organizationId, actor(req).organizationId), inArray(auditSchedules.id, childIds))).returning();
        for (const child of approved) {
          const prior = candidates.find(candidate => candidate.id === child.id);
          if (prior?.workflowState !== "approved") await auditLog(req, "programme_approve", "audit_schedule", child.id,
            prior, child, tx as unknown as typeof db);
        }
      }
    }
    if (data.decision === "approve") {
      const nextRole = (meta.approvalRoles ?? [])[nextIndex];
      const queuedEmail = await queueAuditApprovalEmail(tx as unknown as typeof db, {
        organizationId: actor(req).organizationId, actorId: actor(req).id,
        entityType: "audit_programme", entityId: updated.id,
        action: complete ? "approved_final" : "approve",
        record: updated, templateValues: { approval_level: role?.name, next_approval_level: nextRole?.name },
        recipientIds: complete ? participants : await roleUserIds(actor(req).organizationId, nextRole.id),
        recipientRoleIds: complete ? undefined : [nextRole.id],
        subject: complete ? `Approved: ${meta.submissionSubject ?? updated.title}` : meta.submissionSubject ?? `Approval requested: ${updated.title}`,
        text: complete
          ? `Audit Schedule "${updated.title}" has received final approval. The attached PDF begins with the submitted memo and includes the Audit Schedule Gantt chart.`
          : `${programmeSubmissionMemo(meta)}\n\nAudit Schedule "${updated.title}" is awaiting your approval at the next level. Open QMS360 QMS Audit to review it.`,
        attachments: pdfAttachment ? [pdfAttachment] : undefined,
      });
      if (complete && queuedEmail.queued > 0) finalPdfQueued = true;
    }
    if (data.decision === "send_back" && before.ownerId) {
      await queueAuditApprovalEmail(tx as unknown as typeof db, {
        organizationId: actor(req).organizationId, actorId: actor(req).id,
        entityType: "audit_programme", entityId: updated.id, action: "send_back",
        record: updated, templateValues: { approval_level: role?.name, review_comments: data.comments.trim() },
        recipientIds: [before.ownerId],
        ccRecipientIds: auditScheduleSendBackCcIds(before.ownerId, meta.approvalParticipantIds ?? [], actor(req).id),
        subject: `Sent back: ${meta.submissionSubject ?? updated.title}`,
        text: `Audit Schedule "${updated.title}" was sent back for revision.\n\nReviewer comments: ${data.comments.trim()}\n\nOpen QMS360 QMS Audit to revise and resubmit the Schedule.`,
      });
    }
    await auditLog(req, data.decision, "audit_programme", updated.id, current, updated, tx as unknown as typeof db);
    return updated;
  }).catch(async error => {
    if (pdfAttachment) {
      try { await removeEmailPdfAttachment(actor(req).organizationId, pdfAttachment.objectPath); }
      catch (cleanupError) { req.log.error({ cleanupError }, "Failed to clean up unqueued approval PDF"); }
    }
    throw error;
  });
  if (pdfAttachment && !finalPdfQueued) {
    try { await removeEmailPdfAttachment(actor(req).organizationId, pdfAttachment.objectPath); }
    catch (cleanupError) { req.log.error({ cleanupError }, "Failed to clean up unsent approval PDF"); }
  }
  if (data.decision === "send_back" && row.ownerId) await notify(db, "audit", { organizationId: actor(req).organizationId, userId: row.ownerId, type: "programme_decision", title: "Audit programme sent back", body: data.comments, entityType: "audit_programme", entityId: row.id });
  if (data.decision === "approve" && complete && row.ownerId) await notify(db, "audit", { organizationId: actor(req).organizationId, userId: row.ownerId, type: "programme_decision", title: "Audit programme approved", body: row.title, entityType: "audit_programme", entityId: row.id });
  if (data.decision === "approve" && !complete) {
    const next = (meta.approvalRoles ?? [])[nextIndex]; const recipients = await roleUserIds(actor(req).organizationId, next.id);
    await Promise.all(recipients.map(userId => notify(db, "audit", { organizationId: actor(req).organizationId, userId, type: "programme_submitted", title: "Audit programme awaiting approval", body: row.title, entityType: "audit_programme", entityId: row.id })));
  }
  res.json(await programmeResponse(req, row, (await programmeChildren(req, row.id)).length));
}));

router.get("/schedules", asyncHandler(async (req, res) => {
  const { page, limit } = pagination(req);
  const where = active(auditSchedules, actor(req).organizationId);
  const allItems = await db.select().from(auditSchedules).where(where).orderBy(desc(auditSchedules.year), desc(auditSchedules.updatedAt));
  const parentId = typeof req.query.parentId === "string" ? req.query.parentId : null;
  const filtered = allItems.filter(row => {
    const meta = scheduleMeta(row);
    if (meta.programme) return false;
    return parentId === "legacy" ? !meta.parentId : parentId ? meta.parentId === parentId : true;
  });
  const scoped = (await Promise.all(filtered.map(async (row) => (await scheduleInScope(req, row)) ? row : null))).filter(Boolean) as AnyRow[];
  const planRows = await db.select({ scheduleId: auditPlans.auditScheduleId }).from(auditPlans)
    .where(active(auditPlans, actor(req).organizationId));
  const plannedScheduleIds = new Set(planRows.map(plan => plan.scheduleId).filter(Boolean));
  const parents = new Map(allItems.filter(isProgramme).map(row => [row.id, row]));
  const offset = (page - 1) * limit;
  const pageRows = scoped.slice(offset, offset + limit);
  const additions = await historicalAdditions(actor(req).organizationId, pageRows);
  res.json(paginated(await Promise.all(pageRows.map(row =>
    scheduleResponse(req, row, plannedScheduleIds.has(row.id), parents.get(scheduleMeta(row).parentId ?? ""), additions))), scoped.length, page, limit));
}));
router.post("/schedules", asyncHandler(async (req, res) => {
  const data = body<AnyRow>(Api.CreateAuditScheduleBody, req);
  data.activityRoleAssignments = await resolveActivityAssignments(data.activityRoleAssignments, undefined,
    assignments => validateActivityRoleAssignments(actor(req).organizationId, assignments, data));
  await assertValidParent(actor(req).organizationId, data.parentId);
  const requestedProjectIds = data.projectIds?.length ? data.projectIds : [data.projectId].filter(Boolean);
  let projectIds = requestedProjectIds.length
    ? await assertProjectScopeInOrg(db, actor(req).organizationId, requestedProjectIds)
    : [];
  data.projectIds = projectIds;
  const scope = await getAuthorizedProjectScope(req, "audit");
  const processAudit = (data.auditTypes ?? []).includes(PROCESS_AUDIT_TYPE);
  const productAudit = (data.auditTypes ?? []).includes(PRODUCT_AUDIT_TYPE);
  if (processAudit && !String(data.departmentProject ?? "").trim()) throw new HttpError(422, "A department is required for a Quality Internal Process Audit schedule");
  if (processAudit) {
    projectIds = [];
    data.projectIds = [];
    if (!processDepartmentAllowed(scope, auditDepartmentId(data.departmentProject, await roleDepartments(actor(req).organizationId)))) throw new HttpError(403, "You do not have access to this department");
  }
  if (productAudit && !projectIds.length) throw new HttpError(422, "A project is required for a Quality Internal Product Audit schedule");
  if (!scope.unrestricted && !projectIds.length && !processAudit) throw new HttpError(422, "At least one project is required for a project-scoped Audit schedule");
  if (!scope.unrestricted && projectIds.some((id) => !scope.projectIds.includes(id))) throw new HttpError(403, "You do not have access to every selected project");
  await assertFieldAccess(req, "audit", "schedule", { mode: "create" });
  await assertFieldControls(req, "audit", "schedule", { mode: "create" });
  await Promise.all((data.auditTypes ?? []).map((value: string) =>
    assertLovValue(db, actor(req).organizationId, "audit_types", value)));
  await assertLovValue(db, actor(req).organizationId, "audit_categories", data.auditCategory);
  await assertScheduleCategoryTypes(actor(req).organizationId, data.auditCategory, data.auditTypes ?? []);
  assertScheduleDates(data);
  await assertScheduleParentDates(actor(req).organizationId, data.parentId, data);
  await assertScheduleLovs(actor(req).organizationId, data);
  const requestedValues = scheduleValues(data);
  const result = await db.transaction(async tx => {
    const { config } = await lockScheduleNumbering(tx, actor(req).organizationId);
    const [existingId] = await tx.select().from(auditSchedules).where(eq(auditSchedules.id, requestedValues.id)).limit(1);
    // Retry with the same identifier must not consume a number or replace the first allocation.
    if (existingId) {
      const previousMeta = scheduleMeta(existingId);
      const requestedMeta = scheduleMeta({ status: requestedValues.status });
      const comparable = { ...requestedMeta, auditNumber: previousMeta.auditNumber, qaqcReference: previousMeta.qaqcReference,
        auditNumberScope: previousMeta.auditNumberScope, auditNumberYear: previousMeta.auditNumberYear, auditNumberSequence: previousMeta.auditNumberSequence,
        postApprovalAddition: previousMeta.postApprovalAddition,
        qaqcReferenceYear: previousMeta.qaqcReferenceYear, qaqcReferenceSequence: previousMeta.qaqcReferenceSequence };
      if (existingId.organizationId !== actor(req).organizationId || !isMatchingScheduleCreate(existingId, {
        ...requestedValues, workflowState: (previousMeta.postApprovalAddition && requestedMeta.parentId === previousMeta.parentId
          ? "approved" : requestedValues.workflowState), status: JSON.stringify(comparable),
      })) throw new HttpError(409, "A schedule with this form identifier already exists.");
      if (existingId.deletedAt) {
        const [plan] = await tx.select({ id: auditPlans.id }).from(auditPlans).where(and(
          active(auditPlans, actor(req).organizationId), eq(auditPlans.auditScheduleId, existingId.id),
        )).limit(1);
        if (plan) throw new HttpError(409, "A deleted audit with an active plan cannot be reloaded");
        const [restored] = await tx.update(auditSchedules).set({ deletedAt: null, updatedAt: new Date() })
          .where(eq(auditSchedules.id, existingId.id)).returning();
        return { row: restored, created: true, restored: true };
      }
      return { row: existingId, created: false, restored: false };
    }
    let workflowState = requestedValues.workflowState;
    let approvedParent = false;
    let postApprovalAddition: AuditPostApprovalAddition | null = null;
    if (data.parentId) {
      const [parent] = await tx.select().from(auditSchedules).where(and(
        active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, String(data.parentId)),
      )).for("update");
      if (!parent || !isProgramme(parent)) throw new HttpError(422, "parentId must identify an active audit programme");
      if (parent.workflowState === "submitted") throw new HttpError(409, "Audits cannot be added to a submitted programme");
      if (parent.workflowState === "approved") {
        workflowState = "approved";
        approvedParent = true;
        const scheduleApprovedAt = scheduleMeta(parent).lastApprovedAt
          ?? scheduleApprovalAt(await programmeWorkflowHistory(tx, actor(req).organizationId, [parent.id]));
        postApprovalAddition = { addedAt: new Date().toISOString(), addedBy: actor(req).fullName, scheduleApprovedAt };
      }
    }
    const scopeKey = projectIds[0] ? `project:${projectIds[0]}` : `department:${String(data.departmentProject ?? "").trim().toLocaleLowerCase()}`;
    const schedulesForOrg = await tx.select({ status: auditSchedules.status }).from(auditSchedules)
      .where(eq(auditSchedules.organizationId, actor(req).organizationId));
    const used = schedulesForOrg.map(candidate => scheduleMeta(candidate)).flatMap(meta => [
      ...(meta.auditNumberScope === scopeKey ? [Number(meta.auditNumberSequence) || 0] : []),
      ...(meta.auditNumberHistory ?? []).filter(entry => entry.scope === scopeKey).map(entry => entry.sequence),
    ]);
    const sequence = Math.max(config.auditNumber.start - 1, ...used) + 1;
    if (sequence > config.auditNumber.end) throw new HttpError(409, "Audit Number range is exhausted for this department/project");
    const values = {
      ...requestedValues, workflowState,
      status: JSON.stringify({
        ...scheduleMeta({ status: requestedValues.status }),
        qaqcReference: "", auditNumber: formatAuditNumber(config.auditNumber, sequence),
        auditNumberScope: scopeKey, auditNumberSequence: sequence, postApprovalAddition,
      }),
    };
    const [created] = await tx.insert(auditSchedules)
      .values({ organizationId: actor(req).organizationId, ...values })
      .onConflictDoNothing({ target: auditSchedules.id })
      .returning();
    if (created) {
      if (approvedParent) {
        const siblings = (await tx.select().from(auditSchedules).where(active(auditSchedules, actor(req).organizationId)))
          .filter(candidate => candidate.id !== created.id && scheduleMeta(candidate).parentId === data.parentId);
        const referenceSequence = Math.max(siblings.length,
          ...siblings.map(candidate => scheduleMeta(candidate).qaqcReferenceSequence ?? 0)) + 1;
        if (referenceSequence > config.qaqcReference.end)
          throw new HttpError(409, "QA/QC Reference range is exhausted for this Audit Schedule");
        const fromDate = scheduleMeta(created).plannedStartDate;
        if (!fromDate || !/^\d{4}-\d{2}-\d{2}$/.test(fromDate))
          throw new HttpError(422, "A valid From Date is required for a QA/QC Reference");
        const [numbered] = await tx.update(auditSchedules).set({
          status: JSON.stringify({
            ...scheduleMeta(created),
            qaqcReference: formatQaqcReference(config.qaqcReference, fromDate, referenceSequence),
            qaqcReferenceYear: Number(fromDate.slice(0, 4)), qaqcReferenceSequence: referenceSequence,
          }),
        }).where(eq(auditSchedules.id, created.id)).returning();
        return { row: numbered, created: true, restored: false };
      }
      return { row: created, created: true, restored: false };
    }
    const [existing] = await tx.select().from(auditSchedules).where(eq(auditSchedules.id, values.id)).limit(1);
    if (existing?.organizationId === actor(req).organizationId && isMatchingScheduleCreate(existing, values)) {
      if (existing.deletedAt) {
        // Spreadsheet rows keep a deterministic ID for safe retries. Re-importing
        // an unchanged row after deletion should revive it, not collide with its tombstone.
        const [plan] = await tx.select({ id: auditPlans.id }).from(auditPlans).where(and(
          active(auditPlans, actor(req).organizationId), eq(auditPlans.auditScheduleId, existing.id),
        )).limit(1);
        if (plan) throw new HttpError(409, "A deleted audit with an active plan cannot be reloaded");
        const [restored] = await tx.update(auditSchedules).set({ deletedAt: null, updatedAt: new Date() })
          .where(and(eq(auditSchedules.id, existing.id), eq(auditSchedules.organizationId, actor(req).organizationId)))
          .returning();
        return { row: restored, created: true, restored: true };
      }
      return { row: existing, created: false, restored: false };
    }
    throw new HttpError(409, "A schedule with this form identifier already exists. Refresh the schedule list before creating another schedule.");
  });
  if (result.created) await auditLog(req, result.restored ? "restore" : "create", "audit_schedule", result.row.id, undefined, result.row);
  res.status(201).json(await scheduleResponse(req, result.row));
}));
router.get("/schedules/:id", asyncHandler(async (req, res) => {
  const [row] = await db.select().from(auditSchedules).where(and(active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, String(req.params.id))));
  await assertChildSchedule(row);
  if (!await scheduleInScope(req, row)) throw new HttpError(403, "You do not have access to this schedule");
  const [plan] = await db.select({ id: auditPlans.id }).from(auditPlans).where(and(
    active(auditPlans, actor(req).organizationId), eq(auditPlans.auditScheduleId, row.id),
  )).limit(1);
  res.json(await scheduleResponse(req, row, Boolean(plan)));
}));
router.put("/schedules/:id", asyncHandler(async (req, res) => {
  const data = body<AnyRow>(Api.UpdateAuditScheduleBody, req);
  const [before] = await db.select().from(auditSchedules).where(and(active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, String(req.params.id))));
  await assertChildSchedule(before);
  data.activityRoleAssignments = await resolveActivityAssignments(data.activityRoleAssignments, scheduleMeta(before).activityRoleAssignments,
    assignments => validateActivityRoleAssignments(actor(req).organizationId, assignments, data));
  data.parentId = data.parentId ?? scheduleMeta(before).parentId ?? null;
  await assertValidParent(actor(req).organizationId, data.parentId);
  const requestedProjectIds = data.projectIds?.length ? data.projectIds : [data.projectId].filter(Boolean);
  let projectIds = requestedProjectIds.length
    ? await assertProjectScopeInOrg(db, actor(req).organizationId, requestedProjectIds)
    : [];
  data.projectIds = projectIds;
  const scope = await getAuthorizedProjectScope(req, "audit");
  const processAudit = (data.auditTypes ?? []).includes(PROCESS_AUDIT_TYPE);
  const productAudit = (data.auditTypes ?? []).includes(PRODUCT_AUDIT_TYPE);
  if (processAudit && !String(data.departmentProject ?? "").trim()) throw new HttpError(422, "A department is required for a Quality Internal Process Audit schedule");
  if (processAudit) {
    projectIds = [];
    data.projectIds = [];
    if (!processDepartmentAllowed(scope, auditDepartmentId(data.departmentProject, await roleDepartments(actor(req).organizationId)))) throw new HttpError(403, "You do not have access to this department");
  }
  if (productAudit && !projectIds.length) throw new HttpError(422, "A project is required for a Quality Internal Product Audit schedule");
  if (!scope.unrestricted && !projectIds.length && !processAudit) throw new HttpError(422, "At least one project is required for a project-scoped Audit schedule");
  if (!scope.unrestricted && projectIds.some((id) => !scope.projectIds.includes(id))) throw new HttpError(403, "You do not have access to every selected project");
  if (!["draft", "sent_back"].includes(before.workflowState)) throw new HttpError(409, "Only draft or sent-back schedules may be edited");
  await assertFieldAccess(req, "audit", "schedule", { mode: "update", current: scheduleDto(before) });
  await assertFieldControls(req, "audit", "schedule", { mode: "update", current: scheduleDto(before) });
  await Promise.all((data.auditTypes ?? []).map((value: string) =>
    assertLovValue(db, actor(req).organizationId, "audit_types", value, { allowLegacy: scheduleMeta(before).auditTypes })));
  await assertLovValue(db, actor(req).organizationId, "audit_categories", data.auditCategory, { allowLegacy: [scheduleMeta(before).auditCategory ?? ""] });
  await assertScheduleCategoryTypes(actor(req).organizationId, data.auditCategory, data.auditTypes ?? [], scheduleMeta(before));
  assertScheduleDates(data);
  await assertScheduleParentDates(actor(req).organizationId, data.parentId, data);
  await assertScheduleLovs(actor(req).organizationId, data, scheduleMeta(before));
  const newScope = projectIds[0] ? `project:${projectIds[0]}` : `department:${String(data.departmentProject ?? "").trim().toLocaleLowerCase()}`;
  const values = scheduleValues(data);
  const [row] = await db.transaction(async tx => {
    const { config } = await lockScheduleNumbering(tx, actor(req).organizationId);
    const [current] = await tx.select().from(auditSchedules).where(and(
      active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, before.id),
    )).for("update");
    if (!current || current.status !== before.status || current.workflowState !== before.workflowState)
      throw new HttpError(409, "Schedule changed while it was being edited");
    await assertLinkedPlanDates(tx, req, current, data);
    const originalMeta = scheduleMeta(current);
    let numberMeta = {
      auditNumber: originalMeta.auditNumber ?? "",
      auditNumberScope: originalMeta.auditNumberScope,
      auditNumberYear: originalMeta.auditNumberYear,
      auditNumberSequence: originalMeta.auditNumberSequence,
      auditNumberHistory: originalMeta.auditNumberHistory ?? [],
    };
    if (originalMeta.auditNumberScope && originalMeta.auditNumberScope !== newScope) {
      const candidates = await tx.select({ status: auditSchedules.status }).from(auditSchedules)
        .where(eq(auditSchedules.organizationId, actor(req).organizationId));
      const used = candidates.map(candidate => scheduleMeta(candidate)).flatMap(meta => [
        ...(meta.auditNumberScope === newScope ? [Number(meta.auditNumberSequence) || 0] : []),
        ...(meta.auditNumberHistory ?? []).filter(entry => entry.scope === newScope).map(entry => entry.sequence),
      ]);
      const sequence = Math.max(config.auditNumber.start - 1, ...used) + 1;
      if (sequence > config.auditNumber.end) throw new HttpError(409, "Audit Number range is exhausted for this department/project");
      numberMeta = { auditNumber: formatAuditNumber(config.auditNumber, sequence),
        auditNumberScope: newScope, auditNumberYear: undefined, auditNumberSequence: sequence,
        auditNumberHistory: [
          ...(originalMeta.auditNumberHistory ?? []),
          { scope: originalMeta.auditNumberScope, year: originalMeta.auditNumberYear ?? 0,
            sequence: originalMeta.auditNumberSequence ?? 0 },
        ] };
    }
    values.status = JSON.stringify({
      ...scheduleMeta({ status: values.status }),
      qaqcReference: originalMeta.qaqcReference ?? "", ...numberMeta,
      qaqcReferenceYear: originalMeta.qaqcReferenceYear, qaqcReferenceSequence: originalMeta.qaqcReferenceSequence,
      postApprovalAddition: originalMeta.postApprovalAddition,
    });
    return tx.update(auditSchedules).set({ ...values, id: undefined, updatedAt: new Date() })
      .where(eq(auditSchedules.id, current.id)).returning();
  });
  await auditLog(req, "update", "audit_schedule", row.id, before, row);
  res.json(await scheduleResponse(req, row));
}));
router.delete("/schedules/:id", asyncHandler(async (req, res) => {
  const [before] = await db.select().from(auditSchedules).where(and(active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, String(req.params.id))));
  await assertChildSchedule(before);
  if (before.workflowState === "approved") throw new HttpError(409, "Approved child audits cannot be deleted");
  if (!await scheduleInScope(req, before)) throw new HttpError(403, "You do not have access to this schedule");
  const [row] = await db.update(auditSchedules).set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(and(active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, String(req.params.id)))).returning();
  if (!row) throw new HttpError(404, "Audit schedule not found");
  await auditLog(req, "delete", "audit_schedule", row.id, row);
  res.status(204).end();
}));
router.post("/schedules/:id/submit", asyncHandler(async (req, res) => {
  const submission = body<AnyRow>(Api.SubmitAuditScheduleBody, req);
  const [before] = await db.select().from(auditSchedules).where(and(active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, String(req.params.id))));
  await assertChildSchedule(before);
  if (!["draft", "sent_back"].includes(before.workflowState)) throw new HttpError(409, "Schedule is not eligible for submission");
  if (!await scheduleInScope(req, before)) throw new HttpError(403, "You do not have access to this schedule");
  const roles = await approvalRoleChain(actor(req).organizationId);
  if (!roles.length) throw new HttpError(422, "No active sequential Audit approval roles are configured. Assign an Approval Level to an active role with Approve / reject authorization.");
  const unstaffed = (await Promise.all(roles.map(async role => (await roleUserIds(actor(req).organizationId, role.id)).length ? null : role.name))).filter(Boolean);
  if (unstaffed.length) throw new HttpError(422, `Approval role has no active users: ${unstaffed.join(", ")}`);
  const firstApprovers = await roleUserIds(actor(req).organizationId, roles[0].id);
  const row = await db.transaction(async tx => {
    const { config } = await lockScheduleNumbering(tx, actor(req).organizationId);
    const [current] = await tx.select().from(auditSchedules).where(and(
      active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, before.id),
    )).for("update");
    if (!current || current.workflowState !== before.workflowState || current.status !== before.status)
      throw new HttpError(409, "Schedule changed while it was being submitted");
    const meta = scheduleMeta(current);
    const fromDate = meta.plannedStartDate;
    if (!meta.parentId && (!fromDate || !/^\d{4}-\d{2}-\d{2}$/.test(fromDate)))
      throw new HttpError(422, "A valid From Date is required for a QA/QC Reference");
    const [updated] = await tx.update(auditSchedules).set({
      workflowState: "submitted",
      status: JSON.stringify({
        ...meta,
        qaqcReference: meta.parentId ? meta.qaqcReference : formatQaqcReference(config.qaqcReference, fromDate!, 1),
        qaqcReferenceYear: meta.parentId ? meta.qaqcReferenceYear : Number(fromDate!.slice(0, 4)),
        qaqcReferenceSequence: meta.parentId ? meta.qaqcReferenceSequence : (meta.qaqcReferenceSequence ?? 1),
        approvalRoles: roles, approvalIndex: 0, reviewComments: null,
        submissionUserId: actor(req).id, approvalParticipantIds: [],
        submissionSubject: submission.subject.trim(), submissionMailBody: submission.mailBody.trim(),
      }),
      updatedAt: new Date(),
    }).where(eq(auditSchedules.id, current.id)).returning();
    if (updated) await queueAuditApprovalEmail(tx as unknown as typeof db, {
      organizationId: actor(req).organizationId, actorId: actor(req).id,
      entityType: "audit_schedule", entityId: updated.id, action: "submit",
      record: updated, templateValues: { next_approval_level: roles[0].level },
      recipientIds: firstApprovers, recipientRoleIds: [roles[0].id], subject: submission.subject.trim(),
      text: `${submission.mailBody.trim()}\n\nAudit "${updated.title}" is awaiting your approval at level ${roles[0].level}. Open QMS360 QMS Audit to review it.`,
    });
    return updated;
  });
  if (!row) throw new HttpError(409, "Schedule changed while it was being submitted");
  const recipients = await roleUserIds(actor(req).organizationId, roles[0].id);
  await Promise.all(recipients.filter(id => id !== actor(req).id).map(userId => notify(db, "audit", {
    organizationId: actor(req).organizationId, userId, type: "schedule_submitted",
    title: "Audit schedule awaiting review", body: `${row.title} has been submitted.`, entityType: "audit_schedule", entityId: row.id,
  })));
  await auditLog(req, "submit", "audit_schedule", row.id, before, row);
  res.json(await scheduleResponse(req, row));
}));
router.post("/schedules/:id/review", asyncHandler(async (req, res) => {
  const data = body<AnyRow>(Api.ReviewAuditScheduleBody, req);
  if (data.decision === "send_back" && !data.comments?.trim()) throw new HttpError(422, "Comments are required when sending back");
  const [before] = await db.select().from(auditSchedules).where(and(active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, String(req.params.id))));
  await assertChildSchedule(before);
  if (before.workflowState !== "submitted") throw new HttpError(409, "Only submitted schedules may be reviewed");
  if (!await scheduleInScope(req, before)) throw new HttpError(403, "You do not have access to this schedule");
  const meta = scheduleMeta(before);
  const role = (meta.approvalRoles ?? [])[meta.approvalIndex ?? 0];
  const allowed = role ? await scheduleReviewAuthority(req, before, role.id) : null;
  if (!allowed) {
    const wasApprovalParticipant = (await Promise.all((meta.approvalRoles ?? []).map(candidate => roleUserIds(actor(req).organizationId, candidate.id))))
      .some(ids => ids.includes(actor(req).id));
    if (wasApprovalParticipant) throw new HttpError(409, "Schedule approval advanced before this review was applied");
  }
  if (!allowed) throw new HttpError(403, "Only the current approval role may review this schedule");
  if (allowed !== actor(req).id) req.auditDelegatedFor = allowed;
  const nextIndex = (meta.approvalIndex ?? 0) + 1;
  const complete = data.decision === "approve" && nextIndex >= (meta.approvalRoles ?? []).length;
  const participants = [...new Set([meta.submissionUserId ?? before.ownerId, ...(meta.approvalParticipantIds ?? []), actor(req).id].filter((id): id is string => Boolean(id)))];
  const detail = scheduleMeta(before);
  const finalEmailEnabled = complete && await auditApprovalEmailEnabled(db, {
    organizationId: actor(req).organizationId, actorId: actor(req).id, entityType: "audit_schedule",
  });
  const attachFinalPdf = finalEmailEnabled && await auditApprovalAttachmentEnabled(db, {
    organizationId: actor(req).organizationId, actorId: actor(req).id, entityType: "audit_schedule",
  });
  const memoDirectorSnapshots = complete
    ? await resolveScheduleMemoDirectors(actor(req).organizationId, [before], { requireComplete: true })
    : undefined;
  const pdfAttachment = attachFinalPdf ? await storeEmailPdfAttachment(
    actor(req).organizationId, before.id,
    await renderAuditScheduleApprovalPdf({
      title: before.title, subject: detail.submissionSubject ?? before.title, memo: detail.submissionMailBody ?? "",
      approvalDate: new Date().toISOString(),
      memoDirectors: memoDirectorSnapshots?.map(({ name, designation, signatureDataUrl }) => ({
        name, designation, signatureDataUrl,
      })),
      rows: [{
        title: before.title, fromDate: detail.plannedStartDate ?? "", toDate: detail.plannedEndDate ?? "",
        auditCategory: detail.auditCategory ?? "", departmentProject: detail.departmentProject ?? "",
        ownerName: detail.processProductOwner ?? "", auditNumber: detail.auditNumber ?? "",
        qaqcReference: detail.qaqcReference ?? "", scope: detail.qaqcScope ?? "",
        clauses: detail.qaqcClauses ?? "", remarks: detail.remarks ?? "",
      }],
    }),
  ) : undefined;
  let finalPdfQueued = false;
  const row = await db.transaction(async tx => {
    await assertActiveAuditDelegation(req, "schedule", before.id, scheduleDelegationProject(before), scheduleDelegationReviewStage(before), tx);
    const [updated] = await tx.update(auditSchedules).set({
      workflowState: data.decision === "send_back" ? "sent_back" : complete ? "approved" : "submitted",
      status: JSON.stringify({
        ...meta,
        ...(complete ? { memoDirectorSnapshots } : {}),
        approvalIndex: data.decision === "send_back" ? 0 : nextIndex,
        reviewComments: data.comments ?? null,
        approvalParticipantIds: data.decision === "approve" ? participants.filter(id => id !== (meta.submissionUserId ?? before.ownerId)) : meta.approvalParticipantIds ?? [],
      }),
      updatedAt: new Date(),
    }).where(and(eq(auditSchedules.id, before.id), eq(auditSchedules.workflowState, before.workflowState), eq(auditSchedules.status, before.status))).returning();
    if (updated && data.decision === "approve") {
      const nextRole = (meta.approvalRoles ?? [])[nextIndex];
      const queuedEmail = await queueAuditApprovalEmail(tx as unknown as typeof db, {
        organizationId: actor(req).organizationId, actorId: actor(req).id,
        entityType: "audit_schedule", entityId: updated.id, action: complete ? "approved_final" : "approve",
        record: updated, templateValues: { approval_level: role?.name, next_approval_level: nextRole?.name },
        recipientIds: complete ? participants : await roleUserIds(actor(req).organizationId, nextRole.id),
        recipientRoleIds: complete ? undefined : [nextRole.id],
        subject: complete ? `Approved: ${meta.submissionSubject ?? updated.title}` : meta.submissionSubject ?? `Approval requested: ${updated.title}`,
        text: complete
          ? `Audit "${updated.title}" has received final approval. The attached PDF begins with the submitted memo and includes the Gantt chart.`
          : `${meta.submissionMailBody ?? ""}\n\nAudit "${updated.title}" is awaiting your approval at the next level. Open QMS360 QMS Audit to review it.`,
        attachments: pdfAttachment ? [pdfAttachment] : undefined,
      });
      if (complete && queuedEmail.queued > 0) finalPdfQueued = true;
    }
    if (updated && data.decision === "send_back" && before.ownerId) {
      await queueAuditApprovalEmail(tx as unknown as typeof db, {
        organizationId: actor(req).organizationId, actorId: actor(req).id,
        entityType: "audit_schedule", entityId: updated.id, action: "send_back",
        record: updated, templateValues: { approval_level: role?.name, review_comments: data.comments.trim() },
        recipientIds: [before.ownerId],
        ccRecipientIds: auditScheduleSendBackCcIds(before.ownerId, meta.approvalParticipantIds ?? [], actor(req).id),
        subject: `Sent back: ${meta.submissionSubject ?? updated.title}`,
        text: `Audit "${updated.title}" was sent back for revision.\n\nReviewer comments: ${data.comments.trim()}\n\nOpen QMS360 QMS Audit to revise and resubmit it.`,
      });
    }
    return updated;
  }).catch(async error => {
    if (pdfAttachment) {
      try { await removeEmailPdfAttachment(actor(req).organizationId, pdfAttachment.objectPath); }
      catch (cleanupError) { req.log.error({ cleanupError }, "Failed to clean up unqueued approval PDF"); }
    }
    throw error;
  });
  if (pdfAttachment && !finalPdfQueued) {
    try { await removeEmailPdfAttachment(actor(req).organizationId, pdfAttachment.objectPath); }
    catch (cleanupError) { req.log.error({ cleanupError }, "Failed to clean up unsent approval PDF"); }
  }
  if (!row) throw new HttpError(409, "Schedule changed while it was being reviewed");
  if ((data.decision === "send_back" || complete) && before.ownerId) await notify(db, "audit", {
    organizationId: actor(req).organizationId, userId: before.ownerId, type: "schedule_decision",
    title: `Audit schedule ${data.decision === "send_back" ? "sent back" : "approved"}`,
    body: data.comments || row.title, entityType: "audit_schedule", entityId: row.id,
  });
  if (data.decision === "approve" && !complete) {
    const next = (meta.approvalRoles ?? [])[nextIndex];
    const recipients = await roleUserIds(actor(req).organizationId, next.id);
    await Promise.all(recipients.map(userId => notify(db, "audit", {
      organizationId: actor(req).organizationId, userId, type: "schedule_submitted",
      title: "Audit schedule awaiting review", body: row.title, entityType: "audit_schedule", entityId: row.id,
    })));
  }
  await auditLog(req, data.decision, "audit_schedule", row.id, before, row);
  res.json(await scheduleResponse(req, row));
}));

const PLAN_LANGUAGE = "Verbal: English\nWriting: English";
type PlanActivity = DatedActivity & { id: string; section: string; remarks: string; auditeeId: string; roleIds?: string[]; auditeeIds?: string[] };
type PlanMeta = {
  auditMethods?: string[]; auditCriteria?: string[];
  planNumber?: string; planNumberScope?: string; planNumberYear?: number; planNumberSequence?: number;
  objectives?: string | null; leadAuditorId?: string; processOwnerIds?: string[]; feasibilityNotes?: string | null;
  auditFeasible?: boolean; auditTitle?: string; auditeeId?: string; auditeeRoleIds?: string[]; auditeeUserIds?: string[]; qaqcScope?: string; auditTypes?: string[];
  auditObjective?: string; auditLanguage?: string; qaqcReference?: string; description?: string | null; startDateTime?: string;
  endDateTime?: string; openingMeetingDateTime?: string; closingMeetingDateTime?: string; activitySection?: string;
  activityRemarks?: string; activityAuditeeId?: string; activityDateTime?: string; auditPlanCirculation?: string;
  activities?: PlanActivity[];
  circulationRoleIds?: string[];
  startDateTimeRemark?: string; endDateTimeRemark?: string;
  openingMeetingDateTimeRemark?: string; closingMeetingDateTimeRemark?: string;
};
const planMeta = (row: AnyRow): PlanMeta => parseJson(row.status, {});
function assertPlanDates(data: AnyRow, schedule: AnyRow, activities: DatedActivity[] = data.activities ?? []) {
  const errors = auditPlanDateErrors(data, scheduleMeta(schedule), activities);
  if (Object.keys(errors).length) throw new HttpError(422, Object.values(errors).join("; "));
}
async function assertLinkedPlanDates(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], req: Request, schedule: AnyRow, data: AnyRow) {
  const old = scheduleMeta(schedule);
  const bounds = { plannedStartDate: dateOnly(data.plannedStartDate), plannedEndDate: dateOnly(data.plannedEndDate) };
  if (old.plannedStartDate === bounds.plannedStartDate && old.plannedEndDate === bounds.plannedEndDate) return;
  const plans = await tx.select().from(auditPlans).where(and(
    active(auditPlans, actor(req).organizationId), eq(auditPlans.auditScheduleId, schedule.id),
  ));
  for (const plan of plans) {
    const dto = planDto(plan);
    const errors = auditPlanDateErrors(dto, bounds, dto.activities);
    if (Object.keys(errors).length) throw new HttpError(409,
      `Audit date range cannot change because linked Audit Plan "${dto.auditTitle}" would be invalid: ${Object.values(errors).join("; ")}`);
  }
}
const planDto = (row: AnyRow) => {
  const meta = planMeta(row);
   const fallbackDateTime = "";
  const auditTypes = meta.auditTypes ?? parseJson(row.criteria, row.criteria ? [row.criteria] : []);
  return {
    id: row.id, scheduleId: row.auditScheduleId!, auditFeasible: meta.auditFeasible ?? true,
    planNumber: meta.planNumber ?? "",
    auditTitle: meta.auditTitle ?? row.scope ?? "Audit Plan", leadAuditorId: meta.leadAuditorId ?? row.teamMemberIds[0] ?? "",
    teamMemberIds: row.teamMemberIds, auditeeId: meta.auditeeId ?? meta.processOwnerIds?.[0] ?? "",
    auditeeRoleIds: meta.auditeeRoleIds ?? [],
    auditeeUserIds: meta.auditeeUserIds,
    circulationRoleIds: meta.circulationRoleIds,
    auditMethods: meta.auditMethods ?? [], auditCriteria: meta.auditCriteria ?? [],
    qaqcScope: meta.qaqcScope ?? row.scope ?? "", auditTypes, auditLanguage: meta.auditLanguage ?? PLAN_LANGUAGE,
    auditObjective: meta.auditObjective ?? "",
    qaqcReference: meta.qaqcReference ?? "", description: meta.description ?? meta.objectives ?? null,
    startDateTime: meta.startDateTime ?? fallbackDateTime, endDateTime: meta.endDateTime ?? fallbackDateTime,
    openingMeetingDateTime: meta.openingMeetingDateTime ?? fallbackDateTime, closingMeetingDateTime: meta.closingMeetingDateTime ?? fallbackDateTime,
    startDateTimeRemark: meta.startDateTimeRemark ?? "", endDateTimeRemark: meta.endDateTimeRemark ?? "",
    openingMeetingDateTimeRemark: meta.openingMeetingDateTimeRemark ?? "", closingMeetingDateTimeRemark: meta.closingMeetingDateTimeRemark ?? "",
    activitySection: meta.activitySection ?? row.location ?? "General Requirement",
    activityRemarks: meta.activityRemarks ?? meta.feasibilityNotes ?? "", activityAuditeeId: meta.activityAuditeeId ?? meta.auditeeId ?? meta.processOwnerIds?.[0] ?? "",
    activities: datedActivities(meta.activities?.length ? meta.activities : [{
      id: `legacy-${row.id}`, section: meta.activitySection ?? row.location ?? "General Requirement",
      remarks: meta.activityRemarks ?? meta.feasibilityNotes ?? "",
      auditeeId: meta.activityAuditeeId ?? meta.auditeeId ?? meta.processOwnerIds?.[0] ?? "",
    }], meta.activityDateTime),
    activityDateTime: meta.activityDateTime ?? "", auditPlanCirculation: meta.auditPlanCirculation ?? "",
    scope: row.scope ?? "", objectives: meta.objectives ?? null,
    criteria: auditTypes, auditDate: row.auditDate ? new Date(row.auditDate) : new Date(0),
    location: row.location ?? "",
    processOwnerIds: meta.processOwnerIds ?? [], feasibilityNotes: meta.feasibilityNotes ?? null,
    status: ({ draft: "Draft", shared: "Shared", active: "Active", completed: "Completed" } as AnyRow)[row.workflowState] ?? "Draft",
  };
};
const planValues = (data: AnyRow) => ({
  id: data.id, auditScheduleId: data.scheduleId, scope: data.qaqcScope ?? data.scope,
  criteria: JSON.stringify(data.auditTypes ?? data.criteria ?? []),
   auditDate: plannedDate(data.startDateTime ?? data.auditDate)!, location: data.location,
  teamMemberIds: data.teamMemberIds,
  workflowState: String(data.status).toLowerCase(),
  status: JSON.stringify({
    objectives: data.objectives ?? null, leadAuditorId: data.leadAuditorId, processOwnerIds: data.processOwnerIds ?? [],
    auditMethods: data.auditMethods ?? [], auditCriteria: data.auditCriteria ?? [],
    feasibilityNotes: data.feasibilityNotes ?? null, auditFeasible: data.auditFeasible, auditTitle: data.auditTitle,
    auditeeId: data.auditeeId, auditeeRoleIds: data.auditeeRoleIds ?? [], auditeeUserIds: data.auditeeUserIds,
    qaqcScope: data.qaqcScope, auditTypes: data.auditTypes, auditLanguage: data.auditLanguage,
    auditObjective: data.auditObjective,
    qaqcReference: data.qaqcReference, description: data.description ?? null, startDateTime: data.startDateTime,
    endDateTime: data.endDateTime, openingMeetingDateTime: data.openingMeetingDateTime,
    closingMeetingDateTime: data.closingMeetingDateTime, activitySection: data.activitySection,
    startDateTimeRemark: data.startDateTimeRemark ?? "", endDateTimeRemark: data.endDateTimeRemark ?? "",
    openingMeetingDateTimeRemark: data.openingMeetingDateTimeRemark ?? "", closingMeetingDateTimeRemark: data.closingMeetingDateTimeRemark ?? "",
    activityRemarks: data.activityRemarks, activityAuditeeId: data.activityAuditeeId,
    activities: data.activities,
    activityDateTime: data.activities?.[0]?.plannedStartDateTime, auditPlanCirculation: data.auditPlanCirculation,
    circulationRoleIds: data.circulationRoleIds,
  }),
});
async function participantContext(organizationId: string, data: AnyRow): Promise<ParticipantContext> {
  const process = data.auditTypes?.includes(PROCESS_AUDIT_TYPE) ?? false;
  return { projectIds: process ? [] : data.projectIds?.length ? data.projectIds : [data.projectId].filter(Boolean),
    process, departmentId: process ? auditDepartmentId(data.departmentProject, await roleDepartments(organizationId)) : null };
}
async function scheduleParticipantContext(organizationId: string, schedule: AnyRow) {
  // The persisted individual schedule owns the project; caller claims and legacy
  // metadata must not override its actual project column.
  return participantContext(organizationId, { ...scheduleMeta(schedule),
    projectId: schedule.projectId, projectIds: schedule.projectId ? [schedule.projectId] : [] });
}
async function auditPlanUsers(organizationId: string, context?: ParticipantContext, teamOnly = false, auditeeOnly = false) {
  const ownerRoles = context?.process && teamOnly ? new Set((await db.select({
    id: auditWorkspaceRolePermissions.workspaceRoleId,
  }).from(auditWorkspaceRolePermissions)
    .innerJoin(auditPermissions, and(
      eq(auditPermissions.id, auditWorkspaceRolePermissions.permissionId),
      eq(auditPermissions.organizationId, organizationId),
      eq(auditPermissions.key, "product_process_owner"), isNull(auditPermissions.deletedAt),
    )).where(and(
      eq(auditWorkspaceRolePermissions.organizationId, organizationId),
      isNull(auditWorkspaceRolePermissions.deletedAt),
    ))).map(row => row.id)) : new Set<string>();
  const rows = await db.select({ id: users.id, fullName: users.fullName, email: users.email, designation: users.designation,
    roleId: auditUserWorkspaceRoles.workspaceRoleId,
    projectIds: auditUserWorkspaceRoles.projectIds, businessUnitIds: auditUserWorkspaceRoles.businessUnitIds,
    departmentIds: auditUserWorkspaceRoles.departmentIds }).from(users)
    .innerJoin(auditUserWorkspaceRoles, and(
      eq(auditUserWorkspaceRoles.userId, users.id), eq(auditUserWorkspaceRoles.organizationId, organizationId),
      eq(auditUserWorkspaceRoles.status, "active"), isNull(auditUserWorkspaceRoles.deletedAt),
    ))
    .innerJoin(auditWorkspaceRoles, and(
      eq(auditWorkspaceRoles.id, auditUserWorkspaceRoles.workspaceRoleId), eq(auditWorkspaceRoles.organizationId, organizationId),
      eq(auditWorkspaceRoles.status, "active"), isNull(auditWorkspaceRoles.deletedAt),
    ))
    .where(and(eq(users.organizationId, organizationId), eq(users.accessStatus, "active"), isNull(users.deletedAt)))
    .orderBy(asc(users.fullName));
  return [...new Map(rows.filter(row => context?.process && teamOnly
    ? processTeamAssignmentMatches(row, context.departmentId, ownerRoles.has(row.roleId))
    : auditeeOnly ? auditeeAssignmentMatches(row, context) : participantAssignmentMatches(row, context))
    .map(({ projectIds, businessUnitIds, departmentIds, roleId, ...row }) => [row.id, row] as const)).values()];
}
async function activityRoleOptions(organizationId: string) {
  return db.select({ id: auditWorkspaceRoles.id, name: auditWorkspaceRoles.name }).from(auditWorkspaceRoles)
    .where(and(active(auditWorkspaceRoles, organizationId), eq(auditWorkspaceRoles.status, "active")))
    .orderBy(asc(auditWorkspaceRoles.name));
}
async function validateActivityRoleAssignments(organizationId: string, assignments: ActivityRoleAssignment[], data: AnyRow) {
  if (!assignments.length) return [];
  const [roles, people] = await Promise.all([activityRoleOptions(organizationId), auditPlanUsers(organizationId, await participantContext(organizationId, data))]);
  return normalizeActivityAssignments(assignments, new Set(roles.map(role => role.id)), new Set(people.map(user => user.id)));
}
async function normalizeAuditPlan(req: Request, data: AnyRow, schedule: AnyRow, saved?: PlanMeta) {
  const scheduleData = scheduleDto(schedule);
  const dateErrors = validateAuditPlanDates(Object.fromEntries(auditPlanDateFields.map(({ key }) =>
    [key, typeof req.body?.[key] === "string" ? req.body[key] : data[key]])),
  scheduleMeta(schedule).plannedStartDate, scheduleMeta(schedule).plannedEndDate);
  if (Object.keys(dateErrors).length) throw new HttpError(422, Object.values(dateErrors).join("\n"));
  const activities: PlanActivity[] = Array.isArray(data.activities) && data.activities.length
    ? data.activities
    : [{ id: `legacy-${data.id}`, section: data.activitySection, remarks: data.activityRemarks, auditeeId: data.activityAuditeeId }];
  for (const activity of activities) {
    if (activity.auditeeIds !== undefined) {
      activity.auditeeIds = [...new Set(activity.auditeeIds)];
      activity.auditeeId = activity.auditeeIds[0] ?? "";
    }
    if (activity.roleIds !== undefined) activity.roleIds = [...new Set(activity.roleIds)];
  }
  const activityRoles = new Set((activities.some(activity => activity.roleIds?.length)
    ? await activityRoleOptions(actor(req).organizationId) : []).map(role => role.id));
  if (activities.some(activity => activity.roleIds?.some(id => !activityRoles.has(id)))) {
    throw new HttpError(422, "Select active QMS Audit roles for each activity");
  }
  const required = [
    "auditTitle", "leadAuditorId", "qaqcScope", "auditObjective", "auditLanguage", "qaqcReference",
    "startDateTime", "endDateTime", "openingMeetingDateTime", "closingMeetingDateTime",
  ];
  const auditeeUserIds = data.auditeeUserIds === undefined ? saved?.auditeeUserIds : [...new Set<string>(data.auditeeUserIds)];
  const auditeeRoleIds = auditeeUserIds === undefined ? saved?.auditeeRoleIds ?? [] : [];
  if (typeof data.auditFeasible !== "boolean" || required.some((key) => !String(data[key] ?? "").trim()) || !data.teamMemberIds?.length || !data.auditTypes?.length) {
    throw new HttpError(422, "Complete all mandatory Audit Plan fields");
  }
  if (activities.some(activity => !activity.id || !activity.section?.trim() || !activity.remarks?.trim() || !hasAuditActivityAuditeeSelection(activity))) {
    throw new HttpError(422, "Complete Activities / Section and Remarks, and select at least one Auditee for every activity row");
  }
  const duplicateActivitySections = duplicateAuditPlanActivitySections(activities.map(activity => activity.section));
  if (duplicateActivitySections.length) {
    throw new HttpError(422, "Each Activities / Section value except OTHERS can be selected only once");
  }
  await Promise.all(activities.map(activity =>
    assertLovValue(db, actor(req).organizationId, "activities", activity.section)));
  if (!saved) {
    const activeActivities = await getLovValues(db, actor(req).organizationId, "activities");
    const hasAuditTypeLinks = activeActivities.some(option => {
      const linked = (option.metadata as Record<string, unknown> | null)?.auditTypeValues;
      return Array.isArray(linked) && linked.some(value => typeof value === "string");
    });
    if (hasAuditTypeLinks) {
      const selectedTypes = new Set<string>(data.auditTypes);
      const allowedSections = new Set(
        activeActivities.filter(option => {
          const linked = (option.metadata as Record<string, unknown> | null)?.auditTypeValues;
          return Array.isArray(linked) && linked.some(value => typeof value === "string" && selectedTypes.has(value));
        }).map(option => option.value),
      );
      if (activities.some(activity => !allowedSections.has(activity.section))) {
        throw new HttpError(422, "Select only Activities linked to the selected Audit Type.");
      }
    }
  }
  assertPlanDates(data, schedule, activities);
  const context = await scheduleParticipantContext(actor(req).organizationId, schedule);
  const options = await auditPlanUsers(actor(req).organizationId, context);
  const usersById = new Map(options.map((option) => [option.id, option]));
  const teamOptions = await auditPlanUsers(actor(req).organizationId,
    await scheduleParticipantContext(actor(req).organizationId, schedule), true);
  const teamIds = new Set(teamOptions.map(user => user.id));
  if (data.teamMemberIds.some((id: string) => !teamIds.has(id))) {
    throw new HttpError(422, "Select Audit Team members with a Process / Product Owner role for this department or organization-wide Audit access");
  }
  const participantIds = [...new Set([data.leadAuditorId, ...data.teamMemberIds, ...activities.flatMap(auditActivityAuditeeIds)])];
  if (participantIds.some((id) => !usersById.has(id))) throw new HttpError(422, "Select active QMS Audit users eligible for this audit's project or department; replace unavailable selections");
  if (context.process) {
    const teamIds = new Set((await auditPlanUsers(actor(req).organizationId, context, true)).map(user => user.id));
    if (data.teamMemberIds.some((id: string) => !teamIds.has(id))) {
      throw new HttpError(422, "Select Audit Team members with a Process / Product Owner role for this department or organization-wide Audit access");
    }
  }
  const parentId = scheduleMeta(schedule).parentId;
  if (parentId) {
    const [parent] = await db.select({ status: auditSchedules.status }).from(auditSchedules).where(and(
      active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, parentId),
    )).limit(1);
    if (!parent || !isProgramme(parent)) throw new HttpError(422, "The parent Audit Schedule is unavailable");
    const selectedLeads = scheduleMeta(parent).teamLeadIds;
    if (selectedLeads && !selectedLeads.includes(data.leadAuditorId)) {
      throw new HttpError(422, "Lead / Internal Auditor must be one of the Audit Team Leads selected when the schedule was created");
    }
    if (selectedLeads && !(await auditUsersWithMarker(actor(req).organizationId, "audit_team_lead",
      await scheduleParticipantContext(actor(req).organizationId, schedule)))
      .some(user => user.id === data.leadAuditorId)) {
      throw new HttpError(422, "The selected lead must have an Audit Team Lead assignment eligible for this audit");
    }
  }
  if (auditeeUserIds !== undefined || !auditeeRoleIds.length) {
    const eligible = auditeeUserIds?.length ? await auditPlanUsers(actor(req).organizationId, context, false, true) : [];
    const error = auditPlanAuditeeSelectionError(auditeeUserIds ?? [], data.leadAuditorId, data.teamMemberIds, new Set(eligible.map(user => user.id)));
    if (error) throw new HttpError(422, error);
  }
  if (!saved && auditeeUserIds !== undefined) {
    const selectedPlanAuditees = new Set(auditeeUserIds);
    if (activities.some(activity => {
      const selectedActivityAuditees = auditActivityAuditeeIds(activity);
      return !selectedActivityAuditees.length || selectedActivityAuditees.some(id => !selectedPlanAuditees.has(id));
    })) {
      throw new HttpError(422, "Select one or more activity Auditees from field 5 for every activity row");
    }
  }
  const circulationRoleIds = data.circulationRoleIds === undefined
    ? undefined : [...new Set(data.circulationRoleIds)] as string[];
  let circulationRoleNames: string[] | undefined;
  if (circulationRoleIds !== undefined && circulationRoleIds.length) {
    if (circulationRoleIds.some(id => !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id))) {
      throw new HttpError(422, "Select active QMS Audit workspace roles for Audit Plan Circulation");
    }
    const roles = await db.select({ id: auditWorkspaceRoles.id, name: auditWorkspaceRoles.name })
      .from(auditWorkspaceRoles).where(and(
        active(auditWorkspaceRoles, actor(req).organizationId),
        inArray(auditWorkspaceRoles.id, circulationRoleIds),
        eq(auditWorkspaceRoles.status, "active"),
      ));
    if (roles.length !== circulationRoleIds.length) {
      throw new HttpError(422, "Select active QMS Audit workspace roles for Audit Plan Circulation");
    }
    const byId = new Map(roles.map(role => [role.id, role.name]));
    circulationRoleNames = circulationRoleIds.map(id => byId.get(id)!);
  }
  const circulationIds = [...new Set([data.leadAuditorId, ...data.teamMemberIds])];
  return {
    ...data,
    auditeeId: activities[0].auditeeId,
    auditeeRoleIds,
    auditeeUserIds,
    circulationRoleIds,
    activities: activities.map(({ legacyDateTimeDerived: _derived, ...activity }) => activity),
    activitySection: activities[0].section,
    activityRemarks: activities[0].remarks,
    activityAuditeeId: activities[0].auditeeId,
    auditTitle: scheduleData.title,
    auditObjective: String(data.auditObjective).trim(),
    // Schedule scope is an initial default; retain this Plan's prepared scope.
    qaqcScope: data.qaqcScope,
    auditTypes: scheduleData.auditTypes,
    auditLanguage: PLAN_LANGUAGE,
    qaqcReference: scheduleData.qaqcReference,
    auditPlanCirculation: circulationRoleNames?.join(", ") ?? (saved ? data.auditPlanCirculation : circulationIds.map(id => usersById.get(id)!.fullName).join(", ")),
    processOwnerIds: auditeeUserIds ?? saved?.processOwnerIds ?? [],
    location: scheduleData.location,
  };
}
async function optionContext(req: Request, allowDraft: boolean): Promise<ParticipantContext> {
  const organizationId = actor(req).organizationId;
  for (const key of ["scheduleId", "projectId", "retainedScheduleId"]) {
    if (req.query[key] !== undefined && (typeof req.query[key] !== "string" ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(req.query[key] as string))) {
      throw new HttpError(422, `Select a valid ${key}`);
    }
  }
  if (typeof req.query.scheduleId === "string" && req.query.scheduleId) {
    const [schedule] = await db.select().from(auditSchedules).where(and(
      active(auditSchedules, organizationId), eq(auditSchedules.id, req.query.scheduleId)));
    await assertChildSchedule(schedule);
    if (!await scheduleInScope(req, schedule)) throw new HttpError(403, "You do not have access to this schedule");
    return scheduleParticipantContext(organizationId, schedule);
  }
  if (!allowDraft) throw new HttpError(422, "Select an individual audit before loading eligible users");
  const projectId = typeof req.query.projectId === "string" ? req.query.projectId : "";
  if (projectId) {
    await assertProjectInOrg(db, organizationId, projectId);
    await assertProjectAccess(req, projectId);
    return { projectIds: [projectId] };
  }
  const departmentId = auditDepartmentId(req.query.department, await roleDepartments(organizationId));
  if (!departmentId) throw new HttpError(422, "Select a project or department before loading eligible users");
  if (!processDepartmentAllowed(await getAuthorizedProjectScope(req, "audit"), departmentId)) throw new HttpError(403, "You do not have access to this department");
  return { projectIds: [], process: true, departmentId };
}
router.get("/schedule-activity-options", asyncHandler(async (req, res) => {
  const capabilities = await activeAuditCapabilities(req);
  if (!capabilities.administrator && !capabilities.keys.some(key =>
    auditModuleReadMatches(key, "schedules") || auditModulePermissionMatches(key, "schedules", "create_edit"))) {
    throw new HttpError(403, "Audit Schedule access is required to select activity roles and users");
  }
  const scopes = await Promise.all([
    getAuthorizedProjectScope(req, "audit", { module: "schedules", action: "select" }),
    getAuthorizedProjectScope(req, "audit", { module: "schedules", action: "full" }),
  ]);
  // This endpoint lives outside /schedules middleware. Couple context access to
  // the grants authorizing the picker, not unrelated Audit markers or modules.
  req.permissionProjectScope = {
    unrestricted: scopes.some(scope => scope.unrestricted),
    projectIds: [...new Set(scopes.flatMap(scope => scope.projectIds))],
    departmentIds: [...new Set(scopes.flatMap(scope => scope.departmentIds ?? []))],
    allDepartmentsAllowed: scopes.some(scope => scope.allDepartmentsAllowed),
    processAuditsAllowed: scopes.some(scope => scope.processAuditsAllowed),
  };
  const organizationId = actor(req).organizationId;
  const context = await optionContext(req, true);
  const [people, roles] = await Promise.all([auditPlanUsers(organizationId, context), activityRoleOptions(organizationId)]);
  let retainedIds: string[] = [];
  if (typeof req.query.retainedScheduleId === "string" && req.query.retainedScheduleId) {
    const [saved] = await db.select().from(auditSchedules).where(and(
      active(auditSchedules, organizationId), eq(auditSchedules.id, req.query.retainedScheduleId)));
    await assertChildSchedule(saved);
    if (!await scheduleInScope(req, saved)) throw new HttpError(403, "You do not have access to this schedule");
    retainedIds = [...new Set((scheduleMeta(saved).activityRoleAssignments ?? []).flatMap(row => row.userIds))]
      .filter(id => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id));
  }
  const historicalUsers = retainedIds.length ? await db.select({ id: users.id, fullName: users.fullName, email: users.email, designation: users.designation })
    .from(users).where(and(eq(users.organizationId, organizationId), inArray(users.id, retainedIds))) : [];
  res.json(Api.GetAuditScheduleActivityOptionsResponse.parse({ users: people, roles, historicalUsers }));
}));
router.get("/plan-options", requirePermission("audit", "plans", "select"), asyncHandler(async (req, res) => {
  const context = await optionContext(req, false);
  const organizationId = actor(req).organizationId;
  const plans = await db.select().from(auditPlans).where(and(active(auditPlans, organizationId),
    eq(auditPlans.auditScheduleId, String(req.query.scheduleId))));
  const ids = [...new Set(plans.flatMap(row => {
    const data = planDto(row);
    return [data.leadAuditorId, ...row.teamMemberIds, ...(data.auditeeUserIds ?? []), ...(data.activities ?? []).flatMap(auditActivityAuditeeIds)]
      .filter(id => typeof id === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id));
  }))] as string[];
  const historicalUsers = ids.length ? await db.select({ id: users.id, fullName: users.fullName, email: users.email, designation: users.designation })
    .from(users).where(and(eq(users.organizationId, organizationId), inArray(users.id, ids))) : [];
  res.json({ users: await auditPlanUsers(organizationId, context), historicalUsers,
    teamUsers: await auditPlanUsers(organizationId, context, true),
    auditeeUsers: await auditPlanUsers(organizationId, context, false, true),
    leadUsers: await auditUsersWithMarker(organizationId, "audit_team_lead", context) });
}));
router.get("/plan-notification-roles", requirePermission("audit", "plans", "select"), asyncHandler(async (req, res) => {
  const rows = await db.select().from(auditWorkspaceRoles)
    .where(active(auditWorkspaceRoles, actor(req).organizationId))
    .orderBy(asc(auditWorkspaceRoles.name));
  res.json(await Promise.all(rows.map(auditRoleResponse)));
}));
router.post("/schedules/:id/feasibility", asyncHandler(async (req, res) => {
  const data = body<AnyRow>(Api.RecordAuditScheduleFeasibilityBody, req);
  const feedback = String(data.feedback ?? "").trim();
  if (!feedback) throw new HttpError(422, "Remarks / Feedback is required");
  const fromDate = data.decision === "reschedule" ? dateOnly(data.fromDate) : null;
  const toDate = data.decision === "reschedule" ? dateOnly(data.toDate) : null;
  if (data.decision === "reschedule") {
    if (!fromDate || !toDate) throw new HttpError(422, "From Date and To Date are required to reschedule an audit");
    assertScheduleDates({ plannedStartDate: fromDate, plannedEndDate: toDate });
  }
  const scheduleId = String(req.params.id);
  const updated = await db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${actor(req).organizationId}), hashtext(${scheduleId}))`);
    const [schedule] = await tx.select().from(auditSchedules).where(and(
      active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, scheduleId),
    )).for("update");
    await assertChildSchedule(schedule);
    if (!await scheduleInScope(req, schedule)) throw new HttpError(403, "You do not have access to this schedule");
    const [schedulePlan] = await tx.select({ id: auditPlans.id }).from(auditPlans).where(and(
      active(auditPlans, actor(req).organizationId), eq(auditPlans.auditScheduleId, scheduleId),
    )).limit(1);
    if (schedulePlan && data.decision === "cancelled") {
      throw new HttpError(409, "An Audit Plan already exists for this Audit Schedule");
    }
    const meta = scheduleMeta(schedule);
    if (data.decision === "reschedule") {
      await assertScheduleParentDates(actor(req).organizationId, meta.parentId, { plannedStartDate: fromDate, plannedEndDate: toDate });
    }
    const [row] = await tx.update(auditSchedules).set({
      status: JSON.stringify({
        ...meta,
        ...(data.decision === "reschedule" ? {
          originalPlannedStartDate: meta.originalPlannedStartDate ?? meta.plannedStartDate ?? meta.fromDate ?? null,
          originalPlannedEndDate: meta.originalPlannedEndDate ?? meta.plannedEndDate ?? meta.toDate ?? null,
          plannedStartDate: fromDate,
          plannedEndDate: toDate,
        } : {}),
        feasibilityDecision: data.decision,
        feasibilityFeedback: feedback,
        feasibilityRecordedAt: new Date().toISOString(),
      }),
      updatedAt: new Date(),
    }).where(and(active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, scheduleId))).returning();
    return row;
  });
  await auditLog(req, data.decision === "cancelled" ? "cancel_audit" : "reschedule_audit", "audit_schedule", updated.id, undefined, updated);
  res.json(await scheduleResponse(req, updated, false));
}));
router.get("/plan-number-preview", requirePermission("audit", "plans", "select"), asyncHandler(async (req, res) => {
  const query = Api.GetAuditPlanNumberPreviewQueryParams.safeParse(req.query);
  if (!query.success) throw new HttpError(422, "Select a valid Audit Title to preview its Audit Plan number.");
  const [schedule] = await db.select().from(auditSchedules).where(and(
    active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, query.data.scheduleId),
  ));
  await assertChildSchedule(schedule);
  if (!await scheduleInScope(req, schedule)) throw new HttpError(403, "You do not have access to this schedule");
  const meta = scheduleMeta(schedule);
  res.json(Api.GetAuditPlanNumberPreviewResponse.parse(await previewPlanNumber(actor(req).organizationId,
    isProcessAuditSchedule(schedule) ? null : schedule.projectId, meta.departmentProject, meta.plannedStartDate)));
}));
router.get("/plan-source-schedules/:id", requirePermission("audit", "plans", "select"), asyncHandler(async (req, res) => {
  const [row] = await db.select().from(auditSchedules).where(and(
    active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, String(req.params.id)),
  ));
  await assertChildSchedule(row);
  if (!await scheduleInScope(req, row)) throw new HttpError(403, "This source schedule is outside your Audit Plan scope");
  res.json(await scheduleResponse(req, row));
}));
router.get("/plans", asyncHandler(async (req, res) => {
  const { page, limit, offset } = pagination(req); const scope = await getAuthorizedProjectScope(req, "audit");
  const where = and(active(auditPlans, actor(req).organizationId), scope.unrestricted ? undefined :
    or(inArray(auditPlans.projectId, scope.projectIds), and(isNull(auditPlans.projectId), await processPlanCondition(req, auditPlans.id, scope))));
  const [rows, [{ count }]] = await Promise.all([
    db.select().from(auditPlans).where(where).orderBy(desc(auditPlans.updatedAt)).limit(limit).offset(offset),
    db.select({ count: sql<number>`count(*)` }).from(auditPlans).where(where),
  ]);
  res.json(paginated(rows.map(planDto), Number(count), page, limit));
}));
router.post("/plans", asyncHandler(async (req, res) => {
  let data = body<AnyRow>(Api.CreateAuditPlanBody, req);
  await assertFieldAccess(req, "audit", "plan", { mode: "create" });
  await assertFieldControls(req, "audit", "plan", { mode: "create" });
  const [existing] = await db.select().from(auditPlans).where(and(
    active(auditPlans, actor(req).organizationId), eq(auditPlans.id, data.id),
  ));
  if (existing) {
    const [schedule] = await db.select().from(auditSchedules).where(and(
      active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, existing.auditScheduleId!),
    ));
    await assertChildSchedule(schedule);
    if (!await scheduleInScope(req, schedule)) throw new HttpError(403, "You do not have access to this schedule");
    assertPlanDates(data, schedule);
    assertPlanDates(planDto(existing), schedule);
    if (!auditPlanReplayMatches(data, planDto(existing))) {
      throw new HttpError(409, "Audit Plan already saved with different planned data. Your correction was not saved. Review the saved plan and apply the correction to its draft.");
    }
    res.status(200).json(planDto(existing));
    return;
  }
  const [schedule] = await db.select().from(auditSchedules).where(and(active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, data.scheduleId)));
  await assertChildSchedule(schedule);
  if (!await scheduleInScope(req, schedule)) throw new HttpError(403, "You do not have access to this schedule");
  const row = await db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${actor(req).organizationId}), hashtext(${schedule.id}))`);
    const { settings: numberingSettings } = await lockScheduleNumbering(tx, actor(req).organizationId);
    const [lockedSchedule] = await tx.select().from(auditSchedules).where(and(
      active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, schedule.id),
    )).for("update");
    await assertChildSchedule(lockedSchedule);
    if (!await scheduleInScope(req, lockedSchedule)) throw new HttpError(403, "You do not have access to this schedule");
    const parentId = scheduleMeta(lockedSchedule).parentId;
    if (!parentId) {
      throw new HttpError(422, "Select an audit belonging to a New Schedule to create an Audit Plan");
    }
    if (parentId) {
      const [parent] = await tx.select().from(auditSchedules).where(and(
        active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, parentId),
      )).for("update");
      if (!parent || !isProgramme(parent)) {
        throw new HttpError(422, "The audit must belong to an active Audit Schedule created through New Schedule");
      }
      if (parent?.workflowState === "submitted") {
        throw new HttpError(409, "Audit Plans cannot be created for audits in a submitted programme");
      }
    }
    if (scheduleMeta(lockedSchedule).feasibilityDecision === "cancelled") {
      throw new HttpError(409, "This audit was cancelled and cannot be planned");
    }
    const [schedulePlan] = await tx.select({ id: auditPlans.id }).from(auditPlans).where(and(
      active(auditPlans, actor(req).organizationId), eq(auditPlans.auditScheduleId, schedule.id),
    )).limit(1);
    if (schedulePlan) throw new HttpError(409, "An Audit Plan already exists for this Audit Schedule");
    data = await normalizeAuditPlan(req, data, lockedSchedule);
    const numbered = await allocatePlanNumber(tx, numberingSettings, isProcessAuditSchedule(lockedSchedule) ? null : lockedSchedule.projectId,
      scheduleMeta(lockedSchedule).departmentProject, scheduleMeta(lockedSchedule).plannedStartDate);
    const values = planValues(data);
    const [created] = await tx.insert(auditPlans).values({
      organizationId: actor(req).organizationId, projectId: lockedSchedule.projectId, ...values,
      status: JSON.stringify({ ...parseJson(values.status, {}), ...numbered }),
    }).returning();
    return created;
  });
  await auditLog(req, "create", "audit_plan", row.id, undefined, row); res.status(201).json(planDto(row));
}));
router.get("/plans/:id", asyncHandler(async (req, res) => {
  const [row] = await db.select().from(auditPlans).where(and(active(auditPlans, actor(req).organizationId), eq(auditPlans.id, String(req.params.id))));
  if (!row) throw new HttpError(404, "Audit plan not found"); res.json(planDto(row));
}));
router.get("/plans/:id/report", asyncHandler(async (req, res) => {
  const { id } = Api.ExportAuditPlanReportParams.parse(req.params);
  const timeZone = req.get("X-Report-Time-Zone") || "UTC";
  try { new Intl.DateTimeFormat("en-GB", { timeZone }); }
  catch { throw new HttpError(400, "Invalid report timezone"); }
  const bytes = await auditPlanEmailPdf(actor(req).organizationId, id, timeZone);
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="audit-plan-${id}.pdf"`);
  res.setHeader("Cache-Control", "private, no-store");
  res.send(bytes);
}));

async function resolveScheduleMemoDirectors(
  organizationId: string,
  scheduleRows: AnyRow[],
  options: { requireComplete: boolean },
): Promise<AuditDirectorSnapshot[]> {
  const [settingsRow, orgProjects, departments] = await Promise.all([
    db.query.organizationSettings.findFirst({ where: eq(organizationSettings.organizationId, organizationId) }),
    db.select({ id: projects.id, name: projects.name }).from(projects)
      .where(and(eq(projects.organizationId, organizationId), isNull(projects.deletedAt))),
    roleDepartments(organizationId),
  ]);
  const projectNameById = new Map(orgProjects.map(project => [project.id, project.name]));
  const departmentNameById = new Map(departments.map(department => [department.id, department.name]));
  const missingScopeSchedules: string[] = [];
  const rawTargets: Array<{ scopeType: "project" | "department"; scopeId: string }> = [];

  for (const row of scheduleRows) {
    const detail = scheduleMeta(row);
    if (isProcessAuditSchedule(row) || !row.projectId) {
      const departmentId = auditDepartmentId(detail.departmentProject, departments);
      if (!departmentId) {
        missingScopeSchedules.push(row.title || "Untitled audit");
        continue;
      }
      rawTargets.push({ scopeType: "department", scopeId: departmentId });
    } else {
      rawTargets.push({ scopeType: "project", scopeId: row.projectId });
    }
  }

  if (options.requireComplete && missingScopeSchedules.length > 0) {
    const preview = missingScopeSchedules.slice(0, 5).join(", ");
    const extra = missingScopeSchedules.length > 5 ? ` and ${missingScopeSchedules.length - 5} more` : "";
    throw new HttpError(409, `Every scheduled audit must have a valid project or Department Master scope for its QA/QC Director (${preview}${extra}).`);
  }

  const scopes = normalizeBulkDirectorScopes(rawTargets);
  if (scopes.length === 0) {
    if (options.requireComplete) {
      throw new HttpError(409, "Assign a QA/QC Director to each included project or department before approving this Audit Schedule.");
    }
    return [];
  }

  const capturedAt = new Date();
  const effectiveDate = organizationLocalDay(capturedAt, settingsRow?.timezone || "Asia/Riyadh");
  const projectIds = scopes.filter(scope => scope.scopeType === "project").map(scope => scope.scopeId);
  const departmentIds = scopes.filter(scope => scope.scopeType === "department").map(scope => scope.scopeId);
  const scopeFilters = [];
  if (projectIds.length > 0) {
    scopeFilters.push(and(inArray(auditDirectorAssignments.projectId, projectIds), isNull(auditDirectorAssignments.departmentId)));
  }
  if (departmentIds.length > 0) {
    scopeFilters.push(and(inArray(auditDirectorAssignments.departmentId, departmentIds), isNull(auditDirectorAssignments.projectId)));
  }
  const assignmentRows = await db.select().from(auditDirectorAssignments).where(and(
    eq(auditDirectorAssignments.organizationId, organizationId),
    scopeFilters.length === 1 ? scopeFilters[0] : or(...scopeFilters),
    eq(auditDirectorAssignments.status, "active"),
    isNull(auditDirectorAssignments.deletedAt),
    lte(auditDirectorAssignments.effectiveFrom, effectiveDate),
    or(isNull(auditDirectorAssignments.effectiveTo), gte(auditDirectorAssignments.effectiveTo, effectiveDate)),
  ));

  const assignmentsByScope = new Map<string, Array<typeof auditDirectorAssignments.$inferSelect>>();
  for (const row of assignmentRows) {
    const key = directorScopeKey(row.projectId ? "project" : "department", row.projectId ?? row.departmentId!);
    const list = assignmentsByScope.get(key) ?? [];
    list.push(row);
    assignmentsByScope.set(key, list);
  }

  const missingScopes: string[] = [];
  const ambiguousScopes: string[] = [];
  const matchedAssignments: Array<{ scopeType: "project" | "department"; scopeId: string; assignment: typeof auditDirectorAssignments.$inferSelect }> = [];
  for (const scope of scopes) {
    const scopeName = scope.scopeType === "project"
      ? projectNameById.get(scope.scopeId) ?? "Project"
      : departmentNameById.get(scope.scopeId) ?? "Department";
    const rowsForScope = assignmentsByScope.get(directorScopeKey(scope.scopeType, scope.scopeId)) ?? [];
    if (rowsForScope.length === 0) {
      missingScopes.push(scopeName);
    } else if (rowsForScope.length > 1) {
      ambiguousScopes.push(scopeName);
    } else {
      matchedAssignments.push({ ...scope, assignment: rowsForScope[0]! });
    }
  }

  if (options.requireComplete && ambiguousScopes.length > 0) {
    const preview = ambiguousScopes.slice(0, 5).join(", ");
    const extra = ambiguousScopes.length > 5 ? ` and ${ambiguousScopes.length - 5} more` : "";
    throw new HttpError(409, `More than one QA/QC Director assignment is effective for: ${preview}${extra}. Correct the assignments before approving.`);
  }
  if (options.requireComplete && missingScopes.length > 0) {
    const preview = missingScopes.slice(0, 5).join(", ");
    const extra = missingScopes.length > 5 ? ` and ${missingScopes.length - 5} more` : "";
    throw new HttpError(409, `Assign a QA/QC Director to the following project(s) or department(s) before approving: ${preview}${extra}.`);
  }

  const uniqueUserIds = [...new Set(matchedAssignments.map(entry => entry.assignment.userId))];
  if (uniqueUserIds.length === 0) return [];
  const directorUsers = await db.select().from(users).where(and(
    inArray(users.id, uniqueUserIds),
    eq(users.organizationId, organizationId),
    eq(users.accessStatus, "active"),
    isNull(users.deletedAt),
  ));
  const userById = new Map(directorUsers.map(user => [user.id, user]));
  const signatureDataUrlByUser = new Map<string, string>();
  const snapshots: AuditDirectorSnapshot[] = [];

  for (const entry of matchedAssignments) {
    const directorUser = userById.get(entry.assignment.userId);
    if (!directorUser?.designation?.trim() || !directorUser.signaturePath) {
      if (options.requireComplete) {
        throw new HttpError(409, "Each assigned QA/QC Director needs an active user profile with a designation and signature before this Audit Schedule can be approved.");
      }
      continue;
    }
    let signatureDataUrl = signatureDataUrlByUser.get(directorUser.id);
    if (!signatureDataUrl) {
      try {
        const signature = await readAuditPlanSignature(directorUser.signaturePath);
        if (!signature) throw new Error("Signature image is missing");
        signatureDataUrl = `data:image/png;base64,${Buffer.from(signature).toString("base64")}`;
        signatureDataUrlByUser.set(directorUser.id, signatureDataUrl);
      } catch {
        if (options.requireComplete) {
          throw new HttpError(409, `The assigned QA/QC Director signature for ${directorUser.fullName?.trim() || directorUser.email} is unavailable. Update the user's profile before approving.`);
        }
        continue;
      }
    }
    snapshots.push({
      assignmentId: entry.assignment.id,
      userId: directorUser.id,
      name: directorUser.fullName?.trim() || directorUser.email,
      designation: directorUser.designation.trim(),
      signatureDataUrl,
      scopeType: entry.scopeType,
      scopeId: entry.scopeId,
      capturedAt: capturedAt.toISOString(),
    });
  }

  return deduplicateMemoDirectors(snapshots);
}

export async function auditScheduleEmailPdf(orgId: string, id: string) {
  const rows = await db.select().from(auditSchedules).where(active(auditSchedules, orgId));
  const schedule = rows.find(row => row.id === id);
  if (!schedule) throw new HttpError(404, "Audit Programme / Schedule not found");
  const meta = scheduleMeta(schedule);
  const children = isProgramme(schedule) ? rows.filter(row => !isProgramme(row) && scheduleMeta(row).parentId === id) : [schedule];
  const memoDirectors = (meta.memoDirectorSnapshots?.length
    ? meta.memoDirectorSnapshots
    : await resolveScheduleMemoDirectors(orgId, children, { requireComplete: false })
  ).map(({ name, designation, signatureDataUrl }) => ({ name, designation, signatureDataUrl }));
  return renderAuditScheduleApprovalPdf({
    title: schedule.title, reference: meta.submissionReference ?? meta.qaqcReference,
    from: meta.submissionFrom, to: meta.submissionTo,
    approvalDate: meta.lastApprovedAt,
    subject: meta.submissionSubject ?? schedule.title, memo: meta.submissionMailBody ?? "",
    memoDirectors,
    rows: children.map(child => {
      const detail = scheduleMeta(child);
      return { title: child.title, fromDate: detail.plannedStartDate ?? "", toDate: detail.plannedEndDate ?? "",
        auditCategory: detail.auditCategory ?? "", departmentProject: detail.departmentProject ?? "",
        ownerName: detail.processProductOwner ?? "", auditNumber: detail.auditNumber ?? "",
        qaqcReference: detail.qaqcReference ?? "", scope: detail.qaqcScope ?? "", clauses: detail.qaqcClauses ?? "", remarks: detail.remarks ?? "" };
    }),
  });
}

export async function auditPlanEmailPdf(orgId: string, id: string, timeZone = "UTC") {
  const [plan] = await db.select().from(auditPlans).where(and(active(auditPlans, orgId), eq(auditPlans.id, id)));
  if (!plan) throw new HttpError(404, "Audit plan not found");
  const meta = planMeta(plan);
  const [schedule] = plan.auditScheduleId ? await db.select().from(auditSchedules)
    .where(and(active(auditSchedules, orgId), eq(auditSchedules.id, plan.auditScheduleId))) : [];
  const [project] = plan.projectId ? await db.select().from(projects)
    .where(and(active(projects, orgId), eq(projects.id, plan.projectId))) : [];
  const uuid = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
  const [creation] = await db.select({ actorId: auditAuditLogEntries.actorId }).from(auditAuditLogEntries)
    .where(and(eq(auditAuditLogEntries.organizationId, orgId), eq(auditAuditLogEntries.entityType, "audit_plan"),
      eq(auditAuditLogEntries.entityId, plan.id), eq(auditAuditLogEntries.action, "create")))
    .orderBy(asc(auditAuditLogEntries.createdAt), asc(auditAuditLogEntries.id)).limit(1);
  const creatorId = creation?.actorId ?? undefined;
  const preparedById = meta.leadAuditorId ?? plan.teamMemberIds[0];
  const userIds = [...new Set([creatorId, preparedById, ...plan.teamMemberIds, meta.auditeeId,
    ...(meta.auditeeUserIds ?? []), ...(meta.processOwnerIds ?? []), meta.activityAuditeeId, ...(meta.activities ?? []).flatMap(row => row.auditeeIds ?? [row.auditeeId])].filter(uuid))];
  const roleIds = [...new Set([
    ...(meta.auditeeRoleIds ?? []),
    ...(meta.activities ?? []).flatMap(row => row.roleIds ?? []),
  ].filter(uuid))];
  const [people, roles, activityMasters] = await Promise.all([
    userIds.length ? db.select({ id: users.id, name: users.fullName, signaturePath: users.signaturePath }).from(users).where(and(active(users, orgId), inArray(users.id, userIds))) : [],
    roleIds.length ? db.select({ id: auditWorkspaceRoles.id, name: auditWorkspaceRoles.name }).from(auditWorkspaceRoles)
      .where(and(active(auditWorkspaceRoles, orgId), inArray(auditWorkspaceRoles.id, roleIds))) : [],
    auditPlanActivityLabelsQuery(db, orgId),
  ]);
  const data = auditPlanReportData(plan, meta, schedule ? scheduleMeta(schedule) : {}, project,
    new Map(people.map(p => [p.id, p.name])), new Map(roles.map(r => [r.id, r.name])), timeZone, creatorId,
    new Map(activityMasters.map(activity => [activity.value, activity.label])),
    await auditPlanProjectManager(orgId, project?.id, (project?.customFields as AnyRow | undefined)?.qmsAdditionalData?.projectManager));
  const signaturePaths = new Map(people.map(person => [person.id, person.signaturePath]));
  const signatureCache = new Map<string, Promise<Uint8Array | undefined>>();
  const signature = (id: string | undefined) => {
    if (!id) return Promise.resolve(undefined);
    if (!signatureCache.has(id)) signatureCache.set(id, readAuditPlanSignature(signaturePaths.get(id)));
    return signatureCache.get(id)!;
  };
  [data.preparedBySignature, data.programManagerSignature] = await Promise.all([
    signature(preparedById), signature(creatorId),
  ]);
  const bytes = await renderAuditPlanPdf(data);
  return Buffer.from(bytes);
}

export async function auditPlanForExecutionEmailPdf(orgId: string, auditId: string, timeZone = "UTC") {
  const [audit] = await db.select({ auditPlanId: audits.auditPlanId }).from(audits).where(and(
    active(audits, orgId), eq(audits.id, auditId),
  )).limit(1);
  if (!audit) throw new HttpError(404, "Audit not found in the event organization");
  if (!audit.auditPlanId) throw new HttpError(404, "Audit Plan not found for this Audit");
  return auditPlanEmailPdf(orgId, audit.auditPlanId, timeZone);
}
router.put("/plans/:id", asyncHandler(async (req, res) => {
  let data = body<AnyRow>(Api.UpdateAuditPlanBody, req);
  const [before] = await db.select().from(auditPlans).where(and(active(auditPlans, actor(req).organizationId), eq(auditPlans.id, String(req.params.id))));
  if (!before) throw new HttpError(404, "Audit plan not found");
  if (before.workflowState !== "draft") throw new HttpError(409, "Only draft plans can be edited");
  // Older clients do not send remarks. Omission preserves them; "" explicitly clears.
  const savedPlanMeta = planMeta(before);
  for (const key of ["auditMethods", "auditCriteria"] as const) {
    if (data[key] === undefined) data = { ...data, [key]: savedPlanMeta[key] ?? [] };
  }
  // Older clients omit the Objective; keep the saved one. It is still mandatory.
  if (data.auditObjective === undefined) data = { ...data, auditObjective: savedPlanMeta.auditObjective ?? "" };
  for (const key of ["startDateTimeRemark", "endDateTimeRemark", "openingMeetingDateTimeRemark", "closingMeetingDateTimeRemark"] as const) {
    if (data[key] === undefined) data = { ...data, [key]: savedPlanMeta[key] ?? "" };
  }
  if (data.circulationRoleIds === undefined && planMeta(before).circulationRoleIds !== undefined) {
    data = { ...data, circulationRoleIds: planMeta(before).circulationRoleIds };
  }
  const [schedule] = await db.select().from(auditSchedules).where(and(active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, data.scheduleId)));
  await assertChildSchedule(schedule);
  if (!await scheduleInScope(req, schedule)) throw new HttpError(403, "You do not have access to this schedule");
  const linkedAudits = await db.select({ projectId: audits.projectId }).from(audits).where(and(
    active(audits, actor(req).organizationId), eq(audits.auditPlanId, before.id),
  ));
  if (linkedAudits.some((audit) => audit.projectId !== schedule.projectId)) {
    throw new HttpError(409, "This plan cannot move to another project while audits are linked to it");
  }
  await assertFieldAccess(req, "audit", "plan", { mode: "update", current: planDto(before) });
  await assertFieldControls(req, "audit", "plan", { mode: "update", current: planDto(before) });
  const row = await db.transaction(async tx => {
    const [lockedSchedule] = await tx.select().from(auditSchedules).where(and(
      active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, schedule.id),
    )).for("update");
    await assertChildSchedule(lockedSchedule);
    if (!await scheduleInScope(req, lockedSchedule)) throw new HttpError(403, "You do not have access to this schedule");
    const [occupied] = await tx.select({ id: auditPlans.id }).from(auditPlans).where(and(
      active(auditPlans, actor(req).organizationId), eq(auditPlans.auditScheduleId, schedule.id),
      sql`${auditPlans.id} <> ${before.id}`,
    ));
    if (occupied) throw new HttpError(409, "An Audit Plan already exists for this Audit Schedule");
    data = await normalizeAuditPlan(req, data, lockedSchedule, before.auditScheduleId === lockedSchedule.id ? savedPlanMeta : undefined);
    const values = planValues(data);
    const savedNumber = planMeta(before);
    const [updated] = await tx.update(auditPlans).set({ ...values, status: JSON.stringify({ ...parseJson(values.status, {}),
      planNumber: savedNumber.planNumber, planNumberScope: savedNumber.planNumberScope,
      planNumberYear: savedNumber.planNumberYear, planNumberSequence: savedNumber.planNumberSequence }),
      id: undefined, projectId: lockedSchedule.projectId, updatedAt: new Date() })
      .where(and(eq(auditPlans.id, before.id), eq(auditPlans.workflowState, "draft"), eq(auditPlans.status, before.status))).returning();
    if (!updated) throw new HttpError(409, "Audit Plan changed while it was being edited");
    return updated;
  });
  await auditLog(req, "update", "audit_plan", row.id, before, row); res.json(planDto(row));
}));
router.delete("/plans/:id", asyncHandler(async (req, res) => {
  const [row] = await db.update(auditPlans).set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(and(active(auditPlans, actor(req).organizationId), eq(auditPlans.id, String(req.params.id)))).returning();
  if (!row) throw new HttpError(404, "Audit plan not found"); await auditLog(req, "delete", "audit_plan", row.id, row); res.status(204).end();
}));
router.post("/plans/:id/share", asyncHandler(async (req, res) => {
  const [before] = await db.select().from(auditPlans).where(and(active(auditPlans, actor(req).organizationId), eq(auditPlans.id, String(req.params.id))));
  if (!before) throw new HttpError(404, "Audit plan not found");
  if (before.workflowState !== "draft") throw new HttpError(409, "Only draft plans can be shared");
  const row = await db.transaction(async tx => {
    const [schedule] = await tx.select().from(auditSchedules).where(and(
      active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, before.auditScheduleId!),
    )).for("update");
    await assertChildSchedule(schedule);
    assertPlanDates(planDto(before), schedule);
    const [updated] = await tx.update(auditPlans).set({ workflowState: "shared", updatedAt: new Date() })
      .where(and(eq(auditPlans.id, before.id), eq(auditPlans.workflowState, "draft"), eq(auditPlans.status, before.status))).returning();
    if (!updated) throw new HttpError(409, "Audit Plan changed while it was being shared");
    return updated;
  });
  await Promise.all((planMeta(row).processOwnerIds ?? []).map((id) => notify(db, "audit", {
    organizationId: actor(req).organizationId, userId: id, type: "plan_shared", title: "Audit plan shared",
    body: row.scope ?? "An audit plan has been shared with you.", entityType: "audit_plan", entityId: row.id,
  })));
  await auditLog(req, "share", "audit_plan", row.id, before, row); res.status(202).json(planDto(row));
}));

type AuditDirectorSnapshot = {
  assignmentId: string; userId: string; name: string; designation: string;
  signatureDataUrl: string; scopeType: "project" | "department"; scopeId: string; capturedAt: string;
};
type AuditMeta = { title?: string; openingMeeting?: AnyRow; closingMeeting?: AnyRow; startedAt?: string | null; closedAt?: string | null; additionalDocuments?: AnyRow; reportDetails?: AuditReportDetailsData; completedById?: string; reportNumber?: string; reportNumberScope?: string; reportNumberYear?: number; reportNumberSequence?: number; reportApproval?: AuditReportApprovalState; qaQcDirectorSnapshot?: AuditDirectorSnapshot };
const auditMeta = (row: AnyRow): AuditMeta => parseJson(row.status, {});
function assertAuditReportEditable(row: AnyRow) {
  if (reportContentLocked(auditMeta(row).reportApproval)) throw new HttpError(409,
    "This Audit Report is pending approval or approved and cannot be edited. A reviewer must send it back before corrections can be made.");
}
const legacyDocumentRemarks = (rows: unknown): string => Array.isArray(rows)
  ? rows.filter((entry: AnyRow) => typeof entry.remarks === "string" && entry.remarks.trim())
    .map((entry: AnyRow) => `${entry.label}: ${entry.remarks}`).join("\n")
  : "";
const documentRemarks = (documents: AnyRow | undefined, section: "designStatus" | "procurementStatus"): string => {
  const key = section === "designStatus" ? "designRemarks" : "procurementRemarks";
  return typeof documents?.[key] === "string" ? documents[key] : legacyDocumentRemarks(documents?.[section]);
};
const auditDto = (row: AnyRow, canEdit = false) => {
  const meta = auditMeta(row);
  return {
    id: row.id, planId: row.auditPlanId!, projectId: row.projectId!, title: meta.title ?? row.referenceNumber,
    canEdit: canEdit && !reportContentLocked(meta.reportApproval), reportNumber: meta.reportNumber ?? null,
    reportApproval: reportApprovalSummary(meta.reportApproval),
    status: auditIsComplete(row.workflowState) ? "Complete" : ({ planned: "Planned", "in progress": "In Progress", "report draft": "Report Draft", "car follow-up": "CAR Follow-up", scheduled: "Planned" } as AnyRow)[row.workflowState.toLowerCase()] ?? "Planned",
    reportDetails: meta.reportDetails ?? { values: {}, rows: {} },
    openingMeeting: meta.openingMeeting ? { ...meta.openingMeeting, heldAt: new Date(meta.openingMeeting.heldAt) } : undefined,
    closingMeeting: meta.closingMeeting ? { ...meta.closingMeeting, heldAt: new Date(meta.closingMeeting.heldAt) } : undefined,
    checklist: Array.isArray(row.checklistState) ? row.checklistState : [],
    additionalDocuments: {
      organizationChartId: meta.additionalDocuments?.organizationChartId ?? null,
      organizationChartFileName: meta.additionalDocuments?.organizationChartFileName ?? null,
      designStatus: meta.additionalDocuments?.designStatus ?? [],
      designRemarks: documentRemarks(meta.additionalDocuments, "designStatus"),
      procurementStatus: meta.additionalDocuments?.procurementStatus ?? [],
      overallProjectProgress: Array.isArray(meta.additionalDocuments?.overallProjectProgress)
        ? meta.additionalDocuments.overallProjectProgress.map((entry: AnyRow) => ({
          ...entry, variance: projectProgressVariance(entry.plan, entry.actual),
        }))
        : [],
      procurementRemarks: documentRemarks(meta.additionalDocuments, "procurementStatus"),
      goodPractices: Array.isArray(meta.additionalDocuments?.goodPractices) ? meta.additionalDocuments.goodPractices : [],
    },
    startedAt: meta.startedAt ? new Date(meta.startedAt) : null, closedAt: meta.closedAt ? new Date(meta.closedAt) : null,
  };
};
function organizationLocalDay(value: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(value);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(item => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}
function auditDirectorSignatureBytes(snapshot?: AuditDirectorSnapshot) {
  const match = snapshot?.signatureDataUrl.match(/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/);
  return match ? Buffer.from(match[1]!, "base64") : undefined;
}
// Server-side protection covers every execution section, not only disabled UI controls.
router.use("/audits/:id", asyncHandler(async (req, _res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method) || ["/complete", "/review"].includes(req.path.replace(/\/$/, ""))) return next();
  const [row] = await db.select().from(audits).where(and(active(audits, actor(req).organizationId), eq(audits.id, String(req.params.id))));
  if (row) assertAuditReportEditable(row);
  next();
}));
router.use("/findings/:id", asyncHandler(async (req, _res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method) || /^\/cars\/?$/.test(req.path)) return next();
  const [row] = await db.select({ status: audits.status }).from(auditFindings)
    .innerJoin(audits, and(eq(audits.id, auditFindings.auditId), active(audits, actor(req).organizationId)))
    .where(and(active(auditFindings, actor(req).organizationId), eq(auditFindings.id, String(req.params.id))));
  if (row) assertAuditReportEditable(row);
  next();
}));
function withoutFindingNumber(item: AnyRow) {
  const { findingNumber, findingNumberScope, findingNumberYear, findingNumberSequence, findingNumberType, ...values } = item;
  return values;
}
const auditValues = (data: AnyRow) => ({
  id: data.id, auditPlanId: data.planId, projectId: data.projectId, referenceNumber: data.title,
  workflowState: String(data.status).toLowerCase(), checklistState: (data.checklist ?? []).map(withoutFindingNumber),
  openingMeetingMinutes: data.openingMeeting?.minutes, closingMeetingMinutes: data.closingMeeting?.minutes,
  status: JSON.stringify({
    title: data.title, openingMeeting: data.openingMeeting, closingMeeting: data.closingMeeting,
    startedAt: data.startedAt?.toISOString?.() ?? data.startedAt ?? null, closedAt: data.closedAt?.toISOString?.() ?? data.closedAt ?? null,
  }),
});
async function assertMeetingWrite(database: Pick<typeof db, "select">, req: Request, planId: string | null, rawHeldAt: unknown, kind: "opening" | "closing") {
  const bounds = await openingMeetingBounds(database, actor(req).organizationId, planId, true);
  const error = meetingDateError(kind, rawHeldAt, bounds.fromDate, bounds.toDate);
  if (error) throw new HttpError(422, error);
}
async function nestedMeetingValues(database: Pick<typeof db, "select">, req: Request, planId: string, data: AnyRow, values: AnyRow) {
  const meta = parseJson<AnyRow>(values.status, {});
  for (const kind of ["opening", "closing"] as const) {
    const key = `${kind}Meeting`;
    if (!data[key]) continue;
    await assertMeetingWrite(database, req, planId, req.body[key]?.heldAt, kind);
    meta[key] = { ...data[key], heldAtLocal: req.body[key].heldAt };
  }
  values.status = JSON.stringify(meta);
}
router.get("/plans/:id/resend-options", requirePermission("audit", "plans", "full"), asyncHandler(async (req, res) => {
  const plan = await loadResendPlan(actor(req).organizationId, String(req.params.id));
  await assertAuditProject(req, plan.projectId, plan.id);
  const [roles, auditUsers] = await Promise.all([
    resendRoleOptions(actor(req).organizationId, plan),
    resendAuditUserOptions(actor(req).organizationId),
  ]);
  res.json({
    roles,
    users: auditUsers,
    subject:`Audit Plan: ${planMeta(plan).auditTitle ?? plan.scope ?? "Audit Plan"}`,
  });
}));
router.post("/plans/:id/resend", requirePermission("audit", "plans", "full"), asyncHandler(async (req, res) => {
  const data = body<Api.AuditPlanResendInput>(Api.ResendAuditPlanBody, req);
  const plan = await loadResendPlan(actor(req).organizationId, String(req.params.id));
  await assertAuditProject(req, plan.projectId, plan.id);
  const departmentId = await planDepartmentId(req, plan.id);
  const result = await resendSharedAuditPlan({
    organizationId:actor(req).organizationId, actorId:actor(req).id, planId:plan.id, data,
    context:{projectIds:plan.projectId?[plan.projectId]:[],process:!!departmentId,departmentId},
  });
  res.status(202).json(result);
}));
router.post("/plans/:id/send-for-audit", asyncHandler(async (req, res) => {
  body<AnyRow>(Api.SendAuditPlanForExecutionBody, req);
  const planId = String(req.params.id);
  const organizationId = actor(req).organizationId;
  let informedRoleIds: string[] = [];
  let informedRoleNames: string[] = [];
  const [plan] = await db.select().from(auditPlans).where(and(
    active(auditPlans, organizationId), eq(auditPlans.id, planId),
  ));
  if (!plan) throw new HttpError(404, "Audit plan not found");
  await assertAuditProject(req, plan.projectId, plan.id);
  await assertFieldAccess(req, "audit", "audit-execution", { mode: "create" });

  let created = false;
  const result = await db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${organizationId}), hashtext(${planId}))`);
    const [schedule] = await tx.select().from(auditSchedules).where(and(
      active(auditSchedules, organizationId), eq(auditSchedules.id, plan.auditScheduleId!),
    )).for("update");
    const [lockedPlan] = await tx.select().from(auditPlans).where(and(
      active(auditPlans, organizationId), eq(auditPlans.id, planId),
    )).for("update");
    if (!lockedPlan) throw new HttpError(404, "Audit plan not found");

    const [existing] = await tx.select().from(audits).where(and(
      active(audits, organizationId), eq(audits.auditPlanId, planId),
    )).orderBy(desc(audits.updatedAt)).limit(1);
    const workflowState = lockedPlan.workflowState.toLowerCase();
    if (existing && !["draft", "ready"].includes(workflowState)) return existing;
    const roleIds = [...new Set((planMeta(lockedPlan).circulationRoleIds ?? []).filter(
      (id): id is string => typeof id === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id),
    ))];
    if (roleIds.length) {
      const selectedRoles = await tx.select({ id: auditWorkspaceRoles.id, name: auditWorkspaceRoles.name })
        .from(auditWorkspaceRoles)
        .where(and(active(auditWorkspaceRoles, organizationId), eq(auditWorkspaceRoles.status, "active"), inArray(auditWorkspaceRoles.id, roleIds)));
      informedRoleIds = selectedRoles.map(role => role.id);
      informedRoleNames = selectedRoles.map(role => role.name);
    }
    if (existing) {
      if (["draft", "ready"].includes(workflowState)) {
        await tx.update(auditPlans).set({
          workflowState: "shared",
          status: JSON.stringify({ ...planMeta(lockedPlan), informedRoleIds, informedRoleNames }),
          updatedAt: new Date(),
        }).where(eq(auditPlans.id, lockedPlan.id));
        const [refreshed] = await tx.update(audits).set({ updatedAt: new Date() }).where(eq(audits.id, existing.id)).returning();
        return refreshed;
      }
      return existing;
    }
    await assertChildSchedule(schedule);
    if (lockedPlan.auditScheduleId !== schedule.id) throw new HttpError(409, "Audit Plan changed while it was being sent. Retry.");
    assertPlanDates(planDto(lockedPlan), schedule);

    if (!["draft", "ready", "shared"].includes(workflowState)) {
      throw new HttpError(409, "Only draft or shared plans can be sent for audit");
    }

    const meta = planMeta(lockedPlan);
    const usePattern = await hasNumberingPattern(organizationId, "audit");
    let audit: typeof audits.$inferSelect | undefined;
    for (let attempt = 0; attempt < 5 && !audit; attempt++) {
      const referenceNumber = usePattern
        ? await allocateReferenceNumber(organizationId, "audit")
        : meta.auditTitle ?? lockedPlan.scope ?? `Audit-${lockedPlan.id.slice(0, 8)}`;
      try {
        [audit] = await tx.insert(audits).values({
          organizationId,
          auditPlanId: lockedPlan.id,
          projectId: lockedPlan.projectId,
          referenceNumber,
          referenceGenerated: usePattern,
          workflowState: "planned",
          checklistState: {},
          status: JSON.stringify({
            title: meta.auditTitle ?? lockedPlan.scope ?? referenceNumber,
            startedAt: null,
            closedAt: null,
            informedRoleIds,
            informedRoleNames,
          }),
        }).returning();
      } catch (error: any) {
        if (error?.code === "23505" && usePattern && String(error?.message ?? "").includes("audit_reference_active_idx")) continue;
        if (error?.code === "23505") throw new HttpError(409, "An active audit with this title already exists");
        throw error;
      }
    }
    if (!audit) throw new HttpError(409, "Unable to allocate a unique audit reference number");
    if (["draft", "ready"].includes(workflowState)) {
      await tx.update(auditPlans).set({
        workflowState: "shared",
        status: JSON.stringify({ ...meta, informedRoleIds, informedRoleNames }),
        updatedAt: new Date(),
      }).where(eq(auditPlans.id, lockedPlan.id));
    }
    created = true;
    return audit;
  });

  if (created) {
    const recipientIds = [...new Set((await Promise.all(informedRoleIds.map(roleId => roleUserIds(organizationId, roleId)))).flat())];
    await Promise.all(recipientIds.map((id) => notify(db, "audit", {
      organizationId, userId: id, type: "audit_sent", title: "Audit sent for execution",
      body: `${planMeta(plan).auditTitle ?? plan.scope ?? "An Audit Plan"} has been sent to Audit Execution.`, entityType: "audit", entityId: result.id,
    })));
    await auditLog(req, "send_for_audit", "audit_plan", plan.id, plan, result);
  }
  res.json(auditDto(result));
}));
router.get("/audits", asyncHandler(async (req, res) => {
  const { page, limit, offset } = pagination(req); const scope = await getAuthorizedProjectScope(req, "audit");
  const where = and(active(audits, actor(req).organizationId), await auditProjectCondition(req, scope));
  const [rows, [{ count }]] = await Promise.all([
    db.select({ audit: audits, planStatus: auditPlans.status }).from(audits)
      .leftJoin(auditPlans, and(eq(auditPlans.id, audits.auditPlanId), active(auditPlans, actor(req).organizationId)))
      .where(where).orderBy(desc(audits.updatedAt)).limit(limit).offset(offset),
    db.select({ count: sql<number>`count(*)` }).from(audits).where(where),
  ]);
  const editScope = await getAuthorizedProjectScope(req, "audit", { module: "audits", action: "full" });
  const summaries = await auditExecutionSummaries(actor(req).organizationId, rows.map(({ audit }) => audit));
  res.json(paginated(await Promise.all(rows.map(async ({ audit, planStatus }) => ({
    ...auditDto(audit, editScope.unrestricted || (audit.projectId ? editScope.projectIds.includes(audit.projectId) : await isProcessPlanId(req, audit.auditPlanId, editScope))),
    planNumber: planStatus ? planMeta({ status: planStatus }).planNumber ?? null : null,
    executionSummary: summaries.get(audit.id),
  }))), Number(count), page, limit));
}));
router.post("/audits", asyncHandler(async (req, res) => {
  const data = body<AnyRow>(Api.CreateAuditBody, req);
  if (auditIsComplete(data.status)) throw new HttpError(422, "Create the audit first, then use Mark Complete.");
  await assertFieldAccess(req, "audit", "audit-execution", { mode: "create" });
  const [plan] = await db.select().from(auditPlans).where(and(active(auditPlans, actor(req).organizationId), eq(auditPlans.id, data.planId)));
  if (!plan) throw new HttpError(422, "Audit plan does not belong to this organization");
  await assertAuditProject(req, plan.projectId, plan.id);
  if (data.projectId && plan.projectId && data.projectId !== plan.projectId) {
    throw new HttpError(422, "Audit project must match the selected plan");
  }
  if (plan.auditScheduleId) {
    const [schedule] = await db.select({ projectId: auditSchedules.projectId }).from(auditSchedules).where(and(
      active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, plan.auditScheduleId),
    )).limit(1);
     await assertChildSchedule(schedule);
    if (data.projectId && schedule.projectId && data.projectId !== schedule.projectId) {
      throw new HttpError(422, "Audit project must match the plan schedule");
    }
  }
  // When an audit numbering pattern is configured, the reference number is
  // generated from it; otherwise the manually supplied title remains the reference.
  const usePattern = await hasNumberingPattern(actor(req).organizationId, "audit");
  const values: Omit<typeof audits.$inferInsert, "organizationId"> = auditValues(data);
  values.projectId = plan.projectId;
  let row: typeof audits.$inferSelect | undefined;
  for (let attempt = 0; attempt < 5 && !row; attempt++) {
    if (usePattern) {
      values.referenceNumber = await allocateReferenceNumber(actor(req).organizationId, "audit");
      values.referenceGenerated = true;
    }
    try {
      [row] = await db.transaction(async tx => {
        await nestedMeetingValues(tx, req, plan.id, data, values);
        values.status = await checklistSignatureStatus(tx as unknown as typeof db, actor(req).organizationId,
          { status: values.status, checklistState: [] }, (values.checklistState ?? []) as AnyRow[], actor(req).id);
        return tx.insert(audits).values({ organizationId: actor(req).organizationId, ...values }).returning();
      });
    } catch (error: any) {
      if (error?.code === "23505" && usePattern && String(error?.message ?? "").includes("audit_reference_active_idx")) continue;
      if (error?.code === "23505") throw new HttpError(409, "An active audit with this title already exists");
      throw error;
    }
  }
  if (!row) throw new HttpError(409, "Unable to allocate a unique audit reference number");
  await auditLog(req, "create", "audit", row.id, undefined, row); res.status(201).json(auditDto(row));
}));
// Read actual child metadata, never scheduleDto's synthesized year defaults.
async function openingMeetingBounds(database: Pick<typeof db, "select">, organizationId: string, planId: string | null, lock = false) {
  if (!planId) return { fromDate: null, toDate: null };
  const query = database.select({ status: auditSchedules.status }).from(auditPlans)
    .innerJoin(auditSchedules, eq(auditSchedules.id, auditPlans.auditScheduleId))
    .where(and(active(auditPlans, organizationId), active(auditSchedules, organizationId), eq(auditPlans.id, planId)));
  const [source] = await (lock ? query.for("share") : query);
  const meta = source ? scheduleMeta(source) : null;
  return {
    fromDate: !meta?.programme && typeof meta?.plannedStartDate === "string" ? meta.plannedStartDate : null,
    toDate: !meta?.programme && typeof meta?.plannedEndDate === "string" ? meta.plannedEndDate : null,
  };
}
async function planAuditeeUserIds(database: Pick<typeof db, "select">, organizationId: string, planId: string | null): Promise<string[]> {
  if (!planId) return [];
  const [plan] = await database.select({ status: auditPlans.status }).from(auditPlans)
    .where(and(active(auditPlans, organizationId), eq(auditPlans.id, planId)));
  const ids = plan ? planMeta(plan).auditeeUserIds : undefined;
  return Array.isArray(ids) ? [...new Set(ids.filter((id): id is string => typeof id === "string" && id.trim().length > 0))] : [];
}
async function withLiveChecklistStatuses<T extends AnyRow>(organizationId: string, row: T): Promise<T> {
  const checklist = Array.isArray(row.checklistState) ? row.checklistState as AnyRow[] : [];
  const hasMasterItems = checklist.some(item => item?.masterQuestionId || (item?.checklistGroupCode && item?.questionNumber));
  if (!hasMasterItems) return row;
  const questionRows = await db.select({
    id: masterDataValues.id,
    value: masterDataValues.value,
    active: masterDataValues.active,
    status: masterDataValues.status,
    metadata: masterDataValues.metadata,
  })
    .from(masterDataValues)
    .innerJoin(masterDataGroups, eq(masterDataGroups.id, masterDataValues.groupId))
    .where(and(
      eq(masterDataGroups.organizationId, organizationId),
      inArray(sql<string>`lower(${masterDataGroups.code})`, ["audit_checklist_questions", "audit checklist question master"]),
      isNull(masterDataGroups.deletedAt),
      eq(masterDataValues.organizationId, organizationId),
      isNull(masterDataValues.deletedAt),
    ));
  const hydrated = applyLiveMasterQuestionStatuses(
    checklist,
    questionRows.map(q => ({ ...q, metadata: (q.metadata ?? {}) as Record<string, unknown> })),
  );
  return { ...row, checklistState: hydrated };
}

router.get("/audits/:id", asyncHandler(async (req, res) => {
  const [rawRow] = await db.select().from(audits).where(and(active(audits, actor(req).organizationId), eq(audits.id, String(req.params.id))));
  if (!rawRow) throw new HttpError(404, "Audit not found");
  await assertAuditRecordAccess(req, "audit", rawRow.id);
  const row = await withLiveChecklistStatuses(actor(req).organizationId, rawRow);
  const editScope = await getAuthorizedProjectScope(req, "audit", { module: "audits", action: "full" });
  const reviewers = auditMeta(row).reportApproval?.status === "Pending approval"
    ? await reportReviewers(db, actor(req).organizationId, row.projectId, await planDepartmentId(req, row.auditPlanId)) : [];
  const approvalState = auditMeta(row).reportApproval;
  const approvalSummary = reportApprovalSummary(approvalState, !!await reportReviewAuthority(req, row, reviewers), true);
  const approvalUserIds = [...new Set([
    ...approvalSummary.pendingApprovers.map(user => user.id),
    ...(approvalState?.history ?? []).map(entry => entry.userId),
  ])];
  const approvalPeople = approvalUserIds.length ? await db.select({ id: users.id, email: users.email }).from(users)
    .where(and(eq(users.organizationId, actor(req).organizationId), inArray(users.id, approvalUserIds))) : [];
  const approvalEmails = new Map(approvalPeople.map(user => [user.id, user.email]));
  const [planForLayout] = row.auditPlanId ? await db.select().from(auditPlans)
    .where(and(active(auditPlans, actor(req).organizationId), eq(auditPlans.id, row.auditPlanId))) : [];
  const [scheduleForLayout] = planForLayout?.auditScheduleId ? await db.select().from(auditSchedules)
    .where(and(active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, planForLayout.auditScheduleId))) : [];
  const isProcessAudit = auditPptxReportLayout({
    schedule: scheduleForLayout ? scheduleMeta(scheduleForLayout) : null,
    plan: planForLayout ? planMeta(planForLayout) : null,
    projectId: row.projectId,
  }) === "process";
  res.json({ ...auditDto(row, editScope.unrestricted || (row.projectId ? editScope.projectIds.includes(row.projectId) : await isProcessPlanId(req, row.auditPlanId, editScope))),
    isProcessAudit,
    // The existing authorized audit detail already exposes its entire checklist.
    // Resolve display context for that same audit, never through the cross-audit list.
    findingRegister: await auditFindingRegisterRows(actor(req).organizationId, actor(req).id, [row], new Set([row.id])),
    reportApproval: {
      ...approvalSummary,
      pendingApprovers: approvalSummary.pendingApprovers.map(user => ({
        ...user, email: user.email ?? approvalEmails.get(user.id) ?? null,
      })),
      history: approvalSummary.history.map((entry, index) => ({
        ...entry, userEmail: approvalState?.history[index]?.userEmail ?? approvalEmails.get(approvalState?.history[index]?.userId ?? "") ?? null,
      })),
    },
    ...await auditOverviewContext(db, actor(req).organizationId, row, plan => planMeta(plan).planNumber),
    planAuditeeUserIds: await planAuditeeUserIds(db, actor(req).organizationId, row.auditPlanId),
    openingMeetingBounds: await openingMeetingBounds(db, actor(req).organizationId, row.auditPlanId) });
}));
router.post("/audits/:id/complete", asyncHandler(async (req, res) => {
  const result = await db.transaction(async tx => {
    // Number creation and repair use this same counter-before-audit lock order.
    const { settings } = await lockScheduleNumbering(tx, actor(req).organizationId);
    const [before] = await tx.select().from(audits).where(and(active(audits, actor(req).organizationId),
      eq(audits.id, String(req.params.id)))).for("update");
    if (!before) throw new HttpError(404, "Audit not found");
    await assertAuditRecordAccess(req, "audit", before.id);
    if (!String(auditMeta(before).reportNumber ?? "").trim()) {
      throw new HttpError(409, "Save Report Details to generate the Audit Report Number before marking the audit Complete.");
    }
    const meta = auditMeta(before);
    if (meta.reportApproval && meta.reportApproval.status !== "Sent back") return { before, row: before, changed: false };
    await assertFieldAccess(req, "audit", "audit-execution", {
      mode: "update", current: auditDto(before), body: { status: "Complete" },
    });
    await assertFieldControls(req, "audit", "audit-execution", { mode: "update", current: auditDto(before), body: { status: "Complete" } });
    const organizationId = actor(req).organizationId;
    const departmentId = before.projectId ? null : await planDepartmentId(req, before.auditPlanId);
    const scopeType = before.projectId ? "project" as const : "department" as const;
    const scopeId = before.projectId ?? departmentId;
    if (!scopeId) throw new HttpError(409, "This Audit has no valid project or Department Master scope for its QA/QC Director.");
    // The organization lock serializes assignment changes with report submission so the
    // report snapshot always represents one unambiguous assignment.
    await tx.execute(sql`SELECT id FROM shared.organizations WHERE id = ${organizationId}::uuid FOR SHARE`);
    const submittedAt = new Date();
    const submittedDate = organizationLocalDay(submittedAt, settings.timezone || "Asia/Riyadh");
    const directorAssignments = await tx.select().from(auditDirectorAssignments).where(and(
      eq(auditDirectorAssignments.organizationId, organizationId),
      scopeType === "project"
        ? and(eq(auditDirectorAssignments.projectId, scopeId), isNull(auditDirectorAssignments.departmentId))
        : and(eq(auditDirectorAssignments.departmentId, scopeId), isNull(auditDirectorAssignments.projectId)),
      eq(auditDirectorAssignments.status, "active"), isNull(auditDirectorAssignments.deletedAt),
      lte(auditDirectorAssignments.effectiveFrom, submittedDate),
      or(isNull(auditDirectorAssignments.effectiveTo), gte(auditDirectorAssignments.effectiveTo, submittedDate)),
    )).for("share");
    if (directorAssignments.length !== 1) {
      throw new HttpError(409, directorAssignments.length
        ? "More than one QA/QC Director assignment is effective for this scope. Correct the assignments before completing the report."
        : "Assign a QA/QC Director to this project or department before completing the Audit Report.");
    }
    const directorAssignment = directorAssignments[0]!;
    const [directorUser] = await tx.select().from(users).where(and(
      eq(users.id, directorAssignment.userId), eq(users.organizationId, organizationId),
      eq(users.accessStatus, "active"), isNull(users.deletedAt),
    ));
    if (!directorUser?.designation?.trim() || !directorUser.signaturePath) {
      throw new HttpError(409, "The assigned QA/QC Director needs an active user profile with a designation and signature before this report can be completed.");
    }
    let directorSignature: Uint8Array;
    try {
      const signature = await readAuditPlanSignature(directorUser.signaturePath);
      if (!signature) throw new Error("Signature image is missing");
      directorSignature = signature;
    } catch {
      throw new HttpError(409, "The assigned QA/QC Director signature is unavailable. Update the user's profile before completing this report.");
    }
    const qaQcDirectorSnapshot: AuditDirectorSnapshot = {
      assignmentId: directorAssignment.id, userId: directorUser.id,
      name: directorUser.fullName?.trim() || directorUser.email, designation: directorUser.designation.trim(),
      signatureDataUrl: `data:image/png;base64,${Buffer.from(directorSignature).toString("base64")}`,
      scopeType, scopeId, capturedAt: submittedAt.toISOString(),
    };
    const reportApproval = submitReportApproval(await reportReviewers(tx, organizationId, before.projectId, departmentId),
      actor(req).id, meta.reportApproval);
    const checklist = Array.isArray(before.checklistState) ? before.checklistState as AnyRow[] : [];
    const needsNumbers = checklist.some(item => unnumberedFindingType(item) !== null);
    let numberedChecklist = checklist;
    if (needsNumbers) {
      const organizationId = actor(req).organizationId;
      const [plan] = before.auditPlanId ? await tx.select().from(auditPlans).where(and(
        active(auditPlans, organizationId), eq(auditPlans.id, before.auditPlanId))) : [];
      if (!plan?.auditScheduleId) throw new HttpError(422, "A linked Audit Plan and Audit Schedule are required to generate Audit Finding IDs before submission.");
      const [schedule] = await tx.select().from(auditSchedules).where(and(
        active(auditSchedules, organizationId), eq(auditSchedules.id, plan.auditScheduleId)));
      await assertChildSchedule(schedule);
      const source = scheduleMeta(schedule);
      numberedChecklist = await numberSubmittedFindings(checklist, async type => {
        // Each allocation updates the counter JSON. Read our transaction's latest
        // version so multiple findings of the same type receive distinct sequences.
        const [currentSettings] = await tx.select().from(organizationSettings)
          .where(eq(organizationSettings.id, settings.id));
        if (!currentSettings) throw new HttpError(409, "Finding number settings are unavailable. Retry submission.");
        return allocateFindingNumber(tx, currentSettings, type,
          isProcessAuditSchedule(schedule) ? null : plan.projectId,
          source.departmentProject, source.plannedStartDate);
      });
    }
    const [row] = await tx.update(audits).set({
      ...(needsNumbers ? { checklistState: numberedChecklist as any } : {}),
      workflowState: "closed", updatedAt: new Date(),
      status: JSON.stringify({ ...meta, closedAt: meta.closedAt ?? submittedAt.toISOString(), completedById: actor(req).id, reportApproval, qaQcDirectorSnapshot }),
    }).where(eq(audits.id, before.id)).returning();
    return { before, row, changed: true };
  });
  if (result.changed) {
    await auditLog(req, "complete", "audit", result.row.id, result.before, result.row);
    await notifyReportApproval(req, result.row);
    void auditFindingRegisterRows(actor(req).organizationId, actor(req).id, [result.row], new Set([result.row.id]))
      .then(findingRegister => dispatchEmailRule({
        organizationId: actor(req).organizationId, app: "audit", entityType: "audit", action: "complete",
        actorId: actor(req).id, entityId: result.row.id,
        record: { ...result.row, title: auditMeta(result.row).title ?? result.row.referenceNumber, findingRegister },
      }))
      .catch(error => logger.error({ error, auditId: result.row.id }, "Could not prepare the Audit completion email"));
  }
  res.json(auditDto(result.row, true));
}));
async function notifyReportApproval(req: Request, row: AnyRow) {
  const approval = auditMeta(row).reportApproval!;
  const summary = reportApprovalSummary(approval);
  const recipients = summary.status === "Pending approval" ? summary.pendingApprovers.map(user => user.id) : [approval.submittedById];
  for (const userId of new Set(recipients)) await notify(db, "audit", {
    organizationId: actor(req).organizationId, userId, type: "audit_report_approval",
    title: summary.status === "Pending approval" ? "Audit Report awaiting your approval" : `Audit Report: ${summary.status}`,
    body: `${auditMeta(row).title ?? row.referenceNumber}: ${summary.status}${summary.pendingLevel ? ` — Level ${summary.pendingLevel}` : ""}.`,
    entityType: "audit", entityId: row.id,
  });
}
router.post("/audits/:id/review", asyncHandler(async (req, res) => {
  const data = body<{ decision: "approve" | "send_back"; remarks?: string }>(Api.ReviewAuditReportBody, req);
  const result = await db.transaction(async tx => {
    const [before] = await tx.select().from(audits).where(and(active(audits, actor(req).organizationId),
      eq(audits.id, String(req.params.id)))).for("update");
    if (!before) throw new HttpError(404, "Audit not found");
    const readScope = await moduleSelectScope(req, "audits");
    if (!readScope.unrestricted && !(before.projectId ? readScope.projectIds.includes(before.projectId) : await isProcessPlanId(req, before.auditPlanId, readScope))) {
      throw new HttpError(403, "Audit read access is required in this record's scope");
    }
    const meta = auditMeta(before);
    const reviewers = await reportReviewers(tx, actor(req).organizationId, before.projectId, await planDepartmentId(req, before.auditPlanId));
    const principal = await reportReviewAuthority(req, before, reviewers, tx);
    if (principal && principal !== actor(req).id) req.auditDelegatedFor = principal;
    const reportApproval = reviewReportApproval(meta.reportApproval, reviewers, actor(req).id, actor(req).fullName,
      data.decision, data.remarks, undefined, principal ?? actor(req).id, actor(req).email ?? null);
    const [row] = await tx.update(audits).set({ status: JSON.stringify({ ...meta, reportApproval }), updatedAt: new Date() })
      .where(eq(audits.id, before.id)).returning();
    return { before, row };
  });
  await auditLog(req, data.decision === "approve" ? "approve_report" : "send_back_report", "audit", result.row.id, result.before, result.row);
  await notifyReportApproval(req, result.row);
  res.json(auditDto(result.row));
}));
router.put("/audits/:id/report-details", asyncHandler(async (req, res) => {
  const data = body<AuditReportDetailsData>(Api.SaveAuditReportDetailsBody, req);
  const errors = auditReportDetailsErrors(data);
  if (errors.length) throw new HttpError(422, errors.join("; "));
  const { before, row } = await db.transaction(async tx => {
    // Match numbering lock order; retries and concurrent saves consume at most one number.
    const { settings } = await lockScheduleNumbering(tx, actor(req).organizationId);
    const [before] = await tx.select().from(audits).where(and(active(audits, actor(req).organizationId),
      eq(audits.id, String(req.params.id)))).for("update");
    if (!before) throw new HttpError(404, "Audit not found");
    assertAuditReportEditable(before);
    const captions = data.rows.photographs?.filter(row => row.fileName?.trim()) ?? [];
    if (captions.length) {
      const files = await tx.select({ fileName: auditEvidenceFiles.fileName }).from(auditEvidenceFiles).where(and(
        active(auditEvidenceFiles, actor(req).organizationId), eq(auditEvidenceFiles.recordId, before.id),
        inArray(auditEvidenceFiles.recordType, ["audit", "audit_execution"]), eq(auditEvidenceFiles.status, "stored"),
        inArray(auditEvidenceFiles.mimeType, ["image/png", "image/jpeg", "image/webp", "image/gif"]),
      ));
      const fileNames = new Set(files.map(file => file.fileName));
      if (captions.some(row => !fileNames.has(row.fileName.trim()))) {
        throw new HttpError(422, "Photograph captions must match an uploaded image evidence file name.");
      }
    }
    await assertFieldAccess(req, "audit", "audit-execution", {
      mode: "update", current: auditDto(before), body: { reportDetails: data },
    });
    await assertFieldControls(req, "audit", "audit-execution", { mode: "update", current: auditDto(before), body: { reportDetails: data } });
    const meta = auditMeta(before);
    let numbering = {};
    if (!String(meta.reportNumber ?? "").trim()) {
      const [plan] = await tx.select().from(auditPlans).where(and(
        active(auditPlans, actor(req).organizationId), eq(auditPlans.id, before.auditPlanId!)));
      if (!plan?.auditScheduleId) throw new HttpError(422, "A linked Audit Plan and Audit Schedule are required to generate the Audit Report Number.");
      const [schedule] = await tx.select().from(auditSchedules).where(and(
        active(auditSchedules, actor(req).organizationId), eq(auditSchedules.id, plan.auditScheduleId)));
      await assertChildSchedule(schedule);
      const scheduleDetails = scheduleMeta(schedule);
      numbering = await allocateReportNumber(tx, settings,
        isProcessAuditSchedule(schedule) ? null : plan.projectId,
        scheduleDetails.departmentProject, scheduleDetails.plannedStartDate);
    }
    const [row] = await tx.update(audits).set({
      status: JSON.stringify({ ...meta, ...numbering, reportDetails: data }), updatedAt: new Date(),
    }).where(eq(audits.id, before.id)).returning();
    return { before, row };
  });
  await auditLog(req, "update_report_details", "audit", row.id, before, row);
  res.json(auditDto(row, true));
}));
router.post("/audits/:id/report-details/ai-summary", asyncHandler(async (req, res) => {
  const input = body<{ existingConclusion: string }>(Api.GenerateAuditConclusionSummaryBody, req);
  const organizationId = actor(req).organizationId;
  const [audit] = await db.select().from(audits).where(and(active(audits, organizationId), eq(audits.id, String(req.params.id))));
  if (!audit) throw new HttpError(404, "Audit not found");
  await assertAuditRecordAccess(req, "audit", audit.id);
  const proposedDetails = { values: { overallConclusion: input.existingConclusion }, rows: {} };
  await assertFieldAccess(req, "audit", "audit-execution", {
    mode: "update", current: auditDto(audit), body: { reportDetails: proposedDetails },
  });
  await assertFieldControls(req, "audit", "audit-execution", {
    mode: "update", current: auditDto(audit), body: { reportDetails: proposedDetails },
  });

  const [plan] = audit.auditPlanId ? await db.select().from(auditPlans).where(and(
    active(auditPlans, organizationId), eq(auditPlans.id, audit.auditPlanId),
  )) : [];
  const [schedule] = plan?.auditScheduleId ? await db.select().from(auditSchedules).where(and(
    active(auditSchedules, organizationId), eq(auditSchedules.id, plan.auditScheduleId),
  )) : [];
  const [project] = audit.projectId ? await db.select({ name: projects.name }).from(projects).where(and(
    active(projects, organizationId), eq(projects.id, audit.projectId),
  )) : [];
  const findings = await db.select().from(auditFindings).where(and(
    active(auditFindings, organizationId), eq(auditFindings.auditId, audit.id),
  )).orderBy(desc(auditFindings.updatedAt));
  const cars = findings.length ? await db.select().from(correctiveActionReports).where(and(
    active(correctiveActionReports, organizationId),
    inArray(correctiveActionReports.auditFindingId, findings.map(finding => finding.id)),
  )) : [];
  const auditMetadata = auditMeta(audit);
  const planData = plan ? planMeta(plan) : {};
  const scheduleData = schedule ? scheduleMeta(schedule) : {};
  const text = (value: unknown, maxLength = 1200) =>
    typeof value === "string" ? value.trim().slice(0, maxLength) : "";
  const list = (value: unknown) => Array.isArray(value)
    ? value.map(item => text(item, 250)).filter(Boolean).slice(0, 20) : [];
  const checklistItems = (Array.isArray(audit.checklistState) ? audit.checklistState : [])
    .filter((item: AnyRow) => item && typeof item === "object")
    .map((item: AnyRow) => ({
      clause: text(item.clause, 250),
      auditArea: text(item.auditArea, 250),
      question: text(item.question, 1000),
      description: text(item.description, 1200),
      result: text(item.auditFinding ?? item.result, 250),
    }))
    .filter(item => Object.values(item).some(Boolean));
  const checklist = checklistItems.filter(item => item.result || item.description).slice(0, 40);
  const countBy = (values: string[]) => values.reduce<Record<string, number>>((counts, value) => {
    const key = value.trim() || "Unspecified";
    counts[key] = (counts[key] ?? 0) + 1;
    return counts;
  }, {});
  const findingTotals = countBy(findings.map(finding => `${finding.classification} / ${finding.status}`));
  const checklistResultTotals = countBy(checklistItems.map(item => item.result).filter(Boolean));
  const carStatusTotals = countBy(cars.map(car => car.workflowState));
  const findingById = new Map(findings.map(finding => [finding.id, finding]));

  try {
    res.json(await draftAuditConclusion({
      organizationId,
      actorId: actor(req).id,
      existingConclusion: input.existingConclusion,
      evidence: {
        audit: {
          title: text(auditMetadata.title ?? audit.referenceNumber, 250),
          referenceNumber: text(audit.referenceNumber, 120),
          status: auditIsComplete(audit.workflowState) ? "Complete" : text(audit.workflowState, 100),
          projectName: text(project?.name, 250),
          auditTypes: list(scheduleData.auditTypes?.length ? scheduleData.auditTypes : planData.auditTypes),
          category: text(scheduleData.auditCategory, 250),
          location: text(scheduleData.location, 250),
          startDate: text(scheduleData.plannedStartDate ?? planData.startDateTime, 100),
          endDate: text(scheduleData.plannedEndDate ?? planData.endDateTime, 100),
        },
        plan: {
          objective: text(planData.auditObjective || planData.objectives, 4000),
          description: text(planData.description, 2000),
          scope: text(plan?.scope ?? planData.qaqcScope, 2000),
          criteria: list(planData.auditCriteria?.length ? planData.auditCriteria : plan?.criteria),
          methods: list(planData.auditMethods),
          activities: (planData.activities ?? []).slice(0, 30).map(activity => ({
            section: text(activity.section, 250), remarks: text(activity.remarks, 800),
          })),
        },
        checklist: {
          totalItems: checklistItems.length,
          resultTotals: checklistResultTotals,
          representativeItems: checklist,
        },
        findings: {
          totalsByClassificationAndStatus: findingTotals,
          representativeFindings: findings.slice(0, 40).map(finding => ({
            description: text(finding.description, 1200),
            clause: text(finding.evidence?.clause, 250),
            classification: text(finding.classification, 250),
            priority: text(finding.priority, 250),
            riskLevel: text(finding.riskLevel, 250),
            responsibleDepartment: text(finding.responsibleDepartment, 250),
            status: text(finding.status, 100),
          })),
        },
        correctiveActions: {
          statusTotals: carStatusTotals,
          representativeActions: cars.slice(0, 40).map(car => ({
            finding: text(findingById.get(car.auditFindingId)?.description, 500),
            rootCause: text(car.rootCause, 1000),
            correction: text(car.correction, 1000),
            correctiveAction: text(car.correctiveAction, 1000),
            status: text(car.workflowState, 100),
          })),
        },
        meetingMinutes: {
          opening: text(auditMetadata.openingMeeting?.minutes, 2000),
          closing: text(auditMetadata.closingMeeting?.minutes, 2000),
        },
        otherSavedConclusions: {
          headline: text(auditMetadata.reportDetails?.values?.headlineConclusion, 1500),
          objectivesAchieved: text(auditMetadata.reportDetails?.values?.objectivesAchieved, 1500),
          effectiveness: text(auditMetadata.reportDetails?.values?.effectivenessConclusion, 1500),
          keyMessages: text(auditMetadata.reportDetails?.values?.keyMessages, 1500),
        },
      },
    }));
  } catch (error) {
    if (error instanceof AiUnavailableError) throw new HttpError(503, error.message);
    throw error;
  }
}));
router.put("/audits/:id", asyncHandler(async (req, res) => {
  const data = body<AnyRow>(Api.UpdateAuditBody, req);
  const [before] = await db.select().from(audits).where(and(active(audits, actor(req).organizationId), eq(audits.id, String(req.params.id))));
  if (!before) throw new HttpError(404, "Audit not found");
  if (auditIsComplete(data.status) !== auditIsComplete(before.workflowState)) {
    throw new HttpError(409, "Use Mark Complete to complete an audit. Completed audits cannot be reopened through general editing.");
  }
  const [plan] = await db.select().from(auditPlans).where(and(active(auditPlans, actor(req).organizationId), eq(auditPlans.id, data.planId)));
  if (!plan) throw new HttpError(404, "Audit plan not found");
  await assertAuditProject(req, plan.projectId, plan.id);
  if (data.projectId && plan.projectId && data.projectId !== plan.projectId) {
    throw new HttpError(422, "Audit project must match the selected plan");
  }
  const values = auditValues(data);
  if (auditIsComplete(before.workflowState)) {
    values.workflowState = "closed";
    values.status = JSON.stringify({ ...parseJson(values.status, {}), closedAt: auditMeta(before).closedAt });
  }
  values.projectId = plan.projectId;
  // Generated reference numbers are immutable, regardless of the current pattern config.
  if (before.referenceGenerated) values.referenceNumber = before.referenceNumber;
  await assertFieldAccess(req, "audit", "audit-execution", { mode: "update", current: auditDto(before) });
  // Lock before merging metadata so a concurrent document save cannot be overwritten.
  const { locked, row } = await db.transaction(async tx => {
    const [locked] = await tx.select().from(audits).where(and(active(audits, actor(req).organizationId), eq(audits.id, before.id))).for("update");
    if (!locked) throw new HttpError(404, "Audit not found");
    const currentChecklist = Array.isArray(locked.checklistState) ? locked.checklistState as AnyRow[] : [];
    await nestedMeetingValues(tx, req, plan.id, data, values);
    if ((auditMeta(locked).reportNumber || currentChecklist.some(item => item.findingNumber)) && locked.auditPlanId !== plan.id) {
      throw new HttpError(409, "An audit with an issued Report or Finding Number cannot be moved to a different Audit Plan.");
    }
    if (locked.auditPlanId !== plan.id) {
      const cars = await tx.select({ notes: correctiveActionReports.effectivenessNotes }).from(correctiveActionReports)
        .innerJoin(auditFindings, eq(auditFindings.id, correctiveActionReports.auditFindingId))
        .where(and(eq(auditFindings.auditId, locked.id), eq(correctiveActionReports.organizationId, actor(req).organizationId)));
      if (cars.some(car => carJson(car.notes).carNumber)) throw new HttpError(409, "An audit with an issued CAR Number cannot be moved to a different Audit Plan.");
    }
    const findingRows = currentChecklist.filter(item => item.source === "finding");
    const findingIds = new Set(findingRows.map(item => item.id));
    values.checklistState = data.checklist ? [
      ...data.checklist.filter((item: AnyRow) => item.source !== "finding" && !findingIds.has(item.id))
        .map((item: AnyRow) => preserveFindingNumber(item, currentChecklist.find(previous => previous.id === item.id))),
      ...findingRows,
    ] : currentChecklist;
    assertAuditReportEditable(locked);
    if (auditIsComplete(data.status) !== auditIsComplete(locked.workflowState)) {
      throw new HttpError(409, "The audit completion status changed. Reload before editing.");
    }
    if (auditIsComplete(locked.workflowState)) {
      values.workflowState = "closed";
      values.status = JSON.stringify({ ...parseJson(values.status, {}), closedAt: auditMeta(locked).closedAt });
    }
    const [row] = await tx.update(audits).set({
      ...values, id: undefined,
      status: await checklistSignatureStatus(tx as unknown as typeof db, actor(req).organizationId,
        { ...locked, status: JSON.stringify({ ...auditMeta(locked), ...parseJson(values.status, {}) }) },
        (values.checklistState ?? []) as AnyRow[], actor(req).id),
      updatedAt: new Date(),
    }).where(eq(audits.id, before.id)).returning();
    return { locked, row };
  });
  await auditLog(req, "update", "audit", row.id, locked, row); res.json(auditDto(row));
}));
router.delete("/audits/:id", asyncHandler(async (req, res) => {
  const [row] = await db.update(audits).set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(and(active(audits, actor(req).organizationId), eq(audits.id, String(req.params.id)))).returning();
  if (!row) throw new HttpError(404, "Audit not found"); await auditLog(req, "delete", "audit", row.id, row); res.status(204).end();
}));
router.get("/audits/:id/attendee-options", asyncHandler(async (req, res) => {
  const auditId = String(req.params.id);
  await assertAuditRecordAccess(req, "audit", auditId);
  const [row] = await db.select().from(audits).where(and(active(audits, actor(req).organizationId), eq(audits.id, auditId)));
  if (!row) throw new HttpError(404, "Audit not found");
  const eligible = await eligibleMeetingAttendees(actor(req).organizationId, await meetingParticipantContext(req, row));
  const meta = auditMeta(row);
  const defaultPlanAuditees = await planAuditeeUserIds(db, actor(req).organizationId, row.auditPlanId);
  const savedIds = [...new Set([...(meta.openingMeeting?.attendees ?? []), ...(meta.closingMeeting?.attendees ?? []), ...defaultPlanAuditees])]
    .filter((id: string) => /^[0-9a-f-]{36}$/i.test(id) && !eligible.some(user => user.id.toLowerCase() === id.toLowerCase()));
  // Retained names remain visible even after a role is removed or a user is deleted.
  const retained = savedIds.length ? await db.select({ id: users.id, fullName: users.fullName, email: users.email, designation: users.designation })
    .from(users).where(and(eq(users.organizationId, actor(req).organizationId), inArray(users.id, savedIds))) : [];
  res.json([...eligible, ...retained.map(user => ({ ...user, canSelect: false }))]);
}));

async function updateMeeting(req: Request, kind: "opening" | "closing", schema: { safeParse: (value: unknown) => any }) {
  const data = body<AnyRow>(schema, req);
  const [before] = await db.select().from(audits).where(and(active(audits, actor(req).organizationId), eq(audits.id, String(req.params.id))));
  if (!before) throw new HttpError(404, "Audit not found");
  const participantContext = await meetingParticipantContext(req, before);
  const eligibleIds = new Set((await eligibleMeetingAttendees(actor(req).organizationId, participantContext)).map(user => user.id));
  const defaultPlanAuditeeIds = new Set(await planAuditeeUserIds(db, actor(req).organizationId, before.auditPlanId));
  // Existing free-text minutes and pre-filled Plan Auditees remain editable without forcing a retrospective user match.
  const previous = new Set((auditMeta(before)[`${kind}Meeting`]?.attendees ?? []) as string[]);
  if (data.attendees.some((id: string) => !eligibleIds.has(id) && !previous.has(id) && !defaultPlanAuditeeIds.has(id))) {
    throw new HttpError(422, "Select attendees from active QMS Audit users");
  }
  await assertFieldAccess(req, "audit", "audit-execution", {
    mode: "update",
    body: { [`${kind}Meeting`]: data },
    current: { [`${kind}Meeting`]: auditMeta(before)[`${kind}Meeting`] ?? null },
  });
  const row = await db.transaction(async tx => {
    const [locked] = await tx.select().from(audits).where(and(active(audits, actor(req).organizationId),
      eq(audits.id, before.id))).for("update");
    if (!locked) throw new HttpError(404, "Audit not found");
    await assertMeetingWrite(tx, req, locked.auditPlanId, req.body.heldAt, kind);
    assertAuditReportEditable(locked);
    const meta = auditMeta(locked); meta[`${kind}Meeting`] = {
      ...data, heldAt: data.heldAt.toISOString(), heldAtLocal: req.body.heldAt,
    };
    if (kind === "opening" && !meta.startedAt) meta.startedAt = data.heldAt.toISOString();
    const [row] = await tx.update(audits).set({
      status: JSON.stringify(meta), [kind === "opening" ? "openingMeetingMinutes" : "closingMeetingMinutes"]: data.minutes,
      workflowState: kind === "opening" && locked.workflowState === "planned" ? "in progress" : locked.workflowState, updatedAt: new Date(),
    }).where(eq(audits.id, locked.id)).returning();
    return row;
  });
  await auditLog(req, `${kind}_meeting`, "audit", row.id, before, row); return row;
}
router.put("/audits/:id/opening-meeting", asyncHandler(async (req, res) => res.json(auditDto(await updateMeeting(req, "opening", Api.UpdateAuditOpeningMeetingBody)))));
router.put("/audits/:id/closing-meeting", asyncHandler(async (req, res) => res.json(auditDto(await updateMeeting(req, "closing", Api.UpdateAuditClosingMeetingBody)))));
router.put("/audits/:id/checklist", asyncHandler(async (req, res) => {
  const data = body<AnyRow[]>(Api.UpdateAuditChecklistBody, req);
  const { before, row } = await db.transaction(async tx => {
  const [before] = await tx.select().from(audits).where(and(active(audits, actor(req).organizationId), eq(audits.id, String(req.params.id)))).for("update");
  if (!before) throw new HttpError(404, "Audit not found");
  assertAuditReportEditable(before);
  const legacyResults = (Array.isArray(before.checklistState) ? before.checklistState : [])
    .map((item: AnyRow) => item.result).filter((value: unknown): value is string => typeof value === "string");
  const existingItems = new Map((Array.isArray(before.checklistState) ? before.checklistState : [])
    .map((item: AnyRow) => [item.id, item]));
  await Promise.all(data.map(async (item) => {
    const previous = existingItems.get(item.id);
    if (!previous && (!item.clause?.trim() || !item.auditArea?.trim() || !item.question?.trim())) {
      throw new HttpError(422, "Clause, Audit Area and Audit Question are required for new checklist items");
    }
    if (item.result) await assertLovValue(db, actor(req).organizationId, "checklist_results", item.result, { allowLegacy: legacyResults });
    if (item.auditArea) await assertLovValue(db, actor(req).organizationId, "Audit Area", item.auditArea, { allowLegacy: previous?.auditArea });
  }));
  const merged = data.filter(item => item.source !== "finding" && existingItems.get(item.id)?.source !== "finding").map(item => {
    const previous = existingItems.get(item.id);
    return previous ? { ...preserveFindingNumber(item, previous), source: previous.source, actionTakerId: previous.actionTakerId } : withoutFindingNumber(item);
  });
  merged.push(...[...existingItems.values()].filter(item => item.source === "finding"));
  const [row] = await tx.update(audits).set({ checklistState: merged as any,
    status: await checklistSignatureStatus(tx as unknown as typeof db, actor(req).organizationId, before, merged, actor(req).id),
    updatedAt: new Date() }).where(eq(audits.id, before.id)).returning();
  return { before, row };
  });
  await auditLog(req, "update_checklist", "audit", row.id, before, row); res.json(auditDto(row));
}));

async function checklistEvidenceIds(organizationId: string, auditId: string, ids: string[]) {
  const evidenceIds = [...new Set(ids)];
  if (evidenceIds.length) {
    const files = await db.select({ id: auditEvidenceFiles.id }).from(auditEvidenceFiles).where(and(
      eq(auditEvidenceFiles.organizationId, organizationId), eq(auditEvidenceFiles.recordType, "audit"),
      eq(auditEvidenceFiles.recordId, auditId), eq(auditEvidenceFiles.status, "stored"),
      isNull(auditEvidenceFiles.deletedAt), inArray(auditEvidenceFiles.id, evidenceIds),
    ));
    if (files.length !== evidenceIds.length) throw new HttpError(422, "Evidence must be uploaded to this audit before linking it");
  }
  return evidenceIds;
}

const checklistItemValues = (data: AnyRow, evidenceIds: string[]) => ({
  clause: data.clause.trim(), auditArea: data.auditArea.trim(), question: data.question?.trim() ?? "",
  description: data.description?.trim() || null, auditFinding: data.auditFinding || null, evidenceIds,
  ...(isRiskExemptAuditFinding(data.auditFinding)
    ? { riskLevel: null }
    : data.riskLevel !== undefined ? { riskLevel: data.riskLevel } : {}),
});

const extraChecklistFields = (req: Request) => {
  const patch: Record<string, unknown> = {};
  if (req.body?.questionNumber !== undefined) {
    patch.questionNumber = typeof req.body.questionNumber === "string" ? (req.body.questionNumber.trim() || null) : null;
  }
  if (req.body?.section !== undefined) {
    patch.section = typeof req.body.section === "string" ? (req.body.section.trim() || null) : null;
  }
  if (req.body?.yesNoNa !== undefined) {
    const rawYesNoNa = typeof req.body.yesNoNa === "string" ? req.body.yesNoNa.trim() : req.body.yesNoNa;
    if (rawYesNoNa === null || rawYesNoNa === "") {
      patch.yesNoNa = null;
    } else if (CHECKLIST_YES_NO_NA_VALUES.includes(rawYesNoNa as (typeof CHECKLIST_YES_NO_NA_VALUES)[number])) {
      patch.yesNoNa = rawYesNoNa;
    } else {
      throw new HttpError(422, "Yes/No/NA must be Yes, No, or NA");
    }
  }
  return patch;
};

async function currentOrganizationDay(database: typeof db, organizationId: string): Promise<string> {
  const [settings] = await database.select({ timezone: organizationSettings.timezone })
    .from(organizationSettings)
    .where(eq(organizationSettings.organizationId, organizationId))
    .limit(1);
  return organizationLocalDay(new Date(), settings?.timezone || "Asia/Riyadh");
}

async function syncLinkedFindingDates(
  tx: AnyRow,
  organizationId: string,
  auditId: string,
  itemId: string,
  nextItem: AnyRow,
) {
  const linked = await tx.select().from(auditFindings).where(and(
    active(auditFindings, organizationId),
    eq(auditFindings.auditId, auditId),
  ));
  for (const finding of linked.filter((f: AnyRow) => (f.evidence as AnyRow)?.sourceChecklistItemId === itemId)) {
    await tx.update(auditFindings).set({
      evidence: { ...(finding.evidence as AnyRow), findingDate: nextItem.findingDate ?? null },
      updatedAt: new Date(),
    }).where(eq(auditFindings.id, finding.id));
    if (nextItem.findingDate) {
      const cars = await tx.select().from(correctiveActionReports).where(and(
        active(correctiveActionReports, organizationId),
        eq(correctiveActionReports.auditFindingId, finding.id),
      )).for("update");
      for (const car of cars) {
        await tx.update(correctiveActionReports).set({
          dueDate: carDueDate(nextItem.auditFinding || nextItem.result, nextItem.findingDate, car.dueDate),
          updatedAt: new Date(),
        }).where(eq(correctiveActionReports.id, car.id));
      }
    }
  }
}

router.post("/audits/:id/checklist/items", asyncHandler(async (req, res) => {
  const data = body<AnyRow>(Api.CreateAuditChecklistItemBody, req);
  const organizationId = actor(req).organizationId;
  const auditId = String(req.params.id);
  const question = data.question?.trim() ?? "";
  if (!data.clause.trim() || !data.auditArea.trim() || (!question && data.auditFinding !== "Good Practices")) {
    throw new HttpError(422, "Clause and Audit Area are required; Audit Question is required unless Audit Findings is Good Practices");
  }
  await assertLovValue(db, organizationId, "Audit Area", data.auditArea.trim());
  const evidenceIds = await checklistEvidenceIds(organizationId, auditId, data.evidenceIds ?? []);
  const extra = extraChecklistFields(req);
  const todayIso = await currentOrganizationDay(db, organizationId);
  const { before, row } = await db.transaction(async tx => {
    const [before] = await tx.select().from(audits).where(and(
      active(audits, organizationId), eq(audits.id, auditId),
    )).for("update");
    if (!before) throw new HttpError(404, "Audit not found");
    assertAuditReportEditable(before);
    const checklist = Array.isArray(before.checklistState) ? before.checklistState : [];
    const ruleResult = applyChecklistFieldRules({}, { id: randomUUID(), ...checklistItemValues(data, evidenceIds), ...extra });
    if (!ruleResult.ok) throw new HttpError(422, ruleResult.message);
    const item = syncChecklistFindingDate({}, ruleResult.next, todayIso);
    const [row] = await tx.update(audits).set({
      checklistState: [...checklist, item] as any,
      status: await checklistSignatureStatus(tx as unknown as typeof db, organizationId, before, [...checklist, item], actor(req).id),
      updatedAt: new Date(),
    }).where(eq(audits.id, auditId)).returning();
    return { before, row };
  });
  await auditLog(req, "add_checklist_item", "audit", row.id, before, row);
  res.status(201).json(auditDto(await withLiveChecklistStatuses(organizationId, row)));
}));

const EditChecklistItemFlexibleBody = Api.EditAuditChecklistItemBody.extend({
  riskLevel: Api.CreateAuditChecklistItemBody.shape.riskLevel.optional(),
});

router.put("/audits/:id/checklist/items/:itemId", asyncHandler(async (req, res) => {
  const data = body<AnyRow>(EditChecklistItemFlexibleBody, req);
  const organizationId = actor(req).organizationId;
  const auditId = String(req.params.id);
  const itemId = String(req.params.itemId);
  const question = data.question?.trim() ?? "";
  if (!data.clause.trim() || !data.auditArea.trim() || (!question && data.auditFinding !== "Good Practices")) {
    throw new HttpError(422, "Clause and Audit Area are required; Audit Question is required unless Audit Findings is Good Practices");
  }
  const { before, row } = await db.transaction(async tx => {
    const [before] = await tx.select().from(audits).where(and(active(audits, organizationId), eq(audits.id, auditId))).for("update");
    if (!before) throw new HttpError(404, "Audit not found");
    assertAuditReportEditable(before);
    const checklist = Array.isArray(before.checklistState) ? before.checklistState as AnyRow[] : [];
    const previous = checklist.find(item => item.id === itemId);
    if (!previous) throw new HttpError(404, "Checklist item not found");
    if (previous.source === "finding") throw new HttpError(404, "Checklist item not found");
    await assertLovValue(db, organizationId, "Audit Area", data.auditArea.trim(), { allowLegacy: previous.auditArea });
    const submittedIds = [...new Set((data.evidenceIds ?? previous.evidenceIds ?? []) as string[])];
    const priorIds = new Set((previous.evidenceIds ?? []) as string[]);
    await checklistEvidenceIds(organizationId, auditId, submittedIds.filter(id => !priorIds.has(id)));
    const evidenceIds = submittedIds;
    const extra = extraChecklistFields(req);
    const ruleResult = applyChecklistFieldRules(previous, { ...checklistItemValues(data, evidenceIds), ...extra });
    if (!ruleResult.ok) throw new HttpError(422, ruleResult.message);
    const todayIso = await currentOrganizationDay(tx as unknown as typeof db, organizationId);
    const nextItem = syncChecklistFindingDate(previous, ruleResult.next, todayIso);
    if ((nextItem.findingDate ?? null) !== (previous.findingDate ?? null)) {
      await syncLinkedFindingDates(tx, organizationId, auditId, itemId, nextItem);
    }
    const updated = checklist.map(item => item.id === itemId ? nextItem : item);
    const [row] = await tx.update(audits).set({ checklistState: updated as any,
      status: await checklistSignatureStatus(tx as unknown as typeof db, organizationId, before, updated, actor(req).id),
      updatedAt: new Date() }).where(eq(audits.id, auditId)).returning();
    return { before, row };
  });
  await auditLog(req, "edit_checklist_item", "audit", row.id, before, row);
  res.json(auditDto(await withLiveChecklistStatuses(organizationId, row)));
}));

router.delete("/audits/:id/checklist/items/:itemId", asyncHandler(async (req, res) => {
  const { id: auditId, itemId } = Api.DeleteAuditChecklistItemParams.parse(req.params);
  const organizationId = actor(req).organizationId;
  const { before, row } = await db.transaction(async tx => {
    const [before] = await tx.select().from(audits).where(and(
      active(audits, organizationId), eq(audits.id, auditId),
    )).for("update");
    if (!before) throw new HttpError(404, "Audit not found");
    assertAuditReportEditable(before);
    await assertAuditProject(req, before.projectId, before.auditPlanId);
    const checklist = Array.isArray(before.checklistState) ? before.checklistState as AnyRow[] : [];
    const item = checklist.find(value => value.id === itemId && value.source !== "finding");
    if (!item) throw new HttpError(404, "Checklist item not found");
    const reason = checklistDeletionBlockReason(item);
    if (reason) throw new HttpError(409, reason);
    const [row] = await tx.update(audits).set({
      checklistState: checklist.filter(value => value.id !== itemId) as any, updatedAt: new Date(),
    }).where(eq(audits.id, auditId)).returning();
    return { before, row };
  });
  await auditLog(req, "delete_checklist_item", "audit", row.id, before, row);
  res.json(auditDto(await withLiveChecklistStatuses(organizationId, row)));
}));

router.post("/audits/:id/checklist/import", asyncHandler(async (req, res) => {
  const data = body<AnyRow[]>(Api.ImportAuditChecklistItemsBody, req);
  const organizationId = actor(req).organizationId;
  const auditId = String(req.params.id);
  for (const [index, item] of data.entries()) {
    if (!item.clause.trim() || !item.auditArea.trim() || !item.question.trim()) {
      throw new HttpError(422, `Row ${index + 2}: Clause, Audit Area and Audit Question are required`);
    }
  }
  const { before, row } = await db.transaction(async tx => {
    const [before] = await tx.select().from(audits).where(and(active(audits, organizationId), eq(audits.id, auditId))).for("update");
    if (!before) throw new HttpError(404, "Audit not found");
    assertAuditReportEditable(before);
    const checklist = Array.isArray(before.checklistState) ? before.checklistState as AnyRow[] : [];
    let merged: ReturnType<typeof mergeAuditChecklistImport>;
    try {
      merged = mergeAuditChecklistImport(checklist, data, checklistItemValues);
    } catch (error) {
      if (error instanceof ChecklistImportError) throw new HttpError(422, error.message);
      throw error;
    }
    const checkedAreas = new Set<string>();
    for (const { item, previous, index } of merged.matches) {
      const answerError = previous && auditFindingAnswerError(previous, { ...previous, auditFinding: item.auditFinding || null });
      if (answerError) throw new HttpError(422, `Row ${index + 2}: ${answerError}`);
      const area = item.auditArea.trim();
      const checkKey = `${area}\0${previous?.auditArea === area ? "legacy" : "active"}`;
      if (!checkedAreas.has(checkKey)) {
        await assertLovValue(db, organizationId, "Audit Area", area, { allowLegacy: previous?.auditArea });
        checkedAreas.add(checkKey);
      }
    }
    const [row] = await tx.update(audits).set({ checklistState: merged.checklist as any,
      status: await checklistSignatureStatus(tx as unknown as typeof db, organizationId, before, merged.checklist, actor(req).id),
      updatedAt: new Date() }).where(eq(audits.id, auditId)).returning();
    return { before, row };
  });
  await auditLog(req, "import_checklist_items", "audit", row.id, before, row);
  res.status(201).json(auditDto(row));
}));

async function loadAuditChecklistMasterContext(organizationId: string, auditRow: typeof audits.$inferSelect) {
  let auditTypes: string[] = [];
  if (auditRow.auditPlanId) {
    const [plan] = await db.select().from(auditPlans).where(and(
      active(auditPlans, organizationId), eq(auditPlans.id, auditRow.auditPlanId),
    )).limit(1);
    if (plan) {
      const pMeta = planMeta(plan);
      auditTypes = normalizeAuditTypes(pMeta.auditTypes);
      if (!auditTypes.length && plan.criteria) auditTypes = normalizeAuditTypes(plan.criteria);
      if (!auditTypes.length && plan.auditScheduleId) {
        const [schedule] = await db.select().from(auditSchedules).where(and(
          active(auditSchedules, organizationId), eq(auditSchedules.id, plan.auditScheduleId),
        )).limit(1);
        if (schedule) auditTypes = normalizeAuditTypes(scheduleMeta(schedule).auditTypes);
      }
    }
  }

  const [auditTypeRows, groupRows, questionRows] = await Promise.all([
    db.select({ value: masterDataValues.value, label: masterDataValues.label })
      .from(masterDataValues)
      .innerJoin(masterDataGroups, eq(masterDataGroups.id, masterDataValues.groupId))
      .where(and(
        eq(masterDataGroups.organizationId, organizationId),
        sql`lower(${masterDataGroups.code}) = 'audit_types'`,
        isNull(masterDataGroups.deletedAt),
        eq(masterDataValues.organizationId, organizationId),
        isNull(masterDataValues.deletedAt),
      )),
    db.select({
      id: masterDataValues.id,
      value: masterDataValues.value,
      label: masterDataValues.label,
      active: masterDataValues.active,
      status: masterDataValues.status,
      metadata: masterDataValues.metadata,
    })
      .from(masterDataValues)
      .innerJoin(masterDataGroups, eq(masterDataGroups.id, masterDataValues.groupId))
      .where(and(
        eq(masterDataGroups.organizationId, organizationId),
        inArray(sql<string>`lower(${masterDataGroups.code})`, ["audit_checklist_groups", "audit checklist group master"]),
        eq(masterDataGroups.status, "active"),
        isNull(masterDataGroups.deletedAt),
        eq(masterDataValues.organizationId, organizationId),
        isNull(masterDataValues.deletedAt),
      )),
    db.select({
      id: masterDataValues.id,
      value: masterDataValues.value,
      label: masterDataValues.label,
      sortOrder: masterDataValues.sortOrder,
      active: masterDataValues.active,
      status: masterDataValues.status,
      metadata: masterDataValues.metadata,
    })
      .from(masterDataValues)
      .innerJoin(masterDataGroups, eq(masterDataGroups.id, masterDataValues.groupId))
      .where(and(
        eq(masterDataGroups.organizationId, organizationId),
        inArray(sql<string>`lower(${masterDataGroups.code})`, ["audit_checklist_questions", "audit checklist question master"]),
        eq(masterDataGroups.status, "active"),
        isNull(masterDataGroups.deletedAt),
        eq(masterDataValues.organizationId, organizationId),
        isNull(masterDataValues.deletedAt),
      )),
  ]);

  const matchedGroups = filterChecklistGroupsByAuditTypes(
    groupRows.map(row => ({ ...row, metadata: (row.metadata ?? {}) as Record<string, unknown> })),
    questionRows.map(row => ({ ...row, metadata: (row.metadata ?? {}) as Record<string, unknown> })),
    auditTypes,
    auditTypeRows,
  );

  return {
    auditTypes,
    matchedGroups,
    questionRows: questionRows.map(row => ({ ...row, metadata: (row.metadata ?? {}) as Record<string, unknown> })),
  };
}

router.get("/audits/:id/checklist/master-groups", asyncHandler(async (req, res) => {
  const organizationId = actor(req).organizationId;
  const auditId = String(req.params.id);
  const [auditRow] = await db.select().from(audits).where(and(
    active(audits, organizationId), eq(audits.id, auditId),
  )).limit(1);
  if (!auditRow) throw new HttpError(404, "Audit not found");
  await assertAuditProject(req, auditRow.projectId, auditRow.auditPlanId);
  const { auditTypes, matchedGroups } = await loadAuditChecklistMasterContext(organizationId, auditRow);
  res.json({ auditTypes, groups: matchedGroups });
}));

router.post("/audits/:id/checklist/import-master", asyncHandler(async (req, res) => {
  const rawCodes = Array.isArray(req.body?.groupCodes) ? req.body.groupCodes : [];
  const groupCodes = [...new Set(rawCodes.map((code: unknown) => String(code ?? "").trim()).filter(Boolean))] as string[];
  if (!groupCodes.length) {
    throw new HttpError(422, "Select at least one Audit Checklist Group to import");
  }
  const organizationId = actor(req).organizationId;
  const auditId = String(req.params.id);

  const { before, row, importedCount, skippedCount } = await db.transaction(async tx => {
    const [before] = await tx.select().from(audits).where(and(
      active(audits, organizationId), eq(audits.id, auditId),
    )).for("update");
    if (!before) throw new HttpError(404, "Audit not found");
    assertAuditReportEditable(before);
    await assertAuditProject(req, before.projectId, before.auditPlanId);

    const { matchedGroups, questionRows } = await loadAuditChecklistMasterContext(organizationId, before);
    const matchedByCode = new Map(matchedGroups.map(group => [group.code.toLowerCase(), group]));
    const selectedGroups = groupCodes.map(code => matchedByCode.get(code.toLowerCase()));
    if (selectedGroups.some(group => !group)) {
      throw new HttpError(422, "One or more selected Audit Checklist Groups do not match this Audit's Audit Type or are inactive");
    }

    const checklist = Array.isArray(before.checklistState) ? before.checklistState as AnyRow[] : [];
    const merged = buildImportedChecklistItems(
      checklist,
      selectedGroups as NonNullable<(typeof selectedGroups)[number]>[],
      questionRows,
      randomUUID,
    );
    if (merged.importedCount === 0 && merged.skippedCount === 0) {
      throw new HttpError(422, "No Active questions were found in Audit Checklist Question Master for the selected group(s)");
    }

    const [row] = await tx.update(audits).set({
      checklistState: merged.checklist as any,
      status: await checklistSignatureStatus(tx as unknown as typeof db, organizationId, before, merged.checklist, actor(req).id),
      updatedAt: new Date(),
    }).where(eq(audits.id, auditId)).returning();
    return { before, row, importedCount: merged.importedCount, skippedCount: merged.skippedCount };
  });

  await auditLog(req, "import_checklist_master", "audit", row.id, before, row);
  res.status(201).json({ audit: auditDto(await withLiveChecklistStatuses(organizationId, row)), importedCount, skippedCount });
}));

const ALLOWED_INLINE_FINDINGS = new Set([
  "Major NC", "Moderate NC", "Minor NC", "OFI", "Observation", "Good Practices", "Conformity", "Not applicable",
]);
const ALLOWED_INLINE_RISKS = new Set(["Low", "Medium", "High"]);

router.patch("/audits/:id/checklist/items/:itemId/inline", asyncHandler(async (req, res) => {
  const organizationId = actor(req).organizationId;
  const auditId = String(req.params.id);
  const itemId = String(req.params.itemId);
  const patch: Record<string, unknown> = {};

  if (req.body?.yesNoNa !== undefined) {
    const val = typeof req.body.yesNoNa === "string" ? req.body.yesNoNa.trim() : req.body.yesNoNa;
    if (val === null || val === "") patch.yesNoNa = null;
    else if (CHECKLIST_YES_NO_NA_VALUES.includes(val as (typeof CHECKLIST_YES_NO_NA_VALUES)[number])) patch.yesNoNa = val;
    else throw new HttpError(422, "Yes/No/NA must be Yes, No, or NA");
  }
  if (req.body?.description !== undefined) {
    const val = typeof req.body.description === "string" ? req.body.description.trim() : "";
    patch.description = val || null;
  }
  if (req.body?.auditFinding !== undefined) {
    const val = typeof req.body.auditFinding === "string" ? req.body.auditFinding.trim() : req.body.auditFinding;
    if (val === null || val === "") patch.auditFinding = null;
    else if (ALLOWED_INLINE_FINDINGS.has(val)) patch.auditFinding = val;
    else throw new HttpError(422, "Invalid Audit Findings value");
  }
  if (req.body?.riskLevel !== undefined) {
    const val = typeof req.body.riskLevel === "string" ? req.body.riskLevel.trim() : req.body.riskLevel;
    if (val === null || val === "") patch.riskLevel = null;
    else if (ALLOWED_INLINE_RISKS.has(val)) patch.riskLevel = val;
    else throw new HttpError(422, "Risk Level must be Low, Medium, or High");
  }

  const { before, row } = await db.transaction(async tx => {
    const [before] = await tx.select().from(audits).where(and(
      active(audits, organizationId), eq(audits.id, auditId),
    )).for("update");
    if (!before) throw new HttpError(404, "Audit not found");
    assertAuditReportEditable(before);
    await assertAuditProject(req, before.projectId, before.auditPlanId);
    const checklist = Array.isArray(before.checklistState) ? before.checklistState as AnyRow[] : [];
    const previous = checklist.find(item => item.id === itemId && item.source !== "finding");
    if (!previous) throw new HttpError(404, "Checklist item not found");

    let evidencePatch: Record<string, unknown> = {};
    if (req.body?.evidenceIds !== undefined) {
      if (!Array.isArray(req.body.evidenceIds)) throw new HttpError(422, "evidenceIds must be an array");
      const submittedIds: string[] = [...new Set<string>((req.body.evidenceIds as unknown[]).map(id => String(id)))];
      const priorIds = new Set<string>((previous.evidenceIds ?? []) as string[]);
      await checklistEvidenceIds(organizationId, auditId, submittedIds.filter(id => !priorIds.has(id)));
      evidencePatch = { evidenceIds: submittedIds };
    }

    const ruleResult = applyChecklistFieldRules(previous, { ...patch, ...evidencePatch });
    if (!ruleResult.ok) throw new HttpError(422, ruleResult.message);
    const todayIso = await currentOrganizationDay(tx as unknown as typeof db, organizationId);
    const nextItem = syncChecklistFindingDate(previous, ruleResult.next, todayIso);
    if ((nextItem.findingDate ?? null) !== (previous.findingDate ?? null)) {
      await syncLinkedFindingDates(tx, organizationId, auditId, itemId, nextItem);
    }
    const updated = checklist.map(item => item.id === itemId ? nextItem : item);
    const [row] = await tx.update(audits).set({
      checklistState: updated as any,
      status: await checklistSignatureStatus(tx as unknown as typeof db, organizationId, before, updated, actor(req).id),
      updatedAt: new Date(),
    }).where(eq(audits.id, auditId)).returning();
    return { before, row };
  });

  await auditLog(req, "edit_checklist_item", "audit", row.id, before, row);
  res.json(auditDto(await withLiveChecklistStatuses(organizationId, row)));
}));

router.post("/audits/:id/finding-items", asyncHandler(async (req, res) => {
  const data = body<AnyRow>(Api.CreateAuditFindingItemBody, req);
  if (data.findingDate !== undefined && !validFindingDate(data.findingDate)) throw new HttpError(422, "Enter a valid Finding Date.");
  try { requireFindingPriorityAction(data.actionTakerId, data.recommendedPriorityAction); }
  catch (error) { throw new HttpError(422, (error as Error).message); }
  const organizationId = actor(req).organizationId;
  const auditId = String(req.params.id);
  if (!data.clause.trim() || !data.auditArea.trim()) throw new HttpError(422, "Clause and Audit Area are required");
  await assertLovValue(db, organizationId, "Audit Area", data.auditArea.trim());
  const eligible = await eligibleMeetingAttendees(organizationId);
  if (!eligible.some(user => user.id === data.actionTakerId)) throw new HttpError(422, "Select an active QMS Audit user as Action Taker");
  const evidenceIds = await checklistEvidenceIds(organizationId, auditId, data.evidenceIds ?? []);
  const { before, row, created } = await db.transaction(async tx => {
    const { settings } = await lockScheduleNumbering(tx, organizationId);
    const [before] = await tx.select().from(audits).where(and(active(audits, organizationId), eq(audits.id, auditId))).for("update");
    if (!before) throw new HttpError(404, "Audit not found");
    assertAuditReportEditable(before);
    const checklist = Array.isArray(before.checklistState) ? before.checklistState : [];
    if (data.clientReference && checklist.some((entry: AnyRow) => entry.source === "finding" && entry.clientReference === data.clientReference)) {
      return { before, row: before, created: false };
    }
    const [plan] = before.auditPlanId ? await tx.select().from(auditPlans).where(and(
      active(auditPlans, organizationId), eq(auditPlans.id, before.auditPlanId))) : [];
    if (!plan?.auditScheduleId) throw new HttpError(422, "A linked Audit Plan and Audit Schedule are required to generate the Audit Finding Number.");
    const [schedule] = await tx.select().from(auditSchedules).where(and(
      active(auditSchedules, organizationId), eq(auditSchedules.id, plan.auditScheduleId)));
    await assertChildSchedule(schedule);
    const meta = scheduleMeta(schedule);
    const numbering = await allocateFindingNumber(tx, settings, data.auditFinding,
      isProcessAuditSchedule(schedule) ? null : plan.projectId,
      meta.departmentProject, meta.plannedStartDate);
    const item = {
      ...numbering,
      id: randomUUID(), source: "finding", question: "", clause: data.clause.trim(),
      auditArea: data.auditArea.trim(), description: data.description?.trim() || null,
      auditFinding: data.auditFinding, findingDate: data.findingDate ?? null, evidenceIds, actionTakerId: data.actionTakerId,
      ...(data.riskLevel !== undefined ? { riskLevel: data.riskLevel } : {}),
      recommendedPriorityAction: data.recommendedPriorityAction,
      ...(data.clientReference ? { clientReference: data.clientReference } : {}),
    };
    const [row] = await tx.update(audits).set({ checklistState: [...checklist, item] as any,
      status: await checklistSignatureStatus(tx as unknown as typeof db, organizationId, before, [...checklist, item], actor(req).id),
      updatedAt: new Date() })
      .where(eq(audits.id, auditId)).returning();
    return { before, row, created: true };
  });
  if (created) await auditLog(req, "add_finding_item", "audit", auditId, before, row);
  res.status(201).json(auditDto(row));
}));

router.patch("/audits/:id/finding-items/:itemId/action-taker", asyncHandler(async (req, res) => {
  const data = body<AnyRow>(Api.AssignAuditFindingActionTakerBody, req);
  const organizationId = actor(req).organizationId;
  const auditId = String(req.params.id);
  if (!(await eligibleMeetingAttendees(organizationId)).some(user => user.id === data.actionTakerId)) {
    throw new HttpError(422, "Select an active QMS Audit user as Action Taker");
  }
  const { before, row } = await db.transaction(async tx => {
    const [before] = await tx.select().from(audits).where(and(active(audits, organizationId), eq(audits.id, auditId))).for("update");
    if (!before) throw new HttpError(404, "Audit not found");
    const checklist = Array.isArray(before.checklistState) ? before.checklistState as AnyRow[] : [];
    const item = checklist.find(entry => entry.id === String(req.params.itemId));
    const classification = item?.auditFinding || item?.result;
    if (!item || typeof classification !== "string" || !classification.trim() || classification.trim().toLowerCase() === "not applicable") {
      throw new HttpError(404, "Finding not found");
    }
    const recommendedPriorityAction = data.recommendedPriorityAction ?? item.recommendedPriorityAction;
    try { requireFindingPriorityAction(data.actionTakerId, recommendedPriorityAction); }
    catch (error) { throw new HttpError(422, (error as Error).message); }
    const [row] = await tx.update(audits).set({
      checklistState: checklist.map(entry => entry.id === item.id ? { ...entry, actionTakerId: data.actionTakerId, recommendedPriorityAction } : entry) as any,
      updatedAt: new Date(),
    }).where(eq(audits.id, auditId)).returning();
    return { before, row };
  });
  await auditLog(req, "assign_finding_action_taker", "audit", auditId, before, row);
  res.json(auditDto(row));
}));

router.patch("/audits/:id/finding-items/:itemId/date", asyncHandler(async (req, res) => {
  const data = body<AnyRow>(Api.UpdateAuditFindingDateBody, req);
  if (!validFindingDate(data.findingDate)) throw new HttpError(422, "Enter a valid Finding Date.");
  const organizationId = actor(req).organizationId;
  const auditId = String(req.params.id), itemId = String(req.params.itemId);
  await assertAuditRecordAccess(req, "audit", auditId);
  const row = await db.transaction(async tx => {
    const [before] = await tx.select().from(audits).where(and(active(audits, organizationId), eq(audits.id, auditId))).for("update");
    if (!before) throw new HttpError(404, "Audit not found");
    assertAuditReportEditable(before);
    const checklist = Array.isArray(before.checklistState) ? before.checklistState as AnyRow[] : [];
    const item = checklist.find(entry => entry.id === itemId);
    if (!item || !actionableFinding(item)) throw new HttpError(404, "Finding not found");
    if (item.findingDate === data.findingDate) return before;
    const linked = await tx.select().from(auditFindings).where(and(active(auditFindings, organizationId), eq(auditFindings.auditId, auditId)));
    for (const finding of linked.filter(f => (f.evidence as AnyRow)?.sourceChecklistItemId === itemId)) {
      await tx.update(auditFindings).set({ evidence: { ...finding.evidence, findingDate: data.findingDate }, updatedAt: new Date() })
        .where(eq(auditFindings.id, finding.id));
      const cars = await tx.select().from(correctiveActionReports).where(and(active(correctiveActionReports, organizationId), eq(correctiveActionReports.auditFindingId, finding.id))).for("update");
      for (const car of cars) await tx.update(correctiveActionReports).set({
        dueDate: carDueDate(item.auditFinding || item.result, data.findingDate, car.dueDate), updatedAt: new Date(),
      }).where(eq(correctiveActionReports.id, car.id));
    }
    const [updated] = await tx.update(audits).set({
      checklistState: checklist.map(entry => entry.id === itemId ? { ...entry, findingDate: data.findingDate } : entry) as any,
      updatedAt: new Date(),
    }).where(eq(audits.id, auditId)).returning();
    await auditLog(req, "update_finding_date", "audit", auditId, before, updated, tx as unknown as typeof db);
    return updated;
  });
  res.json(auditDto(row));
}));

const documentStatusLabels: Record<string, Array<[string, string]>> = {
  "design-status": [
    ["status-a", "Status A"], ["status-b", "Status B"], ["status-c", "Status C"],
    ["status-d", "Status D"], ["under-review", "Under Review(U/R)"], ["cancelled", "Cancelled"],
  ],
  "procurement-status": [
    ["total-items-tracked", "Total items tracked"], ["purchase-order-issued", "Purchase order issued"],
    ["in-manufacturing", "In manufacturing"], ["fat-completed", "FAT completed"],
    ["fat-pending", "FAT pending / report under approval"], ["shipped", "Shipped / in transit"],
    ["received-at-site", "Received at site"], ["past-planned-receipt-date", "Past planned receipt date"],
  ],
};

router.put("/audits/:id/additional-documents/organization-chart", asyncHandler(async (req, res) => {
  const data = body<AnyRow>(Api.ReplaceAuditOrganizationChartBody, req);
  const organizationId = actor(req).organizationId;
  const auditId = String(req.params.id);
  await assertAuditRecordAccess(req, "audit", auditId);
  const { before, row, replaced } = await db.transaction(async tx => {
    const [before] = await tx.select().from(audits).where(and(active(audits, organizationId), eq(audits.id, auditId))).for("update");
    if (!before) throw new HttpError(404, "Audit not found");
    assertAuditReportEditable(before);
    const meta = auditMeta(before);
    const currentId = meta.additionalDocuments?.organizationChartId ?? null;
    // An identical retry must not remove the current chart.
    if (currentId === data.evidenceId) return { before, row: before, replaced: false };
    if (currentId !== data.previousId) throw new HttpError(409, "Organization chart changed. Refresh before replacing it.");
    const [file] = await tx.select().from(auditEvidenceFiles).where(and(
      eq(auditEvidenceFiles.id, data.evidenceId), eq(auditEvidenceFiles.organizationId, organizationId),
      eq(auditEvidenceFiles.recordType, "audit"), eq(auditEvidenceFiles.recordId, auditId),
      eq(auditEvidenceFiles.status, "stored"), isNull(auditEvidenceFiles.deletedAt),
    ));
    if (!file || file.category !== "organization_chart") throw new HttpError(422, "Upload and confirm an Organization Chart file for this audit first");
    const extensions: Record<string, string[]> = {
      pdf: ["application/pdf"], doc: ["application/msword"], docx: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
      xls: ["application/vnd.ms-excel"], xlsx: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
      ppt: ["application/vnd.ms-powerpoint"], pptx: ["application/vnd.openxmlformats-officedocument.presentationml.presentation"],
    };
    const extension = file.fileName.split(".").pop()?.toLowerCase() ?? "";
    if (!extensions[extension] || ![...extensions[extension], "application/octet-stream"].includes(file.mimeType)) {
      throw new HttpError(422, "Organization chart must be a PDF, Word, Excel or PowerPoint file");
    }
    const additionalDocuments = { ...meta.additionalDocuments, organizationChartId: file.id, organizationChartFileName: file.fileName };
    const [row] = await tx.update(audits).set({
      status: JSON.stringify({ ...meta, additionalDocuments }), updatedAt: new Date(),
    }).where(eq(audits.id, auditId)).returning();
    // An older chart may also be cited by a checklist or meeting. Unlink it
    // from this section, but leave shared evidence accessible at those links.
    const referenced = currentId && (
      (Array.isArray(before.checklistState) && before.checklistState.some((item: AnyRow) => item.evidenceIds?.includes(currentId))) ||
      meta.openingMeeting?.evidenceIds?.includes(currentId) || meta.closingMeeting?.evidenceIds?.includes(currentId)
    );
    if (currentId && !referenced) await tx.update(auditEvidenceFiles).set({ deletedAt: new Date(), updatedAt: new Date() }).where(and(
      eq(auditEvidenceFiles.id, currentId), eq(auditEvidenceFiles.organizationId, organizationId),
      eq(auditEvidenceFiles.recordType, "audit"), eq(auditEvidenceFiles.recordId, auditId), isNull(auditEvidenceFiles.deletedAt),
    ));
    return { before, row, replaced: true };
  });
  if (replaced) await auditLog(req, "replace_organization_chart", "audit", auditId, before, row);
  res.json(auditDto(row));
}));

router.put("/audits/:id/additional-documents/good-practices", asyncHandler(async (req, res) => {
  const data = body<AnyRow>(Api.UpdateAuditGoodPracticesBody, req);
  const organizationId = actor(req).organizationId;
  const auditId = String(req.params.id);
  await assertAuditRecordAccess(req, "audit", auditId);
  const ids = new Set<string>();
  const rows = data.rows.map((entry: AnyRow) => {
    const id = entry.id.trim();
    if (!id || ids.has(id)) throw new HttpError(422, "Each good practice row needs a unique ID");
    ids.add(id);
    return {
      id, areaProcess: entry.areaProcess.trim(), verifiedConforming: entry.verifiedConforming.trim(),
      evidenceReference: entry.evidenceReference.trim(), referenceNumber: entry.referenceNumber.trim(),
      evidenceId: entry.evidenceId ?? null,
    };
  });
  const { before, row } = await db.transaction(async tx => {
    const [before] = await tx.select().from(audits).where(and(active(audits, organizationId), eq(audits.id, auditId))).for("update");
    if (!before) throw new HttpError(404, "Audit not found");
    assertAuditReportEditable(before);
    const evidenceIds = [...new Set<string>(rows.flatMap((item: AnyRow) =>
      typeof item.evidenceId === "string" ? [item.evidenceId] : []))];
    const files = evidenceIds.length ? await tx.select({
      id: auditEvidenceFiles.id, fileName: auditEvidenceFiles.fileName,
    }).from(auditEvidenceFiles).where(and(
      inArray(auditEvidenceFiles.id, evidenceIds),
      eq(auditEvidenceFiles.organizationId, organizationId), eq(auditEvidenceFiles.recordType, "audit"),
      eq(auditEvidenceFiles.recordId, auditId), eq(auditEvidenceFiles.category, "good_practices"),
      eq(auditEvidenceFiles.status, "stored"), isNull(auditEvidenceFiles.deletedAt),
    )) : [];
    if (files.length !== evidenceIds.length) throw new HttpError(422, "Each attached file must be uploaded and confirmed for this audit");
    const fileNames = new Map(files.map(file => [file.id, file.fileName]));
    const savedRows = rows.map((item: AnyRow) => ({
      ...item, evidenceFileName: item.evidenceId ? fileNames.get(item.evidenceId) : null,
    }));
    const meta = auditMeta(before);
    const [row] = await tx.update(audits).set({
      status: JSON.stringify({ ...meta, additionalDocuments: { ...meta.additionalDocuments, goodPractices: savedRows } }),
      updatedAt: new Date(),
    }).where(eq(audits.id, auditId)).returning();
    return { before, row };
  });
  await auditLog(req, "update_good_practices", "audit", auditId, before, row);
  res.json(auditDto(row));
}));

router.put("/audits/:id/additional-documents/overall-project-progress", asyncHandler(async (req, res) => {
  const data = body<AnyRow>(Api.UpdateAuditOverallProjectProgressBody, req);
  let rows: ReturnType<typeof normalizeProjectProgress>;
  try {
    rows = normalizeProjectProgress(data.rows);
  } catch (error) {
    throw new HttpError(422, error instanceof Error ? error.message : "Invalid project progress");
  }
  const auditId = String(req.params.id);
  const organizationId = actor(req).organizationId;
  const { before, row } = await db.transaction(async tx => {
    const [before] = await tx.select().from(audits).where(and(
      active(audits, organizationId), eq(audits.id, auditId),
    )).for("update");
    if (!before) throw new HttpError(404, "Audit not found");
    assertAuditReportEditable(before);
    await assertAuditProject(req, before.projectId, before.auditPlanId);
    const meta = auditMeta(before);
    const [row] = await tx.update(audits).set({
      status: JSON.stringify({
        ...meta, additionalDocuments: { ...meta.additionalDocuments, overallProjectProgress: rows },
      }),
      updatedAt: new Date(),
    }).where(eq(audits.id, auditId)).returning();
    return { before, row };
  });
  await auditLog(req, "update_overall_project_progress", "audit", auditId, before, row);
  res.json(auditDto(row));
}));

router.put("/audits/:id/additional-documents/:section", asyncHandler(async (req, res) => {
  const section = String(req.params.section);
  const fixed = documentStatusLabels[section];
  if (!fixed) throw new HttpError(404, "Document status section not found");
  const data = body<AnyRow>(Api.UpdateAuditDocumentStatusBody, req);
  const fixedLabels = new Map(fixed);
  const ids = new Set<string>();
  const rows = data.rows.map((entry: AnyRow) => {
    const id = entry.id.trim(), label = entry.label.trim();
    if (!id || !label || ids.has(id)) throw new HttpError(422, "Each status row needs a unique name and ID");
    ids.add(id);
    if (fixedLabels.has(id) && fixedLabels.get(id) !== label) throw new HttpError(422, "Default status labels cannot be changed");
    if (entry.value !== null && (!Number.isFinite(entry.value) || entry.value < 0)) throw new HttpError(422, "Enter a non-negative numeric value");
    return { id, label, value: entry.value, remarks: entry.remarks.trim() };
  });
  if (fixed.some(([id]) => !ids.has(id))) throw new HttpError(422, "All default status rows must be included");
  const organizationId = actor(req).organizationId;
  const auditId = String(req.params.id);
  await assertAuditRecordAccess(req, "audit", auditId);
  const { before, row } = await db.transaction(async tx => {
    const [before] = await tx.select().from(audits).where(and(active(audits, organizationId), eq(audits.id, auditId))).for("update");
    if (!before) throw new HttpError(404, "Audit not found");
    assertAuditReportEditable(before);
    const meta = auditMeta(before);
    const key = section === "design-status" ? "designStatus" : "procurementStatus";
    const remarksKey = section === "design-status" ? "designRemarks" : "procurementRemarks";
    const remarks = data.remarks ?? legacyDocumentRemarks(rows);
    const [row] = await tx.update(audits).set({
      status: JSON.stringify({ ...meta, additionalDocuments: { ...meta.additionalDocuments, [key]: rows, [remarksKey]: remarks } }),
      updatedAt: new Date(),
    }).where(eq(audits.id, auditId)).returning();
    return { before, row };
  });
  await auditLog(req, "update_document_status", "audit", auditId, before, row);
  res.json(auditDto(row));
}));

type FindingMeta = { title?: string; clause?: string | null; responsibleDepartments?: string[]; evidenceIds?: string[]; raisedAt?: string };
const findingMeta = (row: AnyRow): FindingMeta => row.evidence ?? {};
const findingDto = (row: AnyRow) => {
  const meta = findingMeta(row);
  return {
    id: row.id, auditId: row.auditId, title: meta.title ?? "Audit finding", description: row.description ?? "",
    clause: meta.clause ?? null, classification: row.classification, priority: row.priority ?? "P6",
    riskLevel: row.riskLevel ?? "Low", responsibleDepartments: meta.responsibleDepartments ?? (row.responsibleDepartment ? [row.responsibleDepartment] : []),
    evidenceIds: meta.evidenceIds ?? [], status: row.status === "active" ? "Open" : row.status,
    raisedAt: new Date(meta.raisedAt ?? row.createdAt),
  };
};
const findingValues = (data: AnyRow) => ({
  id: data.id, auditId: data.auditId, responsibleDepartment: data.responsibleDepartments[0] ?? null,
  classification: data.classification, priority: data.priority, riskLevel: data.riskLevel, description: data.description,
  status: data.status === "Open" ? "active" : data.status,
  evidence: { title: data.title, clause: data.clause ?? null, responsibleDepartments: data.responsibleDepartments, evidenceIds: data.evidenceIds ?? [], raisedAt: data.raisedAt?.toISOString?.() ?? data.raisedAt ?? new Date().toISOString() },
});
const prioritySla: Record<string, number> = { P1: 2, P2: 2, P3: 2, P4: 2, P5: 3, P6: 3 };
router.get("/finding-register", asyncHandler(async (req, res) => {
  const { page, limit, offset } = pagination(req);
  const target = { module: "findings", action: "select" as const };
  const [scope, fullScope] = await Promise.all([
    getAuthorizedProjectScope(req, "audit", target), getAuthorizedFullProjectScope(req, "audit", target),
  ]);
  const [auditRows, fullRows] = await Promise.all([
    db.select().from(audits).where(and(active(audits, actor(req).organizationId), await auditProjectCondition(req, scope)))
      .orderBy(desc(audits.updatedAt), audits.id),
    db.select({ id: audits.id }).from(audits).where(and(active(audits, actor(req).organizationId), await auditProjectCondition(req, fullScope))),
  ]);
  const rows = await auditFindingRegisterRows(actor(req).organizationId, actor(req).id, auditRows, new Set(fullRows.map(row => row.id)));
  res.json(paginated(rows.slice(offset, offset + limit), rows.length, page, limit));
}));
router.get("/findings", asyncHandler(async (req, res) => {
  const { page, limit, offset } = pagination(req);
  const scope = await getAuthorizedProjectScope(req, "audit");
  const where = and(active(auditFindings, actor(req).organizationId), await auditProjectCondition(req, scope));
  const [rows, [{ count }]] = await Promise.all([
    db.select({ finding: auditFindings }).from(auditFindings).innerJoin(audits, eq(auditFindings.auditId, audits.id)).where(where).orderBy(desc(auditFindings.createdAt)).limit(limit).offset(offset),
    db.select({ count: sql<number>`count(*)` }).from(auditFindings).innerJoin(audits, eq(auditFindings.auditId, audits.id)).where(where),
  ]); res.json(paginated(rows.map((row) => findingDto(row.finding)), Number(count), page, limit));
}));
router.post("/findings", asyncHandler(async (req, res) => {
  const data = body<AnyRow>(Api.CreateAuditFindingBody, req);
  await assertFieldAccess(req, "audit", "finding", { mode: "create" });
  await assertFieldControls(req, "audit", "finding", { mode: "create" });
  await Promise.all([
    assertLovValue(db, actor(req).organizationId, "nc_classifications", data.classification),
    assertLovValue(db, actor(req).organizationId, "finding_priorities", data.priority),
    assertLovValue(db, actor(req).organizationId, "risk_levels", data.riskLevel),
  ]);
  const [audit] = await db.select().from(audits).where(and(active(audits, actor(req).organizationId), eq(audits.id, data.auditId)));
  if (!audit) throw new HttpError(404, "Audit not found");
  await assertAuditProject(req, audit.projectId, audit.auditPlanId);
  const row = await db.transaction(async tx => {
    const organizationId = actor(req).organizationId;
    const [locked] = await tx.select().from(audits).where(and(active(audits, organizationId), eq(audits.id, audit.id))).for("update");
    if (!locked) throw new HttpError(404, "Audit not found");
    const [created] = await tx.insert(auditFindings).values({ organizationId, ...findingValues(data) }).returning();
    const meta = carJson(locked.status);
    meta.carOriginatorSignatures = { ...meta.carOriginatorSignatures,
      [created.id]: await captureCarSignature(tx as unknown as typeof db, organizationId, created.id, actor(req).id) };
    await tx.update(audits).set({ status: JSON.stringify(meta) }).where(eq(audits.id, locked.id));
    await auditLog(req, "create", "audit_finding", created.id, undefined, created, tx as unknown as typeof db);
    return created;
  });
  res.status(201).json(findingDto(row));
}));
router.get("/findings/:id", asyncHandler(async (req, res) => {
  const [row] = await db.select().from(auditFindings).where(and(active(auditFindings, actor(req).organizationId), eq(auditFindings.id, String(req.params.id))));
  if (!row) throw new HttpError(404, "Audit finding not found"); res.json(findingDto(row));
}));
router.put("/findings/:id", asyncHandler(async (req, res) => {
  const data = body<AnyRow>(Api.UpdateAuditFindingBody, req);
  const [before] = await db.select().from(auditFindings).where(and(active(auditFindings, actor(req).organizationId), eq(auditFindings.id, String(req.params.id))));
  if (!before) throw new HttpError(404, "Audit finding not found");
  const [parentAudit] = await db.select().from(audits).where(and(active(audits, actor(req).organizationId), eq(audits.id, data.auditId)));
  if (!parentAudit) throw new HttpError(404, "Audit not found");
  await assertAuditProject(req, parentAudit.projectId, parentAudit.auditPlanId);
  await assertFieldAccess(req, "audit", "finding", { mode: "update", current: findingDto(before) });
  await assertFieldControls(req, "audit", "finding", { mode: "update", current: findingDto(before) });
  await Promise.all([
    assertLovValue(db, actor(req).organizationId, "nc_classifications", data.classification, { allowLegacy: before.classification }),
    assertLovValue(db, actor(req).organizationId, "finding_priorities", data.priority, { allowLegacy: before.priority }),
    assertLovValue(db, actor(req).organizationId, "risk_levels", data.riskLevel, { allowLegacy: before.riskLevel }),
  ]);
  const [row] = await db.update(auditFindings).set({ ...findingValues(data), id: undefined, updatedAt: new Date() }).where(eq(auditFindings.id, before.id)).returning();
  await auditLog(req, "update", "audit_finding", row.id, before, row); res.json(findingDto(row));
}));
router.delete("/findings/:id", asyncHandler(async (req, res) => {
  const [row] = await db.update(auditFindings).set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(and(active(auditFindings, actor(req).organizationId), eq(auditFindings.id, String(req.params.id)))).returning();
  if (!row) throw new HttpError(404, "Audit finding not found"); await auditLog(req, "delete", "audit_finding", row.id, row); res.status(204).end();
}));

type CarMeta = {
  carApproval?: CarApprovalState;
  carNumber?: string; carNumberScope?: string; carNumberYear?: number; carNumberSequence?: number;
  extensionReason?: string | null; extensionReviewedBy?: string | null; extensionReviewedAt?: string | null;
  extensionPriorState?: string | null;
  reviewComments?: string | null; effectivenessVerified?: boolean; closedAt?: string | null;
  sourceChecklistItemId?: string;
  reviewOutcome?: string | null; reviewedBy?: string | null; reviewedAt?: string | null;
};
// A due-date extension may only be requested once the CAR response has been reviewed and
// accepted (implementation stage). Allowing earlier requests would let an extension approval
// promote a CAR past its response and review steps straight into a closable state.
const CAR_EXTENSION_ELIGIBLE_STATES: readonly string[] = ["accepted"];
// States a CAR may legitimately resume after an extension decision ("extension_requested" and
// "closed" are never valid restore targets).
const CAR_EXTENSION_RESTORABLE_STATES: readonly string[] = ["open", "draft", "submitted", "accepted", "rejected"];
// Resolves the workflow state a CAR was in when its pending extension was requested. Rows
// requested after the safeguard record it in the CAR metadata; older rows recover it from the
// audit trail, whose request_extension entries store the pre-request snapshot. Returns null
// when the original state cannot be verified.
const extensionPriorState = async (before: AnyRow): Promise<string | null> => {
  const recorded = carMeta(before).extensionPriorState;
  if (typeof recorded === "string" && CAR_EXTENSION_RESTORABLE_STATES.includes(recorded)) return recorded;
  const [entry] = await db.select({ before: auditAuditLogEntries.before }).from(auditAuditLogEntries)
    .where(and(
      eq(auditAuditLogEntries.organizationId, before.organizationId),
      eq(auditAuditLogEntries.entityType, "corrective_action_report"),
      eq(auditAuditLogEntries.entityId, before.id),
      eq(auditAuditLogEntries.action, "request_extension"),
    ))
    .orderBy(desc(auditAuditLogEntries.createdAt)).limit(1);
  const state = (entry?.before as AnyRow | null | undefined)?.workflowState;
  return typeof state === "string" && CAR_EXTENSION_RESTORABLE_STATES.includes(state) ? state : null;
};
const carMeta = (row: AnyRow): CarMeta => parseJson(row.effectivenessNotes, {});
// A separate extension decision or ordinary administrative close cannot finish
// an unfinished response approval. Legacy records retain their original rules.
router.use("/cars/:id", asyncHandler(async (req, _res, next) => {
  if (req.method === "POST" && /^\/(?:close|extension)(?:\/|$)/.test(req.path)) {
    const [car] = await db.select().from(correctiveActionReports).where(and(
      active(correctiveActionReports, actor(req).organizationId), eq(correctiveActionReports.id, String(req.params.id))));
    if (car && carMeta(car).carApproval && carMeta(car).carApproval!.status !== "Approved")
      throw new HttpError(409, "Complete all CAR Approval Levels before closing the CAR or using the separate extension process.");
  }
  next();
}));
const carDto = (row: AnyRow) => {
  const meta = carMeta(row);
  return {
    id: row.id, findingId: row.auditFindingId, responsibleDepartment: row.responsibleDepartment,
    carNumber: meta.carNumber ?? null,
    ownerId: row.ownerId ?? row.id, rootCause: row.rootCause, correction: row.correction, correctiveAction: row.correctiveAction,
    status: row.workflowState === "rejected" && ["query", "rework"].includes(meta.reviewOutcome ?? "")
      ? `Returned for ${meta.reviewOutcome}`
      : ({ open: "Open", draft: "Draft", submitted: "Submitted", accepted: "Accepted", rejected: "Rejected", extension_requested: "Extension Requested", closed: "Closed" } as AnyRow)[row.workflowState] ?? "Open",
    dueDate: row.dueDate ?? null, extensionRequestedTo: row.extensionDueDate ? new Date(row.extensionDueDate) : null,
    extensionReason: meta.extensionReason ?? null,
    extensionStatus: row.extensionStatus === "none" ? null : row.extensionStatus === "requested" ? "pending" : row.extensionStatus,
    extensionReviewedBy: meta.extensionReviewedBy ?? null,
    extensionReviewedAt: meta.extensionReviewedAt ? new Date(meta.extensionReviewedAt) : null,
    effectivenessVerified: meta.effectivenessVerified ?? false, closedAt: meta.closedAt ? new Date(meta.closedAt) : null,
    reviewComments: meta.reviewComments ?? null, reviewOutcome: meta.reviewOutcome ?? null,
    reviewedBy: meta.reviewedBy ?? null, reviewedAt: meta.reviewedAt ? new Date(meta.reviewedAt) : null,
    approval: carApprovalSummary(meta.carApproval),
  };
};
async function carDtoWithApprovalEmails(row: AnyRow, organizationId: string) {
  const dto = carDto(row);
  const approval = dto.approval as AnyRow | undefined;
  const history = carMeta(row).carApproval?.history ?? [];
  const ids = [...new Set(history.map((entry: AnyRow) => entry.userId).filter((id: unknown): id is string => typeof id === "string"))];
  const people = ids.length ? await db.select({ id: users.id, email: users.email }).from(users).where(and(
    eq(users.organizationId, organizationId), inArray(users.id, ids),
  )) : [];
  const emails = new Map(people.map(person => [person.id, person.email]));
  if (Array.isArray(approval?.history)) approval.history = approval.history.map((entry: AnyRow, index: number) => ({
    ...entry, userEmail: entry.userEmail ?? emails.get(history[index]?.userId ?? "") ?? null,
  }));
  return dto;
}

router.get("/car-register", asyncHandler(async (req, res) => {
  res.json(await carRegister(req, carDto));
}));
async function notifyCarReviewers(req: Request, row: AnyRow) {
  const state = carMeta(row).carApproval;
  if (!state || state.status !== "Pending approval") return;
  const context = await carContext(req, row.id);
  const live = await carReviewers(db, actor(req).organizationId, context.audit.projectId, context.departmentId);
  const ids = [...new Set(eligibleCarReviewers(state, live).map(user => user.userId))];
  for (const userId of ids) await notify(db, "audit", { organizationId: actor(req).organizationId, userId,
    type: "car_submitted", title: `CAR response awaiting Approval Level ${state.steps[state.index]!.level}`,
    body: "A CAR response is awaiting your review.", entityType: "corrective_action_report", entityId: row.id });
}
router.get("/car-register/report.docx", asyncHandler(async (req, res) => {
  const parsed = Api.DownloadCarWordReportQueryParams.safeParse(req.query);
  if (!parsed.success || [parsed.data.auditId, parsed.data.itemId, parsed.data.carId].filter(Boolean)
    .some(id => !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id!))) {
    throw new HttpError(422, "Valid audit and finding identifiers are required");
  }
  const data = await carWordReportData(req, parsed.data);
  const bytes = await renderCarWordReport(data);
  res.setHeader("Content-Type", CAR_WORD_MIME);
  res.setHeader("Content-Disposition", `attachment; filename="Corrective_Action_Report_${parsed.data.carId ?? parsed.data.itemId}.docx"`);
  res.setHeader("Cache-Control", "private, no-store");
  res.send(bytes);
}));
router.post("/car-register/start", asyncHandler(async (req, res) => {
  const data = body<AnyRow>(Api.StartFindingCarBody, req);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.auditId)) {
    throw new HttpError(422, "A valid Audit reference is required");
  }
  const organizationId = actor(req).organizationId;
  const [audit] = await db.select().from(audits).where(and(active(audits, organizationId), eq(audits.id, data.auditId)));
  if (!audit) throw new HttpError(404, "Audit not found");
  await carAuditContext(req, audit);
  const row = await db.transaction(async tx => {
    const [locked] = await tx.select().from(audits).where(and(active(audits, organizationId), eq(audits.id, audit.id))).for("update");
    if (!locked) throw new HttpError(404, "Audit not found");
    const item = Array.isArray(locked.checklistState) ? locked.checklistState.find((item: AnyRow) => item.id === data.itemId) as AnyRow : null;
    if (!item || !actionableFinding(item)) throw new HttpError(404, "Finding not found in this audit");
    if (!item.actionTakerId) throw new HttpError(422, "Assign an action taker to the finding before starting its CAR");
    if (item.actionTakerId !== actor(req).id) {
      throw new HttpError(403, "Only the assigned action taker may respond to this finding");
    }
    const existingFindings = await tx.select().from(auditFindings).where(and(active(auditFindings, organizationId), eq(auditFindings.auditId, audit.id)));
    let finding = existingFindings.find(row => (row.evidence as AnyRow)?.sourceChecklistItemId === item.id);
    if (!finding) [finding] = await tx.insert(auditFindings).values({
      organizationId, auditId: audit.id, classification: item.auditFinding || item.result,
      description: item.description || item.question || "", responsibleDepartment: item.auditArea || "Audit finding",
      evidence: { sourceChecklistItemId: item.id, evidenceIds: item.evidenceIds || [], findingDate: item.findingDate ?? null },
    }).returning();
    const [existing] = await tx.select().from(correctiveActionReports).where(and(active(correctiveActionReports, organizationId), eq(correctiveActionReports.auditFindingId, finding!.id)));
    if (existing) return existing;
    const [created] = await tx.insert(correctiveActionReports).values({
      organizationId, auditFindingId: finding!.id, ownerId: item.actionTakerId,
      responsibleDepartment: item.auditArea || "Audit finding", workflowState: "open",
      dueDate: carDueDate(item.auditFinding || item.result, item.findingDate),
      effectivenessNotes: JSON.stringify({ sourceChecklistItemId: item.id }),
    }).returning();
    await tx.insert(auditAuditLogEntries).values({ organizationId, actorId: actor(req).id,
      action: "create", entityType: "corrective_action_report", entityId: created!.id,
      after: created as any });
    return created!;
  });
  const context = await carContext(req, row.id);
  res.json({ ...carDto(row), canRespond: context.canEditResponse, canReview: context.canReview });
}));

async function collectAuditMyActions(req: Request, allowEmpty = false) {
  const organizationId = actor(req).organizationId;
  const userId = actor(req).id;
  const [
    scheduleScope, planScope, auditScope, carScope,
    scheduleFullScope, planFullScope, auditFullScope, carFullScope,
    scheduleReviewScope, effectiveScope, reportReviewScope, carReviewScope,
  ] = await Promise.all([
    moduleSelectScope(req, "schedules"),
    moduleSelectScope(req, "plans"),
    moduleSelectScope(req, "audits"),
    moduleSelectScope(req, "cars"),
    moduleFullScope(req, "schedules"),
    moduleFullScope(req, "plans"),
    moduleFullScope(req, "audits"),
    moduleFullScope(req, "cars"),
    moduleFullScope(req, "schedules", "review"),
    getAuthorizedProjectScope(req, "audit"),
    moduleFullScope(req, "audits", "review"),
    moduleFullScope(req, "cars", "review"),
  ]);
  if (![scheduleScope, planScope, auditScope, carScope].some(scopeHasSelectAccess)) {
    if (allowEmpty) return [];
    throw new HttpError(403, "Audit select access is required");
  }
  const carLeadReviewer = scopeHasSelectAccess(carScope) && await carLeadMarker(organizationId, userId);
  const carReviewerAccess = carLeadReviewer || hasActionPermission(carScope, carReviewScope);
  if (![hasActionPermission(scheduleScope, scheduleFullScope), hasActionPermission(scheduleScope, scheduleReviewScope), hasActionPermission(planScope, planFullScope),
    hasActionPermission(auditScope, auditFullScope), hasActionPermission(auditScope, reportReviewScope), hasActionPermission(carScope, carFullScope), carReviewerAccess].some(Boolean)) {
    return [];
  }

  const itemsByRecord = new Map<string, MyActionItem>();
  const add = (item: MyActionItem) => itemsByRecord.set(`${item.kind}:${item.id}`, item);
  if (hasActionPermission(auditScope, reportReviewScope)) {
    const reportRows = await db.select().from(audits).where(active(audits, organizationId));
    const reviewerCache = new Map<string, Awaited<ReturnType<typeof reportReviewers>>>();
    for (const row of reportRows) {
      const approval = auditMeta(row).reportApproval;
      if (approval?.status !== "Pending approval") continue;
      if (!auditScope.unrestricted && !(row.projectId ? auditScope.projectIds.includes(row.projectId) : await isProcessPlanId(req, row.auditPlanId, auditScope))) continue;
      const departmentId = row.projectId ? null : await planDepartmentId(req, row.auditPlanId);
      const key = row.projectId ?? departmentId ?? "";
      if (!reviewerCache.has(key)) reviewerCache.set(key, await reportReviewers(db, organizationId, row.projectId, departmentId));
      if (!canReviewReport(approval, reviewerCache.get(key)!, userId)) continue;
      add({ kind: "audit", id: row.id, title: auditMeta(row).title ?? row.referenceNumber,
        delegationProjectId: row.projectId, delegationDepartmentId: departmentId, delegationStage: `report:${approval.submittedAt}:${approval.index}`, delegationExcludedUserId: approval.submittedById,
        action: `Review Audit Report — Level ${approval.steps[approval.index]!.level}`,
        status: "Pending approval", href: `/audit/audits/${row.id}`, dueDate: null });
    }
  }

  const scheduleRows = [
    hasActionPermission(scheduleScope, scheduleFullScope), hasActionPermission(scheduleScope, scheduleReviewScope), hasActionPermission(planScope, planFullScope),
    hasActionPermission(auditScope, auditFullScope), hasActionPermission(carScope, carFullScope), carReviewerAccess,
  ].some(Boolean)
    ? await db.select().from(auditSchedules).where(active(auditSchedules, organizationId))
    : [];
  const schedulesById = new Map(scheduleRows.map(row => [row.id, row]));
  const actionDepartments = await roleDepartments(organizationId);
  const actionDepartmentId = (row: AnyRow | undefined) => auditDepartmentId(row ? scheduleMeta(row).departmentProject : null, actionDepartments);
  const scheduleProjectIds = (row: AnyRow) => scheduleMeta(row).projectIds ?? (row.projectId ? [row.projectId] : []);
  const scheduleIsInActionScope = (row: AnyRow, actionScope = scheduleFullScope) => {
    const projectIds = scheduleProjectIds(row);
    if (!projectIds.length) {
      return isProcessAuditSchedule(row) && [scheduleScope, actionScope, effectiveScope].every(scope => processDepartmentAllowed(scope, actionDepartmentId(row)));
    }
    return projectIds.every((projectId: string) =>
      (scheduleScope.unrestricted || scheduleScope.projectIds.includes(projectId))
      && (actionScope.unrestricted || actionScope.projectIds.includes(projectId))
      && (effectiveScope.unrestricted || effectiveScope.projectIds.includes(projectId)));
  };
  const programmesWithScopedChildren = (actionScope: typeof scheduleFullScope) => new Set(scheduleRows.flatMap(child => {
    const meta = scheduleMeta(child);
    return !meta.programme && meta.parentId && scheduleIsInActionScope(child, actionScope) ? [meta.parentId] : [];
  }));
  const editableProgrammeChildren = programmesWithScopedChildren(scheduleFullScope);
  const reviewableProgrammeChildren = programmesWithScopedChildren(scheduleReviewScope);
  const scheduleRecordIsVisible = (row: AnyRow, reviewing: boolean) => {
    const actionScope = reviewing ? scheduleReviewScope : scheduleFullScope;
    if (!isProgramme(row)) return scheduleIsInActionScope(row, actionScope);
    if (!reviewing && row.ownerId === userId) return hasActionPermission(scheduleScope, actionScope)
      && scopeHasSelectAccess(effectiveScope);
    return (reviewing ? reviewableProgrammeChildren : editableProgrammeChildren).has(row.id);
  };
  const processScheduleIds = new Set(scheduleRows
    .filter(row => !isProgramme(row) && isProcessAuditSchedule(row))
    .map(row => row.id));
  const currentApprovalRoleIds = hasActionPermission(scheduleScope, scheduleReviewScope) ? [...new Set(scheduleRows.flatMap(row => {
    if (row.workflowState !== "submitted") return [];
    const meta = scheduleMeta(row);
    const role = (meta.approvalRoles ?? [])[meta.approvalIndex ?? 0];
    return role?.id ? [role.id] : [];
  }))] : [];
  const currentApprovalAssignments = currentApprovalRoleIds.length
    ? await db.select({
      roleId: auditUserWorkspaceRoles.workspaceRoleId,
      userId: auditUserWorkspaceRoles.userId,
    }).from(auditUserWorkspaceRoles)
      .innerJoin(users, eq(users.id, auditUserWorkspaceRoles.userId))
      .where(and(
        eq(auditUserWorkspaceRoles.organizationId, organizationId),
        inArray(auditUserWorkspaceRoles.workspaceRoleId, currentApprovalRoleIds),
        eq(auditUserWorkspaceRoles.status, "active"),
        isNull(auditUserWorkspaceRoles.deletedAt),
        eq(users.accessStatus, "active"),
        isNull(users.deletedAt),
      ))
    : [];
  const approvalReviewers = new Map<string, Set<string>>();
  for (const assignment of currentApprovalAssignments) {
    const members = approvalReviewers.get(assignment.roleId) ?? new Set<string>();
    members.add(assignment.userId);
    approvalReviewers.set(assignment.roleId, members);
  }
  for (const row of scheduleRows) {
    const programme = isProgramme(row);
    const ownerAction = row.ownerId === userId && ["draft", "sent_back"].includes(row.workflowState)
      && scheduleRecordIsVisible(row, false);
    const meta = scheduleMeta(row);
    const currentRole = (meta.approvalRoles ?? [])[meta.approvalIndex ?? 0];
    const reviewAction = row.workflowState === "submitted"
      && Boolean(currentRole && approvalReviewers.get(currentRole.id)?.has(userId))
      && scheduleRecordIsVisible(row, true);
    if (!ownerAction && !reviewAction) continue;
    const id = row.id;
    let href: string;
    if (programme) {
      href = `/audit/schedules/${encodeURIComponent(id)}`;
    } else {
      const parentId = meta.parentId;
      const parentRow = typeof parentId === "string" ? schedulesById.get(parentId) : undefined;
      const parentIsUsable = typeof parentId === "string" && parentId !== "legacy"
        && Boolean(parentRow && isProgramme(parentRow));
      const legacyContext = parentId == null || parentId === "" || parentId === "legacy";
      if (!parentIsUsable && !legacyContext) continue;
      const contextId = parentIsUsable ? parentId : "legacy";
      href = `/audit/schedules/${encodeURIComponent(contextId)}?focusSchedule=${encodeURIComponent(id)}`;
    }
    const childRows = programme ? scheduleRows.filter(child => !isProgramme(child) && scheduleMeta(child).parentId === row.id) : [];
    add({
      kind: programme ? "programme" : "schedule",
      delegationProjectId: programme ? programmeDelegationProject(childRows) : scheduleDelegationProject(row),
      delegationDepartmentId: programme
        ? programmeDelegationDepartment(childRows, actionDepartmentId)
        : isProcessAuditSchedule(row) ? actionDepartmentId(row) : null,
      delegationStage: reviewAction ? scheduleDelegationReviewStage(row) : `work:${row.workflowState}`,
      delegationExcludedUserId: reviewAction ? meta.submissionUserId ?? row.ownerId : null,
      id,
      title: row.title,
      action: reviewAction ? "Review" : "Continue",
      status: ({ draft: "Draft", submitted: "Submitted", sent_back: "Sent Back" } as AnyRow)[row.workflowState] ?? row.workflowState,
      href,
      dueDate: myActionDate(meta.plannedStartDate ?? meta.fromDate),
    });
  }

  const planRows = [hasActionPermission(planScope, planFullScope), hasActionPermission(auditScope, auditFullScope),
    hasActionPermission(carScope, carFullScope), carReviewerAccess].some(Boolean)
    ? await db.select().from(auditPlans).where(active(auditPlans, organizationId))
    : [];
  const plansById = new Map(planRows.map(row => [row.id, row]));
  for (const row of planRows) {
    if (!hasActionPermission(planScope, planFullScope)) continue;
    if (!["draft", "shared", "active", "ready"].includes(String(row.workflowState).toLowerCase())) continue;
    const meta = planMeta(row);
    const assigned = meta.leadAuditorId === userId
      || (Array.isArray(row.teamMemberIds) && row.teamMemberIds.includes(userId))
      || (meta.processOwnerIds ?? []).includes(userId);
    if (!assigned) continue;
    const processSchedule = Boolean(row.auditScheduleId && processScheduleIds.has(row.auditScheduleId));
    if (!myActionProjectInScope(row.projectId, planScope, planFullScope, effectiveScope, processSchedule, actionDepartmentId(schedulesById.get(row.auditScheduleId ?? "")))) continue;
    const planDeptId = processSchedule ? actionDepartmentId(schedulesById.get(row.auditScheduleId ?? "")) : null;
    const title = meta.auditTitle ?? row.scope ?? "Audit Plan";
    add({
      kind: "plan", id: row.id, title,
      delegationProjectId: row.projectId, delegationDepartmentId: planDeptId, delegationStage: `work:${row.workflowState}`,
      action: "Continue",
      status: ({ draft: "Draft", shared: "Shared", active: "Active", ready: "Ready" } as AnyRow)[String(row.workflowState).toLowerCase()] ?? row.workflowState,
      href: `/audit/plans/${encodeURIComponent(row.id)}`,
      dueDate: myActionDate(row.auditDate ?? meta.startDateTime),
    });
  }

  const auditRows = hasActionPermission(auditScope, auditFullScope) ? await db.select({ audit: audits }).from(audits)
    .innerJoin(auditPlans, eq(audits.auditPlanId, auditPlans.id))
    .where(and(active(audits, organizationId), active(auditPlans, organizationId))) : [];
  for (const { audit: row } of auditRows) {
    if (!["planned", "scheduled", "in progress", "report draft", "car follow-up"].includes(String(row.workflowState).toLowerCase())) continue;
    const plan = plansById.get(row.auditPlanId ?? "");
    if (!plan) continue;
    const meta = planMeta(plan);
    const assigned = meta.leadAuditorId === userId
      || (Array.isArray(plan.teamMemberIds) && plan.teamMemberIds.includes(userId));
    if (!assigned) continue;
    const processSchedule = Boolean(plan.auditScheduleId && processScheduleIds.has(plan.auditScheduleId));
    if (!myActionProjectInScope(row.projectId, auditScope, auditFullScope, effectiveScope, processSchedule, actionDepartmentId(schedulesById.get(plan.auditScheduleId ?? "")))) continue;
    const auditDeptId = processSchedule ? actionDepartmentId(schedulesById.get(plan.auditScheduleId ?? "")) : null;
    const auditInfo = auditMeta(row);
    const displayStatus = ({ planned: "Planned", scheduled: "Planned", "in progress": "In Progress", "report draft": "Report Draft", "car follow-up": "CAR Follow-up" } as AnyRow)[String(row.workflowState).toLowerCase()] ?? row.workflowState;
    add({
      kind: "audit", id: row.id, title: auditInfo.title ?? row.referenceNumber,
      delegationProjectId: row.projectId, delegationDepartmentId: auditDeptId, delegationStage: `work:${row.workflowState}`,
      action: "Continue", status: displayStatus,
      href: `/audit/audits/${encodeURIComponent(row.id)}`,
      dueDate: myActionDate(plan.auditDate ?? meta.startDateTime),
    });
  }

  const actionableCarConditions = [
    and(eq(correctiveActionReports.ownerId, userId), inArray(correctiveActionReports.workflowState, ["open", "draft", "rejected"])),
    ...(carReviewerAccess ? [eq(correctiveActionReports.workflowState, "submitted")] : []),
  ];
  const carsWithParents = (hasActionPermission(carScope, carFullScope) || carReviewerAccess) && actionableCarConditions.length ? await db.select({
    car: correctiveActionReports, audit: audits,
  }).from(correctiveActionReports)
    .innerJoin(auditFindings, and(
      eq(correctiveActionReports.auditFindingId, auditFindings.id),
      eq(auditFindings.organizationId, organizationId),
      isNull(auditFindings.deletedAt),
    ))
    .innerJoin(audits, and(
      eq(auditFindings.auditId, audits.id),
      eq(audits.organizationId, organizationId),
      isNull(audits.deletedAt),
    ))
    .where(and(
      active(correctiveActionReports, organizationId), active(auditFindings, organizationId), active(audits, organizationId),
      or(...actionableCarConditions),
    )) : [];
  for (const { car, audit: parentAudit } of carsWithParents) {
    const sourceId = carMeta(car).sourceChecklistItemId;
    if (sourceId && !(Array.isArray(parentAudit.checklistState) && parentAudit.checklistState.some((item: AnyRow) => item.id === sourceId && actionableFinding(item)))) continue;
    const ownerAction = car.ownerId === userId && ["open", "draft", "rejected"].includes(String(car.workflowState).toLowerCase());
    const route = carMeta(car).carApproval;
    let reviewerAction = car.workflowState === "submitted" && (route
      ? canReviewCar(route, await carReviewers(db, organizationId, parentAudit.projectId,
        actionDepartmentId(schedulesById.get(plansById.get(parentAudit.auditPlanId ?? "")?.auditScheduleId ?? ""))), userId)
      : carLeadReviewer && planMeta(plansById.get(parentAudit.auditPlanId ?? "") ?? {}).leadAuditorId === userId);
    if (!ownerAction && !reviewerAction) continue;
    const plan = plansById.get(parentAudit.auditPlanId ?? "");
    const processSchedule = Boolean(plan?.auditScheduleId && processScheduleIds.has(plan.auditScheduleId));
    if (!myActionProjectInScope(parentAudit.projectId, carScope, reviewerAction ? carScope : carFullScope, effectiveScope, processSchedule, actionDepartmentId(schedulesById.get(plan?.auditScheduleId ?? "")))) continue;
    if (reviewerAction && route) {
      // The approval grant does not replace full-vs-own CAR read visibility.
      const fullRead = await getAuthorizedFullProjectScope(req, "audit", { module: "cars", action: "select" });
      const canReadAll = fullRead.unrestricted || !!parentAudit.projectId && fullRead.projectIds.includes(parentAudit.projectId)
        || !parentAudit.projectId && processSchedule && processDepartmentAllowed(fullRead, actionDepartmentId(schedulesById.get(plan?.auditScheduleId ?? "")));
      if (!canReadAll && car.ownerId !== userId && planMeta(plan ?? {}).leadAuditorId !== userId && !plan?.teamMemberIds.includes(userId)) reviewerAction = false;
      if (!reviewerAction && !ownerAction) continue;
    }
    const carDeptId = processSchedule ? actionDepartmentId(schedulesById.get(plan?.auditScheduleId ?? "")) : null;
    add({
      kind: "car", id: car.id,
      delegationProjectId: parentAudit.projectId, delegationDepartmentId: carDeptId, delegationStage: reviewerAction ? carReviewStage(car) : carResponseStage(car),
      delegationExcludedUserId: reviewerAction ? route?.submittedById ?? car.ownerId : null,
      title: `Corrective action: ${car.responsibleDepartment}`,
      action: reviewerAction ? route ? `Review Level ${route.steps[route.index]!.level}` : "Review" : car.workflowState === "rejected" ? "Revise" : "Complete",
       status: carDto(car).status,
      href: `/audit/cars/${encodeURIComponent(car.id)}`,
      dueDate: myActionDate(car.dueDate),
    });
  }

  return [...itemsByRecord.values()];
}

router.get("/my-actions", asyncHandler(async (req, res) => {
  const { page, limit, offset } = pagination(req);
  const own = await collectAuditMyActions(req);
  const delegated = await delegatedAuditActions(req);
  const items = [...new Map([...own, ...delegated].map(item => [delegationKey(item), item])).values()].sort((a, b) => {
    if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
    if (a.dueDate && !b.dueDate) return -1;
    if (!a.dueDate && b.dueDate) return 1;
    return a.title.localeCompare(b.title) || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id);
  });
  res.json(Api.ListAuditMyActionsResponse.parse(paginated(items.slice(offset, offset + limit), items.length, page, limit)));
}));

router.post("/findings/:id/cars", asyncHandler(async (req, res) => {
  const data = body<{ responsibleDepartments: string[] }>(Api.CreateFindingCarsBody, req);
  const departments = [...new Set(data.responsibleDepartments.map((x) => x.trim()).filter(Boolean))];
  const [finding] = await db.select().from(auditFindings).where(and(active(auditFindings, actor(req).organizationId), eq(auditFindings.id, String(req.params.id))));
  if (!finding) throw new HttpError(404, "Audit finding not found");
  const existing = await db.select().from(correctiveActionReports).where(and(active(correctiveActionReports, actor(req).organizationId), eq(correctiveActionReports.auditFindingId, finding.id), inArray(correctiveActionReports.responsibleDepartment, departments)));
  if (existing.length) throw new HttpError(409, `CAR already exists for: ${existing.map((x) => x.responsibleDepartment).join(", ")}`);
  const dueDate = carDueDate(finding.classification, findingDateValue(null, finding));
  const rows = await db.insert(correctiveActionReports).values(departments.map((department) => ({
    organizationId: actor(req).organizationId, auditFindingId: finding.id, responsibleDepartment: department,
    ownerId: actor(req).id, workflowState: "open", dueDate,
  }))).returning();
  await db.update(auditFindings).set({ status: "CAR Issued", updatedAt: new Date() }).where(eq(auditFindings.id, finding.id));
  await Promise.all(rows.map((row) => auditLog(req, "create", "corrective_action_report", row.id, undefined, row)));
  res.status(201).json(paginated(rows.map(carDto), rows.length, 1, Math.max(1, rows.length)));
}));
router.get("/cars", asyncHandler(async (req, res) => {
  const { page, limit, offset } = pagination(req);
  const clauses: any[] = [active(correctiveActionReports, actor(req).organizationId)];
  const scope = await getAuthorizedProjectScope(req, "audit");
  if (!scope.unrestricted) clauses.push((await auditProjectCondition(req, scope))!);
  if (req.query.status) clauses.push(eq(correctiveActionReports.workflowState, String(req.query.status).toLowerCase().replaceAll(" ", "_")));
  const where = and(...clauses);
  const [rows, [{ count }]] = await Promise.all([
    db.select({ car: correctiveActionReports }).from(correctiveActionReports).innerJoin(auditFindings, eq(correctiveActionReports.auditFindingId, auditFindings.id)).innerJoin(audits, eq(auditFindings.auditId, audits.id)).where(where).orderBy(desc(correctiveActionReports.updatedAt)).limit(limit).offset(offset),
    db.select({ count: sql<number>`count(*)` }).from(correctiveActionReports).innerJoin(auditFindings, eq(correctiveActionReports.auditFindingId, auditFindings.id)).innerJoin(audits, eq(auditFindings.auditId, audits.id)).where(where),
  ]); res.json(paginated(rows.map((row) => carDto(row.car)), Number(count), page, limit));
}));
router.get("/cars/:id/activity", asyncHandler(async (req, res) => {
  const context = await carContext(req, String(req.params.id), true);
  const { page, limit, offset } = pagination(req);
  const predicate = and(
    eq(auditAuditLogEntries.organizationId, actor(req).organizationId),
    eq(auditAuditLogEntries.entityType, "corrective_action_report"),
    eq(auditAuditLogEntries.entityId, context.car.id),
    inArray(auditAuditLogEntries.action, ["update", "submit", "generate_missing_car_number"]),
  );
  const [events, [count]] = await Promise.all([
    db.select({ event: auditAuditLogEntries, actorName: users.fullName, actorEmail: users.email }).from(auditAuditLogEntries)
      .leftJoin(users, eq(users.id, auditAuditLogEntries.actorId))
      .where(predicate).orderBy(desc(auditAuditLogEntries.createdAt), desc(auditAuditLogEntries.id))
      .limit(limit).offset(offset),
    db.select({ count: sql<number>`count(*)::int` }).from(auditAuditLogEntries).where(predicate),
  ]);
  res.json({ items: events.map(({ event, actorName, actorEmail }) => {
    const after = event.after as AnyRow | null;
    return { id: event.id, action: event.action, actorName: actorName || "Unavailable user",
      actorEmail: actorEmail ?? null,
      createdAt: event.createdAt, status: after?.workflowState ? carDto(after).status : after?.status || null,
      comments: null };
  }), total: Number(count?.count ?? 0), page, limit });
}));
router.post("/cars/:id/edit-session", asyncHandler(async (req, res) => {
  const context = await carContext(req, String(req.params.id));
  if (!context.canEditResponse) throw new HttpError(403, "Only the assigned action taker may edit this response");
  if (!["open", "draft", "rejected"].includes(context.car.workflowState)) throw new HttpError(409, "CAR cannot be edited in its current state");
  res.json({ ...carDto(context.car), canRespond: context.canEditResponse, canReview: context.canReview });
}));
router.get("/cars/:id", asyncHandler(async (req, res) => {
  const [row] = await db.select().from(correctiveActionReports).where(and(
    active(correctiveActionReports, actor(req).organizationId),
    eq(correctiveActionReports.id, String(req.params.id)),
  ));
  if (!row) throw new HttpError(404, "CAR not found");
  await assertAuditRecordAccess(req, "car", row.id);
  const context = await carContext(req, row.id, true);
  res.json(Api.GetCorrectiveActionReportResponse.parse({ ...await carDtoWithApprovalEmails(row, actor(req).organizationId), canRespond: context.canEditResponse, canReview: context.canReview }));
}));
router.put("/cars/:id", asyncHandler(async (req, res) => {
  const data = body<AnyRow>(Api.UpdateCorrectiveActionReportBody, req);
  const [before] = await db.select().from(correctiveActionReports).where(and(active(correctiveActionReports, actor(req).organizationId), eq(correctiveActionReports.id, String(req.params.id))));
  if (!before) throw new HttpError(404, "CAR not found");
  const context = await carContext(req, before.id);
  if (!context.canEditResponse) throw new HttpError(403, "Only the assigned action taker may update this response");
  if (context.delegatedOwner) req.auditDelegatedFor = context.delegatedOwner;
  if (!["open", "draft", "rejected"].includes(before.workflowState)) throw new HttpError(409, "CAR cannot be edited in its current state");
  await assertFieldAccess(req, "audit", "car", { mode: "update", current: carDto(before) });
  await assertFieldControls(req, "audit", "car", { mode: "update", current: carDto(before) });
  const saveAndSubmit = data.saveAndSubmit === true;
  if (saveAndSubmit) {
    const scope = await getAuthorizedProjectScope(req, "audit", { module: "cars", action: "full", operation: "submit" });
    const process = !context.audit.projectId && context.scheduleMeta.auditTypes?.includes("Quality Internal Process Audit");
    if (!scope.unrestricted && !(context.audit.projectId && scope.projectIds.includes(context.audit.projectId))
      && !(process && processDepartmentAllowed(scope, context.departmentId))) {
      throw new HttpError(403, "CAR Submit / send permission is required in this scope");
    }
    if (!data.rootCause?.trim() || !data.correction?.trim() || !data.correctiveAction?.trim()) {
      throw new HttpError(422, "Root cause, correction, and corrective action are required");
    }
  }
  const row = await db.transaction(async tx => {
    const { settings } = await lockScheduleNumbering(tx, actor(req).organizationId);
    const { car: current, meta } = await lockNumberedCarResponse(tx, settings, before.id, context.delegatedOwner ?? actor(req).id);
    if (current.workflowState !== before.workflowState) throw new HttpError(409, "CAR changed while saving. Reload and retry.");
    if (context.delegatedOwner && !await auditDelegationPrincipal(req, [context.delegatedOwner], "car", current.id, context.audit.projectId, carResponseStage(current), tx))
      throw new HttpError(403, "The CAR response delegation is no longer active.");
    if (saveAndSubmit) meta.carApproval = submitCarApproval(
      await carReviewers(tx, actor(req).organizationId, context.audit.projectId, context.departmentId), actor(req).id, meta.carApproval);
    if (saveAndSubmit) meta.carRecipientSignature = await captureCarSignature(
      tx as unknown as typeof db, actor(req).organizationId, current.id, context.delegatedOwner ? actor(req).id : context.ownerId);
    const [saved] = await tx.update(correctiveActionReports).set({
      rootCause: data.rootCause, correction: data.correction, correctiveAction: data.correctiveAction,
      ownerId: context.ownerId, dueDate: carDueDate(context.item?.auditFinding || context.finding.classification, findingDateValue(context.item, context.finding), current.dueDate), workflowState: saveAndSubmit ? "submitted" : "draft",
      effectivenessNotes: JSON.stringify(meta), updatedAt: new Date(),
    }).where(and(eq(correctiveActionReports.id, before.id), eq(correctiveActionReports.workflowState, before.workflowState))).returning();
    if (!saved) throw new HttpError(409, "CAR changed while saving. Reload and retry.");
    await auditLog(req, saveAndSubmit ? "submit" : "update", "corrective_action_report", saved.id, current, saved, tx as unknown as typeof db);
    return saved;
  });
  if (saveAndSubmit) {
    await notifyCarReviewers(req, row);
    // The audit log is written inside the save transaction with dispatch
    // disabled. Dispatch only after commit so Save & submit reaches Email Rules.
    void dispatchEmailRule({
      organizationId: actor(req).organizationId, app: "audit",
      entityType: "corrective_action_report", action: "submit",
      actorId: actor(req).id, entityId: row.id, record: row,
    });
  }
  res.json(carDto(row));
}));
router.post("/cars/:id/number", asyncHandler(async (req, res) => {
  const carId = String(req.params.id);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(carId)) throw new HttpError(422, "A valid CAR identifier is required");
  const org = actor(req).organizationId;
  const [candidate] = await db.select().from(correctiveActionReports).where(and(active(correctiveActionReports, org), eq(correctiveActionReports.id, carId)));
  if (!candidate) throw new HttpError(404, "CAR not found");
  const [linkedFinding] = await db.select().from(auditFindings).where(and(active(auditFindings, org), eq(auditFindings.id, candidate.auditFindingId)));
  const [linkedAudit] = linkedFinding ? await db.select().from(audits).where(and(active(audits, org), eq(audits.id, linkedFinding.auditId))) : [];
  if (!linkedFinding || !linkedAudit) throw new HttpError(404, "Linked finding or Audit not found");
  const scope = await getAppAdminScope(req, "audit");
  const adminAllowed = !!scope && (scope.unrestricted || !!linkedAudit.projectId && scope.projectIds.includes(linkedAudit.projectId)
    || !linkedAudit.projectId && await isProcessPlanId(req, linkedAudit.auditPlanId, scope));
  const sourceId = (linkedFinding.evidence as AnyRow)?.sourceChecklistItemId;
  const sourceItem = sourceId && Array.isArray(linkedAudit.checklistState) ? linkedAudit.checklistState.find((item: AnyRow) => item.id === sourceId) as AnyRow : undefined;
  if (adminAllowed && sourceId && (!sourceItem || !actionableFinding(sourceItem))) throw new HttpError(409, "The linked finding is no longer actionable");
  const context = adminAllowed
    ? { car: candidate, audit: linkedAudit, finding: linkedFinding, item: sourceItem, canEditResponse: false }
    : await carContext(req, carId);
  if (!context.canEditResponse && !adminAllowed) throw new HttpError(403, "An authorized Audit administrator or the assigned action taker must generate a missing CAR number.");
  if (!hasSavedCarResponse(context.car)) throw new HttpError(422, "Save the CAR response first. Opening an unanswered CAR does not issue a number.");
  const saved = await db.transaction(async tx => {
    const { settings } = await lockScheduleNumbering(tx, actor(req).organizationId);
    const { car, meta } = await lockNumberedCarResponse(tx, settings, context.car.id, actor(req).id, Boolean(adminAllowed));
    if (carMeta(car).carNumber) return car;
    const dueDate = carDueDate(context.item?.auditFinding || context.finding.classification, findingDateValue(context.item, context.finding), car.dueDate);
    const [row] = await tx.update(correctiveActionReports).set({
      effectivenessNotes: JSON.stringify(meta), dueDate, updatedAt: new Date(),
    }).where(eq(correctiveActionReports.id, car.id)).returning();
    await auditLog(req, "generate_missing_car_number", "corrective_action_report", car.id, car, row, tx as unknown as typeof db);
    return row;
  });
  res.json(carDto(saved));
}));
router.post("/cars/:id/submit", asyncHandler(async (req, res) => {
  const [before] = await db.select().from(correctiveActionReports).where(and(active(correctiveActionReports, actor(req).organizationId), eq(correctiveActionReports.id, String(req.params.id))));
  if (!before) throw new HttpError(404, "CAR not found");
  const context = await carContext(req, before.id);
  if (!context.canEditResponse) throw new HttpError(403, "Only the assigned action taker may submit this response");
  if (context.delegatedOwner) req.auditDelegatedFor = context.delegatedOwner;
  const submitScope = await getAuthorizedProjectScope(req, "audit", { module: "cars", action: "full", operation: "submit" });
  if (!submitScope.unrestricted && !(context.audit.projectId && submitScope.projectIds.includes(context.audit.projectId))
    && !(!context.audit.projectId && context.scheduleMeta.auditTypes?.includes("Quality Internal Process Audit") && processDepartmentAllowed(submitScope, context.departmentId)))
    throw new HttpError(403, "CAR Submit / send permission is required in this scope");
  if (!["open", "draft", "rejected"].includes(before.workflowState)) throw new HttpError(409, "CAR is not eligible for submission");
  if (!before.rootCause?.trim() || !before.correction?.trim() || !before.correctiveAction?.trim()) throw new HttpError(422, "Root cause, correction, and corrective action are required");
  const row = await db.transaction(async tx => {
    const { settings } = await lockScheduleNumbering(tx, actor(req).organizationId);
    const { car: current, meta } = await lockNumberedCarResponse(tx, settings, before.id, context.delegatedOwner ?? actor(req).id);
    if (current.workflowState !== before.workflowState) throw new HttpError(409, "CAR changed while submitting. Reload and retry.");
    if (context.delegatedOwner && !await auditDelegationPrincipal(req, [context.delegatedOwner], "car", current.id, context.audit.projectId, carResponseStage(current), tx))
      throw new HttpError(403, "The CAR response delegation is no longer active.");
    if (!current.rootCause?.trim() || !current.correction?.trim() || !current.correctiveAction?.trim()) throw new HttpError(422, "Root cause, correction, and corrective action are required");
    meta.carApproval = submitCarApproval(await carReviewers(tx, actor(req).organizationId, context.audit.projectId, context.departmentId), actor(req).id, meta.carApproval);
    meta.carRecipientSignature = await captureCarSignature(
      tx as unknown as typeof db, actor(req).organizationId, current.id, context.delegatedOwner ? actor(req).id : context.ownerId);
    const [saved] = await tx.update(correctiveActionReports).set({
      workflowState: "submitted", effectivenessNotes: JSON.stringify(meta),
      dueDate: carDueDate(context.item?.auditFinding || context.finding.classification, findingDateValue(context.item, context.finding), current.dueDate), updatedAt: new Date(),
    }).where(eq(correctiveActionReports.id, current.id)).returning();
    await auditLog(req, "submit", "corrective_action_report", current.id, current, saved, tx as unknown as typeof db);
    return saved!;
  });
  await notifyCarReviewers(req, row);
  res.json(carDto(row));
}));
router.post("/cars/:id/review", asyncHandler(async (req, res) => { const data = body<AnyRow>(Api.ReviewCorrectiveActionReportBody, req);
  if (data.decision !== "accept" && !data.comments?.trim()) throw new HttpError(422, "Comments are required when returning a response for queries or rework");
  const [before] = await db.select().from(correctiveActionReports).where(and(active(correctiveActionReports, actor(req).organizationId), eq(correctiveActionReports.id, String(req.params.id))));
  if (!before) throw new HttpError(404, "CAR not found");
  const context = await carContext(req, before.id);
  if (!context.canReview) throw new HttpError(403, "Only an eligible reviewer at the pending CAR Approval Level (or the assigned Team Lead for a legacy submission) may review the CAR");
  if (context.delegatedReviewer) req.auditDelegatedFor = context.delegatedReviewer;
  if (before.workflowState !== "submitted") throw new HttpError(409, "Only submitted CARs may be reviewed");
  const row = await db.transaction(async tx => {
    const [current] = await tx.select().from(correctiveActionReports).where(and(active(correctiveActionReports, actor(req).organizationId), eq(correctiveActionReports.id, before.id))).for("update");
    if (!current || current.workflowState !== "submitted" || current.effectivenessNotes !== before.effectivenessNotes)
      throw new HttpError(409, "This CAR has already changed. Reload to see its current approval level.");
    if (context.delegatedReviewer && !await auditDelegationPrincipal(req, [context.delegatedReviewer], "car", current.id, context.audit.projectId, carReviewStage(current), tx))
      throw new HttpError(403, "The CAR review delegation is no longer active.");
    const meta = carMeta(current);
    if (meta.carApproval) meta.carApproval = reviewCarApproval(meta.carApproval,
      await carReviewers(tx, actor(req).organizationId, context.audit.projectId, context.departmentId),
      actor(req).id, actor(req).fullName, data.decision, data.comments ?? "", context.delegatedReviewer ?? actor(req).id, actor(req).email ?? null);
    const closed = data.decision === "accept" && (!meta.carApproval || meta.carApproval.status === "Approved");
    const [saved] = await tx.update(correctiveActionReports).set({
      ownerId: context.ownerId, workflowState: closed ? "closed" : data.decision === "accept" ? "submitted" : "rejected",
      effectivenessNotes: JSON.stringify({ ...meta, reviewComments: data.comments?.trim() || null,
        reviewOutcome: data.decision === "reject" ? "rework" : data.decision, reviewedBy: actor(req).id,
        reviewedAt: new Date().toISOString(), ...(closed ? { closedAt: new Date().toISOString() } : {}) }), updatedAt: new Date(),
    }).where(eq(correctiveActionReports.id, current.id)).returning();
    await auditLog(req, data.decision, "corrective_action_report", saved!.id, current, saved, tx as unknown as typeof db);
    return saved!;
  });
  if (row.workflowState === "submitted") await notifyCarReviewers(req, row);
  if (row.ownerId) await notify(db, "audit", { organizationId: actor(req).organizationId, userId: row.ownerId, type: "car_decision",
    title: row.workflowState === "closed" ? "CAR closed" : row.workflowState === "submitted" ? "CAR advanced to next Approval Level" : data.decision === "query" ? "CAR returned for query" : "CAR returned for rework",
    body: data.comments || "Your CAR has been reviewed.", entityType: "corrective_action_report", entityId: row.id });
  res.json(carDto(row));
}));
router.post("/cars/:id/extension", asyncHandler(async (req, res) => { const data = body<AnyRow>(Api.RequestCarExtensionBody, req);
  if (!data.reason.trim()) throw new HttpError(422, "Extension reason is required");
  const [before] = await db.select().from(correctiveActionReports).where(and(active(correctiveActionReports, actor(req).organizationId), eq(correctiveActionReports.id, String(req.params.id))));
  if (!before) throw new HttpError(404, "CAR not found");
  if (before.workflowState === "extension_requested" || before.extensionStatus === "requested") throw new HttpError(409, "An extension request is already awaiting review");
  if (!CAR_EXTENSION_ELIGIBLE_STATES.includes(before.workflowState)) throw new HttpError(409, `Extension can only be requested once the CAR is accepted (current state: ${before.workflowState})`);
  if (before.dueDate && dateOnly(data.requestedDueDate)! <= before.dueDate) throw new HttpError(422, "Requested due date must be after the current due date");
  const [row] = await db.update(correctiveActionReports).set({
    extensionStatus: "requested", extensionRequestedAt: new Date(), extensionDueDate: dateOnly(data.requestedDueDate),
    workflowState: "extension_requested",
    effectivenessNotes: JSON.stringify({ ...carMeta(before), extensionReason: data.reason, extensionPriorState: before.workflowState }), updatedAt: new Date(),
  }).where(eq(correctiveActionReports.id, before.id)).returning();
  await auditLog(req, "request_extension", "corrective_action_report", row.id, before, row); res.json(carDto(row));
}));
router.post("/cars/:id/extension/review", requireAuditAdmin, asyncHandler(async (req, res) => { const data = body<AnyRow>(Api.ReviewCarExtensionBody, req);
  if (data.decision === "reject" && !data.comments?.trim()) throw new HttpError(422, "Comments are required when rejecting");
  const [before] = await db.select().from(correctiveActionReports).where(and(active(correctiveActionReports, actor(req).organizationId), eq(correctiveActionReports.id, String(req.params.id))));
  if (!before) throw new HttpError(404, "CAR not found");
  if (before.extensionStatus !== "requested" || before.workflowState !== "extension_requested") throw new HttpError(409, "No extension is awaiting review");
  // Restore the state the CAR was in before the extension request so an approval can never
  // promote it past response/review. When the original state cannot be verified (legacy rows
  // predate the safeguard and have no audit-trail snapshot), refuse to decide: the request
  // must be withdrawn and re-submitted so the CAR cannot skip its required steps.
  const priorState = await extensionPriorState(before);
  if (!priorState) throw new HttpError(409, "This extension request predates the workflow safeguards and its original state cannot be verified. Withdraw the request and submit a new extension.");
  const meta = { ...carMeta(before), extensionReviewedBy: actor(req).id, extensionReviewedAt: new Date().toISOString(), reviewComments: data.comments ?? null };
  const [row] = await db.update(correctiveActionReports).set({
    extensionStatus: data.decision === "approve" ? "approved" : "rejected",
    extensionApprovedAt: data.decision === "approve" ? new Date() : null,
    extensionDueDate: data.decision === "approve" ? before.extensionDueDate : null,
    workflowState: priorState, effectivenessNotes: JSON.stringify(meta), updatedAt: new Date(),
  }).where(eq(correctiveActionReports.id, before.id)).returning();
  if (row.ownerId) await notify(db, "audit", { organizationId: actor(req).organizationId, userId: row.ownerId, type: "extension_decision", title: `CAR extension ${data.decision}d`, body: data.comments || "Your extension request has been reviewed.", entityType: "corrective_action_report", entityId: row.id });
  await auditLog(req, `${data.decision}_extension`, "corrective_action_report", row.id, before, row); res.json(carDto(row));
}));
router.post("/cars/:id/extension/cancel", asyncHandler(async (req, res) => {
  const [before] = await db.select().from(correctiveActionReports).where(and(active(correctiveActionReports, actor(req).organizationId), eq(correctiveActionReports.id, String(req.params.id))));
  if (!before) throw new HttpError(404, "CAR not found");
  if (before.extensionStatus !== "requested" || before.workflowState !== "extension_requested") throw new HttpError(409, "No extension is awaiting review");
  // Fall back to "open" when the original state cannot be verified: a reopened CAR must go
  // through the full response and review cycle again, so it can never skip required steps.
  const priorState = (await extensionPriorState(before)) ?? "open";
  const [row] = await db.update(correctiveActionReports).set({
    extensionStatus: "none", extensionRequestedAt: null, extensionDueDate: null,
    workflowState: priorState, updatedAt: new Date(),
  }).where(eq(correctiveActionReports.id, before.id)).returning();
  await auditLog(req, "cancel_extension", "corrective_action_report", row.id, before, row); res.json(carDto(row));
}));
router.post("/cars/:id/close", requireAuditAdmin, asyncHandler(async (req, res) => {
  const [before] = await db.select().from(correctiveActionReports).where(and(active(correctiveActionReports, actor(req).organizationId), eq(correctiveActionReports.id, String(req.params.id))));
  if (!before) throw new HttpError(404, "CAR not found");
  if (before.workflowState !== "accepted") throw new HttpError(409, "Only accepted CARs may be closed");
  const [row] = await db.update(correctiveActionReports).set({
    workflowState: "closed", effectivenessNotes: JSON.stringify({ ...carMeta(before), effectivenessVerified: true, closedAt: new Date().toISOString() }), updatedAt: new Date(),
  }).where(eq(correctiveActionReports.id, before.id)).returning();
  await auditLog(req, "close", "corrective_action_report", row.id, before, row); res.json(carDto(row));
}));

const evidenceDto = (row: AnyRow) => ({
  id: row.id, recordType: row.recordType, recordId: row.recordId, category: row.category, fileName: row.fileName,
  mimeType: row.mimeType, sizeBytes: row.sizeBytes,
  status: ({ uploading: "pending", stored: "confirmed", failed: "failed" } as AnyRow)[row.status] ?? row.status,
  clientReference: row.clientReference ?? row.id, storageUrl: row.status === "stored" ? `/api/files/${row.id}` : null,
  gpsLat: null, gpsLng: null, createdAt: row.createdAt,
});
async function assertCarEvidenceWritable(req: Request, recordType: string, recordId: string) {
  if (!["car", "corrective_action_report"].includes(recordType)) return;
  const context = await carContext(req, recordId);
  if (!context.canEditResponse) throw new HttpError(403, "Only the assigned action taker may attach CAR response evidence");
  if (!["open", "draft", "rejected"].includes(context.car.workflowState)) {
    throw new HttpError(409, "Evidence cannot be attached in the CAR's current state");
  }
}
router.post("/evidence", asyncHandler(async (req, res) => {
  const data = body<AnyRow>(Api.CreateAuditEvidenceIntentBody, req);
  await assertAuditRecordAccess(req, data.recordType, data.recordId);
  await assertCarEvidenceWritable(req, data.recordType, data.recordId);
  const [settings] = await db.select().from(organizationSettings).where(and(eq(organizationSettings.organizationId, actor(req).organizationId), isNull(organizationSettings.deletedAt)));
  if (settings) {
    const limits = settings.evidenceLimits;
    const maxMb = data.mimeType.startsWith("image/") ? limits.photoMaxMb : data.mimeType.startsWith("video/") ? limits.videoMaxMb : limits.docMaxMb;
    if (data.sizeBytes > maxMb * 1024 * 1024) throw new HttpError(422, `File exceeds the organization's ${maxMb}MB limit`);
  }
  try {
    const intent = await createEvidenceIntent({
      app: "audit", recordType: data.recordType, recordId: data.recordId, category: data.category,
      fileName: data.fileName, mimeType: data.mimeType, sizeBytes: data.sizeBytes,
      clientReference: data.clientReference, userId: actor(req).id, organizationId: actor(req).organizationId,
    });
    await auditLog(req, "create", "evidence", intent.id, undefined, data); res.status(201).json(intent);
  } catch (error) {
    if (error instanceof Error) throw new HttpError(422, error.message);
    throw error;
  }
}));
router.put("/evidence/:id/confirm", asyncHandler(async (req, res) => {
  const [before] = await db.select().from(auditEvidenceFiles).where(and(
    eq(auditEvidenceFiles.id, String(req.params.id)),
    eq(auditEvidenceFiles.organizationId, actor(req).organizationId),
    isNull(auditEvidenceFiles.deletedAt),
  )).limit(1);
  if (!before) throw new HttpError(404, "Evidence not found");
  await assertAuditRecordAccess(req, before.recordType, before.recordId);
  await assertCarEvidenceWritable(req, before.recordType, before.recordId);
  let row;
  try {
    row = await confirmEvidence(db, "audit", String(req.params.id), actor(req).organizationId);
  } catch (error) {
    throw new HttpError(422, error instanceof Error ? error.message : "Upload has not completed");
  }
  if (!row) throw new HttpError(404, "Evidence not found");
  await auditLog(req, "confirm", "evidence", row.id, undefined, row); res.json(evidenceDto(row));
}));
router.get("/evidence", asyncHandler(async (req, res) => {
  const parsed = Api.ListAuditEvidenceQueryParams.safeParse(req.query);
  if (!parsed.success) throw new HttpError(422, parsed.error.message);
  const { page, limit } = parsed.data;
  await assertAuditRecordAccess(req, parsed.data.recordType, parsed.data.recordId);
  if (["car", "corrective_action_report"].includes(parsed.data.recordType)) {
    await carContext(req, parsed.data.recordId, true);
  }
  const listed = await listEvidence(db, "audit", actor(req).organizationId, parsed.data.recordType, parsed.data.recordId);
  const all = ["car", "corrective_action_report"].includes(parsed.data.recordType)
    ? listed.filter((file: AnyRow) => file.status === "stored") : listed;
  if (parsed.data.scope !== "attachments") {
    res.json(paginated(all.slice((page - 1) * limit, page * limit).map(evidenceDto), all.length, page, limit));
    return;
  }
  if (parsed.data.recordType !== "audit") throw new HttpError(422, "Attachment scope is only available for audits");
  const [audit] = await db.select({ checklistState: audits.checklistState }).from(audits).where(and(
    active(audits, actor(req).organizationId), eq(audits.id, parsed.data.recordId),
  )).limit(1);
  if (!audit) throw new HttpError(404, "Audit not found");
  const checklistIds = new Set(
    (Array.isArray(audit.checklistState) ? audit.checklistState : [])
      .flatMap((item: AnyRow) => Array.isArray(item.evidenceIds) ? item.evidenceIds : []),
  );
  const attachments = all.filter((file: AnyRow) =>
    file.status === "stored" && !checklistIds.has(file.id) && file.category !== "checklist")
    .sort((a: AnyRow, b: AnyRow) => b.createdAt.getTime() - a.createdAt.getTime());
  res.json(paginated(attachments.slice((page - 1) * limit, page * limit).map(evidenceDto), attachments.length, page, limit));
}));

async function scopedAuditRows(req: Request, projectId?: string, module = "audits") {
  const scope = intersectAuditScopes(await getAuthorizedProjectScope(req, "audit", { module, action: "select" }),
    req.permissionProjectScope ?? { unrestricted: true, projectIds: [] });
  if (projectId && !scope.unrestricted && !scope.projectIds.includes(projectId)) {
    throw new HttpError(403, "You do not have access to this project");
  }
  return db.select().from(audits).where(and(
    active(audits, actor(req).organizationId),
    projectId ? eq(audits.projectId, projectId) : await auditProjectCondition(req, scope),
  ));
}

async function scopedAuditData(req: Request, projectId?: string, scopeModule?: string) {
  const [auditRows, findingAudits, carAudits] = await Promise.all([
    scopedAuditRows(req, projectId, scopeModule ?? "audits"),
    scopedAuditRows(req, projectId, scopeModule ?? "findings"),
    scopedAuditRows(req, projectId, scopeModule ?? "cars"),
  ]);
  const findingAuditIds = findingAudits.map((row) => row.id);
  const findingRows = findingAuditIds.length
    ? await db.select().from(auditFindings).where(and(active(auditFindings, actor(req).organizationId), inArray(auditFindings.auditId, findingAuditIds)))
    : [];
  const carAuditIds = carAudits.map((row) => row.id);
  const carParents = carAuditIds.length
    ? await db.select({ id: auditFindings.id }).from(auditFindings).where(and(active(auditFindings, actor(req).organizationId), inArray(auditFindings.auditId, carAuditIds)))
    : [];
  const carRows = carParents.length
    ? await db.select().from(correctiveActionReports).where(and(active(correctiveActionReports, actor(req).organizationId), inArray(correctiveActionReports.auditFindingId, carParents.map((row) => row.id))))
    : [];
  return { auditRows, findingRows, carRows };
}

async function dashboardData(req: Request, projectId?: string, scopeModule = "dashboard") {
  const { auditRows, findingRows, carRows } = await scopedAuditData(req, projectId, scopeModule);
  const countBy = (rows: AnyRow[], key: string) => rows.reduce((out: AnyRow, row) => ({ ...out, [row[key]]: (out[row[key]] ?? 0) + 1 }), {});
  const now = dateOnly(new Date())!;
  const openAudits = auditRows.filter((x) => !auditIsComplete(x.workflowState)).length;
  const closedAudits = auditRows.filter((x) => auditIsComplete(x.workflowState)).length;
  const carStatusRaw = countBy(carRows, "workflowState");
  const carStatusCount = (status: string) => Object.entries(carStatusRaw).reduce(
    (sum, [key, value]) => key.toLowerCase() === status ? sum + Number(value ?? 0) : sum,
    0,
  );
  const carsByStatus = {
    Open: carStatusCount("open"),
    Submitted: carStatusCount("submitted"),
    Accepted: carStatusCount("accepted"),
    Rejected: carStatusCount("rejected"),
    Closed: carStatusCount("closed"),
  };
  const findingById = new Map(findingRows.map((row) => [row.id, row]));
  const overdueCarRows = carRows.filter((x) => x.workflowState !== "closed" && (x.extensionDueDate ?? x.dueDate) && (x.extensionDueDate ?? x.dueDate)! < now);
  const overdueCarItems = overdueCarRows.map((car) => {
    const finding = findingById.get(car.auditFindingId);
    return {
      id: car.id,
      responsibleDepartment: car.responsibleDepartment ?? null,
      title: finding?.description ?? car.rootCause ?? "CAR",
      dueDate: car.extensionDueDate ?? car.dueDate,
    };
  });
  return {
    generatedAt: new Date(),
    metrics: {
      audits: { open: openAudits, closed: closedAudits },
      openAudits,
      closedAudits,
      findingsByClassification: countBy(findingRows, "classification"),
      carStatus: carStatusRaw,
      carsByStatus,
      overdueCars: overdueCarRows.length,
      overdueCarsCount: overdueCarRows.length,
      overdueCarItems,
      openFindings: findingRows.filter((x) => !["Closed", "Verified"].includes(x.status)).length,
    },
    series: Object.entries(countBy(findingRows, "classification")).map(([classification, count]) => ({ classification, count })),
  };
}
router.get("/dashboard", asyncHandler(async (req, res) => res.json(await dashboardData(req, req.query.projectId ? String(req.query.projectId) : undefined))));
router.get("/reports/table/:report", asyncHandler(async (req, res) => {
  const report = String(req.params.report) as ReportKey;
  if (!reportKeys.includes(report)) throw new HttpError(404, "Audit report not found");
  const parsed = Api.GetAuditReportTableQueryParams.safeParse(req.query);
  if (!parsed.success || !Number.isInteger(parsed.data.page) || !Number.isInteger(parsed.data.limit))
    throw new HttpError(422, "Provide a valid report year, page and page size");
  const org = actor(req).organizationId, viewerId = actor(req).id;
  const [readScope, readFullScope] = await Promise.all([
    getAuthorizedProjectScope(req, "audit", { module: "reports", action: "select" }),
    getAuthorizedFullProjectScope(req, "audit", { module: "reports", action: "select" }),
  ]);
  const scope = intersectAuditScopes(readScope, req.permissionProjectScope ?? readScope);
  const fullScope = intersectAuditScopes(readFullScope, req.permissionFullProjectScope ?? readFullScope);
  const [allSchedules, planRows, auditRows, userRows, projectRows, labels] = await Promise.all([
    db.select().from(auditSchedules).where(active(auditSchedules, org)).orderBy(desc(auditSchedules.year), auditSchedules.id),
    db.select().from(auditPlans).where(active(auditPlans, org)),
    db.select().from(audits).where(and(active(audits, org), await auditProjectCondition(req, scope))).orderBy(desc(audits.createdAt), audits.id),
    db.select({ id: users.id, fullName: users.fullName }).from(users).where(eq(users.organizationId, org)),
    db.select({ id: projects.id, name: projects.name }).from(projects).where(active(projects, org)),
    db.select({ group: masterDataGroups.code, id: masterDataValues.id, value: masterDataValues.value, label: masterDataValues.label })
      .from(masterDataValues).innerJoin(masterDataGroups, eq(masterDataGroups.id, masterDataValues.groupId)).where(and(
        active(masterDataValues, org), active(masterDataGroups, org),
        inArray(masterDataGroups.code, ["audit_types", "audit_categories", "departments", "nc_classifications", "risk_levels"]),
      )),
  ]);
  const scheduleAllowed = async (row: AnyRow, permission: EffectiveProjectScope) => {
    const ids = scheduleMeta(row).projectIds ?? (row.projectId ? [row.projectId] : []);
    return permission.unrestricted || ids.length > 0 && ids.every(id => permission.projectIds.includes(id))
      || !isProgramme(row) && !ids.length && await processScheduleAllowed(req, row, permission);
  };
  const fullAuditIds = new Set<string>();
  const visibleAudits: typeof auditRows = [];
  const ownedLegacy = await db.select({ auditId: auditFindings.auditId }).from(correctiveActionReports)
    .innerJoin(auditFindings, eq(auditFindings.id, correctiveActionReports.auditFindingId)).where(and(
      active(correctiveActionReports, org), active(auditFindings, org), eq(correctiveActionReports.ownerId, viewerId),
    ));
  const ownedAuditIds = new Set(ownedLegacy.map(row => row.auditId));
  // Reports' full/own grants are independent of the other Audit module grants.
  // Label lookups below do not require separate Project Master or Plan access.
  for (const audit of auditRows) {
    const plan = planRows.find(row => row.id === audit.auditPlanId);
    const schedule = allSchedules.find(row => row.id === plan?.auditScheduleId);
    const full = audit.projectId
      ? fullScope.unrestricted || fullScope.projectIds.includes(audit.projectId)
      : !!schedule && await processScheduleAllowed(req, schedule, fullScope);
    const owns = plan?.teamMemberIds.includes(viewerId) || planMeta(plan ?? {}).leadAuditorId === viewerId;
    const hasAssignedFinding = Array.isArray(audit.checklistState)
      && audit.checklistState.some((item: AnyRow) => item.actionTakerId === viewerId);
    if (full || owns || hasAssignedFinding || ownedAuditIds.has(audit.id)) {
      visibleAudits.push(audit);
      if (full || owns) fullAuditIds.add(audit.id);
    }
  }
  const auditIds = visibleAudits.map(row => row.id);
  const findingRows = auditIds.length ? await db.select().from(auditFindings).where(and(active(auditFindings, org), inArray(auditFindings.auditId, auditIds))) : [];
  const carRows = findingRows.length ? await db.select().from(correctiveActionReports).where(and(active(correctiveActionReports, org), inArray(correctiveActionReports.auditFindingId, findingRows.map(row => row.id)))) : [];
  const scheduleIds = new Set<string>();
  for (const row of allSchedules) {
    if (isProgramme(row) || !await scheduleAllowed(row, scope)) continue;
    const relatedPlans = planRows.filter(plan => plan.auditScheduleId === row.id);
    if (await scheduleAllowed(row, fullScope) || row.ownerId === viewerId
      || scheduleMeta(row).teamLeadIds?.includes(viewerId) || relatedPlans.some(plan =>
        plan.teamMemberIds.includes(viewerId) || planMeta(plan).leadAuditorId === viewerId))
      scheduleIds.add(row.id);
  }
  const relevantIds = [...auditIds, ...findingRows.map(row => row.id), ...carRows.map(row => row.id)];
  const contextIds = [...allSchedules.filter(row => scheduleIds.has(row.id) || visibleAudits.some(audit =>
    planRows.find(plan => plan.id === audit.auditPlanId)?.auditScheduleId === row.id))
    .flatMap(row => [row.id, scheduleMeta(row).parentId].filter((id): id is string => !!id)),
    ...planRows.filter(plan => scheduleIds.has(plan.auditScheduleId!) || visibleAudits.some(audit => audit.auditPlanId === plan.id)).map(plan => plan.id), ...auditIds];
  const [evidence, events, escalations] = await Promise.all([
    relevantIds.length ? db.select({ id: auditEvidenceFiles.id, recordId: auditEvidenceFiles.recordId, recordType: auditEvidenceFiles.recordType, status: auditEvidenceFiles.status })
      .from(auditEvidenceFiles).where(and(active(auditEvidenceFiles, org), inArray(auditEvidenceFiles.recordId, relevantIds))) : [],
    contextIds.length ? db.select().from(auditAuditLogEntries).where(and(eq(auditAuditLogEntries.organizationId, org), inArray(auditAuditLogEntries.entityId, contextIds))) : [],
    relevantIds.length ? db.select().from(auditEscalationInstances).where(and(active(auditEscalationInstances, org), inArray(auditEscalationInstances.recordId, relevantIds))) : [],
  ]);
  const { page, limit, year, search } = parsed.data;
  const exporting = req.query.format === "csv" || req.accepts(["json", "text/csv"]) === "text/csv";
  const table = buildAuditReportTable(report, {
    audits: visibleAudits, plans: planRows, schedules: allSchedules, findings: findingRows, cars: carRows,
    users: userRows, projects: projectRows, labels, evidence, events, escalations,
    viewerId, fullAuditIds, scheduleIds, now: dateOnly(new Date())!,
  }, { page, limit, year, search, all: exporting });
  res.setHeader("Cache-Control", "private, no-store");
  if (!exporting) { res.json(table); return; }
  // Export the complete filtered report, including headers for an empty report.
  const escape = (value: string | null) => `"${String(value ?? "-").replace(/"/g, '""').replace(/^[=+@-]/, "'$&")}"`;
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="audit-${report}.csv"`);
  res.send("\uFEFF" + [
    table.columns.map(column => escape(column.label)).join(","),
    ...table.rows.map(row => row.values.map((value, i) =>
      escape(value && table.columns[i]?.kind === "date" ? formatDate(value) : value)).join(",")),
  ].join("\r\n"));
}));
router.get("/reports/open-vs-closed", asyncHandler(async (req, res) => {
  const report = await dashboardData(req, req.query.projectId ? String(req.query.projectId) : undefined, "reports");
  const rows = Object.entries(report.metrics.audits as AnyRow).map(([status, count]) => ({ status, count }));
  if (!maybeCsv(req, res, "audit-open-vs-closed", rows)) res.json(report);
}));
router.get("/reports/findings-log", asyncHandler(async (req, res) => {
  const { page, limit } = pagination(req);
  const { findingRows } = await scopedAuditData(req, req.query.projectId ? String(req.query.projectId) : undefined, "reports");
  const sorted = findingRows.sort((a, b) => b.createdAt.valueOf() - a.createdAt.valueOf());
  const result = sorted.slice((page - 1) * limit, page * limit).map(findingDto);
  if (!maybeCsv(req, res, "audit-findings-log", result)) res.json(paginated(result, sorted.length, page, limit));
}));
router.get("/reports/ageing", asyncHandler(async (req, res) => {
  const { findingRows: findings, carRows: cars } = await scopedAuditData(req, req.query.projectId ? String(req.query.projectId) : undefined, "reports");
  const bucket = (createdAt: Date) => { const days = Math.floor((Date.now() - createdAt.valueOf()) / 86400000); return days <= 15 ? "0-15" : days <= 45 ? "16-45" : ">45"; };
  const rows = [...findings.map((x) => ({ type: "finding", bucket: bucket(x.createdAt), id: x.id })), ...cars.map((x) => ({ type: "CAR", bucket: bucket(x.createdAt), id: x.id }))];
  const metrics = rows.reduce((out: AnyRow, x) => ({ ...out, [`${x.type}:${x.bucket}`]: (out[`${x.type}:${x.bucket}`] ?? 0) + 1 }), {});
  if (!maybeCsv(req, res, "audit-ageing", rows)) res.json({ generatedAt: new Date(), metrics, series: rows });
}));
router.get("/reports/car-status", asyncHandler(async (req, res) => {
  const { carRows: rows } = await scopedAuditData(req, req.query.projectId ? String(req.query.projectId) : undefined, "reports");
  const metrics = rows.reduce((out: AnyRow, x) => ({ ...out, [x.workflowState]: (out[x.workflowState] ?? 0) + 1 }), {});
  const series = Object.entries(metrics).map(([status, count]) => ({ status, count }));
  if (!maybeCsv(req, res, "car-status", series)) res.json({ generatedAt: new Date(), metrics, series });
}));
router.get("/reports/schedule", asyncHandler(async (req, res) => {
  const all = await db.select().from(auditSchedules).where(active(auditSchedules, actor(req).organizationId)).orderBy(desc(auditSchedules.year));
  const scope = intersectAuditScopes(await getAuthorizedProjectScope(req, "audit", { module: "schedules", action: "select" }),
    req.permissionProjectScope ?? { unrestricted: true, projectIds: [] });
  const scoped = (await Promise.all(all.map(async (row) => {
    const ids = scheduleMeta(row).projectIds ?? (row.projectId ? [row.projectId] : []);
    return scope.unrestricted || (ids.length > 0 && ids.every((id) => scope.projectIds.includes(id)))
      || !isProgramme(row) && !ids.length && await processScheduleAllowed(req, row, scope) ? row : null;
  }))).filter((row): row is NonNullable<typeof row> => !!row);
  const rows = scoped.map(row => scheduleDto(row));
  if (!maybeCsv(req, res, "annual-audit-schedule", rows)) res.json(paginated(rows, rows.length, 1, Math.max(1, rows.length)));
}));
async function consolidatedReport(orgId: string, id: string, pptxWorkbookMappings = false) {
  const [audit] = await db.select().from(audits).where(and(active(audits, orgId), eq(audits.id, id)));
  if (!audit) throw new HttpError(404, "Audit not found");
  if (!auditIsComplete(audit.workflowState)) throw new HttpError(409, "Mark the audit Complete before viewing or downloading its report.");
  const [plan] = audit.auditPlanId ? await db.select().from(auditPlans).where(and(active(auditPlans, orgId), eq(auditPlans.id, audit.auditPlanId))) : [];
  // The router-wide parent-chain guard already handles both project and
  // department-scoped Internal Process audits.
  const findings = await db.select().from(auditFindings).where(and(active(auditFindings, orgId), eq(auditFindings.auditId, audit.id)));
  const cars = findings.length ? await db.select().from(correctiveActionReports).where(and(active(correctiveActionReports, orgId), inArray(correctiveActionReports.auditFindingId, findings.map((x) => x.id)))) : [];
  const [schedule] = plan?.auditScheduleId ? await db.select().from(auditSchedules).where(and(
    active(auditSchedules, orgId), eq(auditSchedules.id, plan.auditScheduleId))) : [];
  const [project] = audit.projectId ? await db.select().from(projects).where(and(
    active(projects, orgId), eq(projects.id, audit.projectId))) : [];
  const evidence = await db.select().from(auditEvidenceFiles).where(and(
    active(auditEvidenceFiles, orgId), eq(auditEvidenceFiles.status, "stored"),
    or(
      and(inArray(auditEvidenceFiles.recordType, ["audit", "audit_execution"]), eq(auditEvidenceFiles.recordId, audit.id)),
      // Legacy findings attach files to their own record. Only include active
      // findings already resolved within this audit/tenant; PDF/JSON stay as-is.
      pptxWorkbookMappings && findings.length ? and(
        inArray(auditEvidenceFiles.recordType, ["audit_finding", "finding"]),
        inArray(auditEvidenceFiles.recordId, findings.map(f => f.id)),
      ) : undefined,
    )));
  const mappedAudit = auditDto(audit);
  if (pptxWorkbookMappings) {
    const events = await db.select({
      before: auditAuditLogEntries.before, after: auditAuditLogEntries.after, createdAt: auditAuditLogEntries.createdAt,
    }).from(auditAuditLogEntries).where(and(
      eq(auditAuditLogEntries.organizationId, orgId),
      eq(auditAuditLogEntries.entityType, "audit"), eq(auditAuditLogEntries.entityId, audit.id),
      inArray(auditAuditLogEntries.action, ["add_finding_item", "update_checklist", "add_checklist_item", "edit_checklist_item", "import_checklist_items"]),
    ));
    const createdDates = findingCreationDates(events);
    mappedAudit.checklist = mappedAudit.checklist.map((item: AnyRow) => ({
      ...item, findingCreatedAt: createdDates.get(item.id),
      findingId: item.findingId ?? findings.find(finding =>
        (finding.evidence as AnyRow)?.sourceChecklistItemId === item.id)?.id,
    }));
  }
  const meta = plan ? planMeta(plan) : null;
  // The generic Plan DTO uses epoch placeholders for missing dates and aliases
  // Audit Types as legacy criteria. Neither is factual consolidated report data.
  const mappedPlan = plan ? {
    ...planDto(plan),
    // Do not turn the DTO's legacy first-team-member fallback into a report preparer.
    ...(pptxWorkbookMappings ? { pptxPreparedById: meta?.leadAuditorId ?? null } : {}),
    startDateTime: meta?.startDateTime || plan.auditDate || null,
    endDateTime: meta?.endDateTime || plan.auditDate || null,
    activities: planDto(plan).activities,
    criteria: scheduleMeta(schedule ?? {}).qaqcClauses ? [scheduleMeta(schedule ?? {}).qaqcClauses]
      : !meta?.auditTypes ? parseJson(plan.criteria, plan.criteria ? [plan.criteria] : []) : [],
  } : null;
  if (pptxWorkbookMappings && mappedPlan) {
    const [activityMasters, areaMasters] = await Promise.all([
      auditPlanActivityLabelsQuery(db, orgId),
      auditAreaLabelsQuery(db, orgId),
    ]);
    const activityLabels = new Map(activityMasters.map(row => [row.value, row.label]));
    mappedPlan.activities = mappedPlan.activities.map(row => ({ ...row, section: activityLabels.get(row.section) || row.section }));
    const areaLabels = new Map(areaMasters.map(row => [row.value, row.label]));
    mappedAudit.checklist = mappedAudit.checklist.map((row: AnyRow) => ({ ...row, auditArea: areaLabels.get(row.auditArea) || row.auditArea }));
  }
  const userIds = [...new Set([
    ...(pptxWorkbookMappings && schedule?.ownerId ? [schedule.ownerId] : []),
    ...(pptxWorkbookMappings ? [
      ...mappedAudit.checklist.map((item: AnyRow) => item.actionTakerId),
      ...findings.map(row => (row.evidence as AnyRow)?.actionTakerId),
    ] : []),
    mappedPlan?.leadAuditorId, ...(mappedPlan?.teamMemberIds ?? []), ...(mappedPlan?.auditeeUserIds ?? []), ...(mappedPlan?.processOwnerIds ?? []),
    ...(mappedPlan?.activities ?? []).flatMap(row => row.auditeeIds ?? [row.auditeeId]),
    ...(auditMeta(audit).openingMeeting?.attendees ?? []), ...(auditMeta(audit).closingMeeting?.attendees ?? []), ...cars.map(c => c.ownerId),
  ].filter((id): id is string => typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)))];
  const nameRows = userIds.length ? await db.select({ id: users.id, name: users.fullName, designation: users.designation }).from(users).where(and(
    eq(users.organizationId, orgId), inArray(users.id, userIds))) : [];
  const roleIds = mappedPlan?.auditeeRoleIds ?? [];
  const roleRows = roleIds.length ? await db.select({ id: auditWorkspaceRoles.id, name: auditWorkspaceRoles.name }).from(auditWorkspaceRoles).where(and(
    active(auditWorkspaceRoles, orgId), inArray(auditWorkspaceRoles.id, roleIds))) : [];
  const pptxLayout = auditPptxReportLayout({
    schedule: schedule ? scheduleMeta(schedule) : null,
    plan: mappedPlan,
    projectId: audit.projectId,
  });
  const sections = buildConsolidatedAuditReport({
    pptxWorkbookMappings,
    isProcessAudit: pptxLayout === "process",
    ...(pptxWorkbookMappings ? {
      pptxActionTakerNames: new Map(nameRows.map(user => [user.id, user.name])),
      pptxAuditAreaLabels: new Map(mappedAudit.checklist.some((row: AnyRow) => row.source !== "finding" && row.auditFinding === "Good Practices")
        ? (await getLovValues(db, orgId, "Audit Area")).map(area => [area.value, area.label]) : []),
      pptxProcessOwnerNames: (await auditUsersWithMarker(orgId, "product_process_owner")).map(user => user.fullName),
      generatedAt: new Date(),
    } : {}),
    audit: { ...mappedAudit, referenceNumber: audit.referenceNumber }, plan: mappedPlan, project,
    schedule: schedule ? { ...scheduleMeta(schedule), department: scheduleMeta(schedule).departmentProject, ownerId: schedule.ownerId } : null,
    legacyFindings: findings.filter(row => !(row.evidence as AnyRow)?.sourceChecklistItemId).map(row => ({
      ...findingDto(row), ...(pptxWorkbookMappings ? {
        createdAt: row.createdAt,
        // Add the legacy workspace ID only to the CAR tracker, not other report mappings.
        pptxCarFindingNumber: (row.evidence as AnyRow)?.findingNumber,
        pptxNcrFindingNumber: (row.evidence as AnyRow)?.findingNumber,
        pptxNcrFindingDate: (row.evidence as AnyRow)?.findingDate,
        actionTakerId: (row.evidence as AnyRow)?.actionTakerId,
      } : {}),
    })),
    cars: cars.map(car => {
      const finding = findings.find(f => f.id === car.auditFindingId);
      const item = Array.isArray(audit.checklistState) ? audit.checklistState.find((i: AnyRow) => i.id === (finding?.evidence as AnyRow)?.sourceChecklistItemId) as AnyRow | undefined : undefined;
      return carDto({ ...car, dueDate: carDueDate(item?.auditFinding || finding?.classification, findingDateValue(item, finding), car.dueDate) });
    }), evidence,
    names: new Map(nameRows.map(u => [u.id, [u.name, u.designation].filter(Boolean).join(" / ")])),
    roleNames: new Map(roleRows.map(r => [r.id, r.name])),
  });
  return { audit, mappedAudit, plan, findings, cars, sections, evidence, pptxLayout };
}
router.get("/audits/:id/report", asyncHandler(async (req, res) => {
  const { audit, plan, findings, cars, sections } = await consolidatedReport(actor(req).organizationId, String(req.params.id));
  const payload = { audit: auditDto(audit), plan: plan ? planDto(plan) : null, findings: findings.filter(row => !(row.evidence as AnyRow)?.sourceChecklistItemId).map(findingDto), cars: cars.map(carDto), generatedAt: new Date(), downloadUrl: null };
  if (!maybeCsv(req, res, `audit-${audit.referenceNumber}`, sections.flatMap(s => [
    ...s.fields.map(f => ({ section: s.title, field: f.label, value: f.value })),
    ...s.tables.flatMap(t => t.rows.map(row => ({ section: s.title, field: t.title, value: t.columns.map((column, i) => `${column}: ${row[i] ?? ""}`).join(" | ") }))),
  ]))) res.json({ ...payload, sections });
}));
export async function auditAttendanceRegisterDocx(org: string, id: string) {
  const [audit] = await db.select().from(audits).where(and(active(audits, org), eq(audits.id, id)));
  if (!audit) throw new HttpError(404, "Audit not found");
  const meta = auditMeta(audit);
  const attendees = attendanceIdentities(meta.openingMeeting, meta.closingMeeting);
  const [[plan], [project]] = await Promise.all([
    audit.auditPlanId ? db.select().from(auditPlans).where(and(active(auditPlans, org), eq(auditPlans.id, audit.auditPlanId))) : [],
    audit.projectId ? db.select({ name: projects.name, customFields: projects.customFields }).from(projects)
      .where(and(active(projects, org), eq(projects.id, audit.projectId))) : [],
  ]);
  const planData = plan ? planMeta(plan) : {};
  const leadAuditorId = typeof planData.leadAuditorId === "string" && planData.leadAuditorId.trim()
    ? planData.leadAuditorId.trim() : undefined;
  const userIds = [...new Set([
    ...attendees.filter(isAttendanceUserId),
    ...(leadAuditorId && isAttendanceUserId(leadAuditorId) ? [leadAuditorId.toLowerCase()] : []),
  ])];
  const [persons, [schedule]] = await Promise.all([
    userIds.length ? db.select({ id: users.id, name: users.fullName, designation: users.designation, signaturePath: users.signaturePath }).from(users)
      .where(and(eq(users.organizationId, org), inArray(users.id, userIds))) : [],
    plan?.auditScheduleId ? db.select().from(auditSchedules)
      .where(and(active(auditSchedules, org), eq(auditSchedules.id, plan.auditScheduleId))) : [],
  ]);
  const scheduleData = schedule && !isProgramme(schedule) ? scheduleMeta(schedule) : {};
  const departments = !audit.projectId && scheduleData.departmentProject ? await roleDepartments(org) : [];
  const department = departments.find(item => item.id === auditDepartmentId(scheduleData.departmentProject, departments));
  const people = new Map<string, { name: string; designation: string | null; signature?: Uint8Array }>();
  for (const person of persons) {
    try {
      people.set(person.id.toLowerCase(), {
        name: person.name, designation: person.designation, signature: await readAuditPlanSignature(person.signaturePath),
      });
    } catch {
      throw new HttpError(502, "An attendee’s profile signature could not be loaded. Please retry the attendance register download.");
    }
  }
  return renderAuditAttendanceRegister({
    title: meta.title || planData.auditTitle, auditTypes: scheduleData.auditTypes?.length ? scheduleData.auditTypes : planData.auditTypes,
    auditNumber: scheduleData.auditNumber,
    start: planData.startDateTime || scheduleData.plannedStartDate || plan?.auditDate,
    end: planData.endDateTime || scheduleData.plannedEndDate || plan?.auditDate,
    location: scheduleData.location, project, department,
    attendees, leadAuditorId,
    auditTeamIds: [leadAuditorId, ...(plan?.teamMemberIds ?? []), ...(scheduleData.teamLeadIds ?? [])]
      .filter((person): person is string => !!person),
    people,
  });
}
router.get("/audits/:id/attendance-register.docx", asyncHandler(async (req, res) => {
  const id = String(req.params.id);
  const bytes = await auditAttendanceRegisterDocx(actor(req).organizationId, id);
  res.setHeader("Content-Type", ATTENDANCE_REGISTER_MIME);
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Content-Disposition", `attachment; filename="audit-attendance-register-${id}.docx"`);
  res.send(bytes);
}));
router.get("/audits/:id/report/pptx", asyncHandler(async (req, res) => {
  const bytes = await auditExecutionEmailReport(actor(req).organizationId, String(req.params.id), "pptx");
  res.setHeader("Content-Type", AUDIT_PPTX_MIME);
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Content-Disposition", `attachment; filename="audit-report-${req.params.id}.pptx"`);
  res.send(bytes);
}));

export async function auditCarEmailDocx(org: string, carId: string) {
  return renderCarWordReport(await carWordReportDataById(org, carId));
}

export async function auditChecklistEmailXlsx(orgId: string, id: string) {
  const [audit] = await db.select().from(audits).where(and(
    active(audits, orgId), eq(audits.id, id),
  )).limit(1);
  if (!audit) throw new HttpError(404, "Audit not found in the event organization");
  const areaRows = await auditAreaLabelsQuery(db, orgId);
  const labels = new Map(areaRows.map(row => [row.value, row.label]));
  const metadata = auditMeta(audit);
  const checklist = Array.isArray(audit.checklistState) ? audit.checklistState : [];
  const findings = await db.select().from(auditFindings).where(and(active(auditFindings, orgId), eq(auditFindings.auditId, id)));
  const findingByChecklistId = new Map(findings
    .map(finding => [(finding.evidence as AnyRow)?.sourceChecklistItemId, finding] as const)
    .filter(([itemId]) => typeof itemId === "string"));
  const rows = checklist.map((item: AnyRow) => ({
    ...item,
    findingDate: findingDateValue(item, findingByChecklistId.get(item.id)) ?? item.findingDate,
  }));
  return buildAuditChecklistXlsx(metadata.title || audit.referenceNumber, rows, labels);
}

export async function auditExecutionEmailReport(orgId: string, id: string, format: "pdf" | "pptx") {
  if (format === "pdf") return auditExecutionEmailPdf(orgId, id);
  const report = await consolidatedReport(orgId, id, true);
  const auditState = auditMeta(report.audit);
  const leadId = report.plan ? planMeta(report.plan).leadAuditorId : undefined;
  const directorSnapshot = auditState.qaQcDirectorSnapshot;
  const directorSignature = auditDirectorSignatureBytes(directorSnapshot);
  if (directorSnapshot && !directorSignature) throw new HttpError(409, "The saved QA/QC Director signature snapshot is invalid. Contact an administrator.");
  const signatoryIds = [...new Set([leadId, ...(auditState.reportApproval?.history ?? [])
    .map(row => row.userId)].filter((id): id is string => !!id))];
  const signatories = signatoryIds.length ? await db.select({
    id: users.id, name: users.fullName, signaturePath: users.signaturePath,
  }).from(users).where(and(eq(users.organizationId, orgId), inArray(users.id, signatoryIds))) : [];
  const signoff = auditPptxSignoff({ leadId, completedAt: auditState.closedAt,
    approval: auditState.reportApproval,
    ...(directorSnapshot ? { director: { userId: directorSnapshot.userId, name: directorSnapshot.name,
      designation: directorSnapshot.designation, capturedAt: directorSnapshot.capturedAt } } : {}),
  }, new Map(signatories.map(row => [row.id, row.name])));
  applyAuditPptxSignoff(report.sections, signoff);
  const signoffSignatures = new Map<string, Uint8Array[]>();
  if (directorSignature) signoffSignatures.set("QA/QC Director", [directorSignature]);
  const signatureCache = new Map<string, Uint8Array | undefined>();
  for (const [role, people] of [
    ["Prepared by", [signoff.prepared]], ["Reviewed by", signoff.reviewed],
    ["Approved by", signoff.approved ? [signoff.approved] : []],
  ] as const) {
    const images: Uint8Array[] = [];
    for (const person of people) {
      if (!person.userId) continue;
      const path = signatories.find(row => row.id === person.userId)?.signaturePath;
      if (!path) continue;
      try {
        if (!signatureCache.has(path)) signatureCache.set(path, await readAuditPlanSignature(path));
        const bytes = signatureCache.get(path);
        if (bytes) images.push(bytes);
      } catch { throw new HttpError(502, `Could not load the ${role.toLowerCase()} signature. Please retry the PowerPoint download.`); }
    }
    if (images.length) signoffSignatures.set(role, images);
  }
  // Use the same CAR reference, classification deadline and workflow as the register.
  const tracker = report.sections.find(s => s.key === "corrective-actions")?.tables[0];
  const reviewers = [...new Set(report.cars.map(car => carMeta(car).reviewedBy).filter((id): id is string => !!id))];
  const reviewerRows = reviewers.length ? await db.select({ id: users.id, name: users.fullName }).from(users).where(and(
    eq(users.organizationId, orgId), inArray(users.id, reviewers), isNull(users.deletedAt))) : [];
  const date = (value?: string | Date | null) => value ? formatDateInTimeZone(value, "Asia/Riyadh") : "-";
  tracker?.rows.forEach((row, i) => {
    const car = report.cars[i]!;
    const meta = carMeta(car);
    row[1] = meta.carNumber || "-";
    const finding = report.findings.find(f => f.id === car.auditFindingId);
    const item = Array.isArray(report.audit.checklistState) ? report.audit.checklistState.find((i: AnyRow) => i.id === (finding?.evidence as AnyRow)?.sourceChecklistItemId) as AnyRow | undefined : undefined;
    const due = carDueDate(item?.auditFinding || finding?.classification, findingDateValue(item, finding), car.dueDate);
    row[7] = car.extensionStatus === "approved" && car.extensionDueDate ? date(car.extensionDueDate) : due ? date(due) : "-";
    row[8] = carDto(car).status;
    row[9] = meta.reviewedAt && (meta.reviewOutcome === "accept" || car.workflowState === "closed" || car.workflowState === "accepted")
      ? `${reviewerRows.find(u => u.id === meta.reviewedBy)?.name || "-"} / ${date(meta.reviewedAt)}`
      : "Pending verification";
    row[2] = ["Not recorded", "-"].includes(row[2]!) ? report.findings.find(f => f.id === car.auditFindingId)?.classification || "-" : row[2]!;
    row[3] = car.rootCause?.trim() || "-";
    row[4] = car.correction?.trim() || "-";
    row[5] = car.correctiveAction?.trim() || "-";
    if (row[6] === "Not recorded" || row[6] === "To be mapped") row[6] = "-";
  });
  const images = new Map<string, Uint8Array>();
  for (const photo of report.sections.flatMap(s => s.photos)) {
    const file = report.evidence.find(f => f.id === photo.id)!;
    try {
      let bytes: Buffer;
      if (isRemoteStorageKey(file.storageKey)) {
        const object = await getObject(file.storageKey.replace(/^gcs:/, ""));
        if (Number(object.headers.get("content-length") ?? 0) > 20_000_000) throw new Error("Image exceeds report size limit");
        bytes = Buffer.from(await object.arrayBuffer());
      } else {
        const localKey = file.storageKey.replace(/^local:/, "");
        if (localKey !== `audit/${file.id}`) throw new Error("Unsupported legacy evidence key");
        bytes = await readFile(path.resolve(process.cwd(), "uploads", localKey.replace("/", "-")));
      }
      if (bytes.length > 20_000_000) throw new Error("Image exceeds report size limit");
      // Keep native aspect ratio; the count-based slide layout fits each image.
      images.set(photo.id, await sharp(bytes, { limitInputPixels: 16_000_000 })
        .rotate().resize({ width: 1800, height: 1400, fit: "inside", withoutEnlargement: true }).png().toBuffer());
    } catch {
      throw new HttpError(502, `Could not load photograph "${photo.fileName}". Please retry the PowerPoint download.`);
    }
  }
  const bytes = await renderConsolidatedAuditPptx({ sections: report.sections, photos: images, signoffSignatures,
    skipPriorityActions: true, reportLayout: report.pptxLayout });
  return bytes;
}

/** Email-only PDF: preserve the exact current PowerPoint report design. */
export async function auditExecutionEmailPowerPointPdf(orgId: string, id: string) {
  const pptx = await auditExecutionEmailReport(orgId, id, "pptx");
  return convertPptxToPdf(Buffer.from(pptx));
}

router.get("/audits/:id/report/pdf", asyncHandler(async (req, res) => {
  const bytes = await auditExecutionEmailPdf(actor(req).organizationId, String(req.params.id));
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Content-Disposition", `attachment; filename="audit-report-${req.params.id}.pdf"`);
  res.send(bytes);
}));

async function auditExecutionEmailPdf(orgId: string, id: string) {
  const report = await consolidatedReport(orgId, id);
  const directorSnapshot = auditMeta(report.audit).qaQcDirectorSnapshot;
  const directorSignature = auditDirectorSignatureBytes(directorSnapshot);
  if (directorSnapshot && !directorSignature) throw new HttpError(409, "The saved QA/QC Director signature snapshot is invalid. Contact an administrator.");
  const images = new Map<string, Uint8Array>();
  for (const photo of report.sections.flatMap(s => s.photos)) {
    const file = report.evidence.find(f => f.id === photo.id)!;
    try {
      let bytes: Buffer;
      if (isRemoteStorageKey(file.storageKey)) {
        const object = await getObject(file.storageKey.replace(/^gcs:/, ""));
        if (Number(object.headers.get("content-length") ?? 0) > 20_000_000) throw new Error("Image exceeds report size limit");
        bytes = Buffer.from(await object.arrayBuffer());
      } else {
        // Legacy evidence uses the same upload layout as the authenticated files route.
        const localKey = file.storageKey.replace(/^local:/, "");
        if (localKey !== `audit/${file.id}`) throw new Error("Unsupported legacy evidence key");
        bytes = await readFile(path.resolve(process.cwd(), "uploads", localKey.replace("/", "-")));
      }
      if (bytes.length > 20_000_000) throw new Error("Image exceeds report size limit");
      images.set(photo.id, await sharp(bytes, { limitInputPixels: 16_000_000 }).resize({ width: 1600, height: 1200, fit: "inside", withoutEnlargement: true }).png().toBuffer());
    } catch {
      throw new HttpError(502, `Could not load photograph "${photo.fileName}". Please retry the PDF download.`);
    }
  }
  const bytes = await renderConsolidatedAuditPdf({
    title: report.mappedAudit.title, reference: report.mappedAudit.reportNumber || report.audit.referenceNumber, sections: report.sections, photos: images,
    ...(directorSnapshot && directorSignature ? { qaQcDirector: {
      name: directorSnapshot.name, designation: directorSnapshot.designation, signature: directorSignature,
    } } : {}),
  });
  return Buffer.from(bytes);
}

router.get("/field-controls", asyncHandler(async (req, res) => {
  res.json(await readFieldControls(actor(req).organizationId, "audit"));
}));

router.use("/admin", requireAuditAdmin);
function validDirectorDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function directorAssignmentScopeWhere(scopeType: "project" | "department", scopeId: string) {
  return scopeType === "project"
    ? and(eq(auditDirectorAssignments.projectId, scopeId), isNull(auditDirectorAssignments.departmentId))
    : and(eq(auditDirectorAssignments.departmentId, scopeId), isNull(auditDirectorAssignments.projectId));
}
function directorAssignmentDto(
  row: typeof auditDirectorAssignments.$inferSelect,
  scopeName: string,
  user: { id: string; fullName: string; email: string; designation: string | null; signaturePath: string | null },
  today: string,
) {
  const scopeType = row.projectId ? "project" as const : "department" as const;
  const scopeId = row.projectId ?? row.departmentId!;
  return {
    id: row.id, scopeType, scopeId, scopeName, userId: row.userId,
    userName: user.fullName || user.email, userEmail: user.email, designation: user.designation,
    hasSignature: !!user.signaturePath, effectiveFrom: row.effectiveFrom, effectiveTo: row.effectiveTo,
    cancelledAt: row.cancelledAt,
    active: row.status === "active" && row.effectiveFrom <= today && (!row.effectiveTo || row.effectiveTo >= today),
    state: row.status === "cancelled" ? "cancelled" as const
      : row.status !== "active" || (row.effectiveTo && row.effectiveTo < today)
      ? "ended" as const
      : row.effectiveFrom > today ? "scheduled" as const : "active" as const,
  };
}
router.get("/admin/director-assignments", asyncHandler(async (req, res) => {
  const organizationId = actor(req).organizationId;
  const [allProjects, departments, allUsers, rows, settings, dateFormat] = await Promise.all([
    db.select({ id: projects.id, name: projects.name, code: projects.code, status: projects.status })
      .from(projects).where(and(eq(projects.organizationId, organizationId), isNull(projects.deletedAt))),
    roleDepartments(organizationId),
    db.select({ id: users.id, fullName: users.fullName, email: users.email, designation: users.designation,
      signaturePath: users.signaturePath, accessStatus: users.accessStatus })
      .from(users).where(and(eq(users.organizationId, organizationId), isNull(users.deletedAt))),
    db.select().from(auditDirectorAssignments).where(and(
      eq(auditDirectorAssignments.organizationId, organizationId), isNull(auditDirectorAssignments.deletedAt),
    )).orderBy(desc(auditDirectorAssignments.effectiveFrom), desc(auditDirectorAssignments.createdAt)),
    db.query.organizationSettings.findFirst({ where: eq(organizationSettings.organizationId, organizationId) }),
    organizationDateFormat(organizationId),
  ]);
  const today = organizationLocalDay(new Date(), settings?.timezone || "Asia/Riyadh");
  const projectById = new Map(allProjects.map(project => [project.id, project]));
  const departmentById = new Map(departments.map(department => [department.id, department]));
  const userById = new Map(allUsers.map(user => [user.id, user]));
  const items = rows.flatMap(row => {
    const user = userById.get(row.userId);
    if (!user) return [];
    const scope = row.projectId ? projectById.get(row.projectId) : departmentById.get(row.departmentId!);
    return [directorAssignmentDto(row, scope?.name ?? "Unavailable scope", user, today)];
  });
  res.json({
    items,
    projects: allProjects.filter(project => project.status === "active").map(({ id, name, code }) => ({ id, name, code })),
    departments: departments.map(({ id, name, code }) => ({ id, name, code })),
    users: allUsers.filter(user => user.accessStatus === "active").map(user => ({
      id: user.id, name: user.fullName || user.email, email: user.email, designation: user.designation,
      hasSignature: !!user.signaturePath,
    })),
    today,
    dateFormat,
  });
}));
router.post("/admin/director-assignments", asyncHandler(async (req, res) => {
  const input = body<Api.AuditDirectorAssignmentInput>(Api.CreateAuditDirectorAssignmentBody, req);
  const effectiveFrom = input.effectiveFrom instanceof Date
    ? input.effectiveFrom.toISOString().slice(0, 10) : String(input.effectiveFrom);
  if (!validDirectorDate(effectiveFrom)) throw new HttpError(422, "Enter a valid effective date.");
  const organizationId = actor(req).organizationId;
  const scopeType = input.scopeType;
  const scopeId = input.scopeId;
  const [settings] = await db.select({ timezone: organizationSettings.timezone }).from(organizationSettings)
    .where(eq(organizationSettings.organizationId, organizationId)).limit(1);
  const today = organizationLocalDay(new Date(), settings?.timezone || "Asia/Riyadh");
  if (effectiveFrom < today) throw new HttpError(422, "A new director assignment must start today or on a future date. Existing history is retained.");
  const [user] = await db.select().from(users).where(and(
    eq(users.id, input.userId), eq(users.organizationId, organizationId),
    eq(users.accessStatus, "active"), isNull(users.deletedAt),
  ));
  if (!user) throw new HttpError(422, "Select an active user in this organization.");
  if (!user.designation?.trim() || !user.signaturePath) {
    throw new HttpError(422, "The selected user's profile must include a designation and signature before assignment.");
  }
  try {
    await readAuditPlanSignature(user.signaturePath);
  } catch {
    throw new HttpError(422, "The selected user's signature cannot be read. Update the signature in the user's profile first.");
  }
  if (scopeType === "project") {
    await assertProjectInOrg(db, organizationId, scopeId);
  } else if (!(await roleDepartments(organizationId)).some(department => department.id === scopeId)) {
    throw new HttpError(422, "Select an active department from Department Master.");
  }
  const created = await db.transaction(async tx => {
    await tx.execute(sql`SELECT id FROM shared.organizations WHERE id = ${organizationId}::uuid FOR UPDATE`);
    const overlapping = await tx.select().from(auditDirectorAssignments).where(and(
      eq(auditDirectorAssignments.organizationId, organizationId), directorAssignmentScopeWhere(scopeType, scopeId),
      eq(auditDirectorAssignments.status, "active"), isNull(auditDirectorAssignments.deletedAt),
      or(isNull(auditDirectorAssignments.effectiveTo), gte(auditDirectorAssignments.effectiveTo, effectiveFrom)),
    )).for("update");
    const cutovers = directorAssignmentCutovers(overlapping, effectiveFrom);
    if (!cutovers.ok) throw new HttpError(409, cutovers.reason);
    for (const cutover of cutovers.cutovers) {
      await tx.update(auditDirectorAssignments).set({
        effectiveTo: cutover.effectiveTo, endedById: actor(req).id, updatedAt: new Date(),
      }).where(eq(auditDirectorAssignments.id, cutover.id));
    }
    const [row] = await tx.insert(auditDirectorAssignments).values({
      organizationId, projectId: scopeType === "project" ? scopeId : null,
      departmentId: scopeType === "department" ? scopeId : null,
      userId: input.userId, effectiveFrom, createdById: actor(req).id,
    }).returning();
    return row!;
  });
  await auditLog(req, "assign", "audit_director_assignment", created.id, undefined, created);
  res.status(201).json(directorAssignmentDto(created, scopeType === "project"
    ? (await db.select({ name: projects.name }).from(projects).where(eq(projects.id, scopeId)))[0]?.name ?? "Unavailable scope"
    : (await roleDepartments(organizationId)).find(department => department.id === scopeId)?.name ?? "Unavailable scope",
  user, today));
}));
router.post("/admin/director-assignments/bulk", asyncHandler(async (req, res) => {
  const input = body<Api.AuditDirectorAssignmentBulkInput>(Api.CreateAuditDirectorAssignmentsBulkBody, req);
  const effectiveFrom = input.effectiveFrom instanceof Date
    ? input.effectiveFrom.toISOString().slice(0, 10) : String(input.effectiveFrom);
  if (!validDirectorDate(effectiveFrom)) throw new HttpError(422, "Enter a valid effective date.");
  const normalizedScopes = normalizeBulkDirectorScopes(input.scopes);
  if (normalizedScopes.length === 0) throw new HttpError(422, "Select at least one project or department.");
  const organizationId = actor(req).organizationId;
  const [settings] = await db.select({ timezone: organizationSettings.timezone }).from(organizationSettings)
    .where(eq(organizationSettings.organizationId, organizationId)).limit(1);
  const today = organizationLocalDay(new Date(), settings?.timezone || "Asia/Riyadh");
  if (effectiveFrom < today) {
    throw new HttpError(422, "A new director assignment must start today or on a future date. Existing history is retained.");
  }
  const [user] = await db.select().from(users).where(and(
    eq(users.id, input.userId), eq(users.organizationId, organizationId),
    eq(users.accessStatus, "active"), isNull(users.deletedAt),
  ));
  if (!user) throw new HttpError(422, "Select an active user in this organization.");
  if (!user.designation?.trim() || !user.signaturePath) {
    throw new HttpError(422, "The selected user's profile must include a designation and signature before assignment.");
  }
  try {
    await readAuditPlanSignature(user.signaturePath);
  } catch {
    throw new HttpError(422, "The selected user's signature cannot be read. Update the signature in the user's profile first.");
  }
  const projectIds = normalizedScopes.filter(scope => scope.scopeType === "project").map(scope => scope.scopeId);
  const departmentIds = normalizedScopes.filter(scope => scope.scopeType === "department").map(scope => scope.scopeId);
  const [projectRows, allDepartments] = await Promise.all([
    projectIds.length > 0
      ? db.select({ id: projects.id, name: projects.name }).from(projects).where(and(
        inArray(projects.id, projectIds), eq(projects.organizationId, organizationId),
        eq(projects.status, "active"), isNull(projects.deletedAt),
      ))
      : Promise.resolve([]),
    departmentIds.length > 0 ? roleDepartments(organizationId) : Promise.resolve([]),
  ]);
  const projectById = new Map(projectRows.map(project => [project.id, project]));
  if (projectById.size !== projectIds.length) {
    throw new HttpError(422, "Every selected project must be active and belong to this organization.");
  }
  const departmentById = new Map(allDepartments.map(department => [department.id, department]));
  if (departmentIds.some(id => !departmentById.has(id))) {
    throw new HttpError(422, "Every selected department must be active in Department Master.");
  }
  const resolvedScopes = normalizedScopes.map(scope => ({
    ...scope,
    scopeName: scope.scopeType === "project"
      ? projectById.get(scope.scopeId)!.name
      : departmentById.get(scope.scopeId)!.name,
  }));
  const scopeNameByKey = new Map(resolvedScopes.map(scope => [directorScopeKey(scope.scopeType, scope.scopeId), scope.scopeName]));

  const created = await db.transaction(async tx => {
    await tx.execute(sql`SELECT id FROM shared.organizations WHERE id = ${organizationId}::uuid FOR UPDATE`);
    const scopeFilters = [];
    if (projectIds.length > 0) {
      scopeFilters.push(and(inArray(auditDirectorAssignments.projectId, projectIds), isNull(auditDirectorAssignments.departmentId)));
    }
    if (departmentIds.length > 0) {
      scopeFilters.push(and(inArray(auditDirectorAssignments.departmentId, departmentIds), isNull(auditDirectorAssignments.projectId)));
    }
    const overlappingRows = await tx.select().from(auditDirectorAssignments).where(and(
      eq(auditDirectorAssignments.organizationId, organizationId),
      scopeFilters.length === 1 ? scopeFilters[0] : or(...scopeFilters),
      eq(auditDirectorAssignments.status, "active"), isNull(auditDirectorAssignments.deletedAt),
      or(isNull(auditDirectorAssignments.effectiveTo), gte(auditDirectorAssignments.effectiveTo, effectiveFrom)),
    )).for("update");
    const overlapping: ScopedExistingDirectorAssignment[] = overlappingRows.map(row => ({
      id: row.id,
      effectiveFrom: row.effectiveFrom,
      scopeType: row.projectId ? "project" : "department",
      scopeId: row.projectId ?? row.departmentId!,
    }));
    const plan = planBulkDirectorAssignments(resolvedScopes, overlapping, effectiveFrom);
    if (!plan.ok) throw new HttpError(409, plan.reason);
    for (const cutover of plan.cutovers) {
      await tx.update(auditDirectorAssignments).set({
        effectiveTo: cutover.effectiveTo, endedById: actor(req).id, updatedAt: new Date(),
      }).where(eq(auditDirectorAssignments.id, cutover.id));
    }
    const rows = await tx.insert(auditDirectorAssignments).values(resolvedScopes.map(scope => ({
      organizationId,
      projectId: scope.scopeType === "project" ? scope.scopeId : null,
      departmentId: scope.scopeType === "department" ? scope.scopeId : null,
      userId: input.userId,
      effectiveFrom,
      createdById: actor(req).id,
    }))).returning();
    return rows;
  });
  for (const row of created) {
    await auditLog(req, "assign", "audit_director_assignment", row.id, undefined, row);
  }
  const items = created.map(row => {
    const scopeType = row.projectId ? "project" as const : "department" as const;
    const scopeId = row.projectId ?? row.departmentId!;
    return directorAssignmentDto(row, scopeNameByKey.get(directorScopeKey(scopeType, scopeId)) ?? "Unavailable scope", user, today);
  });
  res.status(201).json({ items, createdCount: items.length });
}));
router.post("/admin/director-assignments/:id/end", asyncHandler(async (req, res) => {
  const input = body<Api.AuditDirectorAssignmentEndInput>(Api.EndAuditDirectorAssignmentBody, req);
  const effectiveTo = input.effectiveTo instanceof Date
    ? input.effectiveTo.toISOString().slice(0, 10) : String(input.effectiveTo);
  if (!validDirectorDate(effectiveTo)) throw new HttpError(422, "Enter a valid end date.");
  const organizationId = actor(req).organizationId;
  const result = await db.transaction(async tx => {
    await tx.execute(sql`SELECT id FROM shared.organizations WHERE id = ${organizationId}::uuid FOR UPDATE`);
    const [before] = await tx.select().from(auditDirectorAssignments).where(and(
      eq(auditDirectorAssignments.id, String(req.params.id)), eq(auditDirectorAssignments.organizationId, organizationId),
      isNull(auditDirectorAssignments.deletedAt),
    )).for("update");
    if (!before) throw new HttpError(404, "Director assignment not found.");
    if (before.status !== "active") throw new HttpError(409, "This director assignment has already ended.");
    const [settings] = await tx.select({ timezone: organizationSettings.timezone }).from(organizationSettings)
      .where(eq(organizationSettings.organizationId, organizationId)).limit(1);
    const today = organizationLocalDay(new Date(), settings?.timezone || "Asia/Riyadh");
    const cancelScheduled = before.effectiveFrom > today && effectiveTo >= today && effectiveTo < before.effectiveFrom;
    if (effectiveTo < before.effectiveFrom && !cancelScheduled) {
      throw new HttpError(422, "The end date cannot be earlier than the assignment start date.");
    }
    if (before.effectiveTo && effectiveTo > before.effectiveTo) {
      throw new HttpError(422, "The end date cannot extend an assignment that was already closed.");
    }
    const [row] = await tx.update(auditDirectorAssignments).set({
      effectiveTo: cancelScheduled ? null : effectiveTo,
      cancelledAt: cancelScheduled ? effectiveTo : null,
      ...(cancelScheduled ? { status: "cancelled" } : {}),
      endedById: actor(req).id, updatedAt: new Date(),
    }).where(eq(auditDirectorAssignments.id, before.id)).returning();
    return { before, row: row! };
  });
  await auditLog(req, "end", "audit_director_assignment", result.row.id, result.before, result.row);
  const [project] = result.row.projectId
    ? await db.select({ name: projects.name }).from(projects).where(eq(projects.id, result.row.projectId)) : [];
  const department = result.row.departmentId ? (await roleDepartments(organizationId)).find(item => item.id === result.row.departmentId) : undefined;
  const [user] = await db.select({ id: users.id, fullName: users.fullName, email: users.email,
    designation: users.designation, signaturePath: users.signaturePath }).from(users).where(eq(users.id, result.row.userId));
  const [settings] = await db.select({ timezone: organizationSettings.timezone }).from(organizationSettings)
    .where(eq(organizationSettings.organizationId, organizationId)).limit(1);
  res.json(directorAssignmentDto(result.row, project?.name ?? department?.name ?? "Unavailable scope",
    user ?? { id: result.row.userId, fullName: "Unavailable user", email: "", designation: null, signaturePath: null },
    organizationLocalDay(new Date(), settings?.timezone || "Asia/Riyadh")));
}));
async function auditPlanNumberSources(req: Request) {
  const scope = await getAppAdminScope(req, "audit");
  if (!scope) throw new HttpError(403, "Audit administrator access is required");
  const org = actor(req).organizationId;
  const projectRows = await db.select().from(projects).where(and(active(projects, org),
    scope.unrestricted ? undefined : inArray(projects.id, scope.projectIds)));
  const departmentRows = scope.unrestricted ? await getPlanNumberDepartments(db, org) : [];
  return [
    ...projectRows.map(project => ({ key: `project:${project.id}`, kind: "project" as const, label: project.name,
      sourceValue: auditProjectNumberSourceValue(project.customFields) })),
    ...departmentRows.map(value => ({ key: `department:${value.id}`, kind: "department" as const, label: value.label,
      sourceValue: auditDepartmentNumberSourceValue(value.metadata) })),
  ];
}
router.get("/admin/plan-numbering", asyncHandler(async (req, res) => {
  const sources = await auditPlanNumberSources(req);
  const state = await readPlanNumberState(actor(req).organizationId);
  res.json(Api.GetAuditPlanNumberingResponse.parse({ ...state, sources,
    ranges: Object.fromEntries(sources.filter(source => state.ranges[source.key]).map(source => [source.key, state.ranges[source.key]])) }));
}));
router.put("/admin/plan-numbering", asyncHandler(async (req, res) => {
  const pattern = body<PlanNumberPattern>(Api.UpdateAuditPlanNumberingBody, req);
  const before = await readPlanNumberState(actor(req).organizationId);
  const saved = await savePlanNumbering(actor(req).organizationId, pattern);
  await auditLog(req, "update_plan_numbering", "audit_plan_numbering", actor(req).organizationId, before.pattern, saved.pattern);
  res.json(Api.UpdateAuditPlanNumberingResponse.parse(saved.pattern));
}));
router.put("/admin/plan-numbering/ranges", asyncHandler(async (req, res) => {
  const range = body<{ scope: string; lastNumber: number }>(Api.UpdateAuditPlanNumberRangeBody, req);
  if (!(await auditPlanNumberSources(req)).some(source => source.key === range.scope)) throw new HttpError(404, "Project or department is not available in your Audit administration scope");
  const before = await readPlanNumberState(actor(req).organizationId);
  const saved = await savePlanNumbering(actor(req).organizationId, undefined, range);
  await auditLog(req, "maintain_plan_number_range", "audit_plan_numbering", range.scope.split(":")[1],
    { scope: range.scope, lastNumber: before.ranges[range.scope]?.continuous ?? 0 },
    { scope: range.scope, lastNumber: saved.ranges[range.scope]?.continuous });
  res.json({ saved: true });
}));
router.get("/admin/report-numbering", asyncHandler(async (req, res) => {
  const sources = await auditPlanNumberSources(req);
  const state = await readReportNumberState(actor(req).organizationId);
  res.json(Api.GetAuditReportNumberingResponse.parse({ ...state, sources,
    ranges: Object.fromEntries(sources.filter(source => state.ranges[source.key]).map(source => [source.key, state.ranges[source.key]])) }));
}));
router.get("/admin/finding-numbering", asyncHandler(async (req, res) => {
  const sources = await auditPlanNumberSources(req);
  const state = await readFindingNumberState(actor(req).organizationId);
  const allowed = new Set(sources.map(source => source.key));
  res.json(Api.GetAuditFindingNumberingResponse.parse({
    ...state, findingTypes: numberedFindingTypes, sources,
    ranges: Object.fromEntries(Object.entries(state.ranges).map(([type, ranges]) => [
      type, Object.fromEntries(Object.entries(ranges).filter(([scope]) => allowed.has(scope))),
    ])),
  }));
}));
router.get("/admin/car-numbering", asyncHandler(async (req, res) => {
  const sources = await auditPlanNumberSources(req);
  const state = await readCarNumberState(actor(req).organizationId);
  res.json(Api.GetAuditCarNumberingResponse.parse({ ...state, sources,
    ranges: Object.fromEntries(sources.filter(source => state.ranges[source.key]).map(source => [source.key, state.ranges[source.key]])) }));
}));
router.put("/admin/car-numbering", asyncHandler(async (req, res) => {
  const pattern = body<PlanNumberPattern>(Api.UpdateAuditCarNumberingBody, req);
  const before = await readCarNumberState(actor(req).organizationId);
  const saved = await saveCarNumbering(actor(req).organizationId, pattern);
  await auditLog(req, "update_car_numbering", "audit_car_numbering", actor(req).organizationId, before.pattern, saved.pattern);
  res.json(Api.UpdateAuditCarNumberingResponse.parse(saved.pattern));
}));
router.put("/admin/car-numbering/ranges", asyncHandler(async (req, res) => {
  const range = body<CarNumberRange>(Api.UpdateAuditCarNumberRangeBody, req);
  if (!(await auditPlanNumberSources(req)).some(source => source.key === range.scope)) throw new HttpError(404, "Project or department is not available in your Audit administration scope");
  const before = await readCarNumberState(actor(req).organizationId);
  const saved = await saveCarNumbering(actor(req).organizationId, undefined, range);
  await auditLog(req, "maintain_car_number_range", "audit_car_numbering", range.scope.split(":")[1],
    { ...range, lastNumber: before.ranges[range.scope]?.continuous ?? 0 },
    { ...range, lastNumber: saved.ranges[range.scope]?.continuous ?? 0 });
  res.json(Api.UpdateAuditCarNumberRangeResponse.parse({ saved: true }));
}));
router.put("/admin/finding-numbering", asyncHandler(async (req, res) => {
  const pattern = body<FindingNumberPattern>(Api.UpdateAuditFindingNumberingBody, req);
  const before = await readFindingNumberState(actor(req).organizationId);
  const saved = await saveFindingNumbering(actor(req).organizationId, pattern);
  await auditLog(req, "update_finding_numbering", "audit_finding_numbering", actor(req).organizationId, before.pattern, saved.pattern);
  res.json(Api.UpdateAuditFindingNumberingResponse.parse(saved.pattern));
}));
router.put("/admin/finding-numbering/ranges", asyncHandler(async (req, res) => {
  const range = body<FindingNumberRange>(Api.UpdateAuditFindingNumberRangeBody, req);
  if (!(await auditPlanNumberSources(req)).some(source => source.key === range.scope)) throw new HttpError(404, "Project or department is not available in your Audit administration scope");
  const before = await readFindingNumberState(actor(req).organizationId);
  const saved = await saveFindingNumbering(actor(req).organizationId, undefined, range);
  await auditLog(req, "maintain_finding_number_range", "audit_finding_numbering", range.scope.split(":")[1],
    { ...range, lastNumber: before.ranges[range.findingType]?.[range.scope]?.continuous ?? 0 },
    { ...range, lastNumber: saved.ranges[range.findingType]?.[range.scope]?.continuous ?? 0 });
  res.json(Api.UpdateAuditFindingNumberRangeResponse.parse({ saved: true }));
}));
router.put("/admin/report-numbering", asyncHandler(async (req, res) => {
  const pattern = body<PlanNumberPattern>(Api.UpdateAuditReportNumberingBody, req);
  const before = await readReportNumberState(actor(req).organizationId);
  const saved = await saveReportNumbering(actor(req).organizationId, pattern);
  await auditLog(req, "update_report_numbering", "audit_report_numbering", actor(req).organizationId, before.pattern, saved.pattern);
  res.json(Api.UpdateAuditReportNumberingResponse.parse(saved.pattern));
}));
router.put("/admin/report-numbering/ranges", asyncHandler(async (req, res) => {
  const range = body<{ scope: string; lastNumber: number }>(Api.UpdateAuditReportNumberRangeBody, req);
  if (!(await auditPlanNumberSources(req)).some(source => source.key === range.scope)) throw new HttpError(404, "Project or department is not available in your Audit administration scope");
  const before = await readReportNumberState(actor(req).organizationId);
  const saved = await saveReportNumbering(actor(req).organizationId, undefined, range);
  await auditLog(req, "maintain_report_number_range", "audit_report_numbering", range.scope.split(":")[1],
    { scope: range.scope, lastNumber: before.ranges[range.scope]?.continuous ?? 0 },
    { scope: range.scope, lastNumber: saved.ranges[range.scope]?.continuous });
  res.json({ saved: true });
}));
router.get("/admin/schedule-numbering", asyncHandler(async (req, res) => {
  res.json(await getScheduleNumbering(actor(req).organizationId));
}));
router.put("/admin/schedule-numbering", asyncHandler(async (req, res) => {
  const config = body<ScheduleNumbering>(Api.UpdateAuditScheduleNumberingBody, req);
  for (const range of [config.qaqcReference, config.auditNumber]) {
    if (!Number.isInteger(range.start) || !Number.isInteger(range.end) || range.end < range.start || !range.prefix.trim()) {
      throw new HttpError(422, "Use a prefix and a valid whole-number range from 1 to 999");
    }
  }
  if (config.qaqcReference.start !== 1) throw new HttpError(422, "QA/QC Reference must always start at 001");
  const saved = await db.transaction(async tx => {
    const { settings } = await lockScheduleNumbering(tx, actor(req).organizationId);
    const map = { ...(settings.documentNumbering as Record<string, unknown> ?? {}), audit_schedule_fields: config };
    await tx.update(organizationSettings).set({ documentNumbering: map as unknown as typeof settings.documentNumbering, updatedAt: new Date() })
      .where(eq(organizationSettings.id, settings.id));
    return config;
  });
  await auditLog(req, "update_schedule_numbering", "organization_settings", actor(req).organizationId, undefined, saved);
  res.json(saved);
}));
router.get("/admin/field-controls", asyncHandler(async (req, res) => {
  res.json(await readFieldControls(actor(req).organizationId, "audit"));
}));
router.put("/admin/field-controls", asyncHandler(async (req, res) => {
  const data = body<FieldControlsMatrix>(Api.UpdateAuditAdminFieldControlsBody, req);
  assertKnownFieldControlKeys("audit", data);
  const before = await writeFieldControls(actor(req).organizationId, "audit", data);
  await auditLog(req, "update", "field_controls", actor(req).organizationId, before, data);
  res.json(data);
}));
async function auditRoleResponse(role: AnyRow) {
  const permissions = await db.select({ key: auditPermissions.key, name: auditPermissions.label })
    .from(auditWorkspaceRolePermissions)
    .innerJoin(auditPermissions, eq(auditWorkspaceRolePermissions.permissionId, auditPermissions.id))
    .where(and(
      eq(auditWorkspaceRolePermissions.organizationId, role.organizationId),
      eq(auditWorkspaceRolePermissions.workspaceRoleId, role.id),
      isNull(auditWorkspaceRolePermissions.deletedAt),
      isNull(auditPermissions.deletedAt),
    ));
  return { id: role.id, name: role.name, description: role.description, roleAuthorizationLevel: role.roleAuthorizationLevel, permissions, active: role.status === "active", systemDefault: role.isSystem };
}
function auditRoleAuthorizationLevel(data: AnyRow): number | null {
  const catalog = new Set(auditModulePermissionCatalog.map(permission => permission.key));
  if (data.permissions.some((permission: { key: string }) => permission.key.startsWith("audit.") && !catalog.has(permission.key))) {
    throw new HttpError(422, "Unsupported Audit module permission");
  }
  if (!data.permissions.some((permission: { key: string }) =>
    ["approve_reject", "schedules.approve_reject", "audit.schedules.approve_reject", "audit.audits.approve_reject", "audit.cars.approve_reject"].includes(permission.key))) return null;
  if (!data.permissions.some((permission: { key: string }) =>
    ["schedules.approve_reject", "audit.schedules.approve_reject", "audit.audits.approve_reject", "audit.cars.approve_reject"].includes(permission.key))) {
    throw new HttpError(422, "Select at least one approval module: Schedules / Programme, Audit Reports or Corrective Action Reports.");
  }
  const level = data.roleAuthorizationLevel;
  if (!Number.isInteger(level) || level < 1 || level > 2147483647) {
    throw new HttpError(422, "Approval Level must be a positive whole number when Approve / reject is selected");
  }
  return level;
}
async function syncAuditRolePermissions(req: Request, roleId: string, requested: Array<{ key: string; name: string }>) {
  const catalog = new Map(auditModulePermissionCatalog.map(permission => [permission.key, permission.name]));
  if (requested.some(permission => permission.key.startsWith("audit.") && !catalog.has(permission.key))) {
    throw new HttpError(422, "Unsupported Audit module permission");
  }
  const organizationId = actor(req).organizationId;
  await db.update(auditWorkspaceRolePermissions)
    .set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(and(
      eq(auditWorkspaceRolePermissions.organizationId, organizationId),
      eq(auditWorkspaceRolePermissions.workspaceRoleId, roleId),
      isNull(auditWorkspaceRolePermissions.deletedAt),
    ));
  const uniquePermissions = [...new Map(requested.map((permission) => [permission.key, permission])).values()];
  for (const requestedPermission of uniquePermissions) {
    let [permission] = await db.select().from(auditPermissions).where(and(
      eq(auditPermissions.organizationId, organizationId),
      eq(auditPermissions.key, requestedPermission.key),
      isNull(auditPermissions.deletedAt),
    )).limit(1);
    if (!permission) {
      [permission] = await db.insert(auditPermissions).values({
        organizationId,
        key: requestedPermission.key,
        label: catalog.get(requestedPermission.key) ?? requestedPermission.name,
        category: "audit",
      }).returning();
    }
    await db.insert(auditWorkspaceRolePermissions).values({ organizationId, workspaceRoleId: roleId, permissionId: permission.id });
  }
}
router.get("/admin/roles", asyncHandler(async (req, res) => {
  await backfillLegacyApprovalLevels(actor(req).organizationId);
  const { page, limit, offset } = pagination(req); const where = active(auditWorkspaceRoles, actor(req).organizationId);
  const [rows, [{ count }]] = await Promise.all([
    db.select().from(auditWorkspaceRoles).where(where).orderBy(asc(auditWorkspaceRoles.name)).limit(limit).offset(offset),
    db.select({ count: sql<number>`count(*)` }).from(auditWorkspaceRoles).where(where),
  ]);
  res.json(paginated(await Promise.all(rows.map(auditRoleResponse)), Number(count), page, limit));
}));
router.post("/admin/roles", asyncHandler(async (req, res) => {
  const data = body<AnyRow>(Api.CreateAuditRoleBody, req);
  const roleAuthorizationLevel = auditRoleAuthorizationLevel(data);
  try {
    const [row] = await db.insert(auditWorkspaceRoles).values({ id: data.id, organizationId: actor(req).organizationId, name: data.name, description: data.description, roleAuthorizationLevel, isSystem: data.systemDefault ?? false, status: data.active ? "active" : "inactive" }).returning();
    await syncAuditRolePermissions(req, row.id, data.permissions);
    await auditLog(req, "create", "workspace_role", row.id, undefined, row); res.status(201).json(await auditRoleResponse(row));
  } catch (error: any) { if (error?.code === "23505") throw new HttpError(409, "Role name already exists"); throw error; }
}));
router.put("/admin/roles/:id", asyncHandler(async (req, res) => {
  const data = body<AnyRow>(Api.UpdateAuditRoleBody, req);
  const roleAuthorizationLevel = auditRoleAuthorizationLevel(data);
  const [before] = await db.select().from(auditWorkspaceRoles).where(and(active(auditWorkspaceRoles, actor(req).organizationId), eq(auditWorkspaceRoles.id, String(req.params.id))));
  if (!before) throw new HttpError(404, "Role not found");
  const [row] = await db.update(auditWorkspaceRoles).set({ name: data.name, description: data.description, roleAuthorizationLevel, status: data.active ? "active" : "inactive", updatedAt: new Date() }).where(eq(auditWorkspaceRoles.id, before.id)).returning();
  await syncAuditRolePermissions(req, row.id, data.permissions);
  await auditLog(req, "update", "workspace_role", row.id, before, row); res.json(await auditRoleResponse(row));
}));
router.get("/admin/users", asyncHandler(async (req, res) => {
  const { page, limit, offset } = pagination(req); const where = and(eq(users.organizationId, actor(req).organizationId), isNull(users.deletedAt));
  const [allRows, allAssignments, availablePlatformRoles, searchableRoles] = await Promise.all([
    db.select().from(users).where(where).orderBy(asc(users.username), asc(users.id)),
    db.select().from(auditUserWorkspaceRoles).where(and(eq(auditUserWorkspaceRoles.organizationId, actor(req).organizationId), isNull(auditUserWorkspaceRoles.deletedAt))),
    db.select({ id: platformRoles.id, name: platformRoles.name }).from(platformRoles).where(and(eq(platformRoles.organizationId, actor(req).organizationId), isNull(platformRoles.deletedAt))),
    db.select({ id: auditWorkspaceRoles.id, name: auditWorkspaceRoles.name }).from(auditWorkspaceRoles).where(and(eq(auditWorkspaceRoles.organizationId, actor(req).organizationId), isNull(auditWorkspaceRoles.deletedAt))),
  ]);
  const visibleRows = searchAdminUsers(req, await visibleAdminUsers(req, allRows, allAssignments), allAssignments, searchableRoles);
  const rows = visibleRows.slice(offset, offset + limit);
  const assignments = rows.length ? await db.select().from(auditUserWorkspaceRoles).where(and(eq(auditUserWorkspaceRoles.organizationId, actor(req).organizationId), inArray(auditUserWorkspaceRoles.userId, rows.map((x) => x.id)), isNull(auditUserWorkspaceRoles.deletedAt))) : [];
  const visibleAssignments = assignments.filter((assignment) => canManageAssignmentScope(req, assignment.projectIds, assignment.businessUnitIds, assignment.departmentIds));
  const roles = visibleAssignments.length ? await db.select().from(auditWorkspaceRoles).where(inArray(auditWorkspaceRoles.id, visibleAssignments.map((x) => x.workspaceRoleId))) : [];
  res.json(paginated(rows.map((x) => ({
    id: x.id, username: x.username, fullName: x.fullName, email: x.email, designation: x.designation,
    signatureUrl: x.signaturePath ? `/api/audit/admin/users/${x.id}/signature` : null,
    platformRole: availablePlatformRoles.find((role) => role.id === x.platformRoleId)?.name ?? "Employee",
    workspaceRoles: roles.filter((role) => visibleAssignments.some((a) => a.userId === x.id && a.workspaceRoleId === role.id)).map((role) => {
      const assignment = visibleAssignments.find((a) => a.userId === x.id && a.workspaceRoleId === role.id)!;
      return { id: role.id, name: role.name, description: role.description, permissions: [], active: role.status === "active", systemDefault: role.isSystem, scopeType: assignment.departmentIds?.length ? "department" as const : assignment.projectIds?.length ? "project" as const : "organization" as const, scopeIds: assignment.departmentIds?.length ? assignment.departmentIds : assignment.projectIds ?? [] };
    }),
    status: x.accessStatus === "active" ? "Active" : x.accessStatus === "deactivated" ? "Deactivated" : "Not Requested", lastAccessAt: x.lastAccessAt,
  })), visibleRows.length, page, limit));
}));
router.put("/admin/users/:userId/profile", requireAuditAdmin, asyncHandler(async (req, res) => {
  const data = body<AnyRow>(Api.UpdateLessonsUserProfileBody, req);
  const [target] = await db.select().from(users).where(and(
    eq(users.id, String(req.params.userId)), eq(users.organizationId, actor(req).organizationId), isNull(users.deletedAt),
  )).limit(1);
  if (!target) throw new HttpError(404, "User not found");
  await assertAuditUserManagementScope(req, target.id);
  let signaturePath = target.signaturePath;
  if (data.signatureDataUrl) {
    if (data.signatureDataUrl.length > 720 * 1024) throw new HttpError(422, "Signature image exceeds the 512KB limit");
    const match = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(data.signatureDataUrl);
    if (!match) throw new HttpError(422, "Signature must be a PNG, JPEG or WebP image");
    if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(match[2]!)) {
      throw new HttpError(422, "Signature image must contain valid base64 data");
    }
    const bytes = Buffer.from(match[2]!, "base64");
    if (bytes.length > 512 * 1024) throw new HttpError(422, "Signature image exceeds the 512KB limit");
    if (!bytes.length || bytes.toString("base64") !== match[2]) throw new HttpError(422, "Signature image must contain valid base64 data");
    await validateSignatureImage(bytes, match[1]!);
    signaturePath = toStorageKey(await storeObject(`qms360/signatures/${target.id}`, bytes, match[1]!));
  } else if (data.signatureDataUrl === null) {
    signaturePath = null;
  }
  const [row] = await db.update(users).set({
    designation: data.designation === undefined ? target.designation : (data.designation?.trim() || null),
    signaturePath, updatedAt: new Date(),
  }).where(eq(users.id, target.id)).returning();
  await auditLog(req, "update", "user_profile", row!.id,
    { designation: target.designation, hasSignature: Boolean(target.signaturePath) },
    { designation: row!.designation, hasSignature: Boolean(row!.signaturePath) });
  res.json({ id: row!.id, designation: row!.designation, signatureUrl: row!.signaturePath ? `/api/audit/admin/users/${row!.id}/signature` : null });
}));
router.get("/admin/users/:userId/signature", requireAuditAdmin, asyncHandler(async (req, res) => {
  const [target] = await db.select({ signaturePath: users.signaturePath }).from(users).where(and(
    eq(users.id, String(req.params.userId)), eq(users.organizationId, actor(req).organizationId), isNull(users.deletedAt),
  )).limit(1);
  if (!target) throw new HttpError(404, "User not found");
  await assertAuditUserManagementScope(req, String(req.params.userId));
  if (!target.signaturePath) throw new HttpError(404, "Signature not found");
  const signaturePath = target.signaturePath;
  const object = await getObject(signaturePath.startsWith("gcs:") ? signaturePath.slice(4) : signaturePath);
  res.setHeader("content-type", object.headers.get("content-type") ?? "image/png");
  res.setHeader("cache-control", "private, max-age=60");
  const { Readable } = await import("node:stream");
  Readable.fromWeb(object.body as any).pipe(res);
}));
router.post("/admin/users/:userId/roles", asyncHandler(async (req, res) => {
  const data = body<AnyRow>(Api.AssignAuditUserRoleBody, req);
  const [user, role] = await Promise.all([
    db.select().from(users).where(and(eq(users.id, String(req.params.userId)), eq(users.organizationId, actor(req).organizationId), isNull(users.deletedAt))).then((x) => x[0]),
    db.select().from(auditWorkspaceRoles).where(and(eq(auditWorkspaceRoles.id, data.roleId), active(auditWorkspaceRoles, actor(req).organizationId))).then((x) => x[0]),
  ]);
  if (!user || !role) throw new HttpError(404, !user ? "User not found" : "Role not found");
  const [existing] = await db.select().from(auditUserWorkspaceRoles).where(and(eq(auditUserWorkspaceRoles.userId, user.id), eq(auditUserWorkspaceRoles.workspaceRoleId, role.id), isNull(auditUserWorkspaceRoles.deletedAt)));
  if (data.scopeType === "business_unit") throw new HttpError(422, "Business-unit scope is not supported; choose organization or project");
  const values = { organizationId: actor(req).organizationId, userId: user.id, workspaceRoleId: role.id, projectIds: data.scopeType === "project" ? await assertProjectScopeInOrg(db, actor(req).organizationId, data.scopeIds) : [], businessUnitIds: [], status: "active", updatedAt: new Date() };
  const departmentIds = data.scopeType === "department" ? await validateRoleDepartments(actor(req).organizationId, data.scopeIds) : [];
  const scopedValues = { ...values, departmentIds };
  if (existing) assertCanManageAssignmentScope(req, existing.projectIds, existing.businessUnitIds, existing.departmentIds);
  assertCanManageAssignmentScope(req, values.projectIds, values.businessUnitIds, departmentIds);
  const row = await db.transaction(async tx => {
    const [assigned] = existing
      ? await tx.update(auditUserWorkspaceRoles).set(scopedValues).where(eq(auditUserWorkspaceRoles.id, existing.id)).returning()
      : await tx.insert(auditUserWorkspaceRoles).values(scopedValues).returning();
    return assigned;
  });
  await auditLog(req, "assign_role", "user_workspace_role", row.id, existing, row); res.json(row);
}));
router.delete("/admin/users/:userId/roles/:id", asyncHandler(async (req, res) => {
  const userId = String(req.params.userId);
  const roleId = String(req.params.id);
  const [user, assignment] = await Promise.all([
    db.select().from(users).where(and(eq(users.id, userId), eq(users.organizationId, actor(req).organizationId), isNull(users.deletedAt))).then((x) => x[0]),
    db.select().from(auditUserWorkspaceRoles).where(and(eq(auditUserWorkspaceRoles.organizationId, actor(req).organizationId), eq(auditUserWorkspaceRoles.userId, userId), eq(auditUserWorkspaceRoles.workspaceRoleId, roleId), isNull(auditUserWorkspaceRoles.deletedAt))).then((x) => x[0]),
  ]);
  if (!user || !assignment) throw new HttpError(404, "Role assignment not found");
  assertCanManageAssignmentScope(req, assignment.projectIds, assignment.businessUnitIds, assignment.departmentIds);
  const now = new Date();
  await db.update(auditUserWorkspaceRoles).set({ deletedAt: now, status: "deleted", updatedAt: now }).where(eq(auditUserWorkspaceRoles.id, assignment.id));
  const remaining = await db.select({ id: auditUserWorkspaceRoles.id }).from(auditUserWorkspaceRoles).where(and(eq(auditUserWorkspaceRoles.organizationId, actor(req).organizationId), eq(auditUserWorkspaceRoles.userId, userId), isNull(auditUserWorkspaceRoles.deletedAt))).limit(1);
  if (!remaining.length) await db.update(applicationAccess).set({ canOpenAudit: false, updatedAt: now }).where(and(eq(applicationAccess.organizationId, actor(req).organizationId), eq(applicationAccess.username, user.username), isNull(applicationAccess.deletedAt)));
  await auditLog(req, "remove_role", "user_workspace_role", assignment.id, assignment, { userId, roleId });
  res.status(204).end();
}));

router.get("/admin/access-queue", asyncHandler(async (req, res) => {
  const { page, limit } = pagination(req);
  res.json(paginated([], 0, page, limit));
}));
router.post("/admin/access-queue/:id/decision", asyncHandler(async (req, res) => {
  res.status(410).json({ error: "Separate application approval is no longer required. Manage access through active role assignments." });
}));
const delegationDto = (x: AnyRow, peopleById = new Map<string, AnyRow>()) => {
  const personFields = (prefix: "delegator" | "delegate", userId: string) => {
    const person = peopleById.get(userId);
    return {
      [`${prefix}FullName`]: person?.fullName ?? null,
      [`${prefix}Username`]: person?.username ?? null,
      [`${prefix}Email`]: person?.email ?? null,
      [`${prefix}UserStatus`]: person
        ? person.accessStatus === "active" && !person.deletedAt ? "active" : "deactivated"
        : "unavailable",
    };
  };
  return ({
    id: x.id, delegatorId: x.delegatorId, delegateId: x.delegateId,
    ...personFields("delegator", x.delegatorId), ...personFields("delegate", x.delegateId),
    scope: typeof x.scope?.scope === "string" ? x.scope.scope : "audit",
    approvalTypes: x.scope?.approvalTypes ?? [], startDate: x.startsAt, endDate: x.endsAt,
    projectId: x.scope?.projectId ?? null, taskCount: x.scope?.tasks?.length ?? 0,
    status: x.status === "revoked" ? "revoked" : x.endsAt < new Date() ? "expired" : x.startsAt > new Date() ? "pending" : "active", revokedAt: x.deletedAt,
  });
};
function adminDelegationScopeCondition(scope: Awaited<ReturnType<typeof getAppAdminScope>>) {
  if (!scope) return sql`false`;
  if (scope.unrestricted) return undefined;
  const conditions = [];
  if (scope.projectIds.length) {
    conditions.push(inArray(sql<string>`${auditDelegations.scope}->>'projectId'`, scope.projectIds));
  }
  if (scope.allDepartmentsAllowed) {
    conditions.push(sql`${auditDelegations.scope}->>'departmentId' is not null`);
  } else if (scope.departmentIds?.length) {
    conditions.push(inArray(sql<string>`${auditDelegations.scope}->>'departmentId'`, scope.departmentIds));
  }
  return conditions.length ? or(...conditions) : sql`false`;
}

router.get("/admin/delegations", asyncHandler(async (req, res) => {
  const { page, limit, offset } = pagination(req);
  const scope = await getAppAdminScope(req, "audit");
  const where = and(active(auditDelegations, actor(req).organizationId), adminDelegationScopeCondition(scope));
  const [rows, [{ count }]] = await Promise.all([
    db.select().from(auditDelegations).where(where).orderBy(desc(auditDelegations.createdAt)).limit(limit).offset(offset),
    db.select({ count: sql<number>`count(*)` }).from(auditDelegations).where(where),
  ]);
  const userIds = [...new Set(rows.flatMap((row) => [row.delegatorId, row.delegateId]))];
  const people = userIds.length
    ? await db.select({
        id: users.id,
        fullName: users.fullName,
        username: users.username,
        email: users.email,
        accessStatus: users.accessStatus,
        deletedAt: users.deletedAt,
      }).from(users).where(and(eq(users.organizationId, actor(req).organizationId), inArray(users.id, userIds)))
    : [];
  const peopleById = new Map(people.map((person) => [person.id, person]));
  res.json(paginated(rows.map((row) => delegationDto(row, peopleById)), Number(count), page, limit));
}));
const delegationUuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

async function auditDelegationEligibleUsers(org: string, target: DelegationTarget) {
  if (!hasDelegationTarget(target)) return [];
  const rows = await db.select({
    id: users.id,
    name: users.fullName,
    email: users.email,
    projectIds: auditUserWorkspaceRoles.projectIds,
    departmentIds: auditUserWorkspaceRoles.departmentIds,
    businessUnitIds: auditUserWorkspaceRoles.businessUnitIds,
  }).from(users)
    .innerJoin(auditUserWorkspaceRoles, and(eq(auditUserWorkspaceRoles.userId, users.id), active(auditUserWorkspaceRoles, org), eq(auditUserWorkspaceRoles.status, "active")))
    .innerJoin(auditWorkspaceRoles, and(eq(auditWorkspaceRoles.id, auditUserWorkspaceRoles.workspaceRoleId), active(auditWorkspaceRoles, org), eq(auditWorkspaceRoles.status, "active")))
    .where(and(active(users, org), eq(users.accessStatus, "active")));
  const byId = new Map<string, { id: string; name: string; email: string | null }>();
  for (const row of rows) {
    const orgWide = !row.projectIds?.length && !row.departmentIds?.length && !row.businessUnitIds?.length;
    const matches = orgWide
      || (target.projectId ? Boolean(row.projectIds?.includes(target.projectId)) : false)
      || (target.departmentId ? Boolean(row.departmentIds?.includes(target.departmentId)) : false);
    if (matches && !byId.has(row.id)) {
      byId.set(row.id, { id: row.id, name: row.name, email: row.email });
    }
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}

async function pendingScopedAuditDelegationTasks(req: Request, rawTarget: DelegationTarget, delegatorId: string, delegateId: string) {
  const projectId = rawTarget.projectId?.trim() || null;
  const departmentId = rawTarget.departmentId?.trim() || null;
  if (Boolean(projectId) === Boolean(departmentId))
    throw new HttpError(422, "Select either a project or a department and two different Audit users.");
  const targetId = (projectId ?? departmentId)!;
  if (![targetId, delegatorId, delegateId].every(id => delegationUuid.test(id)) || delegatorId === delegateId)
    throw new HttpError(422, `Select a ${projectId ? "project" : "department"} and two different Audit users.`);
  const target: DelegationTarget = projectId ? { projectId, departmentId: null } : { projectId: null, departmentId };
  const org = actor(req).organizationId;
  const adminScope = await getAppAdminScope(req, "audit");
  const adminAllowed = Boolean(adminScope) && (projectId
    ? adminScope!.unrestricted || adminScope!.projectIds.includes(projectId)
    : adminScope!.unrestricted || adminScope!.allDepartmentsAllowed === true || Boolean(adminScope!.departmentIds?.includes(departmentId!)));
  if (!adminAllowed)
    throw new HttpError(403, `You can only delegate work in ${projectId ? "projects" : "departments"} you administer.`);
  const [targetRow, eligibleUsers] = await Promise.all([
    projectId
      ? db.select({ id: projects.id }).from(projects).where(and(active(projects, org), eq(projects.status, "active"), eq(projects.id, projectId))).then(r => r[0])
      : roleDepartments(org).then(list => list.find(d => d.id === departmentId)),
    auditDelegationEligibleUsers(org, target),
  ]);
  const eligibleIds = new Set(eligibleUsers.map(u => u.id));
  if (!targetRow || !eligibleIds.has(delegatorId) || !eligibleIds.has(delegateId))
    throw new HttpError(422, `Select an active ${projectId ? "project" : "department"} and active Audit users with access to it.`);
  const [principal, delegate] = await Promise.all([requestForAuditDelegator(req, delegatorId), requestForAuditDelegator(req, delegateId)]);
  if (!principal || !delegate) return [];
  const pending = (await collectAuditMyActions(principal, true)).filter(item =>
    (projectId ? item.delegationProjectId === projectId : item.delegationDepartmentId === departmentId)
    && item.delegationStage && item.delegationExcludedUserId !== delegateId);
  const eligibility = await Promise.all(pending.map(item => delegateScopeCoversTask(delegate, target, item)));
  return pending.filter((_, index) => eligibility[index]);
}

router.get("/admin/delegation-options", asyncHandler(async (req, res) => {
  const org = actor(req).organizationId;
  const scope = await getAppAdminScope(req, "audit");
  if (!scope) throw new HttpError(403, "Audit administrator access is required.");
  const projectId = typeof req.query.projectId === "string" && delegationUuid.test(req.query.projectId.trim()) ? req.query.projectId.trim() : null;
  const departmentId = !projectId && typeof req.query.departmentId === "string" && delegationUuid.test(req.query.departmentId.trim()) ? req.query.departmentId.trim() : null;
  const [lovTypes, projectRows, allDepartments] = await Promise.all([
    getLovValues(db, org, "Audit Type"),
    db.select({ id: projects.id, name: projects.name }).from(projects).where(and(active(projects, org), eq(projects.status, "active"),
      scope.unrestricted ? undefined : inArray(projects.id, scope.projectIds))).orderBy(asc(projects.name)),
    roleDepartments(org),
  ]);
  const auditTypes = lovTypes.length
    ? lovTypes.map(item => ({
        value: item.value,
        label: item.label,
        isProcessAudit: item.value === PROCESS_AUDIT_TYPE || item.label === PROCESS_AUDIT_TYPE,
      }))
    : [
        { value: PRODUCT_AUDIT_TYPE, label: PRODUCT_AUDIT_TYPE, isProcessAudit: false },
        { value: PROCESS_AUDIT_TYPE, label: PROCESS_AUDIT_TYPE, isProcessAudit: true },
      ];
  const departmentRows = allDepartments
    .filter(dept => scope.unrestricted || scope.allDepartmentsAllowed === true || Boolean(scope.departmentIds?.includes(dept.id)))
    .map(dept => ({ id: dept.id, name: dept.name }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  const allowedProjectId = projectId && projectRows.some(p => p.id === projectId) ? projectId : null;
  const allowedDepartmentId = departmentId && departmentRows.some(d => d.id === departmentId) ? departmentId : null;
  const eligibleUsers = (allowedProjectId || allowedDepartmentId)
    ? await auditDelegationEligibleUsers(org, { projectId: allowedProjectId, departmentId: allowedDepartmentId })
    : [];
  res.json({ auditTypes, projects: projectRows, departments: departmentRows, users: eligibleUsers });
}));
router.get("/admin/delegation-pending-tasks", asyncHandler(async (req, res) => {
  const tasks = await pendingScopedAuditDelegationTasks(
    req,
    {
      projectId: typeof req.query.projectId === "string" ? req.query.projectId : null,
      departmentId: typeof req.query.departmentId === "string" ? req.query.departmentId : null,
    },
    String(req.query.delegatorId ?? ""),
    String(req.query.delegateId ?? ""),
  );
  res.json(tasks.map(item => ({ key: delegationKey(item), title: item.title, action: item.action })));
}));
router.post("/admin/delegations", asyncHandler(async (req, res) => {
  const data = body<{ auditType?: string; projectId?: string; departmentId?: string; delegatorId: string; delegateId: string; taskKeys: string[]; startDate: string; endDate: string }>(Api.CreateAuditDelegationBody, req);
  const { auditType, projectId, departmentId, delegatorId, delegateId } = data;
  const pending = await pendingScopedAuditDelegationTasks(req, { projectId, departmentId }, delegatorId, delegateId);
  const selected = pending.filter(item => data.taskKeys.includes(delegationKey(item)));
  if (!selected.length || selected.length !== data.taskKeys.length) throw new HttpError(409, "One or more selected tasks are no longer eligible. Reload the pending task list.");
  const startsAt = new Date(`${data.startDate}T00:00:00.000Z`), endsAt = new Date(`${data.endDate}T23:59:59.999Z`);
  if (![startsAt, endsAt].every(value => Number.isFinite(value.valueOf())) || startsAt.toISOString().slice(0, 10) !== data.startDate
      || endsAt.toISOString().slice(0, 10) !== data.endDate || endsAt < startsAt || endsAt < new Date())
    throw new HttpError(422, "Enter valid dates with expiry on or after the start and not in the past.");
  const [row] = await db.insert(auditDelegations).values({ organizationId: actor(req).organizationId, delegatorId, delegateId, startsAt, endsAt,
    scope: {
      scope: `${selected.length} selected Audit task${selected.length === 1 ? "" : "s"}`,
      ...(auditType ? { auditType } : {}),
      ...(projectId ? { projectId } : {}),
      ...(departmentId ? { departmentId } : {}),
      tasks: selected.map(item => ({ key: delegationKey(item), stage: item.delegationStage })),
    },
    status: startsAt > new Date() ? "pending" : "active" }).returning();
  await auditLog(req, "create", "delegation", row.id, undefined, row); res.status(201).json(delegationDto(row));
}));
router.delete("/admin/delegations/:id", asyncHandler(async (req, res) => {
  const scope = await getAppAdminScope(req, "audit");
  const [row] = await db.update(auditDelegations).set({ deletedAt: new Date(), status: "revoked", updatedAt: new Date() })
    .where(and(active(auditDelegations, actor(req).organizationId), eq(auditDelegations.id, String(req.params.id)),
      adminDelegationScopeCondition(scope))).returning();
  if (!row) throw new HttpError(404, "Delegation not found"); await auditLog(req, "revoke", "delegation", row.id, row); res.status(204).end();
}));
const ruleDto = (x: AnyRow, staffed?: Set<string>) => {
  const recipientRoles = (x.configuration?.recipientRoles ?? String(x.recipientRole ?? "").split(",").map((v: string) => v.trim()).filter(Boolean)) as string[];
  const ccRecipientRoles = Array.isArray(x.configuration?.ccRecipientRoles) ? x.configuration.ccRecipientRoles.filter((name: unknown): name is string => typeof name === "string") : [];
  return {
    id: x.id, triggerType: x.triggerKey, priority: x.priority, level: x.configuration?.level ?? null,
    slaWorkingDays: x.slaWorkingDays, recipientRoles, ccRecipientRoles,
    unstaffedRoles: staffed ? recipientRoles.filter((n) => !staffed.has(n)) : undefined,
    unstaffedCcRoles: staffed ? ccRecipientRoles.filter((n: string) => !staffed.has(n)) : undefined,
    repeatCadenceDays: x.repeatCadenceDays ?? 1, enabled: x.status === "active",
  };
};
// Open/resolved escalation instances for dashboard surfacing — mirrors the
// lessons module's GET /lessons/escalations shape (EscalationSummary).
router.get("/escalations", asyncHandler(async (req, res) => {
  const { page, limit, offset } = pagination(req);
  const findingScope = await getAuthorizedProjectScope(req, "audit", { module: "findings", action: "select" });
  const carScope = await getAuthorizedProjectScope(req, "audit", { module: "cars", action: "select" });
  const findingIds = findingScope.unrestricted ? [] : await db.select({ id: auditFindings.id }).from(auditFindings)
    .innerJoin(audits, eq(auditFindings.auditId, audits.id))
    .where(and(
      eq(auditFindings.organizationId, actor(req).organizationId),
      eq(audits.organizationId, actor(req).organizationId),
      await auditProjectCondition(req, findingScope),
      isNull(auditFindings.deletedAt),
      isNull(audits.deletedAt),
    ));
  const carFindingIds = carScope.unrestricted ? [] : await db.select({ id: auditFindings.id }).from(auditFindings)
    .innerJoin(audits, eq(auditFindings.auditId, audits.id))
    .where(and(
      eq(auditFindings.organizationId, actor(req).organizationId),
      eq(audits.organizationId, actor(req).organizationId),
      await auditProjectCondition(req, carScope),
      isNull(auditFindings.deletedAt),
      isNull(audits.deletedAt),
    ));
  const carIds = carScope.unrestricted ? [] : await db.select({ id: correctiveActionReports.id }).from(correctiveActionReports).where(and(
    eq(correctiveActionReports.organizationId, actor(req).organizationId),
    inArray(correctiveActionReports.auditFindingId, carFindingIds.map((row) => row.id)),
    isNull(correctiveActionReports.deletedAt),
  ));
  const where = and(
    eq(auditEscalationInstances.organizationId, actor(req).organizationId),
    isNull(auditEscalationInstances.deletedAt),
    or(
      findingScope.unrestricted
        ? eq(auditEscalationInstances.recordType, "audit_finding")
        : and(eq(auditEscalationInstances.recordType, "audit_finding"), inArray(auditEscalationInstances.recordId, findingIds.map((row) => row.id))),
      carScope.unrestricted
        ? eq(auditEscalationInstances.recordType, "corrective_action")
        : and(eq(auditEscalationInstances.recordType, "corrective_action"), inArray(auditEscalationInstances.recordId, carIds.map((row) => row.id))),
    ),
  );
  const [rows, count, rules] = await Promise.all([
    db.select().from(auditEscalationInstances).where(where).orderBy(desc(auditEscalationInstances.startedAt)).limit(limit).offset(offset),
    db.select({ count: sql<number>`count(*)` }).from(auditEscalationInstances).where(where),
    db.select().from(auditEscalationRules).where(active(auditEscalationRules, actor(req).organizationId)),
  ]);
  res.json(paginated(rows.map((row) => {
    const rule = rules.find((r) => r.id === row.ruleId);
    return { id: row.id, recordType: row.recordType, recordId: row.recordId, priority: rule?.priority ?? "P1", level: row.currentLevel ?? String((rule?.configuration as any)?.level ?? "P1"), dueAt: row.breachedAt ?? new Date(row.startedAt.getTime() + (rule?.slaWorkingDays ?? 0) * 86400000), status: row.status, lastNotifiedAt: row.breachedAt };
  }), Number(count[0]?.count ?? 0), page, limit));
}));
router.get("/admin/escalation-rules", asyncHandler(async (req, res) => {
  const [rows, staffed] = await Promise.all([
    db.select().from(auditEscalationRules).where(active(auditEscalationRules, actor(req).organizationId)).orderBy(asc(auditEscalationRules.priority)),
    staffedRoleNames(actor(req).organizationId, auditWorkspaceRoles, auditUserWorkspaceRoles),
  ]);
  res.json(paginated(rows.map((r) => ruleDto(r, staffed)), rows.length, 1, Math.max(1, rows.length)));
}));
router.put("/admin/escalation-rules", asyncHandler(async (req, res) => {
  const data = body<AnyRow[]>(Api.UpdateAuditEscalationRulesBody, req);
  const before = await db.select().from(auditEscalationRules).where(active(auditEscalationRules, actor(req).organizationId));
  await db.update(auditEscalationRules).set({ deletedAt: new Date(), updatedAt: new Date() }).where(active(auditEscalationRules, actor(req).organizationId));
  const rows = data.length ? await db.insert(auditEscalationRules).values(data.map((x) => ({
    id: x.id, organizationId: actor(req).organizationId, triggerKey: x.triggerType, priority: x.priority,
    slaWorkingDays: x.slaWorkingDays, recipientRole: x.recipientRoles[0] ?? "Quality Manager",
    repeatCadenceDays: x.repeatCadenceDays, configuration: { level: x.level, recipientRoles: x.recipientRoles, ccRecipientRoles: x.ccRecipientRoles ?? [] },
    status: x.enabled ? "active" : "inactive",
  }))).returning() : [];
  await auditLog(req, "replace", "escalation_rules", rows[0]?.id ?? actor(req).id, { rules: before }, { rules: rows });
  res.json(paginated(rows.map((x) => ruleDto(x)), rows.length, 1, Math.max(1, rows.length)));
}));
router.get("/admin/audit-log", asyncHandler(async (req, res) => {
  const { page, limit, offset } = pagination(req);
  const clauses: any[] = [eq(auditAuditLogEntries.organizationId, actor(req).organizationId)];
  if (req.query.actorId) clauses.push(eq(auditAuditLogEntries.actorId, String(req.query.actorId)));
  if (req.query.action) clauses.push(eq(auditAuditLogEntries.action, String(req.query.action)));
  if (req.query.from) clauses.push(gte(auditAuditLogEntries.createdAt, new Date(String(req.query.from))));
  if (req.query.to) clauses.push(lte(auditAuditLogEntries.createdAt, new Date(String(req.query.to))));
  const where = and(...clauses);
  const [rows, [{ count }]] = await Promise.all([
    db.select().from(auditAuditLogEntries).where(where).orderBy(desc(auditAuditLogEntries.createdAt)).limit(limit).offset(offset),
    db.select({ count: sql<number>`count(*)` }).from(auditAuditLogEntries).where(where),
  ]);
  res.json(paginated(rows.map((x) => ({ id: x.id, actorId: x.actorId ?? actor(req).id, delegatedForId: (x.after as AnyRow)?._delegatedForId ?? null, action: x.action, entityType: x.entityType, entityId: x.entityId ?? x.id, before: x.before, after: x.after, ipAddress: (x.after as AnyRow)?._requestIp ?? null, occurredAt: x.createdAt })), Number(count), page, limit));
}));
const templateDto = (x: AnyRow) => ({
  id: x.id, key: x.key, subject: x.subject, body: x.bodyTemplate,
  channels: [x.channel], mergeFields: [], enabled: x.enabled,
});
router.get("/admin/notification-templates", asyncHandler(async (req, res) => {
  const { page, limit, offset } = pagination(req); const where = active(auditNotificationTemplates, actor(req).organizationId);
  const [rows, [{ count }]] = await Promise.all([
    db.select().from(auditNotificationTemplates).where(where).orderBy(asc(auditNotificationTemplates.name)).limit(limit).offset(offset),
    db.select({ count: sql<number>`count(*)` }).from(auditNotificationTemplates).where(where),
  ]); res.json(paginated(rows.map(templateDto), Number(count), page, limit));
}));
router.put("/admin/notification-templates/:id", asyncHandler(async (req, res) => {
  const data = body<AnyRow>(Api.UpdateAuditNotificationTemplateBody, req);
  const [before] = await db.select().from(auditNotificationTemplates).where(and(active(auditNotificationTemplates, actor(req).organizationId), eq(auditNotificationTemplates.id, String(req.params.id))));
  if (!before) throw new HttpError(404, "Notification template not found");
  const supportedChannel = data.channels.find((x: string) => x === "in_app" || x === "email") ?? "in_app";
  const [row] = await db.update(auditNotificationTemplates).set({ key: data.key, subject: data.subject, bodyTemplate: data.body, channel: supportedChannel, enabled: data.enabled, updatedAt: new Date() }).where(eq(auditNotificationTemplates.id, before.id)).returning();
  await auditLog(req, "update", "notification_template", row.id, before, row); res.json(templateDto(row));
}));

router.get("/notifications", asyncHandler(async (req, res) => {
  const { page, limit } = pagination(req);
  const rows = await listNotifications(db, "audit", actor(req).organizationId, actor(req).id);
  res.json(paginated(rows.slice((page - 1) * limit, page * limit).map((x) => ({ id: x.id, type: "audit", title: x.title, message: x.body, critical: false, read: Boolean(x.readAt), recordType: x.recordType, recordId: x.recordId, createdAt: x.createdAt, readAt: x.readAt })), rows.length, page, limit));
}));
router.post("/notifications/:id/read", asyncHandler(async (req, res) => {
  const [row] = await db.update(auditNotifications).set({ readAt: new Date(), updatedAt: new Date() }).where(and(active(auditNotifications, actor(req).organizationId), eq(auditNotifications.id, String(req.params.id)), eq(auditNotifications.recipientId, actor(req).id))).returning();
  if (!row) throw new HttpError(404, "Notification not found"); res.status(204).end();
}));

export default router;
