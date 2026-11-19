import { ImportLessonsDronaUsersBody, ImportLessonsDronaUsersResponse } from "@workspace/api-zod";
import { createDronaImportRouter } from "./audit-drona-import";
import { importWorkspaceDronaUsers } from "../lib/drona/audit-import";

export default createDronaImportRouter({
  application: "lessons",
  body: ImportLessonsDronaUsersBody,
  response: ImportLessonsDronaUsersResponse,
  run: input => importWorkspaceDronaUsers({ ...input, application: "lessons" }),
});
