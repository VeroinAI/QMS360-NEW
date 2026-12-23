---
name: Audit Checklist Risk Level
description: When QMS Audit Checklist disables, clears, or requires Risk Level
---
Risk Level is disabled and blank whenever Audit Findings is "Not applicable" or "Good Practices", and is locked (visible but non-modifiable) whenever Yes/No/NA is "NA". Changing Audit Findings to "Not applicable" or "Good Practices" while a Risk Level is already set must first ask the user to confirm clearing Risk Level; cancelling preserves both prior values. Whenever Audit Findings is set to any other value (such as Minor NC, Moderate NC, Major NC, or OFI) and Yes/No/NA is not "NA", Risk Level is mandatory on both New Checklist Item and Edit Checklist Item (and enforced by the API). When creating a New Checklist Item with no Audit Findings selected, Risk Level remains optional.

**Why:** The product owner requires Risk Level to be mandatory whenever a non-exempt Audit Finding is recorded, even on New Checklist Item creation.

**How to apply:** Enforce both client validation (required indicator + save check) and server validation in `applyChecklistFieldRules`.

Audit Findings options follow Yes/No/NA: Yes allows only Good Practices or Not
applicable; No allows only the NC grades and OFI; unanswered is unrestricted.
Enforce only when the answer or finding changes, so historical mismatched rows
stay editable. Changing an answer that conflicts clears the finding (the table
dropdown asks first).
