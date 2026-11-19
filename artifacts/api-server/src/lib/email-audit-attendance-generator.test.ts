import { beforeEach, describe, expect, it, vi } from "vitest";
import { unzipSync } from "fflate";
import { renderAuditAttendanceRegister } from "./audit-attendance-register";

const { render, store } = vi.hoisted(() => ({ render: vi.fn(), store: vi.fn() }));
vi.mock("../routes/audit", () => ({ auditAttendanceRegisterDocx: render }));
vi.mock("./email-attachments", () => ({ storeEmailReportAttachment: store }));
vi.mock("./date-format", () => ({ withOrganizationDateFormat: (_org: string, run: () => unknown) => run() }));
import { generateEmailReport } from "./email-report-generator";

const entityId = "22222222-2222-4222-8222-222222222222";
const selection = "audit_attendance_register_docx";
beforeEach(() => vi.clearAllMocks());

describe("Attendance register email generation", () => {
  it("uses the same DOCX renderer as the workspace and stores the original Word format", async () => {
    const bytes = await renderAuditAttendanceRegister({
      title: "Attendance export test", attendees: [], auditTeamIds: [], people: new Map(),
    });
    render.mockResolvedValueOnce(bytes);
    await generateEmailReport("tenant", { selection, eventType: "audit.audit.approved_final", entityId });
    expect(render).toHaveBeenCalledWith("tenant", entityId);
    expect(store).toHaveBeenCalledWith("tenant", `audit-attendance-register-${entityId}`, bytes, "docx");
    expect(Buffer.from(unzipSync(store.mock.calls[0]![2])["word/document.xml"]!).toString())
      .toContain("Attendance export test");
  });

  it.each(["audit.audit_plan.send_for_audit", "audit.audit_schedule.approved_final", "audit.audit.delete"])(
    "rejects the attendance register for %s before any render or storage",
    async eventType => {
      await expect(generateEmailReport("tenant", { selection, eventType, entityId })).rejects.toThrow("Invalid event-specific");
      expect(render).not.toHaveBeenCalled();
      expect(store).not.toHaveBeenCalled();
    },
  );
});
