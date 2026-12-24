import { Router, type Request, type Response } from "express";
import { GetProjectLogoParams, UpdateProjectLogoBody, GetProjectAdditionalDataParams, GetProjectAdditionalDataResponse, UpdateProjectAdditionalDataBody, UpdateProjectAdditionalDataParams, UpdateProjectAdditionalDataResponse } from "@workspace/api-zod";
import { ListDronaProjectMasterQueryParams, ListDronaProjectMasterResponse, UpdateDronaProjectCostCentreBody, UpdateDronaProjectCostCentreParams, UpdateDronaProjectCostCentreResponse } from "@workspace/api-zod";
import { requireAdmin, requireAuth } from "../middlewares/auth";
import { restrictDronaProjects } from "../lib/drona/session";
import { readDronaProjectMaster, readProjectLogo, saveDronaProjectCostCentre, saveProjectAdditionalData, saveProjectLogo } from "../lib/drona/project-master";
import { normaliseProjectLogo } from "../lib/project-logo";
import { pagination } from "../lib/workspace";

const router = Router();
router.get("/integrations/project-master/:projectId/additional-data", requireAuth, requireAdmin, async (req, res): Promise<void> => {
  const params = GetProjectAdditionalDataParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Provide a valid project identifier." });
    return;
  }
  const result = await readDronaProjectMaster({
    organizationId: req.currentUser!.organizationId, page: 1, limit: 1, projectId: params.data.projectId,
    scope: restrictDronaProjects(req.dronaProjectIds, { unrestricted: true, projectIds: [] }),
    environment: process.env.AUTH_STRATEGY === "drona" ? process.env.DRONA_ENVIRONMENT : undefined,
  });
  if (!result.items[0]) {
    res.status(404).json({ error: "Project is not available within your current project access." });
    return;
  }
  res.json(GetProjectAdditionalDataResponse.parse(result.items[0]));
});
router.get("/integrations/project-master", requireAuth, requireAdmin, async (req, res): Promise<void> => {
  const { page, limit } = pagination(req);
  const parsed = ListDronaProjectMasterQueryParams.safeParse({ page, limit, search: req.query.search });
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid Project Master search parameters" });
    return;
  }
  const scope = restrictDronaProjects(req.dronaProjectIds, { unrestricted: true, projectIds: [] });
  const result = await readDronaProjectMaster({
    organizationId: req.currentUser!.organizationId,
    page, limit, search: parsed.data.search, scope,
    environment: process.env.AUTH_STRATEGY === "drona" ? process.env.DRONA_ENVIRONMENT : undefined,
  });
  res.json(ListDronaProjectMasterResponse.parse(result));
});
router.patch("/integrations/project-master/:projectId/cost-centre", requireAuth, requireAdmin, async (req, res): Promise<void> => {
  const params = UpdateDronaProjectCostCentreParams.safeParse(req.params);
  const body = UpdateDronaProjectCostCentreBody.safeParse(req.body);
  if (!params.success || !body.success || Object.keys(req.body ?? {}).some(key => key !== "costCentre")) {
    res.status(400).json({ error: "Provide a valid project and only a cost center of up to 100 characters." });
    return;
  }
  const costCentre = body.data.costCentre?.trim() || null;
  if (body.data.costCentre && /[\u0000-\u001f\u007f]/.test(body.data.costCentre)) {
    res.status(400).json({ error: "Cost center cannot contain control characters." });
    return;
  }
  const record = await saveDronaProjectCostCentre({
    organizationId: req.currentUser!.organizationId, page: 1, limit: 1,
    scope: restrictDronaProjects(req.dronaProjectIds, { unrestricted: true, projectIds: [] }),
    environment: process.env.AUTH_STRATEGY === "drona" ? process.env.DRONA_ENVIRONMENT : undefined,
  }, params.data.projectId, costCentre);
  if (!record) {
    res.status(404).json({ error: "Project is not available within your current project access." });
    return;
  }
  res.json(UpdateDronaProjectCostCentreResponse.parse(record));
});
router.patch("/integrations/project-master/:projectId/additional-data", requireAuth, requireAdmin, async (req, res): Promise<void> => {
  const params = UpdateProjectAdditionalDataParams.safeParse(req.params);
  const body = UpdateProjectAdditionalDataBody.safeParse(req.body);
  const keys = Object.keys(UpdateProjectAdditionalDataBody.shape.additionalData.shape);
  if (!params.success || !body.success ||
      Object.keys(req.body ?? {}).some(key => !["costCentre", "additionalData", "closureTargets"].includes(key)) ||
      Object.keys(req.body?.additionalData ?? {}).some(key => !keys.includes(key))) {
    res.status(400).json({ error: "Provide valid additional project data. Closure targets must be numbers from 0 to 100. Email address must be valid; Phone must include + and a country code with 7–15 digits in total (e.g. +91 9876543210)." });
    return;
  }
  if (req.body?.closureTargets && Object.keys(req.body.closureTargets)
    .some(key => !["external_ncr", "internal_ncr", "rfi", "rmi", "pqi"].includes(key))) {
    res.status(400).json({ error: "Unknown closure target field." });
    return;
  }
  const values = [body.data.costCentre, ...Object.values(body.data.additionalData)];
  if (values.some(value => typeof value === "string" && /[\u0000-\u001f\u007f]/.test(value))) {
    res.status(400).json({ error: "Additional project data cannot contain control characters." });
    return;
  }
  const signed = body.data.additionalData.contractSigned;
  if (signed && (!Number.isFinite(Date.parse(signed)) || new Date(signed).toISOString().slice(0, 10) !== signed)) {
    res.status(400).json({ error: "Contract signed must be a valid calendar date." });
    return;
  }
  const data = {
    ...(body.data.closureTargets === undefined ? {} : { closureTargets: body.data.closureTargets }),
    costCentre: body.data.costCentre?.trim() || null,
    additionalData: Object.fromEntries(Object.entries(body.data.additionalData).map(([key, value]) => [key, value?.trim() || null])) as typeof body.data.additionalData,
  };
  const record = await saveProjectAdditionalData({
    organizationId: req.currentUser!.organizationId, page: 1, limit: 1,
    scope: restrictDronaProjects(req.dronaProjectIds, { unrestricted: true, projectIds: [] }),
    environment: process.env.AUTH_STRATEGY === "drona" ? process.env.DRONA_ENVIRONMENT : undefined,
  }, params.data.projectId, data);
  if (!record) {
    res.status(404).json({ error: "Project is not available within your current project access." });
    return;
  }
  res.json(UpdateProjectAdditionalDataResponse.parse(record));
});
const logoScope = (req: Request) => ({
  organizationId: req.currentUser!.organizationId, page: 1, limit: 1,
  scope: restrictDronaProjects(req.dronaProjectIds, { unrestricted: true, projectIds: [] }),
  environment: process.env.AUTH_STRATEGY === "drona" ? process.env.DRONA_ENVIRONMENT : undefined,
});
async function sendLogo(req: Request, res: Response, action: (input: ReturnType<typeof logoScope>, projectId: string) => Promise<{ logoDataUrl: string | null } | null>) {
  const params = GetProjectLogoParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Provide a valid project identifier." });
    return;
  }
  const record = await action(logoScope(req), params.data.projectId);
  if (!record) {
    res.status(404).json({ error: "Project is not available within your current project access." });
    return;
  }
  res.json(record);
}
router.get("/integrations/project-master/:projectId/logo", requireAuth, requireAdmin,
  (req, res) => sendLogo(req, res, readProjectLogo));
router.put("/integrations/project-master/:projectId/logo", requireAuth, requireAdmin, async (req, res): Promise<void> => {
  const body = UpdateProjectLogoBody.safeParse(req.body);
  if (!body.success) {
    res.status(422).json({ error: "Choose a PNG, JPEG or WebP logo of 1 MB or smaller." });
    return;
  }
  const logo = await normaliseProjectLogo(body.data.logoDataUrl);
  await sendLogo(req, res, (input, projectId) => saveProjectLogo(input, projectId, logo));
});
router.delete("/integrations/project-master/:projectId/logo", requireAuth, requireAdmin,
  (req, res) => sendLogo(req, res, (input, projectId) => saveProjectLogo(input, projectId, null)));
export default router;
