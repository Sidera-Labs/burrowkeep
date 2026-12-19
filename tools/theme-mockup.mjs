// Theme mockup generator (AGENTS.md section 4: mockup first).
//
// Writes var/theme-mockup.html (gitignored) from design/tokens.css plus the
// PROPOSED theme blocks below, and var/theme-contrast.json. The proposed blocks
// are not in design/tokens.css: they move there only after a human approves the
// mockup (docs/themes/THEMES-PLAN.md, gate G1).
//
// Every stage is scoped to .stage[data-theme] so all themes share one page.
// Stages: the 1920x1080 wall with full data, the same wall empty, and a
// 390x844 phone portal.
//
// Run: node tools/theme-mockup.mjs   (exit 1 if any contrast pair fails)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const tokens = readFileSync(join(REPO, 'design/tokens.css'), 'utf8');

// ---- colour helpers -------------------------------------------------------
const hex2rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const rgb2hex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => rgb2hex(hex2rgb(a).map((v, i) => v + (hex2rgb(b)[i] - v) * t));
const rgba = (h, a) => `rgba(${hex2rgb(h).join(',')},${a})`;
// Same luminance formula as test/tasks-ui.test.ts.
const lum = (h) => {
  const c = hex2rgb(h).map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
};
const contrast = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

// The quietest shade of `fg` toward `toward` that still clears 4.5:1 (with a
// small margin) on every background in `bgs`. Starts at `t` and steps back.
function fit(fg, toward, bgs, t) {
  for (let s = t; s > 0; s -= 0.01) {
    const c = mix(fg, toward, s);
    if (bgs.every((b) => contrast(c, b) >= 4.6)) return c;
  }
  return fg;
}

// ---- the base block is the fallback for anything a palette leaves out ------
const baseBlock = tokens.match(/:root\[data-theme="base"\],\s*:root:not\(\[data-theme\]\)\s*\{([\s\S]*?)\n\}/)[1];
const baseVars = Object.fromEntries([...baseBlock.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));

// ---- proposed palettes -----------------------------------------------------
// Original palettes only: no character art, logos or likenesses (plan gate G2).
const PALETTES = {
  peanuts: {
    bg: '#1f5f99', surface: '#fffdf5', ink: '#1a1a1a', line: '#1a1a1a',
    accent: '#d7372b', accentInk: '#b8241a', accent2: '#2f6fa8',
    gold: '#f5c518', goldInk: '#7a5b00', onAccent: '#ffd23f', onOk: '#bff0c8', onBg: '#fffdf5',
  },
  christ: {
    bg: '#1c2b45', surface: '#f8f3e4', ink: '#1d2433', line: '#b8973f',
    accent: '#7b1e2b', accentInk: '#7b1e2b', accent2: '#2d4a6e',
    gold: '#b8973f', goldInk: '#6e5418', onAccent: '#e6c36a', onOk: '#a8d8b9', onBg: '#f8f3e4',
  },
  usa: {
    bg: '#14305e', surface: '#faf7ef', ink: '#16223a', line: '#c9a53b',
    accent: '#b22234', accentInk: '#9d1c2c', accent2: '#1f3f7a',
    gold: '#c9a53b', goldInk: '#6e5a14', onAccent: '#f4d35e', onOk: '#b9e6c9', onBg: '#faf7ef',
  },
  superhero: {
    bg: '#1b1f3b', surface: '#fff6df', ink: '#14142b', line: '#ffcc29',
    accent: '#d62828', accentInk: '#b71c1c', accent2: '#1d4ed8',
    gold: '#ffcc29', goldInk: '#7a5a00', onAccent: '#ffcc29', onOk: '#9ff0b0', onBg: '#fff6df',
  },
  pickles: {
    bg: '#3f5f2a', surface: '#fbf1d2', ink: '#2b2a1c', line: '#7b9a3a',
    accent: '#ad3a24', accentInk: '#982f1b', accent2: '#5e7f35',
    gold: '#d6a23a', goldInk: '#6b4e10', onAccent: '#ffd27a', onOk: '#c9eaa0', onBg: '#fbf1d2',
  },
};

