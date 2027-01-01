// Daily pipeline: find a topic, write an original article, check it, publish it.
// Run:  ANTHROPIC_API_KEY=... node scripts/publish.mjs        (set DRY_RUN=1 to print instead of saving)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runGate, parseArticle } from './seo-gate.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ART_DIR = path.join(ROOT, 'src/content/articles');
const STATE = path.join(ROOT, 'data/topics.json');
const MODEL = process.env.MODEL || 'claude-sonnet-5-5';
const PER_RUN = Number(process.env.ARTICLES_PER_RUN || 1);
const DRY = !!process.env.DRY_RUN;
const UA = 'ArticleBot/1.0 (+https://beyondthehistory.org; contact via site)';
const CATS = ['people', 'history', 'mysteries', 'legends', 'lost-places', 'true-crime'];

// Search ideas that fit the site. One is picked per run, rotating through the year.
const QUERIES = {
  mysteries: ['unsolved disappearance', 'unexplained shipwreck mystery', 'unsolved murder historic', 'ghost ship abandoned', 'cold case historical mystery', 'missing expedition lost', 'mysterious death historical figure', 'unidentified historical crime'],
  history: ['turning point battle history', 'forgotten historical event', 'ancient civilization collapse', 'historic disaster fire flood', 'medieval history event', 'revolution uprising history', 'historic treaty betrayal', 'espionage World War II operation'],
  people: ['forgotten pioneering woman history', 'explorer expedition survived', 'inventor overlooked history', 'historical figure remarkable life', 'resistance fighter World War II', 'scientist forgotten discovery', 'queen empress historical', 'abolitionist reformer'],
  'true-crime': ['historic serial killer case','notorious murder trial history','Victorian murder case','unsolved serial murders','infamous criminal history'],
  legends: ['legend folklore historical origin', 'mythical creature folklore origin', 'king arthur legend history', 'curse legend historical', 'lost treasure legend'],
  'lost-places': ['lost city archaeological', 'abandoned ghost town history', 'sunken city', 'ruins ancient abandoned', 'underground city historic'],
};

