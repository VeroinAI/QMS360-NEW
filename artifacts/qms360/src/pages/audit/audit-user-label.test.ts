import { describe, expect, it } from "vitest";
import { auditUserLabel } from "./audit-user-label";

describe("Audit screen user labels", () => {
  it("shows the email beside the name and trims whitespace", () => {
    expect(auditUserLabel(" Example User ", " user@example.test ")).toBe("Example User (user@example.test)");
  });

  it("keeps the name when the email is unavailable", () => {
    expect(auditUserLabel("Example User", null)).toBe("Example User");
  });
});
