import { describe, expect, it } from "vitest";
import { getDateFormat, setDateFormatResolver } from "@workspace/spreadsheet-dates";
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

  it("formats audit_start_date and audit_end_date as date-only values in the organization date format", async () => {
    const record = {
      title: "Schedule - Test",
      status: JSON.stringify({
        programme: true,
        fromDate: "2026-12-01T00:00:00.000Z",
        toDate: "2026-12-31T00:00:00.000Z",
      }),
    };

    const previous = getDateFormat();
    try {
      setDateFormatResolver(() => "DD-MM-YYYY");
      const dmy = await emailTemplateContext(databaseWithRows(), { organizationId: "org-id", record });
      expect(dmy.audit_start_date).toBe("01-12-2026");
      expect(dmy.audit_end_date).toBe("31-12-2026");

      setDateFormatResolver(() => "MM/DD/YYYY");
      const mdy = await emailTemplateContext(databaseWithRows(), { organizationId: "org-id", record });
      expect(mdy.audit_start_date).toBe("12/01/2026");
      expect(mdy.audit_end_date).toBe("12/31/2026");

      setDateFormatResolver(() => "YYYY-MM-DD");
      const ymd = await emailTemplateContext(databaseWithRows(), { organizationId: "org-id", record });
      expect(ymd.audit_start_date).toBe("2026-12-01");
      expect(ymd.audit_end_date).toBe("2026-12-31");
    } finally {
      setDateFormatResolver(() => previous);
    }
  });
});