const LOG = path.join(ROOT, 'data/log.json');
let lastProvider = '';
function logRun(entry) { if (DRY) return; let l = []; try { l = JSON.parse(fs.readFileSync(LOG, 'utf8')); } catch {} l.unshift({ at: new Date().toISOString(), ...entry }); fs.mkdirSync(path.dirname(LOG), { recursive: true }); fs.writeFileSync(LOG, JSON.stringify(l.slice(0, 200), null, 1)); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getJson(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept': 'application/json' } });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json();
}
const slugify = (s) => s.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').split('-').slice(0, 9).join('-');
const q = (s) => JSON.stringify(String(s)); // YAML-safe string

function existingArticles() {
  return fs.readdirSync(ART_DIR).filter((f) => f.endsWith('.md')).map((f) => {
    const a = parseArticle(fs.readFileSync(path.join(ART_DIR, f), 'utf8'));
    return { id: f.replace(/\.md$/, ''), title: a?.fm.title, keyword: a?.fm.keyword, category: a?.fm.category, tags: (() => { try { return JSON.parse(a?.fm.tags || '[]'); } catch { return []; } })() };
  });
}
function loadState() { try { return JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch { return { used: [], rejected: [] }; } }
function saveState(s) { fs.mkdirSync(path.dirname(STATE), { recursive: true }); fs.writeFileSync(STATE, JSON.stringify(s, null, 1)); }

async function loadTopic(title, cat, state) {
  const ex = await getJson(`https://en.wikipedia.org/w/api.php?action=query&redirects=1&prop=extracts|extlinks|pageimages|categories&explaintext=1&exlimit=1&ellimit=60&cllimit=80&piprop=name&titles=${encodeURIComponent(title)}&format=json&origin=*`);
  const page = Object.values(ex.query.pages)[0];
  if (page.missing !== undefined) { state.rejected.push(title); return null; }
  const text = (page.extract || '').slice(0, 14000);
  if (text.length < 3500) { state.rejected.push(title); return null; }
  return { title: page.title || title, category: cat, text, page };
}

async function pickSeedTopic(state, existing) {
  const seeds = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/seeds.json'), 'utf8'));
  const cats = [...Object.keys(seeds), 'true-crime']; // true crime comes round twice as often
  const skip = new Set([...state.used, ...state.rejected].map((x) => x.toLowerCase()));
  const have = new Set(existing.map((e) => (e.keyword || '').toLowerCase()));
  const day = Math.floor(Date.now() / 864e5);
  for (let i = 0; i < 400; i++) { // round-robin over categories, starting at a different one each day
    const cat = cats[(day + i) % cats.length];
    const list = seeds[cat].filter((t) => !skip.has(t.toLowerCase()) && !have.has(t.toLowerCase()));
    if (!list.length) continue;
    const title = list[0];
    const t = await loadTopic(title, cat === 'lost-places' ? 'lost-places' : cat, state);
    skip.add(title.toLowerCase());
    if (t) return t;
  }
  return null;
}

async function pickTopic(state, existing) {
  const fromSeeds = await pickSeedTopic(state, existing);
  if (fromSeeds) return fromSeeds;
  const day = Math.floor(Date.now() / 864e5);
  const cats = Object.keys(QUERIES);
  for (let attempt = 0; attempt < 12; attempt++) {
    const cat = cats[(day + attempt) % cats.length];
    const list = QUERIES[cat];
    const query = list[(day * 3 + attempt) % list.length];
    const res = await getJson(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=30&format=json&origin=*`);
    const skip = new Set([...state.used, ...state.rejected].map((x) => x.toLowerCase()));
    for (const hit of res.query.search) {
      if (skip.has(hit.title.toLowerCase())) continue;
      if (/^(list of|timeline|outline)/i.test(hit.title)) continue;
      const have = existing.some((e) => e.keyword && e.keyword.toLowerCase() === hit.title.toLowerCase());
      if (have) continue;
      const ex = await getJson(`https://en.wikipedia.org/w/api.php?action=query&prop=extracts|extlinks|pageimages|categories&explaintext=1&exlimit=1&ellimit=60&cllimit=80&piprop=name&titles=${encodeURIComponent(hit.title)}&format=json&origin=*`);
      const page = Object.values(ex.query.pages)[0];
      const cats = (page.categories || []).map((c) => c.title).join(' | ');
      if (/(films|television|video games|novels|albums|songs|fictional|anime|manga|characters|comics|animated|cartoons|franchise|musicals|disambiguation|sports clubs|football)/i.test(cats + ' | ' + hit.title)) { state.rejected.push(hit.title); continue; }
      const text = (page.extract || '').slice(0, 14000);
      const years = (text.match(/\b(1[0-9]{3}|20[0-2][0-9]|[1-9][0-9]{2} ?(BC|AD|BCE|CE))\b/g) || []).length;
      if (text.length < 4000 || years < 4) { state.rejected.push(hit.title); continue; } // too thin or too generic // too thin to write 1,000+ words from
      return { title: hit.title, category: cat, text, page };
    }
  }
  throw new Error('No suitable topic found');
}

const GOOD_HOSTS = /(britannica\.com|smithsonianmag\.com|history\.com|bbc\.co\.uk|bbc\.com|nationalgeographic\.com|nps\.gov|loc\.gov|archives\.gov|nationalarchives\.gov\.uk|rmg\.co\.uk|hrp\.org\.uk|britishmuseum\.org|\.ac\.uk|\.edu|worldhistory\.org|historic-uk\.com|nationaltrust\.org\.uk|english-heritage\.org\.uk|jstor\.org|nature\.com|science\.org)/i;
async function extraSources(page) {
  const out = [];
  for (const l of page.extlinks || []) {
    const url = l['*'];
    if (!/^https:/.test(url) || !GOOD_HOSTS.test(new URL(url).hostname)) continue;
    try { const r = await fetch(url, { method: 'HEAD', headers: { 'User-Agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(8000) }); if (r.ok) out.push({ title: new URL(url).hostname.replace(/^www\./, '') + ' – further reading', url }); } catch {}
    if (out.length >= 2) break;
  }
  return out;
}

async function findImage(page) {
  if (!page.pageimage) return null;
  try {
    const file = 'File:' + page.pageimage;
    const info = await getJson(`https://commons.wikimedia.org/w/api.php?action=query&titles=${encodeURIComponent(file)}&prop=imageinfo&iiprop=extmetadata|url&format=json&origin=*`);
    const ii = Object.values(info.query.pages)[0].imageinfo?.[0];
    if (!ii) return null; // not on Commons (could be a restricted local file)
    const m = ii.extmetadata || {};
    const lic = (m.LicenseShortName?.value || '').trim();
    if (!/(public domain|^pd|cc0|cc by(-sa)? [0-9])/i.test(lic)) return null;
    const credit = (m.Artist?.value || 'Wikimedia Commons').replace(/<[^>]+>/g, '').trim().slice(0, 80) || 'Wikimedia Commons';
    return { src: `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(page.pageimage)}?width=1200`, credit, creditUrl: ii.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(file)}`, license: lic };
  } catch { return null; }
}

// ---- Model discovery: ask each provider which models it offers, so a retired model name never breaks the run. ----
const modelCache = {};
async function discover(name) {
  if (modelCache[name]) return modelCache[name];
  let pick;
  if (name === 'gemini') {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY } });
    if (!r.ok) throw httpError('Gemini models', r);
    const ids = (await r.json()).models.filter((m) => (m.supportedGenerationMethods || []).includes('generateContent')).map((m) => m.name.replace(/^models\//, ''))
      .filter((id) => /^gemini-/.test(id) && !/(image|tts|embed|live|audio|robotics|computer|vision|exp|latest|customtools|thinking)/.test(id));
    const ver = (id) => parseFloat((id.match(/gemini-(\d+(?:\.\d+)?)/) || [0, 0])[1]);
    const rank = (id) => (/^gemini-3\.5-flash-lite$/.test(id) ? 10 : /^gemini-2\.5-/.test(id) ? -1 : /-flash$/.test(id) ? 3 : /-flash(?!-lite)/.test(id) ? 2 : /-pro$/.test(id) ? 1 : 0); // stable models first: the newest ones are often overloaded
    ids.sort((a, b) => rank(b) - rank(a) || ver(b) - ver(a) || a.length - b.length);
    pick = ids.slice(0, 3);
    console.log(`(gemini candidates: ${ids.slice(0, 8).join(', ')})`);
  } else {
    const r = await fetch('https://api.groq.com/openai/v1/models', { headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}` } });
    if (!r.ok) throw httpError('Groq models', r);
    const ids = (await r.json()).data.map((m) => m.id).filter((id) => !/(whisper|guard|tts|prompt|safeguard|embed|orpheus|distil)/i.test(id));
    const prefs = [/llama-3\.3-70b/, /gpt-oss-120b/, /llama-4-maverick/, /qwen.*32b/, /llama-4-scout/, /70b/, /120b/, /llama/];
    pick = [];
    for (const p of prefs) { for (const id of ids) if (p.test(id) && !pick.includes(id)) pick.push(id); }
    pick = pick.slice(0, 3);
    console.log(`(groq candidates: ${ids.join(', ')})`);
  }
  if (!pick || !pick.length) throw new Error(`no model found for ${name}`);
  return (modelCache[name] = pick);
}

// ---- Text providers. Tried in order; the first one that works is used. ----
// Set LLM_PROVIDERS to change the order, e.g. "groq,gemini". Pin a model with GEMINI_MODEL / GROQ_MODEL / MODEL.
const T = 60000; // give each call up to 60 seconds
async function geminiOnce(model, system, user, json = true) {
  console.log(`(gemini model: ${model})`);
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY, 'content-type': 'application/json' },
    signal: AbortSignal.timeout(T),
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      generationConfig: { ...(json ? { responseMimeType: 'application/json' } : {}), maxOutputTokens: 20000, temperature: 0.7 },
    }),
  });
  if (!r.ok) throw httpError('Gemini', r);
  const j = await r.json();
  const out = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
  if (!out.trim()) throw new Error('empty reply (finish: ' + j.candidates?.[0]?.finishReason + ')');
  return out;
}
let lastGroqAt = 0;
async function groqOnce(model, system, user, json = true) {
  // The free tier allows about 8,000 tokens a minute, so space the calls out.
  const gap = Number(process.env.GROQ_GAP_MS || 40000) - (Date.now() - lastGroqAt);
  if (gap > 0) await sleep(gap);
  lastGroqAt = Date.now();
  console.log(`(groq model: ${model})`);
  const body = { model, temperature: 0.7, max_tokens: 7000, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] };
  if (/gpt-oss/i.test(model)) { body.reasoning_effort = 'low'; body.max_tokens = json ? 9000 : 4500; } // keep the model from using its budget on thinking
  const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST', headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}`, 'content-type': 'application/json' }, signal: AbortSignal.timeout(T), body: JSON.stringify(body),
  });
  lastGroqAt = Date.now();
  if (!r.ok) { const e = httpError('Groq', r); e.daily = /per day|TPD/i.test(await r.clone().text()); throw e; } // a daily limit will not clear in minutes
  const j = await r.json();
  const out = j.choices?.[0]?.message?.content || '';
  if (!out.trim()) throw new Error('empty reply (finish: ' + j.choices?.[0]?.finish_reason + ')');
  return out;
}
async function anthropicOnce(system, user) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    signal: AbortSignal.timeout(T),
    body: JSON.stringify({ model: process.env.MODEL || 'claude-sonnet-5-5', max_tokens: 8000, system, messages: [{ role: 'user', content: user }] }),
  });
  if (!r.ok) throw httpError('Claude', r);
  const j = await r.json();
  return j.content.map((c) => c.text || '').join('');
}
const deadModels = new Set();
async function tryModels(name, models, once, system, user, json) {
  let lastErr;
  for (const m of models.filter((x) => !deadModels.has(x))) { try { return await once(m, system, user, json); } catch (e) { lastErr = e; if (e.status === 404 || e.daily) deadModels.add(m); console.log(`(${name} ${m} failed: ${e.message})`); if (e.status === 401 || e.status === 403) break; } }
  throw lastErr;
}
const PROVIDERS = {
  gemini: { key: () => process.env.GEMINI_API_KEY, async run(system, user, json) { const m = process.env.GEMINI_MODEL ? [process.env.GEMINI_MODEL] : await discover('gemini'); return tryModels('gemini', m, geminiOnce, system, user, json); } },
  groq: { key: () => process.env.GROQ_API_KEY, async run(system, user, json) { const m = process.env.GROQ_MODEL ? [process.env.GROQ_MODEL] : await discover('groq'); return tryModels('groq', m, groqOnce, system, user, json); } },
  anthropic: { key: () => process.env.ANTHROPIC_API_KEY, run: (system, user) => anthropicOnce(system, user) },
};
function httpError(name, r) { const e = new Error(`${name} API ${r.status}`); e.status = r.status; e.retryAfter = Number(r.headers.get('retry-after')) || 0; r.clone().text().then((t) => console.log(`(${name} error body: ${t.slice(0, 300).replace(/\s+/g, ' ')})`)).catch(() => {}); return e; }
const ORDER = (process.env.LLM_PROVIDERS || 'gemini,groq,anthropic').split(',').map((x) => x.trim()).filter((n) => PROVIDERS[n]);
const active = () => ORDER.filter((n) => PROVIDERS[n].key());

