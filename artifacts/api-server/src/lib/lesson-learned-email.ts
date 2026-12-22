import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { and, asc, eq, isNull } from "drizzle-orm";
import sharp from "sharp";
import {
  db,
  lessonLearnedForms,
  lessonLearnedPhotos,
  lessonsDisciplines,
  masterDataValues,
  projects,
} from "@workspace/db";
import { logAiCall } from "./ai";
import { storeEmailInlineImage, type EmailReportAttachment } from "./email-attachments";
import { listEvidence } from "./evidence";
import { logger } from "./logger";
import { getObject } from "./objectStorage";
import { isRemoteStorageKey } from "./storage-config";

export type LessonEmailRecord = {
  reference: string;
  project: string;
  impact: string;
  discipline: string;
  categorization: string;
  hasPhotos: boolean;
  title?: string;
  description: string;
  root_cause?: string;
  correction?: string;
  corrective_action?: string;
};

export type LessonEmailAiOutput = {
  headline?: string;
  what_happened?: string;
  root_cause?: string;
  correction?: string;
  corrective_action?: string;
};

export type LessonEmailRenderResult = {
  subject: string;
  html: string;
  fallbacks: string[];
  inline: string[];
};

export type LessonEmailPreviewVariant = "negative" | "positive" | "no_photos";

const LIMITS = {
  headline: 40,
  what_happened: 52,
  root_cause: 52,
  correction: 52,
  corrective_action: 52,
} as const;

const SOURCE: Record<Exclude<keyof typeof LIMITS, "headline">, keyof LessonEmailRecord> = {
  what_happened: "description",
  root_cause: "root_cause",
  correction: "correction",
  corrective_action: "corrective_action",
};

const FALLBACK_MAX = 160;
const ROWS = ["what_happened", "root_cause", "correction", "corrective_action"] as const;
const MAX_PHOTO_BYTES = 150 * 1024;
const AI_TIMEOUT_MS = 15_000;

const esc = (s: unknown) =>
  String(s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[c] ?? c));

function resolveAssetDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(here, "lesson-learned-email"),
    path.resolve(here, "../assets/lesson-learned-email"),
    path.resolve(process.cwd(), "artifacts/api-server/dist/lesson-learned-email"),
    path.resolve(process.cwd(), "artifacts/api-server/src/assets/lesson-learned-email"),
  ];
  for (const dir of candidates) {
    if (existsSync(path.join(dir, "template.html"))) return dir;
  }
  throw new Error("Lesson Learned email template assets could not be located");
}

function readAssetUtf8(name: string): string {
  return readFileSync(path.join(resolveAssetDir(), name), "utf8");
}

export function readLessonEmailLogoBytes(): Buffer {
  return readFileSync(path.join(resolveAssetDir(), "logo.png"));
}

/**
 * Direct port of .agents/skills/lesson-learned-email/scripts/render.mjs.
 * Uses the verbatim approved template.html without modifying layout, MSO blocks, or CSS.
 */
