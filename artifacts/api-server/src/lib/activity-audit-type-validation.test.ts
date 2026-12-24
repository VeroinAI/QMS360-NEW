import { describe, expect, it } from "vitest";
import { activityAuditTypeValidationError } from "./activity-audit-type-validation";

const availableTypes = ["Process Audit", "Product Audit"];

describe("Activity Audit Type validation", () => {
  it("requires at least one Audit Type", () => {
    expect(activityAuditTypeValidationError([], availableTypes))
      .toBe("Select at least one Audit Type for this Activity");
    expect(activityAuditTypeValidationError(undefined, availableTypes))
      .toBe("Select at least one Audit Type for this Activity");
  });

  it("accepts one or multiple active Audit Types", () => {
    expect(activityAuditTypeValidationError(["Process Audit"], availableTypes)).toBeNull();
    expect(activityAuditTypeValidationError(availableTypes, availableTypes)).toBeNull();
  });

  it("rejects duplicates and values outside the active Audit Type Master", () => {
    expect(activityAuditTypeValidationError(["Process Audit", "Process Audit"], availableTypes))
      .toBe("Select each Audit Type only once");
    expect(activityAuditTypeValidationError(["Retired Audit"], availableTypes))
      .toBe("Select only active values from Audit Type Master");
  });

  it("requires an active Audit Type Master value", () => {
    expect(activityAuditTypeValidationError(["Process Audit"], []))
      .toBe("Add an active Audit Type in Audit Type Master before saving an Activity");
  });

  it("supports Checklist Group wording for Audit Checklist Group Master", () => {
    expect(activityAuditTypeValidationError([], availableTypes, "Checklist Group"))
      .toBe("Select at least one Audit Type for this Checklist Group");
    expect(activityAuditTypeValidationError(["Process Audit"], [], "Checklist Group"))
      .toBe("Add an active Audit Type in Audit Type Master before saving a Checklist Group");
    expect(activityAuditTypeValidationError(availableTypes, availableTypes, "Checklist Group")).toBeNull();
  });
});
