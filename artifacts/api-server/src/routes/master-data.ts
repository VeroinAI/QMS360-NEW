import { Router, type IRouter } from "express";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  CreateMasterDataGroupBody,
  CreateMasterDataGroupResponse,
  CreateMasterDataValueBody,
  CreateMasterDataValueResponse,
  GetMasterDataLovResponse,
  ListMasterDataResponse,
  ListMasterDataRolesResponse,
  UpdateMasterDataGroupBody,
  UpdateMasterDataGroupResponse,
  UpdateMasterDataValueBody,
  UpdateMasterDataValueResponse,
} from "@workspace/api-zod";
import { db, masterDataGroups, masterDataValues } from "@workspace/db";
import { requireAdmin, requireAuth } from "../middlewares/auth";
import { asyncHandler, HttpError, writeAuditLog } from "../lib/workspace";
import { masterDataGroupCodeAliases } from "../lib/lov";
import { masterDataMetadata, masterDataRoleOptions } from "../lib/master-data-roles";
import { activityAuditTypeValidationError } from "../lib/activity-audit-type-validation";
import { checklistQuestionValidationError } from "../lib/checklist-question-validation";

const router: IRouter = Router();
router.use(requireAuth);

type Group = typeof masterDataGroups.$inferSelect;
type Value = typeof masterDataValues.$inferSelect;

const isAuditChecklistGroupCode = (code: string) =>
  ["audit_checklist_groups", "audit checklist group master"].includes(code.trim().toLowerCase());
const isAuditChecklistQuestionCode = (code: string) =>
  ["audit_checklist_questions", "audit checklist question master"].includes(code.trim().toLowerCase());

async function ensureAuditChecklistGroupMaster(organizationId: string) {
  const [existing] = await db.select({ id: masterDataGroups.id }).from(masterDataGroups).where(and(
    eq(masterDataGroups.organizationId, organizationId),
    inArray(sql<string>`lower(${masterDataGroups.code})`, ["audit_checklist_groups", "audit checklist group master"]),
    isNull(masterDataGroups.deletedAt),
  )).limit(1);
  if (existing) return;
  await db.insert(masterDataGroups).values({
    organizationId,
    code: "audit_checklist_groups",
    name: "Audit Checklist Group Master",
    description: "Audit checklist groups mapped to Audit Types",
    appScope: "audit",
    isSystem: true,
    sortOrder: 13,
  }).onConflictDoNothing();
}

async function ensureAuditChecklistQuestionMaster(organizationId: string) {
  const [existing] = await db.select({ id: masterDataGroups.id }).from(masterDataGroups).where(and(
    eq(masterDataGroups.organizationId, organizationId),
    inArray(sql<string>`lower(${masterDataGroups.code})`, ["audit_checklist_questions", "audit checklist question master"]),
    isNull(masterDataGroups.deletedAt),
  )).limit(1);
  if (existing) return;
  await db.insert(masterDataGroups).values({
    organizationId,
    code: "audit_checklist_questions",
    name: "Audit Checklist Question Master",
    description: "Audit checklist questions mapped to Checklist Groups and Audit Areas",
    appScope: "audit",
    isSystem: true,
    sortOrder: 14,
  }).onConflictDoNothing();
}

