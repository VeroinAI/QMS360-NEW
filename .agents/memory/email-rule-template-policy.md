---
name: Email Rule template policy
description: Per-rule content customization and approval-recipient boundaries
---
Email Rule create/edit must allow administrators to save a subject and body template separately for each rule. The user explicitly extended the original plain-text body requirement on 2026-10-12 to allow selected text to be bold, italic, underlined and colored, with formatting preserved in sent emails. Use the supplied Audit email document as editable examples, not automatic replacement of existing rules.

**Why:** The user asked for per-rule email body details and subsequently authorized rich body formatting; they did not request changes to workflow recipients or approval sequencing.

**How to apply:** Blank template fields retain default content. Personalize supported placeholders from the event and recipient; explicitly mark unavailable values. Preserve the existing SMTP From, queue/retry behavior and workflow attachments.

Custom placeholder creation is administrator-only and workspace-specific. A Lessons Learned placeholder must not be offered in Audit, QA/QC, or Document governance rules, even if its source is shared system context.

Persisted email recipient role selections must remain visible and explicitly removable when their names no longer exist in active role options. Never silently discard or automatically replace them.

**Why:** Testing confirmed that legacy CC roles can remain in the editor state and outgoing payload while no visible checkbox is selected. The resulting role-validation failure is an editor defect as well as stale configuration, not proof that the administrator selected an invalid visible option.

**How to apply:** When maintaining role selectors, compare persisted selections with available options and surface unavailable roles for explicit removal. Preserve recipient boundaries and require an administrator decision rather than silently changing an email audience.

**Why:** The user explicitly required workspace isolation for wizard-created placeholders.

**How to apply:** Carry workspace scope into any future registry and template editor integration. Keep Document governance separate at the user-facing scope even though its current events are recorded under QA/QC.

The user initially limited the placeholder work to a draft-only wizard, then explicitly authorized activation/deactivation and email integration on 2026-10-12.

**Why:** The earlier draft-only restriction no longer applies; do not treat it as a standing prohibition on functional activation.

**How to apply:** Preserve workspace isolation when extending the now-authorized functionality. Do not activate imported browser drafts without the administrator choosing activation.

Protected Audit approval emails must use the workflow queue only, not a second generic rule dispatch.

**Why:** Once templates can contain review comments, a duplicate generic dispatch could expose content outside the saved approval audience or bypass a disabled matching workflow rule.

**How to apply:** Apply content templates inside the existing participant-scoped approval queue. Do not copy the example document's To/CC lists into new recipient rules.

Administrators may explicitly select CC recipients using the same recipient
modes as To, but must choose a different mode for CC. This is a mode-level
restriction, even when two role selections would resolve to different people.
Existing role-only CC rules retain delivery until edited; flag conflicts on
edit instead of silently deleting their CC audience. Resolve CC in the event's
application and tenant, using active roles, assignments and users. Apply CC in
both generic and protected Audit queues without changing To, Reply-To or
duplicating workflow dispatch.

**Why:** The user expanded CC beyond workspace roles and explicitly prohibited
selecting the same Recipient mode for To and CC.

**How to apply:** Enforce this on both the editor and new/updated rules. Preserve
stored legacy delivery, organization isolation and To-over-CC address deduplication.

**Why:** The user requested CC-role maintenance in Edit Rule and actual delivery
for triggered emails. This explicitly configured audience is distinct from
automatically copying sample-document recipients.

Event Email Rules explicitly control report attachments, including Lessons
submission and configured Audit approval emails. No report selection means no
attachment; selecting reports attaches all selected supported PDF/PPT files to the
same event email. Multiple selection must not create separate messages.

**Why:** The user superseded the earlier automatic Lessons submission-PDF rule
with optional, event-specific attachment selection across QMS360. An automatic
PDF must not override an administrator's No attachment choice.

**How to apply:** Preserve recipients, CC, templates and protected approval
audiences. Permit only reports supported for the selected event, validate on
the server, keep private snapshots for retries, and retry selected-report
failures rather than sending without the report. Independent scheduled
distribution and already queued messages retain their existing behavior.
Retain completed snapshots when a later selected report fails; retry only the
unfinished generation and never send an incomplete attachment set. Preserve
legacy single selections; an explicit empty multi-selection clears them.

Lessons Learned “Reject” is a legacy email-event label for the Send back review outcome, not a separate permanent rejection state. Existing rules and selected-event placeholders must continue to recognize both names.

**Why:** Administrators configured a Reject template while the review workflow emitted Send back; the unmatched rule caused a remarks-only fallback email instead of the saved template.

**How to apply:** Keep this compatibility specific to Lessons Learned. Preserve rule priority, actor filters and recipients; do not treat Audit rejection and send-back events as equivalent. Approval dates remain approval-only; use Reviewed at for send-back dates.

