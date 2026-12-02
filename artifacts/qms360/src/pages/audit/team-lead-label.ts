import type { AuditTeamLeadOption } from "@workspace/api-client-react";
import { auditUserLabel } from "./audit-user-label";

export function auditTeamLeadLabel(user: Pick<AuditTeamLeadOption, "fullName" | "email">): string {
  const email = user.email?.trim();
  return email
    ? auditUserLabel(user.fullName, email)
    : `${user.fullName} (Email unavailable)`;
}