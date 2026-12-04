import { describe, expect, it } from "vitest";
import { scopePages } from "./audit-pptx-scope-layout";

describe("Audit report scope tile layout", () => {
  it("uses the tile width for a project phase line instead of wrapping it early", () => {
    expect(scopePages(
      "3. Project phases covered\n• Project management and organization",
      false,
      22.9,
    )).toEqual([[
      { text: "3. Project phases covered", bold: true, bullet: false },
      { text: "Project management and organization", bold: false, bullet: true },
    ]]);
  });
});