Final-level approvals must be separately configurable for Audit Reports, CAR responses,
CAR extensions, Monthly QA/QC reports and Daily Submissions. Monthly and Daily final
events are independent. Preserve existing Programme/Schedule protected email delivery.
An explicit final-stage rule supersedes the older approval rule, including when disabled;
without a final rule, retain the older approval rule rather than losing existing emails.
Keep domain approval history unchanged when classifying email events.

**Why:** The user requested configurable last-approver events across Audit and QA/QC
without disrupting other development or existing email behavior.

**How to apply:** Classify from the saved terminal review outcome, never the approver's
role name or level number. Intermediate approvals, send-back and rejection must not
emit final events. Keep selected reports, recipient scope and one-rule dispatch semantics.

Monthly and Daily report email rules must be independently configurable for all report actions, not only final approval. Preserve shared legacy rules as fallbacks for non-submission actions rather than editing saved configurations.

**Why:** The user confirmed implementation after pointing out that shared events cannot distinguish the two reports' subjects, bodies or recipients; rule names alone do not determine matching.

**How to apply:** For non-submission actions, prefer the matching report-specific rule before considering the shared fallback, retaining actor filters and priority within each group. An explicitly disabled matching specific rule blocks the shared fallback. Dispatch one rule only and preserve audit history and the separate final-approval events.

CSAT, Monthly and Daily submission emails must use separate report-specific events. Never dispatch the shared legacy submission event or use it as a fallback. Existing saved shared rules remain for history only.

**Why:** The user explicitly rejected shared submission events because they could send another report type's wording or recipients. Missing dedicated rules must result in no rule email, not a shared email.

**How to apply:** CSAT uses `qaqc.csat_report.submit`; Monthly and Daily use their corresponding report-specific submission events. Preserve domain history and non-submit event behavior. Require administrators to configure dedicated rules rather than automatically copying shared recipients.

Report attachment choices must include each existing event-specific PDF separately: Monthly report and dashboard, Daily report and dashboard, and CSAT survey only. Multiple selected reports belong on the same email.

**Why:** The user needs the dashboard PDFs as selectable attachments, not just the main report, and explicitly requires multiple documents together.

**How to apply:** Reuse the established download renderers, restrict choices to the triggering report type, and retain retryable generation of every selected attachment before SMTP. Do not invent dashboard choices for CSAT or ambiguous shared legacy events.

Every email path, including scheduled approved-report distribution, must explicitly select the established Monthly or Daily report/dashboard download layout. Generic technical exports are not business email attachments.

**Why:** A business-reported email attachment contained a 28-page raw workflow/data listing while the download buttons produced the correct branded documents. Fixing only event-rule dispatch leaves scheduled distribution capable of producing the wrong format.

**How to apply:** Verify real generated PDFs against the named download layouts, not only mocked renderer calls. Preserve raw-data exports for their existing explicit use, and preserve already-sent or frozen retry attachments rather than rewriting email history.

Monthly Report custom placeholders cover Project Name, Submission Date, Reporting Period and Sent-Back Comments. Department Name is excluded until the business confirms its source; do not infer a report department from manpower rows or project labels.

**Why:** The user approved these four sources after being told that Monthly Reports are project-based and the department source is undefined.

**How to apply:** Keep sources specific to Monthly Reports, not legacy metric entries, Daily or CSAT. Sent-Back Comments belongs only to the Monthly Send Back event, never approval remarks. Expose sources for administrator creation/activation rather than silently activating definitions or changing saved Email Rules.

Daily Report custom placeholders cover Project Name, Report Date, Created By and Sent-Back Comments under Document governance. Department Name remains excluded until its source is confirmed.

**Why:** The user approved these four sources after the project-based report and undefined department source were explained.

**How to apply:** Report Date means the selected report date, not creation/submission time. Created By means the original creator, not the current actor. Restrict comments to Daily Send Back, isolate Daily from Monthly/CSAT, and leave creation/activation and Email Rule edits to administrators.

Every Audit Report email event must include the linked Audit Plan, Word Attendance
Register, stored Additional Documents and Audit Checklist. Optional Audit Report
PDF/PowerPoint selections remain separate.

**Why:** The user explicitly made these four documents mandatory on every QMS Audit
Audit Report email, superseding the earlier optional Attendance Register behavior.

**How to apply:** Resolve all files from the triggering individual Audit, use the
existing workspace renderers and private retryable queue, and do not apply this
bundle to Programme, Schedule, Plan or CAR events.

The built-in `{app_link}` placeholder is organization-wide, not workspace-scoped.
Administrators configure its HTTP(S) URL from Email Placeholders; do not offer it
for rule insertion or accept a rule that uses it until the URL exists. Render the
configured URL as a clickable link in HTML mail and as readable URL text in the
plain-text alternative. This exception does not change custom-placeholder scopes.

**Why:** The business needs one reusable application link in any email event and
requires admins to set it centrally before rules can use it.

**How to apply:** Keep the URL in organization settings, validate it as HTTP(S),
protect it from being cleared while rules reference it, and preserve the usual
tenant boundary for both editing and queued rendering.