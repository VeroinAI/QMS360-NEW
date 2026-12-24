import { describe, expect, it } from "vitest";
import { selectAdditionalDocumentEvidence, usesPptxLayoutForAuditEmailPdf } from "./email-report-generator";

describe("Additional Documents email selection", () => {
  it("includes every stored Attachment-tile file and excludes Checklist evidence", () => {
    const files = [
      { id: "old-attachment", category: "attachment", status: "stored", createdAt: "2026-12-01T00:00:00Z" },
      { id: "checklist-evidence", category: "attachment", status: "stored", createdAt: "2026-12-03T00:00:00Z" },
      { id: "new-attachment", category: "attachment", status: "stored", createdAt: "2026-12-05T00:00:00Z" },
      { id: "legacy-tile-file", category: "legacy", status: "stored", createdAt: "2026-12-04T00:00:00Z" },
      { id: "uploading", category: "attachment", status: "uploading", createdAt: "2026-12-06T00:00:00Z" },
      { id: "checklist-category", category: "checklist", status: "stored", createdAt: "2026-12-07T00:00:00Z" },
    ];

    expect(selectAdditionalDocumentEvidence(files, [{ evidenceIds: ["checklist-evidence"] }]).map(file => file.id))
      .toEqual(["new-attachment", "legacy-tile-file", "old-attachment"]);
  });

  it("allows an audit with no Additional Documents files", () => {
    expect(selectAdditionalDocumentEvidence([], [])).toEqual([]);
  });

  it("uses the PowerPoint layout only for the three requested email events", () => {
    expect(["audit.audit.complete", "audit.audit.approve_report", "audit.audit.send_back_report"]
      .every(usesPptxLayoutForAuditEmailPdf)).toBe(true);
    expect(usesPptxLayoutForAuditEmailPdf("audit.audit.approved_final")).toBe(false);
    expect(usesPptxLayoutForAuditEmailPdf("audit.audit_plan.approved_final")).toBe(false);
  });
});