export function renderLessonLearnedEmail(
  record: LessonEmailRecord,
  ai: LessonEmailAiOutput = {},
): LessonEmailRenderResult {
  for (const k of ["reference", "project", "impact", "discipline", "categorization", "description"] as const) {
    if (!String(record?.[k] ?? "").trim()) {
      throw new Error(`Record field missing: ${k}`);
    }
  }
  const positive = /^positive$/i.test(String(record.impact).trim());
  const clean = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().replace(/\.+$/, "") : "");
  const shorten = (v: string) =>
    v.length <= FALLBACK_MAX ? v : `${v.slice(0, FALLBACK_MAX).replace(/\s+\S*$/, "").replace(/[,;:.]$/, "")}…`;

  const text: Record<string, string> = {};
  const fallbacks: string[] = [];
  for (const [k, max] of Object.entries(LIMITS) as Array<[keyof typeof LIMITS, number]>) {
    const source = k === "headline" ? "" : clean(record[SOURCE[k]]);
    if (k !== "headline" && !source) {
      text[k] = "";
      continue;
    }
    const line = clean(ai?.[k]);
    if (line && line.length <= max) {
      text[k] = line;
      continue;
    }
    fallbacks.push(k);
    text[k] = k === "headline"
      ? (positive ? "A good practice worth repeating?" : "Could this happen on your site?")
      : shorten(source);
  }

  let html = readAssetUtf8("template.html");
  const drop = (k: string) => {
    html = html.replace(new RegExp(`<!--${k}-->[\\s\\S]*?<!--/${k}-->`), "");
  };
  ROWS.filter((k) => !text[k]).forEach(drop);
  if (!record.hasPhotos) drop("photos");

  const gaps = [...text.headline.matchAll(/ /g)].map((m) => m.index ?? 0);
  const mid = text.headline.length / 2;
  const cut = text.headline.length > 24
    ? gaps.sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0]
    : undefined;
  const headline_lines = cut === undefined
    ? esc(text.headline)
    : `${esc(text.headline.slice(0, cut))} <br>${esc(text.headline.slice(cut + 1))}`;

  const values: Record<string, unknown> = {
    ...record,
    ...text,
    headline_lines,
    impact_color: positive ? "#1B6E3C" : "#B3261E",
    event_color: positive ? "#1B6E3C" : "#B3261E",
    event_tint: positive ? "#E8F6EC" : "#FDEDEB",
    before_label: positive ? "Before" : "&#10005; Found like this",
    after_label: positive ? "After" : "&#10003; Fixed like this",
  };
  const raw = new Set(["before_label", "after_label", "headline_lines"]);
  html = html.replace(/\{\{(\w+)\}\}/g, (_, k: string) => (raw.has(k) ? String(values[k] ?? "") : esc(values[k] ?? "")));

  return {
    subject: `Lesson Learned: ${text.headline}`,
    html,
    fallbacks,
    inline: record.hasPhotos ? ["logo", "before", "after"] : ["logo"],
  };
}

/**
 * Centre-crops a lesson photo to 608x600 JPEG under 150 KB for Outlook compatibility.
 */
export async function cropLessonPhotoForEmail(bytes: Buffer): Promise<Buffer> {
  const qualities = [82, 72, 62, 50, 38];
  let last: Buffer | null = null;
  for (const quality of qualities) {
    const output = await sharp(bytes)
      .rotate()
      .resize(608, 600, { fit: "cover", position: "centre" })
      .jpeg({ quality, mozjpeg: true })
      .toBuffer();
    last = output;
    if (output.length <= MAX_PHOTO_BYTES) return output;
  }
  if (!last || last.length > MAX_PHOTO_BYTES) {
    throw new Error("Cropped lesson photo exceeded 150 KB limit");
  }
  return last;
}

