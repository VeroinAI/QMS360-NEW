import { describe, expect, it } from "vitest";
import { dronaProjectConflict, projectMatchConflict, type QmsProjectCandidate } from "./project-conflict";

const source = { externalId: "71", code: "P-501", name: "Example project" };
const candidate: QmsProjectCandidate = {
  id: "qms-project", code: source.code, name: source.name, source: "drona",
  external_id: "71", status: "active", deleted_at: null,
};

describe("Drona project conflict diagnostics", () => {
  it.each([
    [{ deleted_at: "2026-01-01" }, "is deleted"],
    [{ status: "inactive" }, "is not active"],
    [{ code: "LEGACY" }, "project code differs"],
    [{ name: "Old name" }, "project name differs"],
    [{ external_id: "72" }, "different Drona source project ID"],
  ])("identifies the rejected project and explains %j", (change, reason) => {
    const error = projectMatchConflict(source, [{ ...candidate, ...change }]);
    expect(error?.status).toBe(409);
    expect(error?.message).toContain(reason);
    expect(error?.message).toContain('"Example project"');
    expect(error?.message).toContain("code: P-501");
    expect(error?.message).toContain("Drona project ID: 71");
    expect(error?.message).toContain("No changes from this operation were saved");
  });
  it("reports all failed checks on a single candidate", () => {
    const error = projectMatchConflict(source, [{ ...candidate, name: "Old", status: "inactive" }]);
    expect(error?.message).toContain("is not active");
    expect(error?.message).toContain("project name differs");
  });
  it("rejects ambiguous matches even when the first candidate is valid", () => {
    expect(projectMatchConflict(source, [candidate, candidate])?.message).toContain("multiple QMS projects");
  });
  it("continues allowing absent candidates for creation", () => {
    expect(projectMatchConflict(source, [])).toBeNull();
  });
  it.each([
    candidate,
    { ...candidate, name: " EXAMPLE PROJECT ", code: " p-501 " },
    { ...candidate, external_id: null },
    { ...candidate, source: "manual", external_id: "72" },
  ])("preserves existing eligible-match behavior", project => {
    expect(projectMatchConflict(source, [project])).toBeNull();
  });
  it("can describe link and history conflicts with the same project context", () => {
    expect(dronaProjectConflict(source, "the link conflicts with retained history").message)
      .toContain("Drona project ID: 71): the link conflicts with retained history");
  });
});
