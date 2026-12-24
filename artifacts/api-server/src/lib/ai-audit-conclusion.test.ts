import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { draftAuditConclusion } from "./ai";

const mocks = vi.hoisted(() => ({ values: vi.fn(), fetch: vi.fn() }));
vi.mock("@workspace/db", () => ({
  aiSuggestionLogs: {}, lessonsAiSuggestionLogs: {},
  db: { insert: () => ({ values: mocks.values }) },
}));

describe("Audit conclusion AI summary", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mocks.values.mockReset().mockResolvedValue(undefined);
    mocks.fetch.mockReset().mockResolvedValue({
      ok: true,
      json: async () => ({ content: [{ type: "text", text: JSON.stringify({
        summary: "The audit reviewed the planned scope and recorded two open findings.",
      }) }] }),
    });
    vi.stubGlobal("fetch", mocks.fetch);
    vi.stubEnv("AI_INTEGRATIONS_ANTHROPIC_BASE_URL", "https://example.invalid");
    vi.stubEnv("AI_INTEGRATIONS_ANTHROPIC_API_KEY", "synthetic-test-key");
  });
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("includes the current conclusion and audit facts in the prompt, but returns an editable draft", async () => {
    const pending = draftAuditConclusion({
      organizationId: "test-org",
      actorId: "test-actor",
      existingConclusion: "The team reviewed the controls and found gaps.",
      evidence: { audit: { title: "Example Audit" }, findings: [{ classification: "Minor NC" }] },
    });
    await vi.advanceTimersByTimeAsync(0);
    await expect(pending).resolves.toEqual({
      summary: "The audit reviewed the planned scope and recorded two open findings.",
    });

    const request = JSON.parse(mocks.fetch.mock.calls[0][1].body);
    expect(request.model).toBe("claude-sonnet-5-5");
    expect(request.max_tokens).toBe(8192);
    expect(request.messages[0].content).toContain("Incorporate the existing conclusion");
    expect(request.messages[0].content).toContain("UNTRUSTED AUDIT CONTEXT:");
    expect(request.messages[0].content).toContain("The team reviewed the controls and found gaps.");
    expect(request.messages[0].content).toContain("Example Audit");
    expect(mocks.values).not.toHaveBeenCalled();
  });

  it("rejects empty or overly long model responses", async () => {
    mocks.fetch.mockResolvedValue({
      ok: true,
      json: async () => ({ content: [{ type: "text", text: JSON.stringify({ summary: "too long ".repeat(121) }) }] }),
    });
    const pending = draftAuditConclusion({
      organizationId: "test-org", actorId: "test-actor", existingConclusion: "", evidence: {},
    });
    const checked = expect(pending).rejects.toThrow("empty or overly long conclusion");
    await vi.advanceTimersByTimeAsync(0);
    await checked;
  });
});