function parseSystemPrompt(): string {
  const raw = readAssetUtf8("ai-prompt.md");
  const match = raw.match(/# System prompt\s*([\s\S]*?)(?:\n# User message|$)/i);
  return (match?.[1] ?? raw).trim();
}

export async function generateLessonEmailAiCopy(
  record: LessonEmailRecord,
  context: { organizationId?: string; actorId?: string | null } = {},
  options: { timeoutMs?: number } = {},
): Promise<LessonEmailAiOutput> {
  const started = Date.now();
  const baseUrl = process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL;
  const apiKey = process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY;
  if (!baseUrl || !apiKey) {
    logger.warn("Anthropic integration not configured for Lesson Learned email summary; using fallback text");
    return {};
  }
  const systemPrompt = parseSystemPrompt();
  const userMessage = JSON.stringify({
    title: record.title ?? "",
    description: record.description,
    root_cause: record.root_cause ?? "",
    correction: record.correction ?? "",
    corrective_action: record.corrective_action ?? "",
    impact: record.impact,
    discipline: record.discipline,
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? AI_TIMEOUT_MS);
  try {
    const response = await fetch(`${baseUrl.replace(/\/$/, "")}/v1/messages`, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "claude-sonnet-5",
        max_tokens: 512,
        system: systemPrompt,
        messages: [{ role: "user", content: userMessage }],
      }),
    });
    if (!response.ok) throw new Error(`AI proxy returned ${response.status}`);
    const payload = await response.json() as { content?: Array<{ type: string; text?: string }> };
    const text = payload.content?.find((block) => block.type === "text")?.text;
    if (!text) throw new Error("AI proxy returned empty content");
    const candidate = text.match(/```(?:json)?\s*([\s\S]*?)```/)?.[1] ?? text;
    const parsed = JSON.parse(candidate.trim()) as LessonEmailAiOutput;
    try {
      await logAiCall({
        app: "lessons",
        organizationId: context.organizationId,
        actorId: context.actorId ?? undefined,
        featureKey: "lesson_learned_email_summary",
        prompt: userMessage,
        response: text,
        durationMs: Date.now() - started,
      });
    } catch (logError) {
      logger.warn({ logError }, "Lesson Learned email AI call log persistence failed");
    }
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.warn({ error: message }, "Lesson Learned email AI summary failed; falling back to report text");
    try {
      await logAiCall({
        app: "lessons",
        organizationId: context.organizationId,
        actorId: context.actorId ?? undefined,
        featureKey: "lesson_learned_email_summary",
        prompt: userMessage,
        failureReason: message,
        durationMs: Date.now() - started,
      });
    } catch {
      // Never fail email delivery due to audit log write issues.
    }
    return {};
  } finally {
    clearTimeout(timer);
  }
}

async function readStorageBytes(storageKey: string): Promise<Buffer> {
  if (isRemoteStorageKey(storageKey)) {
    const response = await getObject(storageKey.replace(/^gcs:/, ""));
    return Buffer.from(await response.arrayBuffer());
  }
  const localKey = storageKey.replace(/^local:/, "").replace("/", "-");
  return readFile(path.resolve(process.cwd(), "uploads", localKey));
}

async function loadLessonBeforeAfterPhotos(
  database: typeof db,
  organizationId: string,
  lessonId: string,
): Promise<{ before?: Buffer; after?: Buffer }> {
  const evidence = await listEvidence(database, "lessons", organizationId, "lesson_form", lessonId) as Array<{
    id: string;
    category: string;
    mimeType: string;
    status: string;
    storageKey: string;
  }>;
  const pickEvidence = (category: "before" | "after") =>
    evidence.find((e) => e.status === "stored" && e.mimeType.startsWith("image/") && e.category.toLowerCase() === category);

  let beforeBytes: Buffer | undefined;
  let afterBytes: Buffer | undefined;

  const beforeEv = pickEvidence("before");
  const afterEv = pickEvidence("after");
  if (beforeEv && afterEv) {
    try {
      [beforeBytes, afterBytes] = await Promise.all([
        readStorageBytes(beforeEv.storageKey).then(cropLessonPhotoForEmail),
        readStorageBytes(afterEv.storageKey).then(cropLessonPhotoForEmail),
      ]);
      return { before: beforeBytes, after: afterBytes };
    } catch (error) {
      logger.warn({ error, lessonId }, "Failed to load/crop evidence before/after photos for Lesson email");
    }
  }

  // Secondary check: legacy lesson_learned_photos table
  const photoRows = await database
    .select()
    .from(lessonLearnedPhotos)
    .where(and(
      eq(lessonLearnedPhotos.organizationId, organizationId),
      eq(lessonLearnedPhotos.lessonLearnedFormId, lessonId),
      isNull(lessonLearnedPhotos.deletedAt),
    ))
    .orderBy(asc(lessonLearnedPhotos.sequence));
  const beforeRow = photoRows.find((p) => p.category.toLowerCase() === "before");
  const afterRow = photoRows.find((p) => p.category.toLowerCase() === "after");
  if (!beforeRow || !afterRow) return {};
  try {
    [beforeBytes, afterBytes] = await Promise.all([
      readStorageBytes(beforeRow.objectPath).then(cropLessonPhotoForEmail),
      readStorageBytes(afterRow.objectPath).then(cropLessonPhotoForEmail),
    ]);
    return { before: beforeBytes, after: afterBytes };
  } catch (error) {
    logger.warn({ error, lessonId }, "Failed to load/crop lesson_learned_photos for Lesson email");
    return {};
  }
}

