---
name: Audit Plan auditee roles
description: Keeps Auditee and Circulation role selections independent from user-based Audit Plan participants.
---

Audit Plan field 5, Auditee, is a required multi-select of named active Audit
users for the linked project or department. The Lead / Internal Auditor and
Audit Team cannot also be Auditees. For department audits, unrelated project-only
grants do not qualify.

**Why:** The user replaced plan-level role selection with scoped, named people
and explicitly excluded the auditors.

**How to apply:** Use the selected user IDs for plan display, reports and the
existing plan assignment list. Preserve historical role-based plans until
explicitly replaced. Keep activity and circulation choices independent.

## Lead and Audit Team separation

The selected Lead / Internal Auditor must not appear in the Audit Team dropdown.
Selecting an existing team member as lead removes that person from the team.
Changing lead does not automatically restore a previously removed team member.

**Why:** The user explicitly requires these participant selections to be mutually
exclusive, regardless of which field is selected first.

**How to apply:** Compare user IDs, not display names. Keep removal and lead selection
atomic, preserve other team members, and retain the required-team validation if the
removal leaves no team members. Do not modify historical read-only records.

## Activity-level Auditees (replacing Auditee Role)

The Activity Details table no longer displays an Auditee Role column. Both Create Audit Plan and Edit Audit Plan display “Auditees for the Activity” as a multi-select field. On Create Audit Plan, the options for “Auditees for the Activity” are restricted to the users selected in field 5 (Auditee), rows start with no users pre-selected so the user chooses them manually, and each activity row requires at least one selected user from field 5 (both in the UI and on the API). Changing field 5 (or removing a user from field 5 because they were picked as Lead or Audit Team) only strips removed users from activity rows on new plans without auto-selecting new users.

**Why:** Business users removed activity-level Auditee Roles and want per-activity Auditees selected manually (multi-select) from the plan's field 5 Auditees during plan creation rather than auto-populated.

**How to apply:** Keep form and API validation consistent for new plans (`!saved`). Never pre-select field 5 users on new or auto-populated activity rows. Preserve stored `roleIds` and broader historical auditee selections on existing plans when editing legacy records so older plans remain readable and editable without destructive migration.

## Circulation selection policy

Audit Plan Circulation is an independently selected set of Audit workspace roles during creation and editing. Changing auditors, team members or Auditees must not silently rewrite these selections.

**Why:** The user requested an editable, multi-role Circulation field rather than circulation generated from participants, while preserving other ongoing development and existing workflows.

**How to apply:** Preserve older circulation text until a user explicitly selects roles. Keep older API callers compatible and avoid discarding saved selections when they omit the newer field. Role selection alone must not send emails or change approval or notification audiences.