async function validateChecklistQuestion(
  organizationId: string,
  groupCode: string,
  metadata: Record<string, unknown>,
  fields: { value?: string; label?: string; sortOrder?: number },
) {
  if (!isAuditChecklistQuestionCode(groupCode)) return;
  const [checklistGroupRows, auditAreaRows] = await Promise.all([
    db.select({ value: masterDataValues.value }).from(masterDataValues)
      .innerJoin(masterDataGroups, eq(masterDataGroups.id, masterDataValues.groupId))
      .where(and(
        eq(masterDataGroups.organizationId, organizationId),
        inArray(sql<string>`lower(${masterDataGroups.code})`, ["audit_checklist_groups", "audit checklist group master"]),
        eq(masterDataGroups.status, "active"),
        isNull(masterDataGroups.deletedAt),
        eq(masterDataValues.organizationId, organizationId),
        eq(masterDataValues.active, true),
        eq(masterDataValues.status, "active"),
        isNull(masterDataValues.deletedAt),
      )),
    db.select({ value: masterDataValues.value }).from(masterDataValues)
      .innerJoin(masterDataGroups, eq(masterDataGroups.id, masterDataValues.groupId))
      .where(and(
        eq(masterDataGroups.organizationId, organizationId),
        inArray(sql<string>`lower(${masterDataGroups.code})`, ["audit area", "audit_areas", "audit_area"]),
        eq(masterDataGroups.status, "active"),
        isNull(masterDataGroups.deletedAt),
        eq(masterDataValues.organizationId, organizationId),
        eq(masterDataValues.active, true),
        eq(masterDataValues.status, "active"),
        isNull(masterDataValues.deletedAt),
      )),
  ]);
  const validationError = checklistQuestionValidationError({
    questionNo: fields.value,
    checklistGroupCode: metadata.checklistGroupCode,
    auditArea: metadata.auditArea,
    section: metadata.section,
    clauseRef: metadata.clauseRef,
    questionText: typeof metadata.questionText === "string" ? metadata.questionText : fields.label,
    sequence: fields.sortOrder,
  }, checklistGroupRows.map((row) => row.value), auditAreaRows.map((row) => row.value));
  if (validationError) throw new HttpError(422, validationError);
}

async function validateActivityAuditTypes(
  organizationId: string,
  groupCode: string,
  metadata: Record<string, unknown>,
  fields?: { value?: string; label?: string },
) {
  const isActivity = groupCode.trim().toLowerCase() === "activities";
  const isChecklistGroup = isAuditChecklistGroupCode(groupCode);
  if (!isActivity && !isChecklistGroup) return;
  if (isChecklistGroup && fields) {
    if (fields.value !== undefined && !fields.value.trim()) {
      throw new HttpError(422, "Group Code is required");
    }
    if (fields.label !== undefined && !fields.label.trim()) {
      throw new HttpError(422, "Checklist Group is required");
    }
  }
  const typeRows = await db.select({ value: masterDataValues.value }).from(masterDataValues)
    .innerJoin(masterDataGroups, eq(masterDataGroups.id, masterDataValues.groupId))
    .where(and(
      eq(masterDataGroups.organizationId, organizationId),
      sql`lower(${masterDataGroups.code}) = 'audit_types'`,
      eq(masterDataGroups.status, "active"),
      isNull(masterDataGroups.deletedAt),
      eq(masterDataValues.organizationId, organizationId),
      eq(masterDataValues.active, true),
      eq(masterDataValues.status, "active"),
      isNull(masterDataValues.deletedAt),
    ));
  const validationError = activityAuditTypeValidationError(
    metadata.auditTypeValues,
    typeRows.map(row => row.value),
    isChecklistGroup ? "Checklist Group" : "Activity",
  );
  if (validationError) throw new HttpError(422, validationError);
}

function valueResponse(row: Value) {
  return {
    id: row.id,
    groupId: row.groupId,
    value: row.value,
    label: row.label,
    sortOrder: row.sortOrder,
    active: row.active,
    metadata: row.metadata,
  };
}

const compareNatural = (a: string, b: string) =>
  a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
const compareGroupCode = (a: { value: string; label: string }, b: { value: string; label: string }) =>
  compareNatural(a.value, b.value) || compareNatural(a.label, b.label);
const checklistGroupCodeOf = (row: { metadata?: Record<string, unknown> | null }) =>
  typeof row.metadata?.checklistGroupCode === "string" ? row.metadata.checklistGroupCode : "";
const compareChecklistQuestion = (
  a: { value: string; label: string; sortOrder: number; metadata?: Record<string, unknown> | null },
  b: { value: string; label: string; sortOrder: number; metadata?: Record<string, unknown> | null },
) =>
  compareNatural(checklistGroupCodeOf(a), checklistGroupCodeOf(b))
  || compareNatural(a.value, b.value)
  || (a.sortOrder - b.sortOrder);

