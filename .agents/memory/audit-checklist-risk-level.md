---
name: Audit Checklist Risk Level
description: When QMS Audit Checklist disables, clears, or requires Risk Level
---
Risk Level is disabled and blank whenever Audit Findings is "Not applicable" or "Good Practices", and is locked (visible but non-modifiable) whenever Yes/No/NA is "NA". Changing Audit Findings to "Not applicable" or "Good Practices" while a Risk Level is already set must first ask the user to confirm clearing Risk Level; cancelling preserves both prior values. For other findings, Risk Level remains optional on standard New Checklist Item creation and required when editing.

**Why:** The product owner updated the Checklist rules so non-applicable and Good Practices items carry no Risk Level, and NA rows preserve prior values read-only.

**How to apply:** Enforce both rules in the inline Checklist table, the Add/Edit Checklist Item modal, and the Checklist API endpoints.
