import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AttendanceRegisterButton, ReportButton, isAuditReportEligible } from "./audit-complete";
const permissions = vi.hoisted(() => ({ canExport: vi.fn(() => true) }));
vi.mock("@/lib/use-audit-capabilities", () => ({
  useAuditCapabilities: () => permissions,
}));

describe("Audit workspace PowerPoint report button", () => {
  it.each(["Complete", "Closed"])("downloads directly instead of navigating for %s audits", status => {
    const html = renderToStaticMarkup(<ReportButton audit={{ id: "audit-1", status }}/>);
    expect(html).toContain("Download PowerPoint report");
    expect(html).toContain('data-testid="button-report-audit-1"');
    expect(html).toContain("Report");
    expect(html).not.toContain("href=");
    expect(html).not.toMatch(/\sdisabled(?:=|\s|>)/);
  });
  it.each(["Draft", "Scheduled", "In Progress"])("preserves the completion gate for %s", status => {
    const html = renderToStaticMarkup(<ReportButton audit={{ id: "audit-1", status }}/>);
    expect(html).toMatch(/\sdisabled(?:=|\s|>)/);
    expect(html).toContain("Report is available once the audit is marked Complete");
    expect(isAuditReportEligible(status)).toBe(false);
  });
});

describe("Audit workspace attendance register button", () => {
  it("allows a permitted download without requiring completion", () => {
    const html = renderToStaticMarkup(<AttendanceRegisterButton auditId="audit-1"/>);
    expect(html).toContain("Download Attendance Register");
    expect(html).not.toMatch(/\sdisabled(?:=|\s|>)/);
  });
  it("disables the download without Audits export permission", () => {
    permissions.canExport.mockReturnValueOnce(false);
    const html = renderToStaticMarkup(<AttendanceRegisterButton auditId="audit-1"/>);
    expect(permissions.canExport).toHaveBeenCalledWith("audits");
    expect(html).toMatch(/\sdisabled(?:=|\s|>)/);
  });
});
