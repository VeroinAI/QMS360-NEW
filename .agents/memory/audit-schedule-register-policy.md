---
name: Audit schedule register policy
description: Individual-audit register semantics and preservation of annual programme management.
---

The user asked to remove the cross-programme Audit Register tab from the Schedules landing page. The landing page opens Annual programmes directly; keep individual child audits inside each programme.

**Why:** The removal applies to the landing-page tab, not to the child audit lists or programme workflows.

**How to apply:** Preserve programme creation, navigation and existing approval/actions when changing the register. Apply register filters across all authorized results before paginating; filtering only the currently loaded page omits valid matches.

The Dates filter uses inclusive overlap with the audit's planned period, including audits that start before the selected range but continue into it.

**Why:** Audits can span multiple days; a start-date-only filter would hide audits taking place during the requested dates.

**How to apply:** Support either date boundary independently, reject invalid ranges explicitly, and retain organization-format date entry with ISO values internally.

An audit added while its parent schedule is approved keeps an “Added after schedule approval” badge independently of its Approved status or any later schedule approval cycle.

**Why:** The badge explains when a child audit entered the schedule, not its approval status or when the row was last edited.

**How to apply:** Capture the approval and addition details when creating the child. For historical rows, require matching creation and parent approval events; never infer provenance from a row’s current status or last updated time.