const down = new Set(); // a provider that failed is skipped for the rest of this run
async function callLLM(system, user, json = true) {
  const errors = [];
  for (const name of active().filter((n) => !down.has(n))) {
    for (let i = 0; i < 5; i++) {
      try { const out = await PROVIDERS[name].run(system, user, json); if (out && out.trim()) { console.log(`(text by ${name})`); lastProvider = name; return out; } throw new Error('empty reply'); }
      catch (e) {
        errors.push(`${name}: ${e.message}`); console.log(`(${name} failed: ${e.message})`);
        // Groq limits tokens per minute: wait as long as it asks, then try again. Anything else: give up on this service for this run.
        if (e.status === 429 && name === 'groq' && !e.daily && i < 4) { const wait = Math.min(65, Math.max(15, e.retryAfter || 20)); console.log(`(waiting ${wait}s)`); await sleep(wait * 1000); continue; }
        if (e.status === 413) { e.tooLarge = true; throw e; } // only this request is too big: let the caller split it
        down.add(name); break;
      }
    }
  }
  throw new Error('No text provider worked: ' + errors.join(' | '));
}

// ---- Fact check: a second pass that looks for claims the source does not support. ----
async function unsupportedClaims(body, sourceText) {
  let raw;
  try {
    raw = await callLLM(
      'You are a strict fact-checker. Output only JSON.',
      `SOURCE TEXT:\n"""\n${sourceText}\n"""\n\nARTICLE:\n"""\n${body}\n"""\n\nList every specific claim in the ARTICLE (a date, number, name, quotation, place or event) that is NOT supported by the SOURCE TEXT or that contradicts it. General connecting prose is fine. JSON shape: {"unsupported":["short description of claim", ...]}`,
    );
  } catch (e) {
    // Too long for the free tier in one request: check the two halves of the article separately, each against the full source.
    const paras = body.split(/\n\s*\n/);
    if (!e.tooLarge || paras.length < 4) throw e;
    const mid = Math.ceil(paras.length / 2);
    return [...(await unsupportedClaims(paras.slice(0, mid).join('\n\n'), sourceText)), ...(await unsupportedClaims(paras.slice(mid).join('\n\n'), sourceText))];
  }
  try { return extractJson(raw).unsupported || []; } catch { return ['fact-check reply could not be read', 'treat as failed']; }
}