function derive(p) {
  const v = { ...baseVars };
  v['bg'] = p.bg;
  v['bg-2'] = mix(p.bg, '#000000', 0.14);
  v['surface'] = p.surface;
  v['surface-2'] = mix(p.surface, '#000000', 0.05);
  v['surface-3'] = mix(p.surface, '#000000', 0.11);
  v['line'] = p.line;
  v['line-soft'] = mix(p.line, p.surface, 0.45);
  v['ink'] = p.ink;
  // Muted inks: as quiet as the surfaces they sit on allow.
  v['ink-2'] = fit(p.ink, p.surface, [v['surface'], v['surface-2'], v['surface-3']], 0.28);
  v['ink-3'] = mix(p.ink, p.surface, 0.46); // decoration only, never text
  v['on-bg'] = p.onBg;
  v['on-bg-2'] = fit(p.onBg, p.bg, [v['bg'], v['bg-2']], 0.22);
  v['on-bg-3'] = fit(p.onBg, p.bg, [v['bg']], 0.42);
  v['on-accent'] = p.onAccent;
  v['on-ok'] = p.onOk;
  v['accent'] = p.accent;
  v['accent-ink'] = p.accentInk;
  v['accent-2'] = p.accent2;
  v['gold'] = p.gold;
  v['gold-ink'] = p.goldInk;
  v['cal-family'] = p.accent2;
  v['cal-work'] = p.accent;
  v['cal-today'] = p.accent;
  v['on-cal-family'] = p.onOk;
  v['on-cal-work'] = p.onAccent;
  v['on-cal-today'] = p.onAccent;
  v['glow'] = rgba(p.line, 0.22);
  v['glow-2'] = rgba(p.accent, 0.18);
  v['backdrop'] = rgba(p.bg, 0.78);
  v['shadow'] = `5px 5px 0 ${rgba(mix(p.bg, '#000000', 0.5), 0.45)}`;
  v['shadow-sm'] = `2px 2px 0 ${rgba(mix(p.bg, '#000000', 0.5), 0.45)}`;
  v['candle'] = p.onAccent;
  v['candle-halo'] = rgba(p.onAccent, 0.28);
  v['wash'] = rgba(p.onAccent, 0.16);
  return v;
}

// ---- contrast: the 13 pairs test/tasks-ui.test.ts enforces, plus 3 more the screens use
const TEST_PAIRS = [
  ['ink', 'surface'], ['ink', 'surface-2'], ['ink-2', 'surface'], ['ink-2', 'surface-2'], ['ink-2', 'surface-3'],
  ['accent-ink', 'surface-2'], ['surface', 'accent'], ['on-bg', 'bg'], ['on-bg', 'bg-2'], ['on-bg-2', 'bg'],
  ['on-bg-2', 'bg-2'], ['on-bg-3', 'bg'], ['disabled-ink', 'disabled-bg'],
];
const EXTRA_PAIRS = [['accent-ink', 'surface'], ['on-accent', 'bg'], ['on-ok', 'bg']];
const PAIRS = [...TEST_PAIRS, ...EXTRA_PAIRS];

const report = {};
const blocks = [];
for (const [name, p] of Object.entries(PALETTES)) {
  const v = derive(p);
  report[name] = PAIRS.map(([a, b]) => {
    const r = contrast(v[a], v[b]);
    return { pair: `${a} on ${b}`, ratio: Number(r.toFixed(2)), pass: r >= 4.5 };
  });
  blocks.push(
    `/* ---------------- ${name.toUpperCase()} (proposed) ---------------- */\n` +
    `.stage[data-theme="${name}"] {\n` +
    Object.entries(v).map(([k, val]) => `  --${k}: ${val};`).join('\n') +
    `\n}\n`,
  );
}

const scoped = tokens
  .replace(/:root\[data-theme="base"\],\s*:root:not\(\[data-theme\]\)/g, '.stage[data-theme="base"]')
  .replace(/:root\[data-theme="([a-z-]+)"\]/g, '.stage[data-theme="$1"]');
const themeCss = scoped + '\n\n' + blocks.join('\n');

// ---- stages ---------------------------------------------------------------
const THEMES = [
  ['base', 'Everyday: Harry Potter default (existing, untouched)'],
  ['peanuts', 'Peanuts: October'],
  ['christ', 'Christ-centred: every Sunday'],
  ['usa', 'USA: July'],
  ['christmas', 'Christmas: December (existing)'],
  ['halloween', 'Halloween (existing, not scheduled)'],
  ['superhero', 'Superhero (not scheduled)'],
  ['pickles', 'Pickles (not scheduled)'],
];

const FULL = {
  today: ['<li><span class="t">8:30</span> School drop-off</li>', '<li><span class="t">12:00</span> Lunch with Grandma</li>',
    '<li><span class="t">15:15</span> Piano</li>', '<li><span class="t">18:00</span> Dinner together</li>'].join(''),
  count: '<p class="count">4 things</p>',
  photo: '<div class="ph"></div>',
  dinner: '<p class="dish">Lasagna</p><button class="cta">Mark cooked</button>',
  koin: '42',
  note: 'Bring the blue blanket to the cabin.',
};
const EMPTY = {
  today: '<li class="none">Nothing planned today.</li>',
  count: '',
  photo: '<div class="ph empty"><span>No photo for today</span></div>',
  dinner: '<p class="dish muted">Not planned yet</p><button class="cta">Plan dinner</button>',
  koin: '0',
  note: 'The board is clear.',
};