function groupResponse(row: Group, values: Value[]) {
  const groupValues = values.filter((value) => value.groupId === row.id);
  if (isAuditChecklistGroupCode(row.code)) groupValues.sort(compareGroupCode);
  else if (isAuditChecklistQuestionCode(row.code)) groupValues.sort(compareChecklistQuestion);
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    description: row.description,
    appScope: row.appScope as "global" | "qaqc" | "lessons" | "audit",
    isSystem: row.isSystem,
    sortOrder: row.sortOrder,
    values: groupValues.map(valueResponse),
  };
}

async function auditAll(input: {
  organizationId: string;
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  ipAddress?: string;
}) {
  await Promise.all([
    writeAuditLog(db, "qaqc", input),
    writeAuditLog(db, "lessons", input),
    writeAuditLog(db, "audit", input),
  ]);
}

router.get("/platform/master-data", requireAdmin, asyncHandler(async (req, res) => {
  const organizationId = req.currentUser!.organizationId;
  await Promise.all([
    ensureAuditChecklistGroupMaster(organizationId),
    ensureAuditChecklistQuestionMaster(organizationId),
  ]);
  const [groups, values] = await Promise.all([
    db.select().from(masterDataGroups).where(and(
      eq(masterDataGroups.organizationId, organizationId),
      isNull(masterDataGroups.deletedAt),
    )).orderBy(asc(masterDataGroups.sortOrder), asc(masterDataGroups.name)),
    db.select().from(masterDataValues).where(and(
      eq(masterDataValues.organizationId, organizationId),
      isNull(masterDataValues.deletedAt),
    )).orderBy(asc(masterDataValues.sortOrder), asc(masterDataValues.label)),
  ]);
  res.json(ListMasterDataResponse.parse({
    items: groups.map((group) => groupResponse(group, values)),
    total: groups.length,
  }));
}));

router.get("/platform/master-data/roles", requireAdmin, asyncHandler(async (req, res) => {
  res.json(ListMasterDataRolesResponse.parse({ items: await masterDataRoleOptions(req.currentUser!.organizationId) }));
}));
router.get("/platform/master-data/lov/:code", asyncHandler(async (req, res) => {
  const organizationId = req.currentUser!.organizationId;
  const requestedCode = String(req.params.code);
  const aliases = masterDataGroupCodeAliases(requestedCode);
  const groups = await db.select().from(masterDataGroups).where(and(
    eq(masterDataGroups.organizationId, organizationId),
    inArray(sql<string>`lower(${masterDataGroups.code})`, aliases),
    isNull(masterDataGroups.deletedAt),
  ));
  const group = aliases
    .map((alias) => groups.find((candidate) => candidate.code.toLowerCase() === alias))
    .find(Boolean);
  if (!group) throw new HttpError(404, "Master data group not found");
  const values = await db.select().from(masterDataValues).where(and(
    eq(masterDataValues.organizationId, organizationId),
    eq(masterDataValues.groupId, group.id),
    eq(masterDataValues.active, true),
    isNull(masterDataValues.deletedAt),
  )).orderBy(asc(masterDataValues.sortOrder), asc(masterDataValues.label));
  if (isAuditChecklistGroupCode(group.code)) values.sort(compareGroupCode);
  else if (isAuditChecklistQuestionCode(group.code)) values.sort(compareChecklistQuestion);
  res.json(GetMasterDataLovResponse.parse({
    code: group.code,
    values: values.map(({ value, label, sortOrder, metadata }) => ({ value, label, sortOrder, metadata })),
  }));
}));