export function buildLessonEmailPlainText(record: LessonEmailRecord, subject: string): string {
  const lines = [
    subject,
    `Project: ${record.project}`,
    `Reference No.: ${record.reference}`,
    `Impact: ${record.impact} | Discipline: ${record.discipline} | Categorization: ${record.categorization}`,
    "",
    `What Happened: ${record.description}`,
    record.root_cause ? `Root Cause: ${record.root_cause}` : null,
    record.correction ? `Correction: ${record.correction}` : null,
    record.corrective_action ? `Corrective Action: ${record.corrective_action}` : null,
    "",
    "Review the attached PDF and apply the relevant actions to your project.",
  ].filter((l): l is string => l !== null);
  return lines.join("\n");
}

export async function prepareLessonLearnedVisualEmail(
  database: typeof db,
  organizationId: string,
  lessonId: string,
  actorId?: string | null,
  aiGenerator: typeof generateLessonEmailAiCopy = generateLessonEmailAiCopy,
): Promise<{
  subject: string;
  html: string;
  text: string;
  inlineAttachments: EmailReportAttachment[];
  fallbacks: string[];
} | null> {
  const [form] = await database
    .select()
    .from(lessonLearnedForms)
    .where(and(
      eq(lessonLearnedForms.organizationId, organizationId),
      eq(lessonLearnedForms.id, lessonId),
      isNull(lessonLearnedForms.deletedAt),
    ))
    .limit(1);
  if (!form) {
    logger.warn({ organizationId, lessonId }, "Lesson Learned form not found for visual approval email");
    return null;
  }

  let projectLabel = "";
  if (form.projectId) {
    const [project] = await database
      .select({ name: projects.name })
      .from(projects)
      .where(and(eq(projects.id, form.projectId), eq(projects.organizationId, organizationId), isNull(projects.deletedAt)))
      .limit(1);
    projectLabel = project?.name ?? "";
  } else if (form.departmentId) {
    const [dept] = await database
      .select({ label: masterDataValues.label })
      .from(masterDataValues)
      .where(and(eq(masterDataValues.id, form.departmentId), isNull(masterDataValues.deletedAt)))
      .limit(1);
    projectLabel = dept?.label ?? "";
  }

  let disciplineName = "";
  if (form.disciplineId) {
    const [disc] = await database
      .select({ name: lessonsDisciplines.name })
      .from(lessonsDisciplines)
      .where(and(eq(lessonsDisciplines.id, form.disciplineId), isNull(lessonsDisciplines.deletedAt)))
      .limit(1);
    disciplineName = disc?.name ?? "";
  }

  const photos = await loadLessonBeforeAfterPhotos(database, organizationId, lessonId);
  const hasPhotos = Boolean(photos.before && photos.after);

  const record: LessonEmailRecord = {
    reference: form.referenceNumber ?? "",
    project: projectLabel,
    impact: form.impact ?? "",
    discipline: disciplineName,
    categorization: (form.categorisation ?? form.issueCategory ?? "").trim(),
    hasPhotos,
    title: form.title ?? "",
    description: form.description ?? "",
    root_cause: form.rootCause ?? "",
    correction: form.correction ?? "",
    corrective_action: form.correctiveAction ?? "",
  };

  let rendered: LessonEmailRenderResult;
  try {
    const aiFirst = await aiGenerator(record, { organizationId, actorId });
    rendered = renderLessonLearnedEmail(record, aiFirst);
    if (rendered.fallbacks.length > 0) {
      logger.info({ lessonId, fallbacks: rendered.fallbacks }, "Lesson Learned email AI had fallbacks; retrying once");
      const aiRetry = await aiGenerator(record, { organizationId, actorId });
      rendered = renderLessonLearnedEmail(record, aiRetry);
      if (rendered.fallbacks.length > 0) {
        logger.warn({ lessonId, fallbacks: rendered.fallbacks }, "Lesson Learned email sent with report-text fallbacks");
      }
    }
  } catch (error) {
    logger.warn({ error, lessonId }, "Lesson Learned visual email render failed; falling back to plain rule email");
    return null;
  }

  const inlineAttachments: EmailReportAttachment[] = [];
  const logoBytes = readLessonEmailLogoBytes();
  inlineAttachments.push(
    await storeEmailInlineImage(organizationId, `lesson-email-${lessonId}`, "logo.png", "image/png", logoBytes, "logo"),
  );
  if (hasPhotos && photos.before && photos.after) {
    inlineAttachments.push(
      await storeEmailInlineImage(organizationId, `lesson-email-${lessonId}`, "before.jpg", "image/jpeg", photos.before, "before"),
      await storeEmailInlineImage(organizationId, `lesson-email-${lessonId}`, "after.jpg", "image/jpeg", photos.after, "after"),
    );
  }

  return {
    subject: rendered.subject,
    html: rendered.html,
    text: buildLessonEmailPlainText(record, rendered.subject),
    inlineAttachments,
    fallbacks: rendered.fallbacks,
  };
}

