import { describe, expect, it } from "vitest";
import { masterDataMetadata } from "./master-data-roles";

describe("Master Data metadata updates", () => {
  it("preserves saved Activity role metadata when the editor omits role assignments", async () => {
    const assignedRoles = [{ application: "audit", roleId: "legacy-role" }];
    const result = await masterDataMetadata("organization", "audit", {
      auditTypeValues: ["Process Audit"],
      activityDefaultRemarks: "Inspect the work area.",
    }, {
      assignedRoles,
      legacyNote: "retain",
    });

    expect(result).toEqual({
      assignedRoles,
      legacyNote: "retain",
      auditTypeValues: ["Process Audit"],
      activityDefaultRemarks: "Inspect the work area.",
    });
  });
});