// ---- Title and description length: models count characters badly, so fix these here instead of rewriting the whole article. ----
const titleOk = (t, kw) => t.length >= 40 && t.length <= 65 && t.toLowerCase().includes(kw.toLowerCase());
const descOk = (d) => d.length >= 130 && d.length <= 160;
function trimDescription(d) {
  if (d.length <= 160) return d;
  const sentence = d.slice(0, 160).match(/^[\s\S]*[.!?](?=\s|$)/)?.[0].trim();
  if (sentence && descOk(sentence)) return sentence;
  return d.slice(0, 158).replace(/\s+\S*$/, '').replace(/(\s+(and|or|but|the|a|an|of|in|on|at|to|for|with|by|from|as|that|which|who))+$/i, '').replace(/[\s,;:–—-]+$/, '') + '…';
}
async function fitMeta(j, kw) {
  j.title = String(j.title || '').trim(); j.description = String(j.description || '').trim();
  if (titleOk(j.title, kw) && descOk(j.description)) return j;
  try {
    const o = extractJson(await callLLM('You are a careful headline editor. Output only JSON.', `Title: ${j.title}\nDescription: ${j.description}\n\nRewrite both using only the facts above. Give 4 different titles of 7 to 9 words (45 to 62 characters), each containing the exact phrase "${kw}". Give 4 different descriptions of 22 to 25 words (135 to 155 characters), each one complete sentence or two. JSON shape: {"titles":["","","",""],"descriptions":["","","",""]}`));
    const strs = (x) => (Array.isArray(x) ? x : []).map((v) => String(v).trim());
    if (!titleOk(j.title, kw)) j.title = strs(o.titles).find((t) => titleOk(t, kw)) || j.title;
    if (!descOk(j.description)) j.description = strs(o.descriptions).find(descOk) || j.description;
  } catch (e) { console.log(`(title/description fix skipped: ${e.message})`); }
  j.description = trimDescription(j.description);
  return j;
}