const wall = (name, label, kind) => {
  const d = kind === 'empty' ? EMPTY : FULL;
  return `
<section class="case">
  <p class="caption">${label} · wall 1920×1080 · ${kind === 'empty' ? 'empty data' : 'full data'}</p>
  <div class="stage wall" data-theme="${name}" data-kind="${kind}">
    <header class="top">
      <h1>The Burrow</h1>
      <p class="date">Sunday · 13 December</p>
      <span class="chip">${label.split(':')[0].split(' (')[0]}</span>
    </header>
    <article class="card verse">
      <p class="cap">Verse of the day</p>
      <p class="scripture">Trust in the LORD with all thine heart; and lean not unto thine own understanding.</p>
      <p class="ref">Proverbs 3:5</p>
    </article>
    <article class="card today">
      <p class="cap">Today</p>
      <ul>${d.today}</ul>
      ${d.count}
    </article>
    <article class="card photo"><p class="cap">Daily Burrow photo</p>${d.photo}</article>
    <article class="card dinner"><p class="cap">Tonight</p>${d.dinner}</article>
    <article class="card koin"><p class="cap">Burrow Koin</p><p class="bal">${d.koin}</p></article>
    <article class="card note"><p class="cap">Note board</p><p class="body">${d.note}</p></article>
    <nav class="dock"><span>Map</span><span>Owlery</span><span>Tasks</span><span>Pensieve</span><span>Music</span></nav>
  </div>
</section>`;
};

const phone = (name, label) => `
<section class="case">
  <p class="caption">${label} · phone 390×844</p>
  <div class="stage phone" data-theme="${name}">
    <header class="p-top"><h1>The Burrow</h1><span class="chip">${label.split(':')[0].split(' (')[0]}</span></header>
    <p class="p-date">Sunday · 13 December</p>
    <article class="card p-verse">
      <p class="cap">Verse of the day</p>
      <p class="scripture">Trust in the LORD with all thine heart; and lean not unto thine own understanding.</p>
      <p class="ref">Proverbs 3:5</p>
    </article>
    <article class="card p-today">
      <p class="cap">Today</p>
      <ul><li><span class="t">8:30</span> School drop-off</li><li><span class="t">15:15</span> Piano</li><li><span class="t">18:00</span> Dinner together</li></ul>
    </article>
    <article class="card p-dinner"><p class="cap">Tonight</p><p class="dish">Lasagna</p><button class="cta">Mark cooked</button></article>
    <nav class="p-nav"><span>Home</span><span>Tasks</span><span>Calendar</span><span>Owlery</span><span>More</span></nav>
  </div>
</section>`;

