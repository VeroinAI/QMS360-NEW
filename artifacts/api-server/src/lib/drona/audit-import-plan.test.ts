import { describe, expect, it } from "vitest";
import { planAuditImport, mergeAuditAssignment } from "./audit-import-plan";
const masters = {
  roles: [{ id: "r1", name: "Auditor" }, { id: "r2", name: "Lead" }],
  projects: [{ id: "p1", name: "Tower", code: "T" }, { id: "p2", name: "Mall", code: "M" }],
  departments: [{ id: "d1", name: "Quality", code: "QA" }],
};
const row = (extra = {}) => ({ row: 2, email: "Person@example.test", role: "Auditor",
  accessScope: "Selected projects", departmentProject: "Tower (T)", designation: "", ...extra });
describe("Audit bulk upload planning", () => {
  it("normalizes emails and unions repeated rows, scope IDs and multiple roles", () => {
    const result = planAuditImport([row(), row({ row: 3, departmentProject: "Mall (M)" }),
      row({ row: 4 }), row({ row: 5, role: "Lead" })], masters);
    expect(result.errors).toEqual([]);
    expect(result.users).toHaveLength(1);
    expect(result.users[0]!.assignments).toMatchObject([
      { roleId: "r1", ids: ["p1", "p2"], rows: [2, 3, 4] }, { roleId: "r2", ids: ["p1"] },
    ]);
  });
  it("collects different field errors on different rows together", () => {
    const result = planAuditImport([row({ email: "bad", role: "Missing", departmentProject: "Unknown" }),
      row({ row: 7, accessScope: "Unknown" })], masters);
    expect(result.errors).toHaveLength(4);
    expect(result.errors.map(error => error.row)).toEqual([2, 2, 2, 7]);
  });
  it("rejects organization scope with a project and flags both mixed-scope rows", () => {
    const result = planAuditImport([row(), row({ row: 8, accessScope: "Selected departments",
      departmentProject: "Quality (QA)" }), row({ row: 9, role: "Lead", accessScope: "Organization-wide" })], masters);
    expect(result.errors.map(error => error.row)).toEqual([2, 8, 9]);
  });
  it("detects ambiguous names, conflicting designations and duplicate row identifiers", () => {
    const result = planAuditImport([row({ designation: "Engineer" }),
      row({ designation: "Manager" })], { ...masters, roles: [...masters.roles, { id: "r3", name: "Auditor" }] });
    expect(result.errors.some(error => error.message.includes("ambiguous"))).toBe(true);
    expect(result.errors.some(error => error.message.includes("Designation"))).toBe(true);
    expect(result.errors.some(error => error.message.includes("distinct integers"))).toBe(true);
  });
  it("permits different scope types for different roles of the same user", () => {
    expect(planAuditImport([row(), row({ row: 3, role: "Lead", accessScope: "Selected departments",
      departmentProject: "Quality (QA)" })], masters).errors).toEqual([]);
  });
  it("preserves earlier projects while adding only new choices", () => {
    expect(mergeAuditAssignment({ roleId: "r", scope: "project", rows: [2], ids: ["p1", "p2"] },
      { projectIds: ["p0", "p1"], departmentIds: [], businessUnitIds: [] })).toEqual({
      projectIds: ["p0", "p1", "p2"], departmentIds: [], businessUnitIds: [],
    });
  });
  it.each([
    { projectIds: [], departmentIds: [], businessUnitIds: [] },
    { projectIds: [], departmentIds: ["d1"], businessUnitIds: [] },
    { projectIds: ["p1"], departmentIds: ["d1"], businessUnitIds: [] },
    { projectIds: ["p1"], departmentIds: [], businessUnitIds: ["bu"] },
  ])("rejects incompatible existing assignment instead of widening it", existing => {
    expect(() => mergeAuditAssignment({ roleId: "r", scope: "project", rows: [2], ids: ["p1"] }, existing)).toThrow("conflicts");
  });
});
