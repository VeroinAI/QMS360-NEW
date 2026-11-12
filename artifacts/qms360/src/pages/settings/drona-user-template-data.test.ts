import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ roles: vi.fn(), projects: vi.fn(), departments: vi.fn() }));
vi.mock("@workspace/api-client-react", () => ({
  listAuditRoles: mocks.roles, listRoleAssignmentProjects: mocks.projects, listRoleAssignmentDepartments: mocks.departments,
}));
import { loadDronaUserTemplateOptions } from "./drona-user-template-data";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.roles.mockImplementation(async ({ page }) => ({
    items: Array.from({ length: page === 1 ? 200 : 5 }, (_, i) => ({ id: `${page}-${i}`, name: `Role ${page}-${i}` })),
    page, limit: 200, total: 205,
  }));
  mocks.projects.mockResolvedValue([{ id: "p", code: "P", name: "Authorized Project" }]);
  mocks.departments.mockResolvedValue([{ id: "d", code: "D", name: "Authorized Department" }]);
});
describe("Drona template current Audit options", () => {
  it("fetches all role pages and the existing Audit-authorized project and department options", async () => {
    const result = await loadDronaUserTemplateOptions();
    expect(result.roles).toHaveLength(205);
    expect(result.roles.at(-1)?.id).toBe("2-4");
    expect(mocks.roles.mock.calls).toEqual([[{ page: 1, limit: 200 }], [{ page: 2, limit: 200 }]]);
    expect(mocks.projects).toHaveBeenCalledWith({ application: "audit" });
    expect(mocks.departments).toHaveBeenCalledWith({ application: "audit" });
    expect(result.projects[0]?.id).toBe("p");
    expect(result.departments[0]?.id).toBe("d");
  });
  it("refetches on each download and fails explicitly instead of providing stale or unrestricted choices", async () => {
    await loadDronaUserTemplateOptions();
    mocks.projects.mockRejectedValueOnce(new Error("Scoped projects unavailable"));
    await expect(loadDronaUserTemplateOptions()).rejects.toThrow("Scoped projects unavailable");
    expect(mocks.projects).toHaveBeenCalledTimes(2);
  });
});
