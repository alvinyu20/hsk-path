// Template markup checks that browsers do not agree on (3 Dec 2026).
// Safari (and the HTML spec's parser) drops any tag inside a <select> that is not <option>/<optgroup>,
// so a <sc-for> or <sc-if> there leaves an empty menu on an iPhone even though Chromium shows it fine.
// List the options in the markup instead and give each its own `selected="{{…}}"` flag.
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
let bad = 0;
const re = /<select\b[^>]*>([\s\S]*?)<\/select>/g;
for (let m; (m = re.exec(html));) {
  const inner = m[1].replace(/<\/?(option|optgroup)\b[^>]*>/g, '').replace(/[^<]*/g, (t) => t.replace(/\{\{[^}]*\}\}/g, ''));
  const tag = /<\/?[a-z][\w-]*/i.exec(inner);
  if (tag) { bad++; const line = html.slice(0, m.index).split('\n').length; console.error('index.html:' + line + ': ' + tag[0] + ' inside a <select> (Safari drops it, so the menu comes out empty)'); }
}
if (bad) process.exit(1);
console.log('template checks passed');
