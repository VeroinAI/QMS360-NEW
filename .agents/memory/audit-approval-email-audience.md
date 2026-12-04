---
name: Audit approval email audience
description: Privacy and recipient rules for Audit Schedule approval messages and final PDF.
---

Approval-request emails go to active members of the current approval role. Each successful intermediate approval sends the memo to the next active approval role. By default, the final approval PDF goes to the submitting user and the people who actually approved, not every member of each approval role. The exception is an enabled parent Audit Schedule final-approval Email Rule selecting workspace roles: its selected active role members replace that default audience (deduplicated), rather than being added to it. A final rule using another recipient mode retains the default audience.

When a parent Audit Schedule (programme) or child Audit is sent back, the default audience is its creator plus CC people who approved during the current submission and the reviewer sending it back. Never automatically include other eligible role members or approvers from earlier submissions. A matching rule controls enablement. The subsequently requested explicit CC-role configuration is the exception: selected active role members are added to CC, including for send-back emails. Do not also dispatch a generic email rule for the same send-back event.

**Why:** Approval requests and review comments should reach only participants in that specific submission. The final parent Schedule notification is explicitly configurable by the administrator to reach selected role audiences; it does not contain send-back review comments.

**How to apply:** Keep default To recipients tied to the saved approval chain and actual actions. The To-role override remains limited to enabled parent final approval. Explicitly configured CC roles are additive for every matching event; show administrators that review comments also reach these CC users. If no CC roles are configured, retain the previous participant-only behavior.

**Why for the CC exception:** The user explicitly requested application-role CC selection in Email Rule editing and delivery when the event is triggered. This is an administrator-configured audience grant, not automatic expansion to all eligible reviewers.

Project-scoped Audit role emails must match the triggering record's scope. For a child schedule or Audit Plan, only assignments covering its project (or department for a process audit) qualify. A programme uses the scopes of its linked child schedules, so an assignment covering any included project or department qualifies. Organization-wide assignments with no project, business-unit, or department restrictions remain eligible. Apply this to Email Rule To/CC, saved Audit Plan circulation, and approval-stage role recipients; keep other applications and explicit individual/external recipients unchanged.

**Why:** The business reported that selecting an Audit workspace role for a Project A event emailed role members assigned to other projects.

**How to apply:** Resolve the actual event's project/department through its Audit record links before expanding role memberships. Do not rely on the user's primary project field or the role name alone.

Audit Programme withdrawal has its own configurable Email Rule event and dispatches only after the withdrawal transaction commits. It uses the administrator-selected rule audience and template; it is not an approval-stage message and must not inherit pending approver recipients or auto-create a rule.

**Why:** The user requested a configurable email trigger when a Programme is withdrawn from approval.

**How to apply:** Keep withdrawal separate from submit, approve and send-back dispatch. Preserve the existing cancellation of pending workflow emails, then dispatch the withdrawal event after commit.