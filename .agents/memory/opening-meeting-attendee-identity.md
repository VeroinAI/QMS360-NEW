---
name: Audit meeting attendee identity
description: How QMS Audit Opening and Closing Meeting attendees are selected and displayed across old and new minutes.
---

New Opening and Closing Meeting attendee selections are stored as Audit user IDs, not display names. Keep existing free-text attendee values readable and retain them when editing older minutes.

**Why:** User selection must distinguish people with the same name, while existing manually entered meeting records must remain intact.

**How to apply:** Offer only active users with approved Audit application access and active Audit roles for new selections in either meeting. Resolve IDs to names in the editor and reports; never print raw IDs as attendee names.

The Closing meeting's “Not represented in Closing meeting” field is the
opening-meeting attendee identities minus the closing-meeting attendee
identities. It is shown after Attendees using the same dropdown presentation,
with all missing attendees automatically selected and no direct editing.

**Why:** On 2026-10-09 the user explicitly requested this business rule without
changing the other Audit workspace behavior.

**How to apply:** Derive the field from the saved opening attendees and current
closing draft so it updates immediately on selection changes and naturally
survives save/reopen. Do not store an independently editable missing-attendee
list or compare display names: different users may share the same name. Keep
legacy typed attendees readable.

The same difference is authoritative in consolidated reports, not the historical
manual participation-limitations text. Preserve that old manual text without
letting it override attendance. Resolve retained former-user records as names
within the organization; unknown identities must never appear as raw UUIDs.

**Why:** Manual role/example text does not establish who attended either meeting.
Recorded empty attendance and absent attendance evidence are different.

**How to apply:** Show “None” for a recorded empty difference, but a missing-data
indicator when either meeting's attendance has not been recorded. Closing drafts
can preview the difference only after attendance is present or being entered.

The Audit Workspace attendance download uses the supplied Word form, including
its branding and tables. Use “To be mapped” only when no mapping exists.
Fields with a mapping but no value display a dash, including project-only
values on a department Process Audit.

**Why:** The register records saved attendance rather than planned
participation. The user explicitly requested User Profile images in both
signature columns, with an empty cell if no image was uploaded.

**How to apply:** Use the saved Opening and Closing Meeting attendees, deduplicate
by identity, and use team membership to group recorded participants. Do not
treat a scheduled participant as present. Embed the current private profile
signature only for a recorded attendee matched by user ID, never by name.
The exported profile image does not establish when attendance was signed.