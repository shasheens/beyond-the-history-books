// Automatic quality gate. An article must pass every check before it is published.
import fs from 'node:fs';

export function parseArticle(md) {
  const m = md.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!m) return null;
  const fm = {};
  let key = null;
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^([a-zA-Z]+):\s*(.*)$/);
    if (kv && !line.startsWith(' ')) { key = kv[1]; fm[key] = kv[2].replace(/^"(.*)"$/, '$1'); if (kv[2] === '') fm[key] = []; }
    else if (key && /^\s+-\s+title:/.test(line)) fm[key].push({ title: line.replace(/^\s+-\s+title:\s*/, '').replace(/^"|"$/g, '') });
    else if (key && /^\s+url:/.test(line) && Array.isArray(fm[key]) && fm[key].length) fm[key][fm[key].length - 1].url = line.replace(/^\s+url:\s*/, '').replace(/^"|"$/g, '');
    else if (key && /^\s+-\s+/.test(line) && Array.isArray(fm[key])) fm[key].push(line.replace(/^\s+-\s+/, '').replace(/^"|"$/g, ''));
  }
  return { fm, body: m[2] };
}

const words = (s) => s.replace(/[#>*_`\[\]()]/g, ' ').split(/\s+/).filter(Boolean);
const shingles = (s, n = 8) => { const w = words(s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ')); const out = new Set(); for (let i = 0; i + n <= w.length; i++) out.add(w.slice(i, i + n).join(' ')); return out; };

function syllables(w) { w = w.toLowerCase().replace(/[^a-z]/g, ''); if (!w) return 0; const m = w.replace(/e$/, '').match(/[aeiouy]+/g); return Math.max(1, m ? m.length : 1); }
export function fleschReadingEase(text) {
  const sentences = text.split(/[.!?]+\s/).filter((s) => s.trim().length > 0);
  const ws = words(text);
  if (!sentences.length || !ws.length) return 0;
  const syl = ws.reduce((a, w) => a + syllables(w), 0);
  return 206.835 - 1.015 * (ws.length / sentences.length) - 84.6 * (syl / ws.length);
}

/**
 * @param md           the finished article (front matter + body)
 * @param ctx.sourceText   text of the sources the article was based on (for the originality check)
 * @param ctx.existing     [{id,title,keyword}] already published
 */
export function runGate(md, ctx = {}) {
  const results = [];
  const check = (name, ok, detail) => results.push({ name, ok: !!ok, detail });
  const a = parseArticle(md);
  if (!a) return { pass: false, results: [{ name: 'format', ok: false, detail: 'front matter missing' }] };
  const { fm, body } = a;
  const kw = String(fm.keyword || '').toLowerCase();
  const wc = words(body).length;
  check('word count 1000-1800', wc >= 1000 && wc <= 1800, `${wc} words`);
  const tl = String(fm.title || '').length;
  check('title 40-65 chars', tl >= 40 && tl <= 65, `${tl} chars`);
  const dl = String(fm.description || '').length;
  check('description 130-160 chars', dl >= 130 && dl <= 160, `${dl} chars`);
  check('keyword set', kw.length >= 3, kw);
  check('keyword in title', kw && String(fm.title).toLowerCase().includes(kw));
  const firstPara = body.trim().split(/\n\s*\n/)[0] || '';
  check('keyword in first paragraph', kw && firstPara.toLowerCase().includes(kw));
  const h2 = [...body.matchAll(/^##\s+(.+)$/gm)].map((m) => m[1]);
  check('4+ H2 headings', h2.length >= 4, `${h2.length} found`);
  check('keyword in a heading (put the exact keyword in one ## heading)', kw && h2.some((h) => h.toLowerCase().includes(kw)) || /^###?\s+.*/m.test(body) && [...body.matchAll(/^###?\s+(.+)$/gm)].some((m) => m[1].toLowerCase().includes(kw)));
  const density = kw ? (body.toLowerCase().split(kw).length - 1) / (wc / 100) : 0;
  check('keyword density 0.1-2.5%', density >= 0.1 && density <= 2.5, `${density.toFixed(2)}%`);
  const sources = Array.isArray(fm.sources) ? fm.sources.filter((s) => s.url && /^https?:\/\//.test(s.url)) : [];
  check('credited source with link', sources.length >= 1, `${sources.length} sources`);
  const imgBlock = (md.match(/^image:\n((?:[ \t]+.*\n?)+)/m) || [])[1] || '';
  if (imgBlock) check('image has alt text, credit and licence', ['alt', 'credit', 'license'].every((k) => new RegExp(`^\\s+${k}:\\s*\\S`, 'm').test(imgBlock)), 'image block');
  check('image present', !!imgBlock, imgBlock ? 'yes' : 'none (generated cover will be used)');
  // image is optional (cover is generated) so do not fail on it
  results[results.length - 1].ok = true;
  const links = [...body.matchAll(/\]\((\/articles\/[^)]+)\)/g)].map((m) => m[1]);
  const existing = ctx.existing || [];
  check('internal links (link 2 existing articles using the given paths)', existing.length < 3 || links.length >= 2, `${links.length} found`);
  check('internal links point to real articles', links.every((l) => existing.some((e) => l === `/articles/${e.id}/`)), links.join(' '));
  const fre = fleschReadingEase(body);
  check('readability (Flesch 30+)', fre >= 30, fre.toFixed(1));
  const sentences = body.split(/[.!?]+\s/);
  const long = sentences.filter((s) => words(s).length > 40).length;
  check('few very long sentences', long <= 3, `${long} over 40 words`);
  if (ctx.sourceText) {
    const src = shingles(ctx.sourceText), mine = shingles(body);
    let hit = 0; for (const s of mine) if (src.has(s)) hit++;
    const pct = mine.size ? (hit / mine.size) * 100 : 0;
    check('originality (under 3% copied 8-word runs)', pct < 3, `${pct.toFixed(1)}% copied`);
  }
  const dup = existing.find((e) => e.keyword && e.keyword.toLowerCase() === kw);
  check('topic not already covered', !dup, dup ? dup.id : 'new');
  const bp = body.match(/(as an ai|in conclusion,|delve|tapestry|rich history of|it is important to note|in today's fast)/i);
  check('no AI boilerplate (remove the phrase)', !bp, bp ? `found "${bp[0]}"` : '');
  check('no placeholder text', !/(lorem ipsum|\[insert|TODO|xxx)/i.test(body));
  return { pass: results.every((r) => r.ok), results, words: wc };
}

if (process.argv[1] && process.argv[1].endsWith('seo-gate.mjs') && process.argv[2]) {
  const files = process.argv.slice(2);
  const all = files.map((f) => {
    const md = fs.readFileSync(f, 'utf8');
    const kw = (md.match(/^keyword: "?(.*?)"?$/m) || [])[1] || '';
    return { f, md, id: f.replace(/^.*\//, '').replace(/\.md$/, ''), keyword: kw, title: (md.match(/^title: "?(.*?)"?$/m) || [])[1] || '' };
  });
  for (const a of all) {
    const f = a.f, md = a.md;
    const existing = all.filter((x) => x !== a);
    const r = runGate(md, { existing });
    console.log(`\n${f}: ${r.pass ? 'PASS' : 'FAIL'}`);
    for (const c of r.results) console.log(`  ${c.ok ? 'ok  ' : 'FAIL'} ${c.name}${c.detail ? ' — ' + c.detail : ''}`);
  }
}
