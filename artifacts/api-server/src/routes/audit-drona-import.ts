import { Router } from "express";
import { ImportAuditDronaUsersBody, ImportAuditDronaUsersResponse } from "@workspace/api-zod";
import { requireAuth, requirePlatformRole } from "../middlewares/auth";
import { importAuditDronaUsers, AuditImportRejected } from "../lib/drona/audit-import";

const router = Router();
router.post("/audit/admin/users/drona-import", requireAuth, requirePlatformRole("Super Admin"),
  async (req, res): Promise<void> => {
    const parsed = ImportAuditDronaUsersBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ imported: false, userCount: 0, assignmentCount: 0,
        errors: parsed.error.issues.map(issue => {
          const index = issue.path[0] === "rows" && typeof issue.path[1] === "number" ? issue.path[1] : undefined;
          const supplied = index === undefined ? 0 : req.body?.rows?.[index]?.row;
          return { row: Number.isInteger(supplied) ? supplied : (index === undefined ? 0 : index + 2),
            message: `${issue.path.slice(2).join(".") || "Workbook"}: ${issue.message}` };
        }) });
      return;
    }
    try {
      res.json(ImportAuditDronaUsersResponse.parse(await importAuditDronaUsers({
        rows: parsed.data.rows, organizationId: req.currentUser!.organizationId,
        actorId: req.currentUser!.id, ipAddress: req.ip,
      })));
    } catch (error) {
      if (error instanceof AuditImportRejected) {
        const unique = [...new Map(error.errors.map(item => [`${item.row}:${item.message}`, item])).values()]
          .sort((a, b) => a.row - b.row);
        res.status(422).json({ imported: false, userCount: 0, assignmentCount: 0, errors: unique });
      } else {
        req.log?.error({ errorType: error instanceof Error ? error.name : "UnknownError" }, "Audit user import failed");
        res.status(503).json({ error: "Nothing saved. Drona source or database is unavailable. Check configuration and retry." });
      }
    }
  });
export default router;
