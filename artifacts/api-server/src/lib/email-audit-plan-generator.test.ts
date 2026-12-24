import { beforeEach, describe, expect, it, vi } from "vitest";

const { renderForAudit, renderPlan, store } = vi.hoisted(() => ({
  renderForAudit: vi.fn(), renderPlan: vi.fn(), store: vi.fn(),
}));
vi.mock("../routes/audit", () => ({
  auditPlanForExecutionEmailPdf: renderForAudit,
  auditPlanEmailPdf: renderPlan,
}));
vi.mock("./email-attachments", () => ({ storeEmailReportAttachment: store }));
vi.mock("./date-format", () => ({
  withOrganizationDateFormat: (_organizationId: string, run: () => unknown) => run(),
}));

import { generateEmailReport } from "./email-report-generator";

const auditId = "22222222-2222-4222-8222-222222222222";
const planId = "33333333-3333-4333-8333-333333333333";
const bytes = Buffer.from("%PDF-1.7\n");

beforeEach(() => {
  vi.clearAllMocks();
  renderForAudit.mockResolvedValue(bytes);
  renderPlan.mockResolvedValue(bytes);
  store.mockResolvedValue({ filename: "audit-plan.pdf", contentType: "application/pdf", objectPath: "/private/audit-plan.pdf" });
});

describe("Audit Report email Plan attachment", () => {
  it("renders the linked Audit Plan using the triggering Audit record", async () => {
    await generateEmailReport("tenant", {
      selection: "audit_plan_pdf", eventType: "audit.audit.approved_final", entityId: auditId,
    });
    expect(renderForAudit).toHaveBeenCalledWith("tenant", auditId);
    expect(renderPlan).not.toHaveBeenCalled();
    expect(store).toHaveBeenCalledWith("tenant", `audit_plan_pdf-${auditId}`, bytes, "pdf");
  });

  it("keeps standalone Audit Plan events bound to their Plan record", async () => {
    await generateEmailReport("tenant", {
      selection: "audit_plan_pdf", eventType: "audit.audit_plan.send_for_audit", entityId: planId,
    });
    expect(renderPlan).toHaveBeenCalledWith("tenant", planId);
    expect(renderForAudit).not.toHaveBeenCalled();
  });
});
