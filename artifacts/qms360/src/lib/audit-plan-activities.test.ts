import { describe, expect, it } from "vitest";
import { duplicateAuditPlanActivitySections, isRepeatableAuditPlanActivity } from "@workspace/field-controls";
import { defaultPlanActivities, newPlanActivity, selectPlanActivity, syncDefaultActivityAuditees } from "./audit-plan-activities";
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
  it("adds a blank undated row without disturbing existing or derived legacy rows", () => {
    const legacy = { ...first, legacyDateTimeDerived: true };
    const rows = [legacy, second, newPlanActivity()];
    expect(rows[0]).toBe(legacy);
    expect(rows[1]).toBe(second);
    expect(rows[2]).not.toHaveProperty("plannedStartDateTime");
    expect(rows[2]).not.toHaveProperty("plannedEndDateTime");
    expect(rows[2]?.id).toBeTruthy();
  });
  it("defaults mapped non-OTHERS activities for any selected Audit Type", () => {
    const rows = defaultPlanActivities([
      { value: "Planning", label: "Planning", metadata: { auditTypeValues: ["Product"], activityDefaultRemarks: "Review plan." } },
      { value: "Supplier review", label: "Supplier review", metadata: { auditTypeValues: ["Process"] } },
      { value: "OTHERS", label: "OTHERS", metadata: { auditTypeValues: ["Product"] } },
      { value: "Unmapped", label: "Unmapped", metadata: {} },
    ], ["Product"]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ section: "Planning", remarks: "Review plan." });
    expect(defaultPlanActivities([
      { value: "Planning", label: "Planning", metadata: { auditTypeValues: ["Product"] } },
    ], ["Product"], ["user-a"])[0]?.auditeeIds).toEqual(["user-a"]);
  });
  it("copies selected Auditees onto new rows and updates untouched defaults safely", () => {
    const row = newPlanActivity(["user-a"]);
    expect(row.auditeeIds).toEqual(["user-a"]);
    expect(syncDefaultActivityAuditees([row], ["user-a"], ["user-a", "user-b"])[0]?.auditeeIds)
      .toEqual(["user-a", "user-b"]);
    const custom = { ...row, auditeeIds: ["user-a"], auditeeId: "user-a" };
    expect(syncDefaultActivityAuditees([custom], ["user-a", "user-b"], ["user-b"])[0]?.auditeeIds)
      .toEqual([]);
  });
  it("allows repeated OTHERS while keeping other Activities unique", () => {
    expect(isRepeatableAuditPlanActivity("OTHERS")).toBe(true);
    expect(duplicateAuditPlanActivitySections(["OTHERS", "OTHERS", "Inspection", "inspection"]))
      .toEqual(["inspection"]);
  });
});