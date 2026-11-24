// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Input } from "./input";

afterEach(cleanup);
const hint = "Allowed date range: From 04/10/2026 00:00 to 06/10/2026 23:59 (inclusive).";
const bounds = { min: "2026-10-04T00:00", max: "2026-10-06T23:59:59", dateRangeHint: hint };

describe("Audit Plan date range guidance", () => {
  it("shows the range before entry and associates it with the input", () => {
    render(<Input type="datetime-local" {...bounds} aria-label="Planned Start" />);
    const input = screen.getByRole("textbox") as HTMLInputElement;
    expect(screen.getByText(hint).id).toBe(input.getAttribute("aria-describedby"));
    expect(input.validationMessage).toBe("");
  });
  it.each(["invalid", "03/10/2026 10:00", "07/10/2026 10:00"])("includes both bounds for invalid entry %s", text => {
    render(<Input type="datetime-local" {...bounds} />);
    const input = screen.getByRole("textbox") as HTMLInputElement;
    fireEvent.change(input, { target: { value: text } });
    expect(input.validationMessage).toContain(hint);
    expect(screen.getByRole("alert").textContent).toContain(hint);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    fireEvent.change(input, { target: { value: "06/10/2026 23:59" } });
    expect(input.validationMessage).toBe("");
    expect(screen.queryByRole("alert")).toBeNull();
  });
  it.each(["2026-10-04T00:00", "2026-10-06T23:59"])("accepts inclusive boundary %s", value => {
    render(<Input type="datetime-local" {...bounds} value={value} onChange={() => {}} />);
    expect((screen.getByRole("textbox") as HTMLInputElement).validationMessage).toBe("");
  });
  it("leaves unrelated date fields without Audit-specific hints", () => {
    render(<Input type="datetime-local" />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "invalid" } });
    expect((screen.getByRole("textbox") as HTMLInputElement).validationMessage).not.toContain("Allowed date range");
    expect(screen.queryByText(hint)).toBeNull();
  });
});
