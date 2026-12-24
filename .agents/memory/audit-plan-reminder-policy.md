---
name: Missing Audit Plan reminders
description: Scheduled reminder eligibility and recipients for audits without a plan.
---

The reminder is opt-in through Email Rules. From the configured calendar-day
lead time (default 10), remind once per tenant-local day from 9 AM, including
on and after the approved individual audit's planned start. An active linked plan,
including a draft, stops it. Scope the Program Manager and the parent programme's selected
Audit Team Leads to the audit; don't treat the programme's creator as a manager.

**Why:** The requirement is a reminder to create the missing plan, not a general
countdown to every audit. The business confirmed overdue audits must keep receiving
reminders until their plan exists. Titles are not unique, and the Plan can't provide the
Lead before it exists.

**How to apply:** Match by individual schedule ID and serialize the check with
Plan creation; persist queue and send-once record together per audit and local day.
Keep the actual planned start in the email. Legacy sends count only on their local
queue date. Don't traverse unrelated project grants for department reminders.

Configured To recipients replace the automatic audience; optional CC is independent.
Audit role choices are scoped to the individual audit, while a named user or typed
address is an explicit rule-admin destination. None of these settings changes the SMTP sender.
The editor no longer offers the automatic audience. Existing rules retain it until
an admin explicitly selects a new To option and saves.

**Why:** Business users need to route this event to particular people or roles without
changing who receives other Audit workflow emails or risking a tenant-wide role broadcast.

A separate opt-in event escalates to Cancellation/Rescheduling: once per planned
start date, from that date, when no plan exists. It only notifies; it does not
change the schedule. The daily reminder was left running alongside it.
