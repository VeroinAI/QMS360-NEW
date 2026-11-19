import { ImportQaqcDronaUsersBody, ImportQaqcDronaUsersResponse } from "@workspace/api-zod";
import { createDronaImportRouter } from "./audit-drona-import";
import { importWorkspaceDronaUsers } from "../lib/drona/audit-import";

export default createDronaImportRouter({
  application: "qaqc",
  body: ImportQaqcDronaUsersBody,
  response: ImportQaqcDronaUsersResponse,
  run: input => importWorkspaceDronaUsers({ ...input, application: "qaqc" }),
});
