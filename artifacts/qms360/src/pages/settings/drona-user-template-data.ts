import { listAuditRoles, listLessonsRoles, listQaqcRoles, listRoleAssignmentDepartments, listRoleAssignmentProjects } from "@workspace/api-client-react";
import type { DronaUserTemplateApplication, DronaUserTemplateOptions } from "./drona-user-template-workbook";

/** Fetch current authorized choices on each download, including every role page. */
export async function loadDronaUserTemplateOptions(application: DronaUserTemplateApplication = "audit"): Promise<DronaUserTemplateOptions> {
  const listRoles = { audit: listAuditRoles, lessons: listLessonsRoles, qaqc: listQaqcRoles }[application];
  const roles = (async () => {
    const first = await listRoles({ page: 1, limit: 200 });
    const items = [...first.items];
    const pages = Math.ceil(first.total / first.limit);
    for (let page = 2; page <= pages; page++) {
      const next = await listRoles({ page, limit: 200 });
      items.push(...next.items);
    }
    return items;
  })();
  const [roleChoices, projects, departments] = await Promise.all([
    roles, listRoleAssignmentProjects({ application }), listRoleAssignmentDepartments({ application }),
  ]);
  return { roles: roleChoices, projects, departments };
}
