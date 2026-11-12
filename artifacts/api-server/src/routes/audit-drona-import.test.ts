import { createServer, type Server } from "node:http";
import express from "express";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ run: vi.fn(), runWorkspace: vi.fn(), verifyToken: vi.fn(), getUserContext: vi.fn() }));
vi.mock("../lib/drona/audit-import", async original => ({
  ...await original<typeof import("../lib/drona/audit-import")>(), importAuditDronaUsers: mocks.run,
  importWorkspaceDronaUsers: mocks.runWorkspace,
}));
vi.mock("../lib/auth", async original => ({
  ...await original<typeof import("../lib/auth")>(), verifyToken: mocks.verifyToken, getUserContext: mocks.getUserContext,
}));
vi.mock("../lib/date-format", () => ({ withOrganizationDateFormat: async (_org: string, run: () => unknown) => run() }));
import router from "./audit-drona-import";
import lessonsRouter from "./lessons-drona-import";
import qaqcRouter from "./qaqc-drona-import";
import { AuditImportRejected } from "../lib/drona/audit-import";
let server: Server, url: string;
let application: "audit" | "lessons" | "qaqc" = "audit";
const actorId = "22222222-2222-4222-8222-222222222222", organizationId = "11111111-1111-4111-8111-111111111111";
const row = { row: 2, email: "person@example.test", role: "Auditor", accessScope: "Organization-wide", departmentProject: "", designation: "" };
beforeAll(async () => {
  const app = express(); app.use(express.json({ limit: "2mb" })); app.use(router); app.use(lessonsRouter); app.use(qaqcRouter); server = createServer(app);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(async () => { await new Promise<void>(resolve => server.close(() => resolve())); vi.unstubAllEnvs(); });
beforeEach(() => {
  vi.clearAllMocks(); vi.stubEnv("AUTH_STRATEGY", "local");
  mocks.verifyToken.mockReturnValue({ sub: actorId, organizationId });
  mocks.getUserContext.mockResolvedValue({ id: actorId, organizationId, platformRole: "Super Admin", accessStatus: "active" });
  mocks.run.mockResolvedValue({ imported: true, userCount: 1, assignmentCount: 1, errors: [] });
  mocks.runWorkspace.mockImplementation(input => mocks.run(input));
});
function post(data: unknown, auth = true) {
  return fetch(`${url}/${application}/admin/users/drona-import`, { method: "POST", headers: { "content-type": "application/json",
    ...(auth ? { authorization: "Bearer test-session" } : {}) }, body: JSON.stringify(data) });
}
describe.each(["audit", "lessons", "qaqc"] as const)("%s upload API authorization and row errors", app => {
  beforeEach(() => { application = app; });
  it("requires authentication", async () => { expect((await post({ rows: [row] }, false)).status).toBe(401); expect(mocks.run).not.toHaveBeenCalled(); });
  it.each(["Org Admin", "Employee"])("rejects %s", async platformRole => {
    mocks.getUserContext.mockResolvedValue({ id: actorId, organizationId, platformRole });
    expect((await post({ rows: [row] })).status).toBe(403); expect(mocks.run).not.toHaveBeenCalled();
  });
  it("derives organization and actor from the session, not the workbook", async () => {
    expect((await post({ rows: [row], organizationId: "foreign", actorId: "foreign",
      application: app === "qaqc" ? "lessons" : "qaqc" })).status).toBe(200);
    expect(mocks.run).toHaveBeenCalledWith(expect.objectContaining({ rows: [row], organizationId, actorId }));
    if (app !== "audit") expect(mocks.runWorkspace).toHaveBeenCalledWith(expect.objectContaining({ application: app }));
    else expect(mocks.runWorkspace).not.toHaveBeenCalled();
  });
  it("returns every row error and zero success counts", async () => {
    mocks.run.mockRejectedValue(new AuditImportRejected([{ row: 9, message: "Unknown role" }, { row: 3, message: "Inactive Drona user" }]));
    const response = await post({ rows: [row] });
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ imported: false, userCount: 0, assignmentCount: 0,
      errors: [{ row: 3, message: "Inactive Drona user" }, { row: 9, message: "Unknown role" }] });
  });
  it("rejects empty or excessive uploads and reports all malformed fields", async () => {
    expect((await post({ rows: [] })).status).toBe(422);
    expect((await post({ rows: Array.from({ length: 1001 }, () => row) })).status).toBe(422);
    const response = await post({ rows: [{ row: 7, email: 3, role: null }] });
    const body = await response.json() as { errors: Array<{ row: number }> };
    expect(body.errors.length).toBeGreaterThan(1);
    expect(body.errors.every((error: { row: number }) => error.row === 7)).toBe(true);
    expect(mocks.run).not.toHaveBeenCalled();
  });
  it("does not expose internal SQL errors", async () => {
    mocks.run.mockRejectedValue(new Error("secret database detail"));
    const response = await post({ rows: [row] });
    expect(response.status).toBe(503); expect(JSON.stringify(await response.json())).not.toContain("secret database");
  });
});
