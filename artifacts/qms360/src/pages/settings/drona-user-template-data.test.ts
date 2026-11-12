import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ roles: vi.fn(), lessonsRoles: vi.fn(), projects: vi.fn(), departments: vi.fn() }));
vi.mock("@workspace/api-client-react", () => ({
  listAuditRoles: mocks.roles, listLessonsRoles: mocks.lessonsRoles,
  listRoleAssignmentProjects: mocks.projects, listRoleAssignmentDepartments: mocks.departments,
}));
import { loadDronaUserTemplateOptions } from "./drona-user-template-data";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.roles.mockImplementation(async ({ page }) => ({
    items: Array.from({ length: page === 1 ? 200 : 5 }, (_, i) => ({ id: `${page}-${i}`, name: `Role ${page}-${i}` })),
    page, limit: 200, total: 205,
  }));
  mocks.lessonsRoles.mockImplementation(async ({ page }) => ({
    items: Array.from({ length: page === 1 ? 200 : 5 }, (_, i) => ({ id: `${page}-${i}`, name: `Lessons Role ${page}-${i}` })),
    page, limit: 200, total: 205,
  }));
  mocks.projects.mockResolvedValue([{ id: "p", code: "P", name: "Authorized Project" }]);
  mocks.departments.mockResolvedValue([{ id: "d", code: "D", name: "Authorized Department" }]);
});
describe("Drona template application-specific current options", () => {
  it.each(["audit", "lessons"] as const)("fetches all %s role pages and its authorized project and department options", async application => {
    const result = await loadDronaUserTemplateOptions(application);
    const roleApi = application === "lessons" ? mocks.lessonsRoles : mocks.roles;
    const otherRoleApi = application === "lessons" ? mocks.roles : mocks.lessonsRoles;
    expect(result.roles).toHaveLength(205);
    expect(result.roles.at(-1)?.id).toBe("2-4");
    expect(roleApi.mock.calls).toEqual([[{ page: 1, limit: 200 }], [{ page: 2, limit: 200 }]]);
    expect(otherRoleApi).not.toHaveBeenCalled();
    expect(result.roles[0]?.name).toBe(application === "lessons" ? "Lessons Role 1-0" : "Role 1-0");
    expect(mocks.projects).toHaveBeenCalledWith({ application });
    expect(mocks.departments).toHaveBeenCalledWith({ application });
    expect(result.projects[0]?.id).toBe("p");
    expect(result.departments[0]?.id).toBe("d");
  });
  it.each(["audit", "lessons"] as const)("refetches %s choices on download and fails instead of providing stale or unrestricted choices", async application => {
    await loadDronaUserTemplateOptions(application);
    mocks.projects.mockRejectedValueOnce(new Error("Scoped projects unavailable"));
    await expect(loadDronaUserTemplateOptions(application)).rejects.toThrow("Scoped projects unavailable");
    expect(mocks.projects).toHaveBeenCalledTimes(2);
  });
});
