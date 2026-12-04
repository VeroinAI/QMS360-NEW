import { describe, expect, it } from "vitest";
import { emailTemplateContext } from "./email-template-context";

function databaseWithRows(...rows: Record<string, unknown>[]) {
  const results = [...rows];
  return {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => [results.shift()],
        }),
      }),
    }),
  } as any;
}

describe("Audit email template names", () => {
  it("maps the Audit Schedule to its parent and Audit Name to the Plan's selected Audit Title", async () => {
    const context = await emailTemplateContext(databaseWithRows(
      {
        auditScheduleId: "schedule-id",
        status: JSON.stringify({ auditTitle: "Internal Process Audit" }),
        scope: "Legacy scope title",
      },
      { title: "Annual Quality Schedule", status: JSON.stringify({}) },
    ), {
      organizationId: "org-id",
      record: { auditPlanId: "plan-id", title: "Execution display title" },
    });

    expect(context.audit_schedule_name).toBe("Annual Quality Schedule");
    expect(context.audit_name).toBe("Internal Process Audit");
  });

  it("uses the Plan's legacy scope title when no Audit Title was saved", async () => {
    const context = await emailTemplateContext(databaseWithRows(
      { auditScheduleId: "schedule-id", status: "{}", scope: "Legacy Audit Title" },
      { title: "Parent Schedule", status: "{}" },
    ), {
      organizationId: "org-id",
      record: { auditPlanId: "plan-id", title: "Execution display title" },
    });

    expect(context.audit_schedule_name).toBe("Parent Schedule");
    expect(context.audit_name).toBe("Legacy Audit Title");
  });
});