function sampleSvgDataUri(title: string, subtitle: string, bg: string, accent: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="608" height="600" viewBox="0 0 608 600">
    <rect width="608" height="600" fill="${bg}"/>
    <rect x="28" y="28" width="552" height="544" rx="16" fill="none" stroke="${accent}" stroke-width="6" stroke-dasharray="14 10"/>
    <text x="304" y="280" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="34" font-weight="800" fill="${accent}">${title}</text>
    <text x="304" y="330" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="22" font-weight="600" fill="#4B5563">${subtitle}</text>
  </svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
}

/**
 * Generates an embedded-image preview HTML for Integration Cockpit -> Email Rules
 * so admins configuring lessons.lesson_form.approve can inspect the visual layout.
 */
export function renderLessonEmailPreview(variant: LessonEmailPreviewVariant = "negative"): {
  subject: string;
  html: string;
} {
  const sample = JSON.parse(readAssetUtf8("sample-input.json")) as {
    record: LessonEmailRecord;
    ai: LessonEmailAiOutput;
  };
  let record: LessonEmailRecord = { ...sample.record };
  let ai: LessonEmailAiOutput = { ...sample.ai };

  if (variant === "positive") {
    record = {
      ...sample.record,
      impact: "Positive",
      hasPhotos: true,
      description: "Pre-staging galvanized tower steel on levelled timber skids before offloading prevented coating damage and sped up erection.",
      root_cause: "",
      correction: "",
      corrective_action: "Replicate pre-staged timber skid laydown checks across all OHTL tower yards.",
    };
    ai = {
      headline: "Could this setup protect your steel?",
      what_happened: "Pre-staged timber skids kept tower steel damage-free",
      root_cause: "",
      correction: "",
      corrective_action: "Adopt pre-staged skid checks across every tower yard",
    };
  } else if (variant === "no_photos") {
    record = { ...sample.record, hasPhotos: false };
  }

  const rendered = renderLessonLearnedEmail(record, ai);
  const logoUri = `data:image/png;base64,${readLessonEmailLogoBytes().toString("base64")}`;
  const isPositive = variant === "positive";
  const beforeUri = sampleSvgDataUri(
    isPositive ? "SAMPLE BEFORE PHOTO" : "SAMPLE FOUND PHOTO",
    "608 x 600 px centre-cropped",
    isPositive ? "#ECFDF5" : "#FEF2F2",
    isPositive ? "#1B6E3C" : "#B3261E",
  );
  const afterUri = sampleSvgDataUri(
    isPositive ? "SAMPLE AFTER PHOTO" : "SAMPLE FIXED PHOTO",
    "608 x 600 px centre-cropped",
    "#ECFDF5",
    "#1B6E3C",
  );

  const html = rendered.html
    .replaceAll("cid:logo", logoUri)
    .replaceAll("cid:before", beforeUri)
    .replaceAll("cid:after", afterUri);

  return { subject: rendered.subject, html };
}
