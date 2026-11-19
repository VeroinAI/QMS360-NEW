import {
  CreateAuditChecklistItemBody,
  EditAuditChecklistItemBody,
  ImportAuditChecklistItemsBody,
} from "@workspace/api-zod";
import { expect, it } from "vitest";

it("accepts Good Practices when creating, editing or importing checklist items", () => {
  const item = {
    clause: "9.2",
    auditArea: "QMS",
    question: "Are records easy to find?",
    auditFinding: "Good Practices",
    riskLevel: "Low",
  };
  expect(CreateAuditChecklistItemBody.parse(item).auditFinding).toBe("Good Practices");
  expect(EditAuditChecklistItemBody.parse(item).auditFinding).toBe("Good Practices");
  expect(ImportAuditChecklistItemsBody.parse([item])[0]?.auditFinding).toBe("Good Practices");
});
