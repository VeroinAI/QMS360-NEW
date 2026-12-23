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
| Top strip | 11px | 600 |
| "LESSON LEARNED" box | 15px | 800 |
| "Quality" badge | 14px | 800 |
| Headline (22px on phones) | 28px | 800 |
| Project name, impact line | 13px | 600 / 800 |
| Row label / row text | 11px / 14px | 800 / 600 |
| Photo labels | 16px | 800 |
| Footer and app button | 15px | 700 / 800 |

Font everywhere: `'Segoe UI', Arial, sans-serif`. Devices without Segoe UI show Arial.

## Make an email from a lesson report
1. Read the report and copy project, impact and discipline exactly into JSON shaped like `assets/sample-input.json`.
2. Write the headline and four lines following `references/ai-prompt.md`.
3. Take the first before photo and first after photo, crop as below.
4. Run `node scripts/render.mjs input.json --preview before.jpg after.jpg > output.html` (embeds the images so the file opens on its own). Omit the photo arguments when `hasPhotos` is false.
5. Run the check, then give the user `output.html`.

## Design, top to bottom (600px wide)
1. Thin strip: "AI-generated email · Provided by QMS 360 Digital" ("Provided by QMS 360 Digital" when no AI line was used)
2. Purple header: logo, "LESSON LEARNED" box, "Quality" badge on one line; then headline and project name. "Quality" is fixed, like the logo, whatever the lesson's category
3. One line: impact and discipline
4. Text rows: What happened, Root cause, Correction, Corrective action
5. Large photos: before and after (stacked full width on phones)
6. Dark purple footer: "Review the attached PDF and apply the relevant actions to your project." and the button "Click here to view in app" linking to https://digital.algihaz.com/webapp/index3

No reference number and no categorization in the body. Negative red is the deep maroon #6B1F24.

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
Outlook ignores CSS cropping. Before attaching, centre-crop each photo to 594x792 px JPEG (shown at 297x396), under 150 KB. Use the first before photo and first after photo. If either is missing or cannot be processed, pass `hasPhotos: false` and the photo block is removed.

## Positive impact
The impact line, the What happened row and both photo label bands show in green. Photo labels become "Before" and "After". Rows with no text in the record are removed.

## Phones
Below 520px the headline is smaller and each row label sits above its text. Keep the `<style>` block in the head when sending; some mail apps ignore it, so test on the phones staff use.

## Outlook rules (keep when editing or porting)
- Classic Outlook for Windows renders with Word: keep the `<!--[if mso]-->` blocks, and put spacing and borders on table cells, never on `div` or `span`.
- The mail code must not strip HTML comments or the head `<style>` (no minifier or CSS inliner that removes them).
- Images are CID attachments with the sizes under Photos. `--preview` output uses embedded data images and is for browsers only, never for sending.

## Before release
Deploy to the QA server first, with the rule's recipients set to testers only so real users are not emailed. Check classic Outlook for Windows, new Outlook, Outlook on the web, and Outlook on iPhone and Android. Check a long project name, missing photos, a positive lesson and an unavailable AI service.
