// Fails unless the rendered email is the approved template with only the variable parts filled in.
import { readFileSync } from 'node:fs';

const read = (file) => readFileSync(file, 'utf8').replace(/\r\n/g, '\n').trim()
  .replace(/src="data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/=]+"/g, 'src="IMG"')
  .replace(/src="cid:\w+"/g, 'src="IMG"');
const template = read(new URL('../assets/template.html', import.meta.url));
const output = read(process.argv[2]);

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const VALUES = {
  impact_color: '#(?:1E5C38|6B1F24)',
  event_color: '#(?:1E5C38|6B1F24)',
  event_tint: '#(?:ECF5EF|F4ECEC)',
  before_label: '(?:Before|&#10005; Found like this)',
  after_label: '(?:After|&#10003; Fixed like this)',
  origin: '(?:AI-generated email &nbsp;&middot;&nbsp; Provided by|Provided by)',
};
const OPTIONAL = ['photos', 'root_cause', 'correction', 'corrective_action'];
const fill = (part) => part.split(/\{\{(\w+)\}\}/)
  .map((piece, i) => (i % 2 ? VALUES[piece] ?? '[^<]+' : escape(piece))).join('');

// Each optional block must appear complete or not at all.
const blocks = new RegExp(`<!--(${OPTIONAL.join('|')})-->([\\s\\S]*?)<!--/\\1-->`, 'g');
let pattern = '';
let last = 0;
for (const m of template.matchAll(blocks)) {
  pattern += `${fill(template.slice(last, m.index))}(?:${fill(m[0])})?`;
  last = m.index + m[0].length;
}
pattern += fill(template.slice(last));

if (!new RegExp(`^${pattern}$`).test(output)) {
  console.error('FAIL: the email differs from the approved template (wording, layout, style or a missing section)');
  process.exit(1);
}
console.log('PASS: matches the approved design');
