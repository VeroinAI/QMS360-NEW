import { describe, expect, it } from "vitest";
import { duplicateAuditPlanActivitySections, isRepeatableAuditPlanActivity } from "@workspace/field-controls";
import { activitiesForAuditTypes, defaultPlanActivities, newPlanActivity, pruneActivityAuditees, selectPlanActivity } from "./audit-plan-activities";
const first = { id: "first", section: "General", remarks: "Notes", auditeeId: "user",
  plannedStartDateTime: "2026-01-01T09:00", plannedEndDateTime: "2026-01-01T10:00" };
const second = { ...first, id: "second", section: "Design", plannedStartDateTime: "2026-01-02T22:00", plannedEndDateTime: "2026-01-02T23:59" };
describe("Audit Plan activity form state", () => {
  it("preserves dates and auditees while copying master remarks on selection", () => {
    const rows = selectPlanActivity([first, second], "first", "Quality", "Copied master notes", false);
    expect(rows[0]).toEqual({ ...first, section: "Quality", remarks: "Copied master notes" });
    expect(rows[1]).toBe(second);
    expect(first.section).toBe("General");
  });
  it("does not overwrite administrator-locked remarks when changing a section", () => {
    expect(selectPlanActivity([first], "first", "Quality", "Copied master notes", true)[0]?.remarks).toBe("Notes");
  });
  it("adds a blank undated row without default auditees or disturbing existing rows", () => {
    const legacy = { ...first, legacyDateTimeDerived: true };
    const rows = [legacy, second, newPlanActivity()];
    expect(rows[0]).toBe(legacy);
    expect(rows[1]).toBe(second);
    expect(rows[2]).not.toHaveProperty("plannedStartDateTime");
    expect(rows[2]).not.toHaveProperty("plannedEndDateTime");
    expect(rows[2]?.auditeeId).toBe("");
    expect(rows[2]?.auditeeIds).toBeUndefined();
    expect(rows[2]?.id).toBeTruthy();
  });
  it("filters dropdown options to the selected Audit Types and excludes unmapped activities", () => {
    const options = [
      { value: "Planning", label: "Planning", metadata: { auditTypeValues: ["Product"], activityDefaultRemarks: "Review plan." } },
      { value: "Supplier review", label: "Supplier review", metadata: { auditTypeValues: ["Process"] } },
      { value: "OTHERS", label: "OTHERS", metadata: { auditTypeValues: ["Product"] } },
      { value: "Unmapped", label: "Unmapped", metadata: {} },
    ];
    expect(activitiesForAuditTypes(options, ["Product"]).map(item => item.value)).toEqual(["Planning", "OTHERS"]);
    expect(activitiesForAuditTypes(options, ["Process"]).map(item => item.value)).toEqual(["Supplier review"]);
    expect(activitiesForAuditTypes(options, [])).toEqual([]);
  });
  it("defaults mapped non-OTHERS activities with no pre-selected auditees", () => {
    const rows = defaultPlanActivities([
      { value: "Planning", label: "Planning", metadata: { auditTypeValues: ["Product"], activityDefaultRemarks: "Review plan." } },
      { value: "Supplier review", label: "Supplier review", metadata: { auditTypeValues: ["Process"] } },
      { value: "OTHERS", label: "OTHERS", metadata: { auditTypeValues: ["Product"] } },
      { value: "Unmapped", label: "Unmapped", metadata: {} },
    ], ["Product"]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ section: "Planning", remarks: "Review plan.", auditeeId: "" });
    expect(rows[0]?.auditeeIds).toBeUndefined();
  });
  it("never auto-selects auditees when field 5 changes, and prunes removed field 5 users", () => {
    const emptyRow = newPlanActivity();
    expect(pruneActivityAuditees([emptyRow], ["user-a", "user-b"])[0]).toBe(emptyRow);
    const chosen = { ...emptyRow, auditeeIds: ["user-a", "user-b"], auditeeId: "user-a" };
    const pruned = pruneActivityAuditees([chosen], ["user-b", "user-c"])[0];
    expect(pruned?.auditeeIds).toEqual(["user-b"]);
    expect(pruned?.auditeeId).toBe("user-b");
  });
  it("allows repeated OTHERS while keeping other Activities unique", () => {
    expect(isRepeatableAuditPlanActivity("OTHERS")).toBe(true);
    expect(duplicateAuditPlanActivitySections(["OTHERS", "OTHERS", "Inspection", "inspection"]))
      .toEqual(["inspection"]);
  });
});