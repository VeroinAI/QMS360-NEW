import { listAuditRoles, listRoleAssignmentDepartments, listRoleAssignmentProjects } from "@workspace/api-client-react";
import type { DronaUserTemplateOptions } from "./drona-user-template-workbook";

/** Fetch current authorized choices on each download, including every role page. */
export async function loadDronaUserTemplateOptions(): Promise<DronaUserTemplateOptions> {
  const roles = (async () => {
    const first = await listAuditRoles({ page: 1, limit: 200 });
    const items = [...first.items];
    const pages = Math.ceil(first.total / first.limit);
    for (let page = 2; page <= pages; page++) {
      const next = await listAuditRoles({ page, limit: 200 });
      items.push(...next.items);
    }
    return items;
  })();
  const [roleChoices, projects, departments] = await Promise.all([
    roles, listRoleAssignmentProjects({ application: "audit" }), listRoleAssignmentDepartments({ application: "audit" }),
  ]);
  return { roles: roleChoices, projects, departments };
}
