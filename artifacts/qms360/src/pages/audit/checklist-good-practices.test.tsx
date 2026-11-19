import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ChecklistGoodPractices } from "./checklist-good-practices";

vi.mock("@/lib/use-lov", () => ({ useLov: () => ({ options: [{ value: "QMS", label: "Quality Management" }] }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: [
    { id: "procedure", fileName: "procedure.pdf", storageUrl: "/api/files/procedure" },
    { id: "photo", fileName: "photo.jpg", storageUrl: "/api/files/photo" },
    { id: "unrelated", fileName: "unrelated.pdf", storageUrl: "/api/files/unrelated" },
  ] }),
}));

describe("Conforming and Good Practices", () => {
  it("maps only checklist Good Practices to the four columns and displays the linked evidence", () => {
    const base = { clause: "9.2", auditArea: "QMS", question: "Audit question is not the description" };
    const html = renderToStaticMarkup(<ChecklistGoodPractices auditId="audit-1" checklist={[
      { ...base, id: "good", auditFinding: "Good Practices", description: "Indexed records", evidenceIds: ["procedure", "photo"] },
      { ...base, id: "ofi", auditFinding: "OFI", description: "Exclude OFI" },
      { ...base, id: "legacy", result: "Good Practices", description: "Exclude legacy result" },
      { ...base, id: "standalone", source: "finding", auditFinding: "Good Practices", description: "Exclude standalone finding" },
    ]}/>);
    const headers = [...html.matchAll(/<th [^>]+>([^<]+)<\/th>/g)].map(match => match[1]);
    expect(headers).toEqual(["Clause Reference", "Audit Area", "Description", "Evidence"]);
    for (const value of ["9.2", "Quality Management", "Indexed records", "procedure.pdf", "photo.jpg"]) expect(html).toContain(value);
    expect(html).not.toMatch(/Exclude|unrelated\.pdf|Audit question is not the description/);
  });

  it("shows the empty state without sample or editable rows", () => {
    const html = renderToStaticMarkup(<ChecklistGoodPractices auditId="audit-1" checklist={[]}/>);
    expect(html).toContain("No checklist items marked Good Practices.");
    expect(html).not.toMatch(/<(input|textarea)\b/);
  });
});
