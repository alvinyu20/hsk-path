/* Sends review packs to DeepSeek and saves its replies (22 Dec 2026): the step Alvin used to do by pasting each pack into DeepSeek on his phone.
 * Each pack goes as it is, as the only message, to DeepSeek V4 Pro with thinking on (the model the Worker uses for writing marks), through
 * Alibaba's DashScope (env DASHSCOPE_API_KEY, the GitHub secret). The reply is streamed (a long pack with thinking takes minutes) and saved as
 * replies/<pack name>.txt next to the pack (review/chinese-ai-new-items/replies/, review/ai-reports/replies/), the text exactly as DeepSeek wrote it, ready for the usual checks before anything is applied.
 *
 *   node tools/deepseek-review.js review/chinese-ai-new-items/gwrite-audit-1-of-5.md [more packs]   (the workflow passes the packs a push added or changed)
 *   --model qwen-plus   another DashScope model     --no-think   thinking off     --dry   print what would be sent, send nothing
 * Packs run three at a time; a failed one is tried once more. Exit 1 if any pack got no reply. */
const fs = require('fs'), path = require('path');
const args = process.argv.slice(2), has = (k) => args.includes(k), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const MODEL = opt('--model', 'deepseek-v4-pro'), THINK = !has('--no-think'), DRY = has('--dry');
const packs = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--model' && /\.md$/.test(a));
const ROOT = path.join(__dirname, '..');   // a reply goes into replies/ next to its pack
const KEY = process.env.DASHSCOPE_API_KEY;
if (!packs.length) { console.log('no packs to send'); process.exit(0); }
if (!KEY && !DRY) { console.log('DASHSCOPE_API_KEY is not set'); process.exit(1); }

// the reply limit counts DeepSeek's thinking too: at 16,000 tokens a 38 KB pack's thinking used it all up (22 Dec), so ask for the most the
// model allows and step down if the API refuses the number
const LIMITS = [65536, 32768, 16384];
let limitAt = 0;
async function ask(text) {
  const body = { model: MODEL, stream: true, enable_thinking: THINK, max_tokens: LIMITS[limitAt], messages: [{ role: 'user', content: text }] };
  const r = await fetch('https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions', {
    method: 'POST', headers: { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(25 * 60000) });
  if (!r.ok) {
    const t = await r.text();
    if (r.status === 400 && /max_tokens|max_completion|range|exceed/i.test(t) && limitAt < LIMITS.length - 1) { limitAt++; console.log('max_tokens ' + LIMITS[limitAt - 1] + ' refused; trying ' + LIMITS[limitAt]); return ask(text); }
    throw new Error(r.status + ' ' + t.slice(0, 300));
  }
  const dec = new TextDecoder(); let buf = '', out = '', think = 0, finish = '';
  for await (const chunk of r.body) {
    buf += dec.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim(); if (data === '[DONE]') continue;
      let j; try { j = JSON.parse(data); } catch (e) { continue; }
      const c = (j.choices || [])[0] || {}; const d = c.delta || {};
      if (d.content) out += d.content;
      if (d.reasoning_content) think += d.reasoning_content.length;
      if (c.finish_reason) finish = c.finish_reason;
    }
  }
  if (!out.trim()) throw new Error('empty reply (finish: ' + (finish || 'none') + ', thinking ' + think + ' chars)');
  return { out, think, finish };
}

async function one(p) {
  const file = path.isAbsolute(p) ? p : path.join(ROOT, p);
  if (!fs.existsSync(file)) { console.log('skip (gone): ' + p); return true; }
  const name = path.basename(file, '.md'), text = fs.readFileSync(file, 'utf8');
  if (DRY) { console.log('would send ' + name + ' (' + Buffer.byteLength(text) + ' bytes) to ' + MODEL + (THINK ? ' with thinking' : '')); return true; }
  for (let tryN = 1; tryN <= 2; tryN++) {
    const t0 = Date.now();
    try {
      const r = await ask(text);
      const outdir = path.join(path.dirname(file), 'replies'); fs.mkdirSync(outdir, { recursive: true });
      fs.writeFileSync(path.join(outdir, name + '.txt'), r.out.trim() + '\n');
      console.log('reply: ' + name + ' (' + Math.round((Date.now() - t0) / 1000) + ' s, ' + r.out.trim().split('\n').length + ' lines, thinking ' + r.think + ' chars' + (r.finish === 'length' ? ', CUT OFF at the length limit' : '') + ')');
      if (r.finish !== 'length') return true;
      if (limitAt < LIMITS.length - 1 && LIMITS[limitAt] < 65536) continue;   // (cut off below the top limit: try again)
      return false;
    } catch (e) { console.log('try ' + tryN + ' failed for ' + name + ': ' + e.message); }
  }
  return false;
}

(async () => {
  const queue = packs.slice(), results = [];
  await Promise.all([0, 1, 2].map(async () => { while (queue.length) { const p = queue.shift(); results.push([p, await one(p)]); } }));
  const bad = results.filter(r => !r[1]).map(r => path.basename(r[0]));
  if (bad.length) { console.log('no full reply for: ' + bad.join(' ')); process.exit(1); }
})();