router.post("/platform/master-data/groups", requireAdmin, asyncHandler(async (req, res) => {
  const parsed = CreateMasterDataGroupBody.safeParse(req.body);
  if (!parsed.success) throw new HttpError(422, parsed.error.issues[0]?.message ?? "Invalid master data group");
  const user = req.currentUser!;
  const [duplicate] = await db.select({ id: masterDataGroups.id }).from(masterDataGroups).where(and(
    eq(masterDataGroups.organizationId, user.organizationId),
    eq(masterDataGroups.code, parsed.data.code),
    isNull(masterDataGroups.deletedAt),
  )).limit(1);
  if (duplicate) throw new HttpError(409, "Master data group code already exists");
  const [created] = await db.insert(masterDataGroups).values({
    organizationId: user.organizationId,
    ...parsed.data,
  }).returning();
  await auditAll({
    organizationId: user.organizationId, actorId: user.id, action: "create",
    entityType: "master_data_group", entityId: created!.id, after: created!, ipAddress: req.ip,
  });
  res.status(201).json(CreateMasterDataGroupResponse.parse(groupResponse(created!, [])));
}));

router.put("/platform/master-data/groups/:id", requireAdmin, asyncHandler(async (req, res) => {
  const parsed = UpdateMasterDataGroupBody.safeParse(req.body);
  if (!parsed.success) throw new HttpError(422, parsed.error.issues[0]?.message ?? "Invalid master data group");
  const user = req.currentUser!;
  const [before] = await db.select().from(masterDataGroups).where(and(
    eq(masterDataGroups.id, String(req.params.id)),
    eq(masterDataGroups.organizationId, user.organizationId),
    isNull(masterDataGroups.deletedAt),
  )).limit(1);
  if (!before) throw new HttpError(404, "Master data group not found");
  const [updated] = await db.update(masterDataGroups).set({ ...parsed.data, updatedAt: new Date() })
    .where(and(
      eq(masterDataGroups.id, before.id),
      eq(masterDataGroups.organizationId, user.organizationId),
    )).returning();
  const values = await db.select().from(masterDataValues).where(and(
    eq(masterDataValues.organizationId, user.organizationId),
    eq(masterDataValues.groupId, before.id),
    isNull(masterDataValues.deletedAt),
  )).orderBy(asc(masterDataValues.sortOrder), asc(masterDataValues.label));
  await auditAll({
    organizationId: user.organizationId, actorId: user.id, action: "update",
    entityType: "master_data_group", entityId: before.id, before, after: updated!, ipAddress: req.ip,
  });
  res.json(UpdateMasterDataGroupResponse.parse(groupResponse(updated!, values)));
}));

router.delete("/platform/master-data/groups/:id", requireAdmin, asyncHandler(async (req, res) => {
  const user = req.currentUser!;
  const [before] = await db.select().from(masterDataGroups).where(and(
    eq(masterDataGroups.id, String(req.params.id)),
    eq(masterDataGroups.organizationId, user.organizationId),
    isNull(masterDataGroups.deletedAt),
  )).limit(1);
  if (!before) throw new HttpError(404, "Master data group not found");
  if (before.isSystem) throw new HttpError(409, "System master data groups cannot be deleted");
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.update(masterDataValues).set({ deletedAt: now, status: "deleted", updatedAt: now })
      .where(and(
        eq(masterDataValues.organizationId, user.organizationId),
        eq(masterDataValues.groupId, before.id),
        isNull(masterDataValues.deletedAt),
      ));
    await tx.update(masterDataGroups).set({ deletedAt: now, status: "deleted", updatedAt: now })
      .where(and(
        eq(masterDataGroups.id, before.id),
        eq(masterDataGroups.organizationId, user.organizationId),
      ));
  });
  await auditAll({
    organizationId: user.organizationId, actorId: user.id, action: "delete",
    entityType: "master_data_group", entityId: before.id, before, ipAddress: req.ip,
  });
  res.status(204).send();
}));

