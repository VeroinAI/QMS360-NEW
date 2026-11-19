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
single-user flow. Keep template choices specific to the selected application.

The user subsequently authorized second-phase Excel user imports for QMS Audit,
Lessons Learned and QA/QC & Document Governance, with complete-file validation
and no partial saves. Multiple rows for the
same user and role combine selections, but must retain one scope type, including
compatibility with an existing assignment.

**Why:** The user explicitly selected “Keep one scope type” when asked whether
an uploaded user/role could mix project and department access. Importing data
must not silently replace existing scope or widen it to organization-wide access.

**How to apply:** Keep imports additive, reuse eligible identities and existing
role-assignment semantics, and report every conflicting Excel row. Match roles
only within the selected application. Uploads must never grant a different
application's roles, even when role names match.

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

Administrator onboarding must only set up projects from assignments carrying
the configured QMS360 entitlement, including the Excel path.

**Why:** A similarly named project assigned through a different Drona module
can have a different source ID or code and block onboarding despite a valid
QMS360 assignment.

**How to apply:** Use the same assignment-level filter for discovery and
onboarding. Keep conflict, environment, and revocation checks for the QMS360
projects that remain; do not change login or live session membership policy.

Do not use the Drona Project Code to match or validate projects during
administrator Add User or Excel onboarding. Leave existing Project Code
fields and values intact.

**Why:** The user confirmed that Drona's code can refer to another project
and is not reliable for QMS360 onboarding.

**How to apply:** Reuse only the saved environment- and organization-specific
link for an existing project. If an unlinked record might be a duplicate,
require explicit review rather than inferring identity from code, name, or an
unscoped numeric ID. Use a QMS technical code for newly created records.
