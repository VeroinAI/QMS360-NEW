import { DronaAccessError } from "./errors";

export type DronaProjectContext = {
  externalId: string;
  code: string;
  name: string;
};

export type QmsProjectCandidate = {
  id: string;
  name: string;
  code: string;
  source: string;
  external_id: string | null;
  status: string;
  deleted_at: unknown;
};

export function dronaProjectConflict(
  project: Omit<DronaProjectContext, "code"> & { code?: string }, reason: string,
) {
  const code = project.code ? `code: ${project.code}; ` : "";
  return new DronaAccessError(409,
    `Cannot link Drona project "${project.name}" (${code}Drona project ID: ${project.externalId}): ${reason}. Administrator review is required. No changes from this operation were saved.`);
}

/** Explain the existing fail-closed checks without changing project eligibility. */
export function projectMatchConflict(
  source: DronaProjectContext, candidates: QmsProjectCandidate[],
): DronaAccessError | null {
  if (candidates.length > 1) {
    return dronaProjectConflict(source, "multiple QMS projects match the project code or legacy name");
  }
  const project = candidates[0];
  if (!project) return null;
  const reasons: string[] = [];
  if (project.deleted_at) reasons.push("the matching QMS project is deleted");
  if (project.status !== "active") reasons.push("the matching QMS project is not active");
  if (project.code.trim().toLowerCase() !== source.code.toLowerCase()) {
    reasons.push("the QMS project code differs from the expected Drona project code");
  }
  if (project.name.trim().toLowerCase() !== source.name.toLowerCase()) {
    reasons.push("the QMS project name differs from the Drona project name");
  }
  if (project.source === "drona" && project.external_id && project.external_id !== source.externalId) {
    reasons.push("the QMS project has a different Drona source project ID");
  }
  return reasons.length ? dronaProjectConflict(source, reasons.join("; ")) : null;
}
