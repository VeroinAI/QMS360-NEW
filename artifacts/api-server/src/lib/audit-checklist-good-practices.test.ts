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

it("allows the Audit Question to be omitted from a Good Practice checklist item", () => {
  const item = {
    clause: "9.2",
    auditArea: "QMS",
    auditFinding: "Good Practices",
    riskLevel: "Low",
  };
  expect(CreateAuditChecklistItemBody.parse(item)).toEqual(item);
  expect(EditAuditChecklistItemBody.parse(item)).toEqual(item);
});

it("allows a null Risk Level when creating but still requires it when editing", () => {
  const item = {
    clause: "9.2",
    auditArea: "QMS",
    question: "Are records easy to find?",
    riskLevel: null,
  };
  expect(CreateAuditChecklistItemBody.parse(item).riskLevel).toBeNull();
  expect(() => EditAuditChecklistItemBody.parse(item)).toThrow();
});
