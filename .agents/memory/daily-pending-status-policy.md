---
name: Daily Pending Days status policy
description: Entity-specific Daily input rows and preservation of historical pending counts.
---

Daily Submission Pending Days inputs use only Under Review for Client, and
Status A–E for Algihaz and Supplier. Overall status totals and entity subtotals
use only these applicable rows.

**Why:** The business explicitly requested these entity-specific inputs,
replacing the identical six-status grid for every entity.

**How to apply:** Keep form requirements and submission validation aligned so
hidden rows never block submission. Removing rows from the input screen must
not delete old saved counts or rewrite saved historical snapshots. Keep summary values
derived and read-only, not separate editable stored balances.

Newly generated Daily Submission report PDFs use the same applicable entity
rows, six-status overall summary and highlighted totals as the entry screen.
Derive PDF pending cards and totals from the applicable saved inputs, not old
stored computed totals that still include the removed rows.

**Why:** The user explicitly extended the input-screen changes to section 07
of the downloaded Daily Submission Report.

**How to apply:** Use the shared download/email report generator; preserve other
report sections, source data, saved baselines and previously frozen attachments.
