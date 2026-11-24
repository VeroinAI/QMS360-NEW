// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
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

describe("Audit Plan calendar opening month", () => {
  it.each(["", "2027-07-10T14:30", "invalid"])("opens at the Audit From date without changing input %s", value => {
    const onChange = vi.fn();
    render(<Input type="datetime-local" calendarStartDate="2027-06-01" value={value} onChange={onChange} />);
    const before = (screen.getByRole("textbox") as HTMLInputElement).value;
    fireEvent.click(screen.getByRole("button", { name: "Open date and time picker" }));
    expect(screen.getByText("June 2027")).toBeDefined();
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe(before);
    expect(onChange).not.toHaveBeenCalled();
  });
  it("allows navigation but resets to the From month on every reopen and uses updated audit bounds", () => {
    const { rerender } = render(<Input type="datetime-local" calendarStartDate="2027-06-01" />);
    fireEvent.click(screen.getByRole("button", { name: "Open date and time picker" }));
    fireEvent.click(screen.getByRole("button", { name: /next month/i }));
    expect(screen.getByText("July 2027")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    fireEvent.click(screen.getByRole("button", { name: "Open date and time picker" }));
    expect(screen.getByText("June 2027")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    rerender(<Input type="datetime-local" calendarStartDate="2028-09-02" />);
    fireEvent.click(screen.getByRole("button", { name: "Open date and time picker" }));
    expect(screen.getByText("September 2028")).toBeDefined();
  });
  it("preserves selected-date month behavior in unrelated fields", () => {
    render(<Input type="datetime-local" value="2028-02-05T09:00" onChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Open date and time picker" }));
    expect(screen.getByText("February 2028")).toBeDefined();
  });
});
