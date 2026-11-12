---
name: Drona administrator user discovery scope
description: Customer scope for adding existing Drona QMS users before their first module launch.
---

Keep the requested Add User functionality limited to administrator email search,
retrieval of existing Drona users already assigned to QMS360, and use of existing
QMS360 role-assignment controls before the user's first module launch.

**Why:** The user explicitly corrected discussion of a broader "workflow":
"we only have to implement whatever has asked." Automatic synchronization,
additional approval processes and source-account creation were not requested.

**How to apply:** Reuse current identity links and role controls. Treat existing
application approvals as preserved constraints, not a new process. Assess existing
backend read permissions before requesting any DBA action; do not request DBA
credentials or promise schema changes are unnecessary without checking the target.

The user's first bulk-user phase covers Excel template downloads in all three applications beside
Add user from Drona, not an upload/import or automatic assignment workflow. Follow
the supplied five-column template, leave emails blank, and source choices from
the respective application's Roles & Permissions and existing authorized scope selectors.

**Why:** The user explicitly split this work into two phases and specified only
the downloadable template for the first phase, then explicitly requested the
same functionality in Lessons Learned and QA/QC & Document Governance.

**How to apply:** Preserve the existing button's authorization boundary and
single-user flow. Do not add account creation, file import, automatic role grants,
or extend the feature to other applications without the later request.

Discovery must distinguish an active Drona identity/project membership from the
customer's narrower requirement that a user is already assigned QMS360.

**Why:** Existing login/project-access policy deliberately ignores unconfirmed
module metadata; that does not prove a user is QMS-assigned for this new import.
The actual QMS module identifier is deployment-owned, not established by the
reviewed schema.

**How to apply:** Require an operator-confirmed entitlement mapping and fail
closed if unavailable. Keep discovery's entitlement check separate from the
settled login/project-membership rules; do not guess module names, broaden
discovery to all active users, or silently introduce module gates into login.