const MOCK_CSS = `
html, body { margin: 0; background: #222; }
body { font-family: var(--body); padding: 16px; }
.case { margin: 0 0 40px; }
.caption { color: #eee; font: 600 22px/1.2 system-ui, sans-serif; margin: 0 0 8px; }
.stage { position: relative; overflow: hidden; color: var(--on-bg);
  background: radial-gradient(ellipse at 50% 0%, var(--glow), transparent 60%), var(--bg); }
.card { background: var(--surface); color: var(--ink); border: var(--border) solid var(--line);
  border-radius: var(--radius); box-shadow: var(--shadow); box-sizing: border-box; overflow: hidden; }
.cap { margin: 0 0 14px; font: 600 18px/1.2 var(--body); letter-spacing: var(--track); text-transform: uppercase; color: var(--ink-2); }
.chip { font: 600 22px/1 var(--body); color: var(--on-accent); border: var(--border) solid var(--line);
  border-radius: var(--radius-pill); padding: 12px 20px; white-space: nowrap; }
.scripture { margin: 0; font: 400 44px/1.35 var(--display); color: var(--ink); }
.ref { margin: 26px 0 0; font: 400 26px/1.2 var(--body); color: var(--accent-ink); }
.t { display: inline-block; width: 120px; color: var(--accent-ink); font-weight: 600; }
.dish { margin: 0 0 18px; font: 400 44px/1.1 var(--display); color: var(--ink); }
.dish.muted { color: var(--ink-2); font-size: 34px; }
.cta { font: 600 22px/1 var(--body); color: var(--surface); background: var(--accent);
  border: var(--border) solid var(--line); border-radius: var(--radius-sm); min-height: 64px; padding: 0 26px; }

/* wall 1920x1080 */
.wall { width: 1920px; height: 1080px; }
.wall .card { position: absolute; padding: 26px 30px; }
.top { position: absolute; left: 48px; right: 48px; top: 28px; height: 96px; display: flex; align-items: center; gap: 32px; }
.top h1 { margin: 0; font: 600 56px/1 var(--display); color: var(--on-bg); }
.top .date { margin: 0 0 0 auto; font: 400 28px/1.2 var(--body); color: var(--on-bg-2); }
.verse { left: 48px; top: 150px; width: 880px; height: 470px; }
.today { left: 952px; top: 150px; width: 920px; height: 470px; }
.today ul { list-style: none; margin: 0; padding: 0; }
.today li { font: 400 28px/1.2 var(--body); color: var(--ink); padding: 12px 0; border-bottom: 1px solid var(--line-soft); }
.today li.none { color: var(--ink-2); border-bottom: 0; font-style: italic; }
.count { position: absolute; right: 30px; bottom: 24px; margin: 0; font: 600 22px/1 var(--body);
  color: var(--on-accent); background: var(--accent); padding: 10px 18px; border-radius: var(--radius-pill); }
.photo { left: 48px; top: 640px; width: 560px; height: 300px; }
.ph { width: 100%; height: 200px; border-radius: var(--radius-sm); border: var(--border) solid var(--line);
  background: linear-gradient(160deg, var(--accent-2), var(--accent) 60%, var(--gold)); box-sizing: border-box; }
.ph.empty { background: var(--surface-2); display: flex; align-items: center; justify-content: center; }
.ph.empty span { font: 400 24px/1.2 var(--body); color: var(--ink-2); font-style: italic; }
.dinner { left: 632px; top: 640px; width: 440px; height: 300px; }
.koin { left: 1096px; top: 640px; width: 280px; height: 300px; text-align: center; }
.bal { margin: 22px 0 0; font: 600 120px/1 var(--display); color: var(--gold-ink); }
.note { left: 1400px; top: 640px; width: 472px; height: 300px; }
.body { margin: 0; font: 400 30px/1.35 var(--body); color: var(--ink); }
.dock { position: absolute; left: 48px; right: 48px; top: 972px; height: 72px; display: flex; gap: 16px; }
.dock span { flex: 1; display: flex; align-items: center; justify-content: center; min-height: 64px;
  font: 600 22px/1 var(--body); color: var(--on-bg); border: var(--border) solid var(--line);
  border-radius: var(--radius); background: var(--bg-2); }

/* phone 390x844 */
.phone { width: 390px; height: 844px; padding: 18px 16px 0; box-sizing: border-box; }
.p-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.p-top h1 { margin: 0; font: 600 28px/1 var(--display); color: var(--on-bg); }
.phone .chip { font-size: 14px; padding: 8px 12px; }
.p-date { margin: 8px 0 14px; font: 400 16px/1.2 var(--body); color: var(--on-bg-2); }
.phone .card { padding: 14px 16px; margin-bottom: 12px; box-shadow: var(--shadow-sm); }
.phone .cap { font-size: 12px; margin-bottom: 8px; }
.phone .scripture { font-size: 21px; }
.phone .ref { font-size: 16px; margin-top: 10px; }
.p-today ul { list-style: none; margin: 0; padding: 0; }
.p-today li { font: 400 17px/1.2 var(--body); color: var(--ink); padding: 9px 0; border-bottom: 1px solid var(--line-soft); }
.phone .t { width: 64px; }
.phone .dish { font-size: 24px; margin-bottom: 10px; }
.phone .cta { font-size: 16px; min-height: 44px; padding: 0 16px; }
.p-nav { position: absolute; left: 0; right: 0; bottom: 0; height: 64px; display: flex;
  background: var(--bg-2); border-top: var(--border) solid var(--line); }
.p-nav span { flex: 1; display: flex; align-items: center; justify-content: center; min-height: 44px;
  font: 600 14px/1 var(--body); color: var(--on-bg); }
`;

const stages = THEMES.flatMap(([n, l]) => [wall(n, l, 'full'), wall(n, l, 'empty'), phone(n, l)]).join('\n');
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Theme mockup: proposed seasonal themes (not wired)</title>
<style>
${themeCss}
${MOCK_CSS}
</style>
</head>
<body>
${stages}
</body>
</html>
`;

mkdirSync(join(REPO, 'var'), { recursive: true });
writeFileSync(join(REPO, 'var/theme-mockup.html'), html);
writeFileSync(join(REPO, 'var/theme-contrast.json'), JSON.stringify(report, null, 2) + '\n');

const fails = Object.entries(report).flatMap(([n, rows]) => rows.filter((r) => !r.pass).map((r) => `${n}: ${r.pair} ${r.ratio}`));
console.log(`wrote var/theme-mockup.html (${THEMES.length} themes x 3 stages) and var/theme-contrast.json`);
for (const [n, rows] of Object.entries(report)) {
  const worst = rows.reduce((a, b) => (a.ratio <= b.ratio ? a : b));
  console.log(`${n.padEnd(10)} ${rows.length} pairs, lowest ${worst.ratio} (${worst.pair})`);
}
if (fails.length) {
  console.error('CONTRAST FAILS:\n' + fails.join('\n'));
  process.exit(1);
}
console.log('all pairs >= 4.5:1');
