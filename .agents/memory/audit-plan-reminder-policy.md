---
name: Missing Audit Plan reminders
description: Scheduled reminder eligibility and recipients for audits without a plan.
---

The reminder is opt-in through Email Rules. It applies at exactly the configured
calendar-day lead time (default 10) before an approved individual audit's planned
start in the tenant's time zone. An active linked plan, including a draft,
suppresses it. Scope the Program Manager and the parent programme's selected
Audit Team Leads to the audit; don't treat the programme's creator as a manager.

**Why:** The requirement is a reminder to create the missing plan, not a general
countdown to every audit. Titles are not unique, and the Plan can't provide the
Lead before it exists.

**How to apply:** Match by individual schedule ID and serialize the check with
Plan creation; persist queue and send-once record together for each planned
start date. Don't traverse unrelated project grants for department reminders.
