---
name: "lesson-learned-email"
description: "Build, change or test the QMS 360 Lessons Learned notification email sent after final approval. Use for its design, AI one-line summaries, template filling and Email Rules integration."
---

# Lessons Learned email

The design below is approved by the business. Keep it unless the user asks for a change.

## Files
- `assets/template.html`: table layout with inline CSS, for Outlook
- `assets/logo.png`: white logo, inline image `cid:logo`
- `assets/sample-input.json`: example record and AI text
- `scripts/render.mjs`: validates, escapes and fills the template (Node, no packages)
- `references/ai-prompt.md`: prompt for the four one-line summaries and headline

Test with: `node scripts/render.mjs assets/sample-input.json > preview.html`
If the app is not in Node, port `render.mjs` and keep the same rules.

## Consistency rules (mandatory)
Every lesson must look identical to the approved design. Only the record text, AI lines and photos change.

- Produce the email ONLY with `scripts/render.mjs` and `assets/template.html`. Never write, redraw or restyle the HTML yourself, and never paste content into a new layout.
- After rendering, run `node scripts/check.mjs output.html`. Deliver only if it passes.
- Never change font, size, weight, colour or spacing to fit long text. Shorten the AI line instead.
- Keep the labels, their order and their wording exactly as in the template. Add no extra sections, icons or emoji.
- Change the template only when the user explicitly asks for a design change.

| Text | Size | Weight |
|---|---|---|
| "LESSON LEARNED" band | 22px | 800 |
| Category badge (top right) | 20px | 800 |
| Headline (28px on phones) | 44px | 800 |
| Box label / value | 11px / 17px | 800 |
| Project and reference | 16px | bold |
| Photo labels | 16px | 800 |
| Row label / row text | 13px / 16px | 800 / 600 |
| Footer | 17px | 700 |

Font everywhere: `'Segoe UI', Arial, sans-serif`. Devices without Segoe UI show Arial.

## Make an email from a lesson report
1. Read the report and copy reference, project, impact, discipline and categorization exactly into JSON shaped like `assets/sample-input.json`.
2. Write the headline and four lines following `references/ai-prompt.md`.
3. Take the first before photo and first after photo, crop as below.
4. Run `node scripts/render.mjs input.json --preview before.jpg after.jpg > output.html` (embeds the images so the file opens on its own). Omit the photo arguments when `hasPhotos` is false.
5. Run the check, then give the user `output.html`.

## Design, top to bottom
1. Purple header: logo left, category badge right (the record's categorization, e.g. Quality), "LESSON LEARNED" band, headline
2. Three boxes: Impact, Discipline, Categorization
3. Project name and Reference No.
4. Two photos: before and after
5. One line each: What happened, Root cause, Correction, Corrective action
6. Dark purple footer, bold white text: "Review the attached PDF and apply the relevant actions to your project."

No "Open the attached PDF" band, no "60-second lesson" label, no long paragraphs.

## Integration
1. Inspect the existing Email Rules module, AI rephrase/summary service and mail sender. Reuse them. Show the user a plan before editing code.
2. Add this as a selectable template on a rule. Other rules must behave as before.
3. Trigger on FINAL approval, in the background, so approval is never blocked. Send once per approval and log the result.
4. Call the AI (with a timeout) using `references/ai-prompt.md`, then pass the reply to `render()`.
5. Pass `render()` the report's `description`, `root_cause`, `correction` and `corrective_action` in `record`. If the AI call fails, times out or returns invalid JSON, call `render(record, {})`. If `render()` returns any `fallbacks`, retry the AI once, then send with the fallbacks and log them. The email always goes out in this design, using the report's own text where the AI line is unavailable.
   If `render()` itself throws (a required record field is missing), send the rule's existing plain email with the PDF and log it.
6. Attach the approved PDF. Attach logo and photos inline (CID: `logo`, `before`, `after`).
7. To and CC come from the rule. For all-user lists, offer BCC to avoid reply-all.
8. Send automatically on final approval. No approver preview or test-send button unless the user asks.

## Photos
Outlook ignores CSS cropping. Before attaching, centre-crop each photo to 608x600 px JPEG (shown at 304x300), under 150 KB. Use the first before photo and first after photo. If either is missing or cannot be processed, pass `hasPhotos: false` and the photo block is removed.

## Positive impact
Impact, the What happened row and both photo label bands show in green. Photo labels become "Before" and "After". Rows with no text in the record are removed.

## Phones
Below 520px the headline is smaller and each row label sits above its text. Keep the `<style>` block in the head when sending; some mail apps ignore it, so test on the phones staff use.

## Outlook rules (keep when editing or porting)
- Classic Outlook for Windows renders with Word: keep the `<!--[if mso]-->` blocks, and put spacing and borders on table cells, never on `div` or `span`.
- The mail code must not strip HTML comments or the head `<style>` (no minifier or CSS inliner that removes them).
- Images are CID attachments with the sizes under Photos. `--preview` output uses embedded data images and is for browsers only, never for sending.

## Before release
Deploy to the QA server first, with the rule's recipients set to testers only so real users are not emailed. Check classic Outlook for Windows, new Outlook, Outlook on the web, and Outlook on iPhone and Android. Check a long project name, missing photos, a positive lesson and an unavailable AI service.
