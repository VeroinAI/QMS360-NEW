---
name: Audit Plan date boundaries
description: All Plan date/time fields must use the selected child audit's actual From/To dates.
---

Every entered Audit Plan date/time must fall within the selected child audit's From Date and To Date, inclusive of both complete calendar days. This includes Start, End, any saved Opening/Closing Meeting timestamps and Activity dates. Do not substitute the parent annual programme's range or year-based DTO fallbacks.

**Why:** The user explicitly requires the dates entered on Create Audit to constrain all dates on Create Audit Plan, with an error that states the allowed range so the input can be corrected.

**How to apply:** Enforce the rule both in the form and on create/update APIs using the authoritative source audit dates. Preserve existing time-order checks and date/time storage conventions. Missing or invalid source dates need a clear corrective error, not an invented range. Apply the same boundary policy to any additional activity-row dates introduced later.

Opening Meeting and Closing Meeting are required on Create Audit Plan at
sequence numbers 13 and 14 respectively.

**Why:** On 2026-10-12 the user reversed the earlier removal request and
explicitly requested both required fields back at their original sequence numbers.

**How to apply:** Follow this latest requirement rather than the superseded
removal request. Never invent meeting dates from Plan dates to satisfy validation.
Preserve existing meeting data and the linked Audit date boundaries.

On the New Plan screen, every Plan and activity date picker opens at the
individual Audit's From-date month and year, even when the field already has
a date. Opening the picker only changes the visible calendar, not the input.

**Why:** The user requested direct access to the scheduled Audit period rather
than navigating from the current month or entering the date manually.

**How to apply:** Use the linked individual Audit's actual From Date on each
opening; retain existing date values, time selection and inclusive validation.