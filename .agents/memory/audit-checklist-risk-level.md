---
name: Audit Checklist Risk Level
description: Which QMS Audit Checklist dialogs may omit Risk Level
---
Risk Level is optional only when creating a standard Checklist item. Editing an item and creating a Good Practice must continue to require a Risk Level selection.

**Why:** The user requested that only the New Checklist Item popup make Risk Level optional and explicitly asked to preserve the field's behavior elsewhere.

**How to apply:** Keep create and edit request contracts separate. The standard create dialog may send an explicit null; retain required client validation for edit and Good Practice dialogs.