router.post("/platform/master-data/groups/:groupId/values", requireAdmin, asyncHandler(async (req, res) => {
  const parsed = CreateMasterDataValueBody.safeParse(req.body);
  if (!parsed.success) throw new HttpError(422, parsed.error.issues[0]?.message ?? "Invalid master data value");
  const user = req.currentUser!;
  const [group] = await db.select({
    id: masterDataGroups.id, appScope: masterDataGroups.appScope, code: masterDataGroups.code,
  }).from(masterDataGroups).where(and(
    eq(masterDataGroups.id, String(req.params.groupId)),
    eq(masterDataGroups.organizationId, user.organizationId),
    isNull(masterDataGroups.deletedAt),
  )).limit(1);
  if (!group) throw new HttpError(404, "Master data group not found");
  const metadata = await masterDataMetadata(user.organizationId, group.appScope, parsed.data.metadata);
  await validateActivityAuditTypes(user.organizationId, group.code, metadata, {
    value: parsed.data.value,
    label: parsed.data.label ?? "",
  });
  await validateChecklistQuestion(user.organizationId, group.code, metadata, {
    value: parsed.data.value,
    label: parsed.data.label ?? "",
    sortOrder: parsed.data.sortOrder,
  });
  const [duplicate] = await db.select({ id: masterDataValues.id }).from(masterDataValues).where(and(
    eq(masterDataValues.organizationId, user.organizationId),
    eq(masterDataValues.groupId, group.id),
    eq(masterDataValues.value, parsed.data.value),
    isNull(masterDataValues.deletedAt),
  )).limit(1);
  if (duplicate) throw new HttpError(409, "Master data value already exists");
  const [created] = await db.insert(masterDataValues).values({
    organizationId: user.organizationId,
    groupId: group.id,
    ...parsed.data,
    active: typeof req.body?.active === "boolean" ? req.body.active : true,
    metadata,
    label: parsed.data.label || parsed.data.value,
  }).returning();
  await auditAll({
    organizationId: user.organizationId, actorId: user.id, action: "create",
    entityType: "master_data_value", entityId: created!.id, after: created!, ipAddress: req.ip,
  });
  res.status(201).json(CreateMasterDataValueResponse.parse(valueResponse(created!)));
}));

router.put("/platform/master-data/values/:id", requireAdmin, asyncHandler(async (req, res) => {
  const parsed = UpdateMasterDataValueBody.safeParse(req.body);
  if (!parsed.success) throw new HttpError(422, parsed.error.issues[0]?.message ?? "Invalid master data value");
  const user = req.currentUser!;
  const [before] = await db.select().from(masterDataValues).where(and(
    eq(masterDataValues.id, String(req.params.id)),
    eq(masterDataValues.organizationId, user.organizationId),
    isNull(masterDataValues.deletedAt),
  )).limit(1);
  if (!before) throw new HttpError(404, "Master data value not found");
  const [group] = await db.select({ appScope: masterDataGroups.appScope, code: masterDataGroups.code }).from(masterDataGroups).where(and(
    eq(masterDataGroups.id, before.groupId), eq(masterDataGroups.organizationId, user.organizationId),
    isNull(masterDataGroups.deletedAt),
  ));
  if (!group) throw new HttpError(404, "Master data group not found");
  const metadata = await masterDataMetadata(user.organizationId, group.appScope, parsed.data.metadata, before.metadata);
  const editsActivityValue = parsed.data.value !== undefined || parsed.data.label !== undefined
    || parsed.data.sortOrder !== undefined || parsed.data.metadata !== undefined;
  if (editsActivityValue) {
    await validateActivityAuditTypes(user.organizationId, group.code, metadata, {
      value: parsed.data.value ?? before.value,
      label: parsed.data.label ?? before.label,
    });
    await validateChecklistQuestion(user.organizationId, group.code, metadata, {
      value: parsed.data.value ?? before.value,
      label: parsed.data.label ?? before.label,
      sortOrder: parsed.data.sortOrder ?? before.sortOrder,
    });
  }
  if (parsed.data.value && parsed.data.value !== before.value) {
    const [duplicate] = await db.select({ id: masterDataValues.id }).from(masterDataValues).where(and(
      eq(masterDataValues.organizationId, user.organizationId),
      eq(masterDataValues.groupId, before.groupId),
      eq(masterDataValues.value, parsed.data.value),
      isNull(masterDataValues.deletedAt),
    )).limit(1);
    if (duplicate) throw new HttpError(409, "Master data value already exists");
  }
  const [updated] = await db.update(masterDataValues).set({ ...parsed.data, metadata, updatedAt: new Date() })
    .where(and(
      eq(masterDataValues.id, before.id),
      eq(masterDataValues.organizationId, user.organizationId),
    )).returning();
  await auditAll({
    organizationId: user.organizationId, actorId: user.id, action: "update",
    entityType: "master_data_value", entityId: before.id, before, after: updated!, ipAddress: req.ip,
  });
  res.json(UpdateMasterDataValueResponse.parse(valueResponse(updated!)));
}));