// ---- Image: a real Wikimedia photo when licence allows; otherwise an AI illustration from Cloudflare. ----
async function makeIllustration(prompt, slug) {
  const acct = process.env.CLOUDFLARE_ACCOUNT_ID, tok = process.env.CLOUDFLARE_API_TOKEN;
  if (!acct || !tok || !prompt) return null;
  try {
    const full = `${prompt}. Vintage engraving style illustration, muted warm colours, atmospheric, no text, no lettering, no portraits of real people`.slice(0, 2000);
    const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${acct}/ai/run/@cf/black-forest-labs/flux-1-schnell`, {
      method: 'POST', headers: { Authorization: `Bearer ${tok}`, 'content-type': 'application/json' }, body: JSON.stringify({ prompt: full, steps: 6 }),
    });
    if (!r.ok) throw new Error(String(r.status));
    const j = await r.json();
    const b64 = j.result?.image || j.image;
    if (!b64) throw new Error('no image in reply');
    const dir = path.join(ROOT, 'public/images'); fs.mkdirSync(dir, { recursive: true });
    if (!DRY) fs.writeFileSync(path.join(dir, `${slug}.jpg`), Buffer.from(b64, 'base64'));
    return { src: `/images/${slug}.jpg`, credit: 'AI-generated illustration (Cloudflare Workers AI)', creditUrl: 'https://developers.cloudflare.com/workers-ai/', license: 'AI illustration, not a photograph' };
  } catch (e) { console.log('Illustration skipped:', e.message); return null; }
}

const SYSTEM = `You are a careful history writer for an English-language website read in the UK, Europe and the USA. You write original, accurate, engaging articles in clear British English for general readers.
Rules:
- Use ONLY facts found in the SOURCE TEXT provided. Never invent names, dates, numbers or quotations. If sources disagree or something is uncertain, say so plainly.
- Write entirely in your own words and your own sentence structure. Never copy sentences or long phrases from the source.
- Do not add a sources list or conclusion heading titled "Conclusion". The site adds sources itself.
- Tone: vivid but sober. No clichés such as "delve", "tapestry", "rich history", "in conclusion", "it is important to note".
- Output ONLY a JSON object, no prose around it.`;

function userPrompt(topic, existing, feedback) {
  const links = existing.slice(0, 12).map((e) => `- /articles/${e.id}/  (${e.title})`).join('\n') || '(none yet)';
  return `Write one article about: ${topic.title}
Suggested category: ${topic.category} (choose one of: ${CATS.join(', ')})

SOURCE TEXT (Wikipedia, for facts only):
"""
${topic.text}
"""

Requirements:
- About 1,500 words in the body. It must be at least 1,350 and at most 1,700. Count carefully; too short fails.
- Readability matters a lot: short, clear sentences (average 14 to 16 words), everyday words, no sentence over 25 words, no stacked clauses.
- "title": 45 to 62 characters, includes the main keyword, intriguing but honest.
- "description": 135 to 158 characters, a plain summary that makes someone want to read.
- "keyword": the main search phrase (2 to 4 words), e.g. "Mary Celeste". It must appear in the title, in the first paragraph and in one ## heading.
- "body": Markdown. Open with a hook paragraph (no heading before it). Then 5 to 8 "## " section headings with short paragraphs. Use at most one bulleted list. Do not use an H1.
- If the list below has relevant articles, link 2 of them naturally inside the text using markdown, for example [the Great Fire](/articles/example/). Use only these paths:
${links}
- "tags": 3 to 5 short tags. "image_alt": a short factual alt text for the lead image. "image_prompt": one sentence describing a generic, atmospheric scene for an illustration (a ship at sea, ruined walls at dusk, a medieval street). Never ask for a portrait or a recognisable real person.
${feedback ? `\nYour previous attempt failed these checks, fix them:\n${feedback}\n` : ''}
JSON shape: {"title":"","description":"","keyword":"","category":"","tags":[],"image_alt":"","image_prompt":"","body":""}`;
}

// ---- Write the article in parts (outline, intro, one call per section). Small models then reach the full length. ----
const kwFor = (topic) => topic.title.replace(/\s*\(.*?\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
function outlinePrompt(topic, feedback) {
  return `Plan one article about: ${topic.title}
Suggested category: ${topic.category} (choose one of: ${CATS.join(', ')})

SOURCE TEXT (Wikipedia, for facts only):
"""
${topic.text}
"""

Return JSON only:
{"title":"45-62 characters, contains the keyword, intriguing but honest","description":"135-158 characters plain summary","keyword":"${kwFor(topic)}","category":"","tags":["3 to 5 short tags"],"image_alt":"short factual alt text","image_prompt":"one sentence describing a generic atmospheric scene for an illustration, never a portrait or real person","intro_brief":"what the opening hook should cover","sections":[{"heading":"...","brief":"which facts from the source this section covers"}]}
Rules: the title MUST contain the exact phrase "${kwFor(topic)}" and the keyword value must be exactly that phrase. Exactly 6 sections in a sensible order (background, the main events, evidence or explanations, aftermath, legacy). The exact keyword must appear inside one section heading. Headings are plain, specific and under 70 characters. Use only facts present in the source.${feedback ? `\nFix these problems from the last attempt:\n${feedback}` : ''}`;
}
function partPrompt(topic, kind, brief, keyword, words, doneSoFar) {
  return `Write ${kind} of an article about "${topic.title}" for general readers in the UK, Europe and the USA.

SOURCE TEXT (facts only):
"""
${topic.text.slice(0, 9000)}
"""

This part must cover: ${brief}
${kind === 'the opening hook' ? `It must include the exact phrase "${keyword}" within the first two sentences.` : ''}
Length: ${words[0]} to ${words[1]} words. Count them: do not write less than ${words[0]}.
Style: your own words, factual and never graphic or gory: no detailed descriptions of violence, no glorifying offenders, respect for victims and their families (use their names sparingly, focus on the investigation and history),  vivid but sober British English, short clear sentences (about 14 words on average, none over 25), everyday words. Use only facts from the source, no invented quotes, flag uncertainty. Do not repeat what earlier parts already said: ${doneSoFar || '(this is the first part)'}.
Output ONLY the paragraphs of this part as plain text. No heading, no title, no bullet points, no markdown, no preamble.`;
}
const clean = (t) => t.replace(/^#+\s.*$/gm, '').replace(/^\s*[-*]\s+/gm, '').replace(/\*\*/g, '').trim();

function keepReading(existing, category, tags) {
  const want = new Set(tags || []);
  const rel = existing.map((e) => ({ e, sc: (e.category === category ? 2 : 0) + (e.tags || []).filter((t) => want.has(t)).length })).sort((a, b) => b.sc - a.sc).slice(0, 2).map((x) => x.e);
  if (rel.length < 2) return '';
  return `\n\n## Keep reading\n\nIf this story caught your attention, you may also like [${rel[0].title}](/articles/${rel[0].id}/) and [${rel[1].title}](/articles/${rel[1].id}/).`;
}

async function writeSectioned(topic, existing, feedback) {
  const outline = extractJson(await callLLM(SYSTEM, outlinePrompt(topic, feedback)));
  if (!outline.sections || outline.sections.length < 4) throw new Error('outline had too few sections');
  const secs = outline.sections.slice(0, 7);
  const kw = kwFor(topic);
  outline.keyword = kw;
  if (!outline.title.toLowerCase().includes(kw.toLowerCase())) { let t = `${kw}: ${outline.title}`; while (t.length > 64 && t.includes(' ')) t = t.replace(/\s+\S+$/, ''); outline.title = t; }
  const expand = /word count/i.test(feedback || '') ? 1.25 : 1;
  const parts = []; const said = [];
  const intro = clean(await callLLM('You are a careful history writer. Output plain text only.', partPrompt(topic, 'the opening hook', outline.intro_brief || 'a gripping start that frames the story', kw, [Math.round(140 * expand), Math.round(180 * expand)], ''), false));
  let intro2 = intro;
  if (!intro.toLowerCase().includes(kw.toLowerCase())) {
    intro2 = clean(await callLLM('You are a careful history writer. Output plain text only.', partPrompt(topic, 'the opening hook', `${outline.intro_brief || 'a gripping start'}. Start the first sentence with the words "${kw}".`, kw, [140, 180], ''), false));
    if (!intro2.toLowerCase().includes(kw.toLowerCase())) intro2 = `${kw} is one of the stories worth knowing properly. ` + intro2;
  }
  parts.push(intro2); said.push(outline.intro_brief || 'the hook');
  for (const sec of secs) {
    await sleep(Number(process.env.PART_PAUSE_MS || 3000));
    const txt = clean(await callLLM('You are a careful history writer. Output plain text only.', partPrompt(topic, `the section titled "${sec.heading}"`, sec.brief, kw, [Math.round(190 * expand), Math.round(240 * expand)], said.join('; ')), false));
    parts.push(`## ${sec.heading.replace(/^#+\s*/, '')}\n\n${txt}`); said.push(sec.brief);
  }
  if (!secs.some((x) => x.heading.toLowerCase().includes(kw.toLowerCase()))) { const i = parts.findIndex((x, n) => n === 2) ; if (i > 0) parts[i] = parts[i].replace(/^## (.*)$/m, (m, h) => `## ${kw}: ${h}`.slice(0, 80)); }
  const body = parts.join('\n\n') + keepReading(existing, outline.category, outline.tags);
  return { ...outline, body };
}

function extractJson(s) { const a = s.indexOf('{'), b = s.lastIndexOf('}'); return JSON.parse(s.slice(a, b + 1)); }

function buildMarkdown(j, topic, sources, image, date) {
  const cat = CATS.includes(j.category) ? j.category : topic.category;
  const fm = ['---', `title: ${q(j.title)}`, `description: ${q(j.description)}`, `keyword: ${q(j.keyword)}`, `category: ${cat}`, `tags: ${JSON.stringify(j.tags || [])}`, `pubDate: ${date}`];
  if (image) fm.push('image:', `  src: ${q(image.src)}`, `  alt: ${q(j.image_alt || topic.title)}`, `  credit: ${q(image.credit)}`, `  creditUrl: ${q(image.creditUrl)}`, `  license: ${q(image.license)}`);
  fm.push('sources:');
  for (const s of sources) fm.push(`  - title: ${q(s.title)}`, `    url: ${q(s.url)}`);
  fm.push('---', '', j.body.trim(), '');
  return fm.join('\n');
}

async function publishOne(state) {
  const existing = existingArticles();
  const topic = await pickTopic(state, existing);
  console.log(`Topic: ${topic.title} (${topic.category})`);
  const wikiUrl = `https://en.wikipedia.org/wiki/${encodeURIComponent(topic.title.replace(/ /g, '_'))}`;
  const sources = [{ title: `${topic.title} – Wikipedia`, url: wikiUrl }, ...(await extraSources(topic.page))];
  const image = await findImage(topic.page);
  const date = new Date().toISOString().slice(0, 10);
  let feedback = '';
  for (let attempt = 1; attempt <= 3; attempt++) {
    let j;
    try { j = process.env.WRITE_MODE === 'single' ? extractJson(await callLLM(SYSTEM, userPrompt(topic, existing, feedback))) : await writeSectioned(topic, existing, feedback); }
    catch (e) { feedback = 'The previous attempt broke: ' + e.message; console.log(`(writing failed: ${e.message})`); continue; }
    await fitMeta(j, j.keyword || kwFor(topic));
    let md = buildMarkdown(j, topic, sources, image, date);
    const res = runGate(md, { sourceText: topic.text, existing });
    console.log(`Attempt ${attempt}: ${res.pass ? 'PASS' : 'FAIL'} (${res.words} words)`);
    if (res.pass) {
      const bad = await unsupportedClaims(parseArticle(md).body, topic.text);
      if (bad.length > 1) { feedback = 'Remove or correct these claims, they are not in the source:\n' + bad.map((b) => `- ${b}`).join('\n'); console.log(feedback); continue; }
      const slug = slugify(j.title);
      if (!image) { const ill = await makeIllustration(j.image_prompt, slug); if (ill) md = buildMarkdown(j, topic, sources, { ...ill }, date); }
      if (!DRY) { fs.writeFileSync(path.join(ART_DIR, `${slug}.md`), md); state.used.push(topic.title); saveState(state); }
      else console.log(md.slice(0, 1500));
      logRun({ status: 'published', topic: topic.title, slug, words: res.words, provider: lastProvider, attempts: attempt });
      console.log(`Published: ${slug}`);
      return true;
    }
    const bad = res.results.filter((r) => !r.ok);
    feedback = bad.map((r) => `- ${r.name}: ${r.detail || ''}`).join('\n');
    console.log(feedback);
  }
  logRun({ status: 'held back', topic: topic.title, provider: lastProvider, reason: feedback.split('\n').slice(0, 4).join('; ') });
  state.rejected.push(topic.title); // held back: not published
  if (!DRY) saveState(state);
  console.log(`Held back, not published: ${topic.title}`);
  return false;
}

// Stop starting new work after this long, so the run ends cleanly and its notes are saved (the workflow limit is 60 minutes).
const STARTED = Date.now();
const BUDGET_MS = Number(process.env.BUDGET_MIN || 32) * 60000;
const outOfTime = () => Date.now() - STARTED > BUDGET_MS;

async function main() {
  if (!active().length) { console.log('No AI key set (GEMINI_API_KEY, GROQ_API_KEY or ANTHROPIC_API_KEY). Nothing to do.'); return; }
  const state = loadState();
  let done = 0, tries = 0;
  while (done < PER_RUN && tries < PER_RUN + 2) { if (active().every((n) => down.has(n))) { console.log('All text services are used up for now. Stopping; the next run will try again.'); break; } if (tries && outOfTime()) { console.log('Out of time for another topic today.'); break; } tries++; if (await publishOne(state)) done++; }
  console.log(`${done} article(s) published`);
}
if (process.argv[1] && /publish\.mjs$/.test(process.argv[1])) main().catch((e) => { console.error(e); process.exit(1); });
export { buildMarkdown, slugify, extractJson, findImage, makeIllustration, getJson };
