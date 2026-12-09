// Adds a lead image to any article that has none: a free Wikimedia photo if one exists, otherwise an AI illustration.
import fs from 'node:fs';
import path from 'node:path';
import { findImage, makeIllustration, getJson } from './publish.mjs';

const DIR = path.resolve('src/content/articles');
const SCENE = {
  'true-crime': 'a foggy 19th century city street at night lit by gas lamps, empty and moody',
  mysteries: 'a lone sailing ship on dark misty water under a pale moon',
  history: 'an old stone city skyline at dusk with smoke and warm light',
  people: 'a candle-lit study with old books, maps and a writing desk',
  legends: 'a misty ancient forest with standing stones at dawn',
  'lost-places': 'ruined stone walls overgrown with vines at sunset',
};
for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.md'))) {
  const file = path.join(DIR, f);
  let md = fs.readFileSync(file, 'utf8');
  if (/^image:/m.test(md)) continue;
  const get = (k) => (md.match(new RegExp(`^${k}: "?(.*?)"?$`, 'm')) || [])[1] || '';
  const keyword = get('keyword'), cat = get('category'), slug = f.replace(/\.md$/, '');
  let img = null;
  try {
    const j = await getJson(`https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(keyword)}&gsrlimit=1&prop=pageimages&piprop=name&format=json&origin=*`);
    const page = Object.values(j.query?.pages || {})[0];
    if (page) img = await findImage(page);
  } catch (e) { console.log('photo lookup failed:', e.message); }
  let alt = `${keyword}: lead image`;
  if (!img) { img = await makeIllustration(SCENE[cat] || SCENE.history, slug); alt = `Illustration for ${keyword}`; }
  if (!img) { console.log('no image for', f); continue; }
  const block = ['image:', `  src: "${img.src}"`, `  alt: "${alt}"`, `  credit: "${img.credit.replace(/"/g, "'")}"`, `  creditUrl: "${img.creditUrl}"`, `  license: "${img.license.replace(/"/g, "'")}"`].join('\n');
  md = md.replace(/^pubDate: .*$/m, (m) => `${m}\n${block}`);
  fs.writeFileSync(file, md);
  console.log('image added:', f, '->', img.src);
}
