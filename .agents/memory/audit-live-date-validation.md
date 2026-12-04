---
name: Live Audit date validation
description: When Audit schedule date errors appear during entry and save
---
QMS Audit schedule date-order and parent-range errors should appear as users enter or change From/To dates, and the same business-rule checks must still run when Save Audit is clicked. Keep server-side checks in place.

**Why:** The user reported that date-range feedback appeared only after clicking Save Audit and requested earlier feedback without removing save-time validation.

**How to apply:** Reuse the same client-side date-range validation for date edits and save. Preserve required-field validation and the API's enforcement.
