// Draws a unique engraved-style cover for an article that has no photo.
// The same slug always gives the same picture.
const PAL: Record<string, [string, string, string]> = {
  people: ['#2b1d12', '#7a5a3a', '#f1e4d0'],
  history: ['#7a0f1c', '#c8102e', '#f6d7c9'],
  mysteries: ['#141a3a', '#2e3a8c', '#d9defc'],
  legends: ['#0c3b4a', '#13708a', '#cfeef3'],
  'true-crime': ['#1a0b0d', '#5a1520', '#e8d2d4'],
  'lost-places': ['#1f3b22', '#3f7a3a', '#e0f0d4'],
};

function rng(seed: string) {
  let s = 0;
  for (const ch of seed) s = (s * 31 + ch.charCodeAt(0)) % 2147483647;
  s = s || 7;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

export function coverSvg(slug: string, category: string): string {
  const [deep, mid, light] = PAL[category] ?? PAL.history;
  const r = rng(slug);
  const W = 1200, H = 675;
  let art = '';
  // sky glow
  const mx = 780 + r() * 260, my = 150 + r() * 90, mr = 70 + r() * 40;
  art += `<circle cx="${mx}" cy="${my}" r="${mr * 2.4}" fill="${light}" opacity=".10"/>`;
  art += `<circle cx="${mx}" cy="${my}" r="${mr}" fill="${light}" opacity=".92"/>`;
  // engraved hatching lines across the sky
  for (let y = 40; y < H * 0.62; y += 14) art += `<line x1="0" x2="${W}" y1="${y}" y2="${y}" stroke="${light}" stroke-opacity=".06" stroke-width="2"/>`;
  // far hills
  let hills = `M0 ${H * 0.66}`;
  for (let x = 0; x <= W; x += 100) hills += ` Q${x + 50} ${H * (0.56 + r() * 0.08)} ${x + 100} ${H * (0.64 + r() * 0.04)}`;
  art += `<path d="${hills} L${W} ${H} L0 ${H}Z" fill="${mid}" opacity=".55"/>`;
  // subject
  const base = H * 0.8;
  if (category === 'history' || category === 'people') {
    const n = 5 + Math.floor(r() * 3), x0 = 140 + r() * 120, gap = 92;
    art += `<rect x="${x0 - 30}" y="${base - 300}" width="${gap * n + 30}" height="34" fill="${deep}"/>`;
    art += `<path d="M${x0 - 40} ${base - 300} L${x0 + (gap * n) / 2 - 15} ${base - 390} L${x0 + gap * n + 10} ${base - 300}Z" fill="${deep}"/>`;
    for (let i = 0; i < n; i++) if (!(i === 2 && r() > 0.5)) art += `<rect x="${x0 + i * gap}" y="${base - 266}" width="34" height="${266 - (r() > 0.8 ? 90 * r() : 0)}" fill="${deep}"/><rect x="${x0 + i * gap + 24}" y="${base - 266}" width="10" height="266" fill="#000" opacity=".25"/>`;
  } else if (category === 'mysteries' || category === 'true-crime') {
    // lone ship or tower on dark water
    const sx = 260 + r() * 300;
    art += `<path d="M${sx} ${base - 40} L${sx + 300} ${base - 40} L${sx + 260} ${base} L${sx + 30} ${base}Z" fill="${deep}"/>`;
    for (let i = 0; i < 3; i++) {
      const px = sx + 70 + i * 85, ph = 210 - i * 30;
      art += `<rect x="${px}" y="${base - 40 - ph}" width="6" height="${ph}" fill="${deep}"/>`;
      art += `<path d="M${px + 8} ${base - 30 - ph} Q${px + 60} ${base - 40 - ph * 0.55} ${px + 8} ${base - 60}Z" fill="${light}" opacity="${0.35 + r() * 0.2}"/>`;
    }
  } else if (category === 'legends') {
    const lx = 200 + r() * 300;
    for (let i = 0; i < 3; i++) {
      const x = lx + i * 150, s = 70 - i * 12;
      art += `<path d="M${x} ${base} Q${x + s} ${base - s * 1.6} ${x + s * 2} ${base}Z" fill="${deep}"/>`;
    }
    art += `<path d="M${lx - 10} ${base} C${lx - 40} ${base - 120} ${lx - 120} ${base - 170} ${lx - 90} ${base - 210} q 30 -12 50 8" stroke="${deep}" stroke-width="26" fill="none" stroke-linecap="round"/>`;
  } else {
    const ax = 220 + r() * 220;
    for (let i = 0; i < 4; i++) {
      const x = ax + i * 140, h = 180 + r() * 120;
      if (r() > 0.25) art += `<path d="M${x} ${base} V${base - h} a60 60 0 0 1 120 0 V${base} h-26 V${base - h + 10} a34 34 0 0 0 -68 0 V${base}Z" fill="${deep}"/>`;
      else art += `<rect x="${x}" y="${base - 60}" width="120" height="60" fill="${deep}"/>`;
    }
    for (let i = 0; i < 26; i++) art += `<circle cx="${ax - 60 + r() * 700}" cy="${base - r() * 40}" r="${8 + r() * 18}" fill="${mid}"/>`;
  }
  // water / ground with reflection lines
  art += `<rect y="${base}" width="${W}" height="${H - base}" fill="${deep}"/>`;
  for (let i = 0; i < 9; i++) art += `<line x1="${r() * W}" x2="${r() * W * 0.3 + 200}" y1="${base + 18 + i * 13}" y2="${base + 18 + i * 13}" stroke="${light}" stroke-opacity=".12" stroke-width="3"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" role="img"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${deep}"/><stop offset="1" stop-color="${mid}"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#g)"/>${art}</svg>`;
}
