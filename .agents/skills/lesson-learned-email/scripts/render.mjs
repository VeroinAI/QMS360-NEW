import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const TEMPLATE = new URL('../assets/template.html', import.meta.url);
const LIMITS = { headline: 40, what_happened: 52, root_cause: 52, correction: 52, corrective_action: 52 };
// Report field behind each row, used when the AI line is unavailable.
const SOURCE = { what_happened: 'description', root_cause: 'root_cause', correction: 'correction', corrective_action: 'corrective_action' };
const FALLBACK_MAX = 160;
const ROWS = ['what_happened', 'root_cause', 'correction', 'corrective_action'];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function render(record, ai) {
  for (const k of ['reference', 'project', 'impact', 'discipline', 'categorization', 'description']) {
    if (!String(record?.[k] ?? '').trim()) throw new Error(`Record field missing: ${k}`);
  }
  const positive = /^positive$/i.test(String(record.impact).trim());
  const clean = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().replace(/\.+$/, '') : '');
  const shorten = (v) => (v.length <= FALLBACK_MAX ? v : `${v.slice(0, FALLBACK_MAX).replace(/\s+\S*$/, '').replace(/[,;:.]$/, '')}…`);

  // A missing or unusable AI line is replaced by the report's own text, so no section is ever blank.
  const text = {};
  const fallbacks = [];
  for (const [k, max] of Object.entries(LIMITS)) {
    const source = k === 'headline' ? '' : clean(record[SOURCE[k]]);
    if (k !== 'headline' && !source) { text[k] = ''; continue; } // nothing in the report: no row
    const line = clean(ai?.[k]);
    if (line && line.length <= max) { text[k] = line; continue; }
    fallbacks.push(k);
    text[k] = k === 'headline'
      ? (positive ? 'A good practice worth repeating?' : 'Could this happen on your site?')
      : shorten(source);
  }

  let html = readFileSync(TEMPLATE, 'utf8');
  const drop = (k) => { html = html.replace(new RegExp(`<!--${k}-->[\\s\\S]*?<!--/${k}-->`), ''); };
  ROWS.filter((k) => !text[k]).forEach(drop);
  if (!record.hasPhotos) drop('photos');

  // Break a long headline into two even lines, as in the approved design.
  const gaps = [...text.headline.matchAll(/ /g)].map((m) => m.index);
  const mid = text.headline.length / 2;
  const cut = text.headline.length > 24 ? gaps.sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0] : undefined;
  const headline_lines = cut === undefined ? esc(text.headline)
    : `${esc(text.headline.slice(0, cut))} <br>${esc(text.headline.slice(cut + 1))}`;

  const values = {
    ...record,
    ...text,
    headline_lines,
    impact_color: positive ? '#1B6E3C' : '#B3261E',
    event_color: positive ? '#1B6E3C' : '#B3261E',
    event_tint: positive ? '#E8F6EC' : '#FDEDEB',
    before_label: positive ? 'Before' : '&#10005; Found like this',
    after_label: positive ? 'After' : '&#10003; Fixed like this',
  };
  const raw = new Set(['before_label', 'after_label', 'headline_lines']);
  html = html.replace(/\{\{(\w+)\}\}/g, (_, k) => (raw.has(k) ? values[k] : esc(values[k] ?? '')));

  return {
    subject: `Lesson Learned: ${text.headline}`,
    html,
    fallbacks,
    inline: record.hasPhotos ? ['logo', 'before', 'after'] : ['logo'],
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // usage: render.mjs input.json [--preview before.jpg after.jpg]
  const [input, flag, before, after] = process.argv.slice(2);
  const { record, ai } = JSON.parse(readFileSync(input, 'utf8'));
  let { html } = render(record, ai);
  if (flag === '--preview') {
    const uri = (file, type) => `data:image/${type};base64,${readFileSync(file).toString('base64')}`;
    html = html.replace('cid:logo', uri(new URL('../assets/logo.png', import.meta.url), 'png'));
    if (before && after) html = html.replace('cid:before', uri(before, 'jpeg')).replace('cid:after', uri(after, 'jpeg'));
  }
  process.stdout.write(html);
}
