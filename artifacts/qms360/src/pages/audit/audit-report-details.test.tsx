// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Audit } from "@workspace/api-client-react";
import { auditReportDetailGroups } from "@workspace/field-controls";
import { AuditReportDetailsEditor } from "./audit-report-details";

const { editAccess, saveMutate, generateMutate, toast } = vi.hoisted(() => ({
  editAccess: vi.fn(() => true),
  saveMutate: vi.fn(),
  generateMutate: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock("@workspace/api-client-react", () => ({
  useSaveAuditReportDetails: () => ({ isPending: false, mutate: saveMutate }),
  useGenerateAuditConclusionSummary: () => ({ isPending: false, mutate: generateMutate }),
}));
vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast }),
}));
vi.mock("./audit-complete", () => ({
  useAuditEditAccess: editAccess,
}));

const audit = {
  id: "audit-test",
  status: "In Progress",
  reportDetails: {
    values: {
      reportRevision: "legacy revision",
      client: "legacy client",
      objective: "legacy objective",
      progressComment: "legacy progress",
      reportIssueDate: "2026-10-05",
      distribution: "legacy distribution",
      overallConclusion: "Existing overall conclusion",
      headlineConclusion: "Retained conclusion",
    },
    rows: {
      signOff: [{ name: "legacy signatory" }],
      photographs: [{ fileName: "saved-evidence.jpg", description: "Saved photograph caption" }],
    },
  },
} as unknown as Audit;

describe("Audit Report Details editor", () => {
  beforeEach(() => {
    editAccess.mockReset().mockReturnValue(true);
    saveMutate.mockReset();
    generateMutate.mockReset();
    toast.mockReset();
  });
  afterEach(cleanup);

  it("removes exactly the requested tiles and conclusion controls", () => {
    const html = renderToStaticMarkup(<AuditReportDetailsEditor audit={audit} />);
    for (const label of [
      "Document control", "Project profile", "Objective, scope, criteria and method",
      "Overall project progress (when applicable)", "Report issue date",
      "Distribution (names / departments)", "Report sign-off", "Photograph captions",
      "Photographs (match the uploaded evidence file name)",
    ]) expect(html).not.toContain(label);
    for (const value of ["legacy revision", "legacy client", "legacy objective", "legacy progress", "legacy distribution", "legacy signatory", "saved-evidence.jpg", "Saved photograph caption"]) {
      expect(html).not.toContain(value);
    }
    for (const label of [
      "Executive summary and recurring themes", "Recurring themes",
      "Conclusion, distribution and sign-off",
      "Headline conclusion", "Were the objectives achieved?",
      "System effectiveness and priority findings", "Follow-up audit date", "Follow-up audit scope",
    ]) expect(html).toContain(label);
    expect(html).toContain("Retained conclusion");
    expect(html).toContain('data-testid="button-save-report-details"');
    expect(html).toContain('data-testid="button-generate-audit-conclusion"');
  });

  it("sends the current conclusion to AI and fills the field without saving automatically", () => {
    render(<AuditReportDetailsEditor audit={audit} />);
    fireEvent.click(screen.getByTestId("button-generate-audit-conclusion"));

    expect(generateMutate).toHaveBeenCalledWith(
      { id: "audit-test", data: { existingConclusion: "Existing overall conclusion" } },
      expect.objectContaining({ onSuccess: expect.any(Function) }),
    );
    const callbacks = generateMutate.mock.calls[0][1];
    act(() => callbacks.onSuccess({ summary: "The audit reviewed the stated objectives and recorded results." }));

    expect((screen.getByLabelText("Overall conclusion") as HTMLTextAreaElement).value)
      .toBe("The audit reviewed the stated objectives and recorded results.");
    expect(saveMutate).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Overall conclusion"), {
      target: { value: "Manually edited conclusion." },
    });
    expect((screen.getByLabelText("Overall conclusion") as HTMLTextAreaElement).value)
      .toBe("Manually edited conclusion.");
    expect(saveMutate).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({
      title: "AI summary added",
      description: "Review and edit the conclusion before saving report details.",
    }));
  });

  it("does not mutate the report catalog or saved legacy data", () => {
    const before = JSON.stringify(audit);
    renderToStaticMarkup(<AuditReportDetailsEditor audit={audit} />);
    expect(JSON.stringify(audit)).toBe(before);
    expect(auditReportDetailGroups.map(group => group.key)).toEqual([
      "document", "profile", "scope", "summary", "progress", "actions", "photographs", "conclusion",
    ]);
    const conclusion = auditReportDetailGroups.find(group => group.key === "conclusion")!;
    expect(conclusion.fields.map(field => field.key)).toContain("reportIssueDate");
    expect(conclusion.fields.map(field => field.key)).toContain("distribution");
    expect(conclusion.collections?.map(collection => collection.key)).toContain("signOff");
    expect(auditReportDetailGroups.find(group => group.key === "photographs")?.collections?.map(collection => collection.key)).toContain("photographs");
  });

  it("preserves read-only access for remaining fields and save", () => {
    editAccess.mockReturnValueOnce(false);
    const html = renderToStaticMarkup(<AuditReportDetailsEditor audit={audit} />);
    expect(html).toMatch(/<input[^>]*id="rd-conclusion-headlineConclusion"[^>]*disabled=""/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*data-testid="button-save-report-details"/);
    expect(html).not.toContain('data-testid="button-generate-audit-conclusion"');
  });
});