router.post("/platform/master-data/checklist-questions/import", requireAdmin, asyncHandler(async (req, res) => {
  const user = req.currentUser!;
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : null;
  if (!rows || !rows.length) throw new HttpError(422, "Upload at least one checklist question row");
  if (rows.length > 1000) throw new HttpError(422, "Upload no more than 1000 checklist questions at once");

  await ensureAuditChecklistQuestionMaster(user.organizationId);
  const [questionGroup] = await db.select().from(masterDataGroups).where(and(
    eq(masterDataGroups.organizationId, user.organizationId),
    inArray(sql<string>`lower(${masterDataGroups.code})`, ["audit_checklist_questions", "audit checklist question master"]),
    isNull(masterDataGroups.deletedAt),
  )).limit(1);
  if (!questionGroup) throw new HttpError(404, "Audit Checklist Question Master not found");

  const [checklistGroupRows, auditAreaRows, existingValues] = await Promise.all([
    db.select({ value: masterDataValues.value }).from(masterDataValues)
      .innerJoin(masterDataGroups, eq(masterDataGroups.id, masterDataValues.groupId))
      .where(and(
        eq(masterDataGroups.organizationId, user.organizationId),
        inArray(sql<string>`lower(${masterDataGroups.code})`, ["audit_checklist_groups", "audit checklist group master"]),
        eq(masterDataGroups.status, "active"),
        isNull(masterDataGroups.deletedAt),
        eq(masterDataValues.organizationId, user.organizationId),
        eq(masterDataValues.active, true),
        eq(masterDataValues.status, "active"),
        isNull(masterDataValues.deletedAt),
      )),
    db.select({ value: masterDataValues.value }).from(masterDataValues)
      .innerJoin(masterDataGroups, eq(masterDataGroups.id, masterDataValues.groupId))
      .where(and(
        eq(masterDataGroups.organizationId, user.organizationId),
        inArray(sql<string>`lower(${masterDataGroups.code})`, ["audit area", "audit_areas", "audit_area"]),
        eq(masterDataGroups.status, "active"),
        isNull(masterDataGroups.deletedAt),
        eq(masterDataValues.organizationId, user.organizationId),
        eq(masterDataValues.active, true),
        eq(masterDataValues.status, "active"),
        isNull(masterDataValues.deletedAt),
      )),
    db.select().from(masterDataValues).where(and(
      eq(masterDataValues.organizationId, user.organizationId),
      eq(masterDataValues.groupId, questionGroup.id),
      isNull(masterDataValues.deletedAt),
    )),
  ]);

  const availableGroups = checklistGroupRows.map((row) => row.value);
  const availableAreas = auditAreaRows.map((row) => row.value);
  const seenQuestionNos = new Set<string>();
  const normalizedRows: {
    questionNo: string;
    checklistGroupCode: string;
    auditArea: string;
    section: string;
    clauseRef: string;
    questionText: string;
    sequence: number;
    active: boolean;
  }[] = [];

  for (let index = 0; index < rows.length; index++) {
    const raw = (rows[index] ?? {}) as Record<string, unknown>;
    const rowNum = index + 2;
    const questionNo = typeof raw.questionNo === "string" ? raw.questionNo.trim() : "";
    const checklistGroupCode = typeof raw.checklistGroupCode === "string" ? raw.checklistGroupCode.trim() : "";
    const auditArea = typeof raw.auditArea === "string" ? raw.auditArea.trim() : "";
    const section = typeof raw.section === "string" ? raw.section.trim() : "";
    const clauseRef = typeof raw.clauseRef === "string" ? raw.clauseRef.trim() : "";
    const questionText = typeof raw.questionText === "string" ? raw.questionText.trim() : "";
    const sequence = raw.sequence === undefined || raw.sequence === null ? 0 : Number(raw.sequence);
    const active = typeof raw.active === "boolean" ? raw.active : true;

    const validationError = checklistQuestionValidationError({
      questionNo, checklistGroupCode, auditArea, section, clauseRef, questionText, sequence,
    }, availableGroups, availableAreas);
    if (validationError) throw new HttpError(422, `Row ${rowNum}: ${validationError}`);

    const key = questionNo.toLowerCase();
    if (seenQuestionNos.has(key)) {
      throw new HttpError(422, `Row ${rowNum}: duplicate Question No. "${questionNo}" in uploaded file`);
    }
    seenQuestionNos.add(key);

    normalizedRows.push({
      questionNo, checklistGroupCode, auditArea, section, clauseRef, questionText, sequence, active,
    });
  }

  const existingByValue = new Map(existingValues.map((item) => [item.value.trim().toLowerCase(), item]));
  let createdCount = 0;
  let updatedCount = 0;

  await db.transaction(async (tx) => {
    const now = new Date();
    for (const row of normalizedRows) {
      const existing = existingByValue.get(row.questionNo.toLowerCase());
      const metadata = {
        ...(existing?.metadata ?? {}),
        checklistGroupCode: row.checklistGroupCode,
        auditArea: row.auditArea,
        section: row.section,
        clauseRef: row.clauseRef,
        questionText: row.questionText,
      };
      delete (metadata as Record<string, unknown>).assignedRoles;
      const label = row.questionText || row.questionNo;

      if (existing) {
        await tx.update(masterDataValues).set({
          value: row.questionNo,
          label,
          sortOrder: row.sequence,
          active: row.active,
          metadata,
          updatedAt: now,
        }).where(and(
          eq(masterDataValues.id, existing.id),
          eq(masterDataValues.organizationId, user.organizationId),
        ));
        updatedCount += 1;
      } else {
        await tx.insert(masterDataValues).values({
          organizationId: user.organizationId,
          groupId: questionGroup.id,
          value: row.questionNo,
          label,
          sortOrder: row.sequence,
          active: row.active,
          metadata,
        });
        createdCount += 1;
      }
    }
  });

  await auditAll({
    organizationId: user.organizationId,
    actorId: user.id,
    action: "import",
    entityType: "master_data_group",
    entityId: questionGroup.id,
    after: { code: questionGroup.code, created: createdCount, updated: updatedCount, total: normalizedRows.length },
    ipAddress: req.ip,
  });

  res.status(200).json({ created: createdCount, updated: updatedCount, total: normalizedRows.length });
}));

router.delete("/platform/master-data/values/:id", requireAdmin, asyncHandler(async (req, res) => {
  const user = req.currentUser!;
  const [before] = await db.select().from(masterDataValues).where(and(
    eq(masterDataValues.id, String(req.params.id)),
    eq(masterDataValues.organizationId, user.organizationId),
    isNull(masterDataValues.deletedAt),
  )).limit(1);
  if (!before) throw new HttpError(404, "Master data value not found");
  const now = new Date();
  await db.update(masterDataValues).set({ deletedAt: now, status: "deleted", updatedAt: now })
    .where(and(
      eq(masterDataValues.id, before.id),
      eq(masterDataValues.organizationId, user.organizationId),
    ));
  await auditAll({
    organizationId: user.organizationId, actorId: user.id, action: "delete",
    entityType: "master_data_value", entityId: before.id, before, ipAddress: req.ip,
  });
  res.status(204).send();
}));

export default router;