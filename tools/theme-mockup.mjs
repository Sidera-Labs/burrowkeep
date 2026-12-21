// Theme mockup generator (AGENTS.md section 4: mockup first).
//
// Writes var/theme-mockup.html (gitignored) and var/theme-contrast.json from
// design/tokens.css plus the PROPOSED theme blocks and ornament below. Nothing
// here is wired into the app: the blocks move into design/tokens.css, and the
// ornament into per-theme stylesheets, only after a human approves the mockup
// (docs/themes/THEMES-PLAN.md, gate G1).
//
// Rules the ornament keeps (design/tokens.css contract, AGENTS.md section 5):
// - layout is the real wall's (client/src/wall/home/places.ts WALL_CARDS) in
//   every theme; ornament never moves a box. Extra frame weight is box-shadow,
//   never border width.
// - every colour is a token; ornament colours are --orn-* tokens in the theme's
//   own block, so the base (Harry Potter default) block is untouched.
// - motion is transform and opacity only, and stops under reduced motion.
// - ornament never takes pointer events; it lives on the ground, in gutters,
//   in card padding and on the doors, never over text.
// - original art only: no characters, logos or likenesses.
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
function fit(fg, toward, bgs, t) {
  for (let s = t; s > 0; s -= 0.01) {
    const c = mix(fg, toward, s);
    if (bgs.every((b) => contrast(c, b) >= 4.6)) return c;
  }
  return fg;
}

// Deterministic pseudo-random, so the mockup is the same on every run.
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

// ---- base block: the fallback for anything a palette leaves out -----------
const baseBlock = tokens.match(/:root\[data-theme="base"\],\s*:root:not\(\[data-theme\]\)\s*\{([\s\S]*?)\n\}/)[1];
const baseVars = Object.fromEntries([...baseBlock.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));

// ---- themes ---------------------------------------------------------------
// palette: proposed colour core (new themes only). orn: ornament tokens.
// sub, date, countdown: the header greeting and sample data the mockup shows.
const THEMES = [
  {
    id: 'base', name: 'Everyday', when: 'Harry Potter default, existing look, untouched',
    sub: 'Family portal', date: 'Saturday 28 November', countdown: ['Summer Road Trip', '14 days'],
  },
  {
    id: 'peanuts', name: 'Peanuts', when: 'October',
    sub: 'Happy October', date: 'Saturday 17 October', countdown: ['Halloween', '14 days'],
    palette: {
      bg: '#2b3558', surface: '#fbf3df', ink: '#2a2420', line: '#2a2420',
      accent: '#a8461a', accentInk: '#a3410f', accent2: '#3f6e8c',
      gold: '#f2c14e', goldInk: '#7a5410', onAccent: '#f6c65b', onOk: '#bfe3c0', onBg: '#fbf3df',
    },
    orn: {
      'orn-1': '#e8792b', 'orn-2': '#b5402a', 'orn-3': '#f2c14e', 'orn-4': '#2a2420', 'orn-5': 'rgba(251,243,223,.10)',
      'orn-6': '#f2c14e', 'orn-dusk': 'rgba(232,121,43,.55)',
      'title-1': '#ffe6a3', 'title-2': '#f2a54a',
      'pat-orb-1': '#fff1c9', 'pat-orb-2': '#f6a33a', 'pat-orb-3': '#d4601e', 'pat-orb-4': '#7a2e0c', 'pat-orb-halo': 'rgba(246,163,58,.8)',
    },
  },
  {
    id: 'christ', name: 'Christ-centred', when: 'every Sunday',
    sub: "The Lord's Day", date: 'Sunday 13 December', countdown: ['Christmas', '12 days'],
    palette: {
      bg: '#1b2d63', surface: '#f7f0dc', ink: '#1f1d2b', line: '#b8922e',
      accent: '#a3261a', accentInk: '#a3261a', accent2: '#2f4f8f',
      gold: '#c9a227', goldInk: '#6c5010', onAccent: '#f0d27a', onOk: '#a9dcc0', onBg: '#f7f0dc',
    },
    orn: {
      'orn-1': '#e0bc55', 'orn-2': '#9e1b32', 'orn-3': '#2453b3', 'orn-4': '#3f8a68', 'orn-5': 'rgba(255,246,220,.17)',
      'title-1': '#fffaf0', 'title-2': '#e0bc55',
      'pat-orb-1': '#ffffff', 'pat-orb-2': '#fff0c2', 'pat-orb-3': '#e2bf63', 'pat-orb-4': '#8a6a24', 'pat-orb-halo': 'rgba(255,240,194,.9)',
    },
  },
  {
    id: 'usa', name: 'USA', when: 'July',
    sub: 'Land of the free', date: 'Saturday 4 July', countdown: ['Fireworks', 'tonight'],
    palette: {
      bg: '#0a3161', surface: '#fbf8ef', ink: '#14213a', line: '#c9a53b',
      accent: '#b31942', accentInk: '#a3173c', accent2: '#0a3161',
      gold: '#d4af37', goldInk: '#6e5a14', onAccent: '#f4d35e', onOk: '#b9e6c9', onBg: '#fbf8ef',
    },
    orn: {
      'orn-1': '#b31942', 'orn-2': '#fbf8ef', 'orn-3': '#2b55a0', 'orn-4': '#e9c46a', 'orn-5': 'rgba(255,255,255,.55)',
      'title-1': '#ffffff', 'title-2': '#f0c75e',
      'pat-orb-1': '#ffffff', 'pat-orb-2': '#ff8a8a', 'pat-orb-3': '#c8102e', 'pat-orb-4': '#3c1530', 'pat-orb-halo': 'rgba(255,255,255,.75)',
    },
  },
  {
    id: 'christmas', name: 'Christmas', when: 'December, existing colours; ornament proposed',
    sub: 'Merry Christmas', date: 'Friday 18 December', countdown: ['Christmas', '7 days'],
    orn: {
      'orn-1': '#d4333f', 'orn-2': '#2f7d4f', 'orn-3': '#f1c75b', 'orn-4': '#fffaf0', 'orn-5': '#5aa9e6', 'orn-6': '#ec8fb3', 'orn-7': '#dfe6ee',
      'title-1': '#fff4d6', 'title-2': '#f1c75b',
      'pat-orb-1': '#ffd9d9', 'pat-orb-2': '#e0424e', 'pat-orb-3': '#a01b27', 'pat-orb-4': '#4a0a10', 'pat-orb-halo': 'rgba(241,199,91,.8)',
    },
  },
  {
    id: 'superhero', name: 'Superhero', when: 'not scheduled',
    sub: 'Headquarters', date: 'Wednesday 10 March', countdown: ['Spring break', '9 days'],
    palette: {
      bg: '#1c4ea6', surface: '#fff7e0', ink: '#111118', line: '#111118',
      accent: '#d7201f', accentInk: '#b51a19', accent2: '#1c4ea6',
      gold: '#ffd21f', goldInk: '#7a5a00', onAccent: '#ffd21f', onOk: '#b4f5c2', onBg: '#fff7e0',
    },
    orn: {
      'orn-1': '#ffd21f', 'orn-2': '#d7201f', 'orn-3': '#1c4ea6', 'orn-4': '#111118', 'orn-5': 'rgba(120,205,255,.22)',
      'title-1': '#fff6b0', 'title-2': '#ffd21f',
      'pat-orb-1': '#fffbe0', 'pat-orb-2': '#ffcc29', 'pat-orb-3': '#d62828', 'pat-orb-4': '#4a0a10', 'pat-orb-halo': 'rgba(255,204,41,.9)',
    },
  },
  {
    id: 'pickles', name: 'Pickles', when: 'not scheduled',
    sub: 'On the front porch', date: 'Thursday 13 May', countdown: ["Grandma's visit", '5 days'],
    palette: {
      bg: '#46613f', surface: '#fcf4dc', ink: '#2d2a1f', line: '#8aa25a',
      accent: '#a8402a', accentInk: '#9a3622', accent2: '#4f7ea3',
      gold: '#e3b341', goldInk: '#6b4e10', onAccent: '#ffd98a', onOk: '#cdeaa8', onBg: '#fcf4dc',
    },
    orn: {
      'orn-1': '#8db650', 'orn-2': '#2f4a1a', 'orn-3': '#fcf4dc', 'orn-4': '#c4432b', 'orn-5': 'rgba(252,244,220,.055)', 'orn-6': '#9cc3e0',
      'title-1': '#fff6d6', 'title-2': '#e8c45a',
      'pat-orb-1': '#fffbe8', 'pat-orb-2': '#ffd27a', 'pat-orb-3': '#e09a2c', 'pat-orb-4': '#7a4a10', 'pat-orb-halo': 'rgba(255,210,122,.85)',
    },
  },
];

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
  // Disabled controls and the parchment stain follow the theme instead of
  // inheriting the base parchment tan.
  v['disabled-bg'] = mix(p.surface, '#000000', 0.12);
  v['disabled-ink'] = fit(p.ink, p.surface, [v['disabled-bg']], 0.4);
  v['disabled-line'] = mix(p.goldInk, p.ink, 0.15);
  v['parch-stain'] = rgba(p.goldInk, 0.08);
  return v;
}

// ---- contrast: the 13 pairs test/tasks-ui.test.ts enforces, plus 3 more ----
const TEST_PAIRS = [
  ['ink', 'surface'], ['ink', 'surface-2'], ['ink-2', 'surface'], ['ink-2', 'surface-2'], ['ink-2', 'surface-3'],
  ['accent-ink', 'surface-2'], ['surface', 'accent'], ['on-bg', 'bg'], ['on-bg', 'bg-2'], ['on-bg-2', 'bg'],
  ['on-bg-2', 'bg-2'], ['on-bg-3', 'bg'], ['disabled-ink', 'disabled-bg'],
];
const PAIRS = [...TEST_PAIRS, ['accent-ink', 'surface'], ['on-accent', 'bg'], ['on-ok', 'bg']];
// test/owlery-care.test.ts: ink at 0.55 opacity must still read at 3:1 on
// surface and surface-2.
const DIMMED = ['surface', 'surface-2'];

const report = {};
const blocks = [];
for (const t of THEMES) {
  const vars = {};
  if (t.palette) {
    const v = derive(t.palette);
    report[t.id] = [
      ...PAIRS.map(([a, b]) => {
        const r = contrast(v[a], v[b]);
        return { pair: `${a} on ${b}`, ratio: Number(r.toFixed(2)), pass: r >= 4.5 };
      }),
      ...DIMMED.map((b) => {
        const r = contrast(mix(v[b], v.ink, 0.55), v[b]);
        return { pair: `ink@0.55 on ${b} (>= 3)`, ratio: Number(r.toFixed(2)), pass: r >= 3 };
      }),
    ];
    Object.assign(vars, v);
  }
  if (t.orn) Object.assign(vars, t.orn);
  if (Object.keys(vars).length) {
    blocks.push(
      `/* ---------------- ${t.id.toUpperCase()} (proposed${t.palette ? '' : ' ornament tokens only'}) ---------------- */\n` +
      `.stage[data-theme="${t.id}"] {\n` + Object.entries(vars).map(([k, val]) => `  --${k}: ${val};`).join('\n') + `\n}\n`,
    );
  }
}

const scoped = tokens
  .replace(/:root\[data-theme="base"\],\s*:root:not\(\[data-theme\]\)/g, '.stage[data-theme="base"]')
  .replace(/:root\[data-theme="([a-z-]+)"\]/g, '.stage[data-theme="$1"]');
const themeCss = scoped + '\n\n' + blocks.join('\n');

// ---- SVG symbols (original shapes) ----------------------------------------
const star = (cx, cy, r, ri = r * 0.42, n = 5) => Array.from({ length: n * 2 }, (_, i) => {
  const a = (Math.PI / n) * i - Math.PI / 2;
  const rr = i % 2 ? ri : r;
  return `${(cx + rr * Math.cos(a)).toFixed(2)},${(cy + rr * Math.sin(a)).toFixed(2)}`;
}).join(' ');
const burstLines = Array.from({ length: 14 }, (_, i) => {
  const a = (Math.PI * 2 * i) / 14;
  return `<line x1="${(50 + 14 * Math.cos(a)).toFixed(1)}" y1="${(50 + 14 * Math.sin(a)).toFixed(1)}" x2="${(50 + 46 * Math.cos(a)).toFixed(1)}" y2="${(50 + 46 * Math.sin(a)).toFixed(1)}"/>` +
    `<circle cx="${(50 + 48 * Math.cos(a)).toFixed(1)}" cy="${(50 + 48 * Math.sin(a)).toFixed(1)}" r="2.6"/>`;
}).join('');

const SYMBOLS = `
<svg width="0" height="0" style="position:absolute" aria-hidden="true">
  <symbol id="leaf" viewBox="0 0 24 24"><path d="M12 1.5l1.9 5.2 4.9-2.3-1.8 5 5.4 1.3-4.6 3.1 2.6 4.8-5.3-1.4-1.1 5.6h-.9l-1.1-5.6-5.3 1.4 2.6-4.8L2.4 10.7l5.4-1.3-1.8-5 4.9 2.3z"/></symbol>
  <symbol id="pumpkin" viewBox="0 0 40 32"><rect x="18" y="1" width="4" height="7" rx="1.5" style="fill:var(--orn-4)"/><ellipse cx="12" cy="19" rx="10" ry="12"/><ellipse cx="28" cy="19" rx="10" ry="12"/><ellipse cx="20" cy="19" rx="10" ry="13"/></symbol>
  <symbol id="star" viewBox="0 0 24 24"><polygon points="${star(12, 12, 11)}"/></symbol>
  <symbol id="burst" viewBox="0 0 100 100"><g stroke-width="3" stroke-linecap="round" style="stroke:currentColor;fill:currentColor">${burstLines}</g></symbol>
  <symbol id="cross" viewBox="0 0 20 28"><rect x="8" y="0" width="4" height="28" rx="1"/><rect x="1" y="7" width="18" height="4" rx="1"/></symbol>
  <symbol id="pow" viewBox="0 0 100 100"><polygon points="${star(50, 50, 50, 34, 12)}"/></symbol>
  <symbol id="vineleaf" viewBox="0 0 20 14"><path d="M1 7C5 0 14 0 19 7 14 14 5 14 1 7z"/></symbol>
  <symbol id="flower" viewBox="0 0 16 16"><circle cx="8" cy="3.5" r="3.2"/><circle cx="12.5" cy="8" r="3.2"/><circle cx="8" cy="12.5" r="3.2"/><circle cx="3.5" cy="8" r="3.2"/><circle cx="8" cy="8" r="2.6" style="fill:var(--orn-4)"/></symbol>
  <symbol id="i-cal" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M3 10h18M8 3v4M16 3v4M7 14h4M7 17h7"/></g></symbol>
  <symbol id="i-heart" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20s-7.5-4.6-9-9.3C2 7.3 4.3 4.5 7.3 4.5c2 0 3.6 1.1 4.7 2.7 1.1-1.6 2.7-2.7 4.7-2.7 3 0 5.3 2.8 4.3 6.2C19.5 15.4 12 20 12 20z"/><path d="M8.5 11.5l2.5 2.5 4.5-4.5"/></g></symbol>
  <symbol id="i-house" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M3 11l9-7 9 7v9.5H3z"/><path d="M9.5 20.5v-6h5v6"/></g></symbol>
  <symbol id="i-timer" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="13.5" r="8"/><path d="M12 13.5V9M10 2.5h4M18.5 6.5l1.5-1.5"/></g></symbol>
  <symbol id="i-sun" viewBox="0 0 24 24"><g stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="5" style="fill:var(--gold)"/><path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3M4.6 4.6l2.1 2.1M17.3 17.3l2.1 2.1M4.6 19.4l2.1-2.1M17.3 6.7l2.1-2.1"/></g></symbol>
  <symbol id="face" viewBox="0 0 40 40"><circle cx="20" cy="15" r="7.5"/><path d="M5 38c1.5-9 7.5-13 15-13s13.5 4 15 13z"/></symbol>
</svg>`;

// ---- ornament per theme ---------------------------------------------------
// Ground ornament sits behind the cards (z 1), so it shows in the header band,
// the gutters, the margins and the strip under the doors. Frieze ornament sits
// in the 26 px top margin above the header (see BAND). Door art lives inside
// each door.
const W = 1920, H = 1080;

function fallers(sym, n, cls, sizes) {
  let out = '';
  for (let i = 0; i < n; i++) {
    const x = Math.round(rnd() * W), s = sizes[0] + Math.round(rnd() * (sizes[1] - sizes[0]));
    const dur = 14 + Math.round(rnd() * 12), delay = -Math.round(rnd() * dur * 10) / 10;
    const drift = Math.round(rnd() * 160 - 80);
    const tone = 1 + (i % 3);
    out += sym
      ? `<svg class="${cls} t${tone}" style="left:${x}px;width:${s}px;height:${s}px;--drift:${drift}px;animation-duration:${dur}s;animation-delay:${delay}s"><use href="#${sym}"/></svg>`
      : `<i class="${cls}" style="left:${x}px;width:${s}px;height:${s}px;--drift:${drift}px;animation-duration:${dur}s;animation-delay:${delay}s"></i>`;
  }
  return out;
}

// Every frieze fits the 26 px band above the header (the header starts at
// y 26), so nothing in it can overlap header text. The wire is a row of
// quadratic swags; each item hangs from the wire's real height at its x.
const BAND = 26;
function swag(width, y, n, dip) {
  let d = `M0 ${y}`;
  for (let k = 0; k < n; k++) {
    const x0 = (k * width) / n, x1 = ((k + 1) * width) / n;
    d += ` Q ${((x0 + x1) / 2).toFixed(1)} ${y + dip} ${x1.toFixed(1)} ${y}`;
  }
  // Height of the wire at x: a quadratic with its control at the swag middle.
  const at = (x) => {
    const u = (x / (width / n)) % 1;
    return y + 2 * u * (1 - u) * dip;
  };
  return { d, at };
}
const band = (width, body) => `<svg class="frieze" viewBox="0 0 ${width} ${BAND}" style="width:${width}px;height:${BAND}px">${body}</svg>`;

function bunting(width, n) {
  const w = swag(width, 1, Math.max(2, Math.round(width / 480)), 8);
  let flags = '';
  for (let i = 0; i < n; i++) {
    const x = (i + 0.5) * (width / n), yy = w.at(x);
    flags += `<polygon class="f${i % 3}" points="${(x - 11).toFixed(1)},${yy.toFixed(1)} ${(x + 11).toFixed(1)},${yy.toFixed(1)} ${x.toFixed(1)},${(yy + 16).toFixed(1)}"/>`;
  }
  return band(width, `<path d="${w.d}" class="wire"/>${flags}`);
}

function lights(width, n) {
  const w = swag(width, 2, Math.max(2, Math.round(width / 320)), 8);
  let bulbs = '';
  for (let i = 0; i < n; i++) {
    const x = (i + 0.5) * (width / n), yy = w.at(x);
    bulbs += `<g class="bulb b${i % 6}" style="animation-delay:${-(i % 7) * 0.45}s"><rect x="${(x - 2.5).toFixed(1)}" y="${(yy - 1).toFixed(1)}" width="5" height="4" class="cap"/><ellipse cx="${x.toFixed(1)}" cy="${(yy + 8.5).toFixed(1)}" rx="4.5" ry="6"/></g>`;
  }
  return band(width, `<path d="${w.d}" class="wire"/>${bulbs}`);
}

function vine(width) {
  const y = 12, segs = Math.max(4, Math.round(width / 80));
  let d = `M0 ${y}`;
  for (let k = 0; k < segs; k++) {
    const x0 = (k * width) / segs, x1 = ((k + 1) * width) / segs;
    d += ` Q ${((x0 + x1) / 2).toFixed(1)} ${y + (k % 2 ? -6 : 6)} ${x1.toFixed(1)} ${y}`;
  }
  let leaves = '';
  for (let k = 0; k < segs * 2; k++) {
    const x = (k + 0.5) * (width / (segs * 2));
    const up = k % 2 === 0;
    leaves += k % 7 === 3
      ? `<use href="#flower" class="fl" x="${(x - 5.5).toFixed(1)}" y="${up ? y - 12 : y + 1}" width="11" height="11"/>`
      : `<use href="#vineleaf" class="vl" x="${(x - 7).toFixed(1)}" y="${up ? y - 11 : y + 2}" width="14" height="9" transform="rotate(${up ? -20 : 20} ${x.toFixed(1)} ${y})"/>`;
  }
  return band(width, `<path d="${d}" class="wire"/>${leaves}`);
}

function fence(width, h) {
  const n = Math.ceil(width / 22);
  let p = '';
  for (let i = 0; i < n; i++) {
    const x = i * 22 + 4;
    p += `<path d="M${x} ${h} V8 L${x + 7} 1 L${x + 14} 8 V${h} Z"/>`;
  }
  return `<svg class="fence" viewBox="0 0 ${width} ${h}" style="width:${width}px;height:${h}px">${p}<rect x="0" y="${h * 0.45}" width="${width}" height="5"/></svg>`;
}

function skyline(width, h) {
  let x = 0, d = '', wins = '';
  while (x < width) {
    const bw = 30 + Math.round(rnd() * 60), bh = 12 + Math.round(rnd() * (h - 14));
    d += `M${x} ${h}V${h - bh}H${x + bw}V${h}Z`;
    for (let wy = h - bh + 5; wy < h - 4; wy += 8) for (let wx = x + 5; wx < x + bw - 6; wx += 9) if (rnd() > 0.55) wins += `<rect x="${wx}" y="${wy}" width="4" height="4"/>`;
    x += bw + 2;
  }
  return `<svg class="skyline" viewBox="0 0 ${width} ${h}" style="width:${width}px;height:${h}px"><path d="${d}"/><g class="win">${wins}</g></svg>`;
}

function pumpkins() {
  const xs = [60, 300, 520, 760, 1010, 1240, 1480, 1700, 1850];
  return xs.map((x, i) => `<svg class="pumpkin" style="left:${x}px;width:${i % 2 ? 40 : 48}px;height:${i % 2 ? 30 : 36}px"><use href="#pumpkin"/></svg>`).join('');
}

function stars(n, w, h, y0 = 0) {
  let out = '';
  for (let i = 0; i < n; i++) {
    const s = 6 + Math.round(rnd() * 10);
    out += `<svg class="twinkle" style="left:${Math.round(rnd() * w)}px;top:${y0 + Math.round(rnd() * (h - y0))}px;width:${s}px;height:${s}px;animation-delay:${-(rnd() * 4).toFixed(2)}s"><use href="#star"/></svg>`;
  }
  return out;
}

function wallOrnament(id) {
  switch (id) {
    case 'peanuts':
      return {
        ground: `<div class="dusk"></div><div class="halftone"></div><div class="scallop"></div>${fallers('leaf', 34, 'faller leaf', [18, 34])}${pumpkins()}`,
        frieze: '',
      };
    case 'christ':
      return {
        ground: `<div class="glass"></div><div class="rays"></div>${stars(26, W, H)}`,
        frieze: '',
      };
    case 'usa':
      return {
        ground: `<div class="stripes"></div>${stars(60, W, H)}
          <svg class="fw fw1" style="left:500px;top:30px;width:92px;height:92px"><use href="#burst"/></svg>
          <svg class="fw fw2" style="left:575px;top:58px;width:60px;height:60px"><use href="#burst"/></svg>
          <svg class="fw fw3" style="left:520px;top:86px;width:40px;height:44px"><use href="#burst"/></svg>
          <svg class="fw fw1" style="left:4px;top:1042px;width:36px;height:36px"><use href="#burst"/></svg>
          <svg class="fw fw2" style="left:1880px;top:1042px;width:36px;height:36px"><use href="#burst"/></svg>`,
        frieze: bunting(W, 64),
      };
    case 'christmas':
      return {
        ground: `${fallers(null, 70, 'faller snow', [4, 9])}<div class="snowbank"></div>`,
        frieze: lights(W, 72),
      };
    case 'superhero':
      return {
        ground: `<div class="speed"></div><div class="halftone"></div>
          <svg class="pow" style="left:510px;top:34px;width:112px;height:88px"><use href="#pow"/></svg>
          <span class="pow-word" style="left:510px;top:34px;width:112px;height:88px">POW!</span>
          ${skyline(W, 40)}`,
        frieze: '',
      };
    case 'pickles':
      return {
        ground: `<div class="gingham"></div>${fence(W, 40)}`,
        frieze: vine(W),
      };
    default:
      return { ground: '', frieze: '' };
  }
}

function phoneOrnament(id) {
  switch (id) {
    case 'peanuts': return `<div class="halftone"></div><div class="scallop p"></div>${fallers('leaf', 10, 'faller leaf', [14, 24])}`;
    case 'christ': return `<div class="glass"></div><div class="rays p"></div>`;
    case 'usa': return `<div class="stripes"></div>${bunting(390, 14)}${stars(14, 390, 780, 580)}`;
    case 'christmas': return `${lights(390, 16)}${fallers(null, 22, 'faller snow', [4, 8])}`;
    case 'superhero': return `<div class="speed"></div><div class="halftone"></div>`;
    case 'pickles': return `<div class="gingham"></div>${vine(390)}`;
    default: return '';
  }
}

// ---- wall content (the real wall's cards, sample data) ---------------------
const face = (cls = '') => `<span class="face ${cls}"><svg><use href="#face"/></svg></span>`;

function wall(t, kind) {
  const empty = kind === 'empty';
  const o = wallOrnament(t.id);
  const kids = [['Maya', '0 of 8', 12], ['Leo', '3 of 8', 18], ['Nora', '0 of 6', 9], ['Eli', '6 of 6', 15]];
  return `
<section class="case">
  <p class="caption">${t.name} · ${t.when} · wall 1920×1080 · ${empty ? 'empty data' : 'full data'}</p>
  <div class="stage wall" data-theme="${t.id}" data-kind="${kind}">
    <div class="ground">${o.ground}</div>
    <div class="frieze-row">${o.frieze}</div>

    <header class="hdr">
      <div class="brand"><h1>The Burrow</h1><p class="sub">${t.id === 'christ' ? '<svg class="sub-cross"><use href="#cross"/></svg>' : ''}${t.sub}</p></div>
      <span class="timer"><svg><use href="#i-timer"/></svg>Timer</span>
      <span class="wx"><svg><use href="#i-sun"/></svg><b>72°</b> Sunny</span>
      <span class="date">${t.date}</span>
      <span class="clock">11:39<small>AM</small></span>
    </header>

    <section class="card today">
      <div class="cap-row"><span class="cap">Today</span><span class="meta">${empty ? 'nothing yet' : '4 things'}</span></div>
      ${empty ? '<p class="none">Nothing planned today.</p>' : `
      <div class="row next"><span class="time">3:30 PM</span>${face()}<span class="what"><em>Next up</em>Maya's Piano Lesson</span></div>
      <div class="row"><span class="time">5:00 PM</span>${face()}<span class="what">Leo's Soccer Practice</span></div>
      <p class="more">+2 more (1 earlier)</p>`}
      <div class="dinner"><span class="dl">Dinner</span><span class="dv">${empty ? 'Not planned yet' : 'Crispy beef tacos with cilantro lime rice'}</span></div>
    </section>

    <section class="card music">
      <span class="cap">Music</span>
      <div class="np"><span class="disc"></span><div><p class="np1">Nothing playing</p><p class="np2">Tap a list to play it in Kitchen</p></div></div>
      <div class="chips"><span>Saturday Pancakes</span><span>Evening Acoustic</span><span>More</span><span class="dash">Rooms</span></div>
    </section>

    <section class="card tasks">
      <div class="cap-row"><span class="cap">Tasks</span><span class="meta">today · morning now</span></div>
      <div class="kids">${kids.map(([n, c, k]) => `
        <div class="kid">${face('ring')}<span class="ribbon">${empty ? '0 of 0' : c}</span><span class="kname">${n}</span><span class="koin"><i>K</i>${empty ? 0 : k}</span></div>`).join('')}
      </div>
      <div class="countdown"><span class="cd-name">${t.countdown[0]} ·</span><span class="cd-days">${t.countdown[1]}</span></div>
    </section>

    <section class="card photo">
      <div class="pic${empty ? ' empty' : ''}">${empty ? '<span>No photo for today</span>' : '<i class="sun"></i><i class="hill h1"></i><i class="hill h2"></i>'}<span class="open">Open</span></div>
      <p class="ptitle">On this day, 2025</p><p class="psub">last year</p>
    </section>

    <section class="card verse">
      <div class="cap-row"><span class="cap">This week</span><span class="meta">Philippians 4:6-7</span></div>
      <p class="vtext">Be careful for nothing; but in every thing by prayer and supplication with thanksgiving let your requests be made known unto God. And the peace of God, which passeth all understanding, shall keep your hearts and minds through Christ Jesus.</p>
    </section>

    <nav class="dock">
      <div class="door"><span class="door-art"></span><svg class="di"><use href="#i-cal"/></svg><span class="dt">The Day<small>calendar · photos</small></span></div>
      <div class="door"><span class="door-art"></span><svg class="di"><use href="#i-heart"/></svg><span class="dt">Family<small>tasks · verses</small></span></div>
      <div class="door pat"><span class="door-art"></span><span class="orb"></span><span class="dt">Pat<small>lives on the kitchen wall</small></span></div>
      <div class="door"><span class="door-art"></span><svg class="di"><use href="#i-house"/></svg><span class="dt">The House<small>the Map · lights · spells</small></span></div>
    </nav>
  </div>
</section>`;
}

function phone(t) {
  return `
<section class="case">
  <p class="caption">${t.name} · ${t.when} · phone 390×844</p>
  <div class="stage phone" data-theme="${t.id}">
    <div class="ground">${phoneOrnament(t.id)}</div>
    <header class="p-top"><h1>The Burrow</h1><p class="sub">${t.id === 'christ' ? '<svg class="sub-cross"><use href="#cross"/></svg>' : ''}${t.sub}</p><p class="p-date">${t.date}</p></header>
    <section class="card p-card verse">
      <div class="cap-row"><span class="cap">This week</span><span class="meta">Phil 4:6-7</span></div>
      <p class="vtext">Be careful for nothing; but in every thing by prayer and supplication with thanksgiving let your requests be made known unto God.</p>
    </section>
    <section class="card p-card today">
      <div class="cap-row"><span class="cap">Today</span><span class="meta">4 things</span></div>
      <div class="prow next"><span class="time">3:30</span><span class="what">Maya's Piano Lesson</span></div>
      <div class="prow"><span class="time">5:00</span><span class="what">Leo's Soccer Practice</span></div>
      <div class="dinner"><span class="dl">Dinner</span><span class="dv">Crispy beef tacos</span></div>
    </section>
    <section class="card p-card tasks">
      <div class="cap-row"><span class="cap">Tasks</span><span class="meta">${t.countdown[0]} · ${t.countdown[1]}</span></div>
      <div class="pkids">${['Maya', 'Leo', 'Nora', 'Eli'].map((n, i) => `<span class="pk">${face('ring')}<b>${n}</b><span class="koin"><i>K</i>${[12, 18, 9, 15][i]}</span></span>`).join('')}</div>
    </section>
    <nav class="p-nav"><span>Home</span><span>Tasks</span><span>Calendar</span><span>Owlery</span><span>More</span></nav>
  </div>
</section>`;
}

// ---- CSS --------------------------------------------------------------------
const CSS = String.raw`
html, body { margin: 0; background: #1c1c1c; }
body { padding: 16px; font-family: var(--wall-serif); }
.case { margin: 0 0 40px; }
.caption { color: #eee; font: 600 22px/1.2 system-ui, sans-serif; margin: 0 0 8px; }

/* ---------- shared wall chrome (every theme; colours follow the tokens) ---------- */
.stage { position: relative; overflow: hidden; color: var(--on-bg); isolation: isolate;
  background:
    radial-gradient(ellipse 70% 50% at 50% 0%, var(--glow), transparent 70%),
    repeating-linear-gradient(45deg, var(--wall-speck-3) 0 1px, transparent 1px 46px),
    repeating-linear-gradient(-45deg, var(--wall-speck-3) 0 1px, transparent 1px 46px),
    var(--bg); }
.ground, .frieze-row { position: absolute; inset: 0; pointer-events: none; z-index: 1; overflow: clip; contain: paint; }
.frieze-row { z-index: 4; height: 26px; }
.ground > *, .frieze-row > * { position: absolute; }
.stage svg { overflow: visible; }

.wall { width: 1920px; height: 1080px; }
.wall > .card, .wall > .hdr, .wall > .dock { position: absolute; z-index: 2; }
.card { background: var(--surface); color: var(--ink); border: var(--border) solid var(--line);
  border-radius: 6px; box-shadow: 0 0 0 4px var(--wall-shade-1), 0 10px 24px var(--wall-shade-2);
  box-sizing: border-box; overflow: hidden; }
.card::before, .card::after { content: none; position: absolute; pointer-events: none; }
.cap-row { display: flex; justify-content: space-between; align-items: baseline; }
.cap { font: 700 22px/1 var(--wall-serif); letter-spacing: .24em; text-transform: uppercase; color: var(--ink-2); }
.meta { font: 400 22px/1 var(--wall-serif); color: var(--ink-2); letter-spacing: .02em; }

/* header */
.hdr { left: 44px; top: 26px; width: 1832px; height: 104px; display: flex; align-items: center; gap: 30px;
  border-bottom: 1px solid var(--line); box-sizing: border-box; }
.brand { width: 600px; flex: none; white-space: nowrap; }
.brand h1 { margin: 0; font: 700 50px/1 var(--wall-serif); letter-spacing: .18em; text-transform: uppercase;
  background: linear-gradient(180deg, var(--title-1, var(--wall-foil)) 15%, var(--title-2, var(--gold)) 85%);
  -webkit-background-clip: text; background-clip: text; color: transparent;
  filter: drop-shadow(0 2px 0 var(--wall-shade-2)); }
.sub { margin: 10px 0 0; font: 600 20px/1 var(--wall-serif); letter-spacing: .32em; text-transform: uppercase; color: var(--on-bg-2);
  display: flex; align-items: center; gap: 10px; }
.sub-cross { width: 14px; height: 20px; fill: var(--orn-1); }
.timer { display: flex; align-items: center; gap: 14px; height: 74px; padding: 0 34px; border-radius: 999px; box-sizing: border-box;
  border: 2px solid var(--line); background: var(--bg-2); color: var(--on-bg); font: 700 30px/1 var(--wall-serif); letter-spacing: .14em; text-transform: uppercase;
  box-shadow: inset 0 1px 0 var(--wall-speck-1), 0 6px 16px var(--wall-shade-2); }
.timer svg { width: 38px; height: 38px; }
.wx { display: flex; align-items: center; gap: 12px; font: 400 30px/1 var(--wall-serif); color: var(--on-bg-2); }
.wx svg { width: 46px; height: 46px; color: var(--on-accent); }
.wx b { font-size: 46px; color: var(--on-bg); font-weight: 400; }
.date { margin-left: auto; font: 400 36px/1 var(--wall-serif); color: var(--on-accent); }
.clock { font: 400 92px/1 var(--wall-serif); color: var(--on-bg); letter-spacing: .02em; }
.clock small { font-size: 40px; color: var(--on-accent); margin-left: 6px; }

/* today */
.wall .today { left: 44px; top: 152px; width: 700px; height: 400px; padding: 24px 28px 0; }
.row { display: flex; align-items: center; gap: 22px; height: 90px; margin: 0 -28px; padding: 0 28px; border-bottom: 1px solid var(--line-soft); }
.row.next { background: var(--surface-2); box-shadow: inset 6px 0 0 var(--accent); margin-top: 14px; }
.time { width: 170px; font: 400 36px/1 var(--wall-serif); color: var(--gold-ink); }
.face { width: 58px; height: 58px; border-radius: 50%; background: var(--surface-3); border: 2px solid var(--gold); display: inline-flex; align-items: flex-end; justify-content: center; overflow: hidden; flex: none; }
.face svg { width: 80%; height: 80%; fill: var(--ink-3); }
.what { font: 400 33px/1.1 var(--wall-serif); color: var(--ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.what em { display: block; font: 700 20px/1 var(--wall-serif); font-style: normal; letter-spacing: .2em; text-transform: uppercase; color: var(--accent-ink); margin-bottom: 6px; }
.more { margin: 14px 0 0; font: italic 400 26px/1 var(--wall-serif); color: var(--ink-2); }
.none { margin: 40px 0 0; font: italic 400 30px/1 var(--wall-serif); color: var(--ink-2); }
.dinner { position: absolute; left: 28px; right: 28px; bottom: 18px; display: flex; gap: 20px; align-items: center; padding-top: 14px; border-top: 1px solid var(--line-soft); }
.dl { font: 700 22px/1 var(--wall-serif); letter-spacing: .24em; text-transform: uppercase; color: var(--ink-2); }
.dv { font: 400 26px/1.15 var(--wall-serif); color: var(--ink); }

/* music */
.wall .music { left: 44px; top: 580px; width: 700px; height: 260px; padding: 24px 28px; }
.np { display: flex; gap: 22px; align-items: center; margin: 14px 0 14px; }
.disc { width: 86px; height: 86px; border-radius: 50%; flex: none;
  background: radial-gradient(circle, var(--surface) 0 9px, var(--ink-3) 10px 15px, var(--surface-3) 16px 100%); border: 2px solid var(--line-soft); }
.np1 { margin: 0; font: 400 36px/1 var(--wall-serif); color: var(--ink); }
.np2 { margin: 8px 0 0; font: 400 24px/1 var(--wall-serif); color: var(--ink-2); }
.chips { display: flex; gap: 10px; }
.chips span { height: 64px; display: inline-flex; align-items: center; padding: 0 16px; border-radius: 999px; border: 2px solid var(--gold);
  background: var(--surface-2); font: 400 22px/1 var(--wall-serif); color: var(--ink); white-space: nowrap; box-sizing: border-box; }
.chips .dash { border-style: dashed; background: transparent; }

/* tasks */
.wall .tasks { left: 772px; top: 152px; width: 540px; height: 688px; padding: 24px 28px; }
.kids { display: grid; grid-template-columns: repeat(2, 1fr); gap: 34px 8px; margin-top: 30px; }
.kid { display: flex; flex-direction: column; align-items: center; }
.face.ring { width: 120px; height: 120px; border-width: 8px; border-color: var(--surface-3); box-shadow: 0 0 0 2px var(--gold); }
.ribbon { margin-top: -20px; padding: 4px 12px; border: 2px solid var(--gold); border-radius: 6px; background: var(--surface); font: 400 22px/1 var(--wall-serif); color: var(--ink-2); position: relative; }
.kname { margin-top: 6px; font: 600 34px/1 var(--wall-serif); color: var(--ink); }
.koin { margin-top: 6px; display: inline-flex; align-items: center; gap: 8px; height: 46px; padding: 0 16px 0 6px; border-radius: 999px;
  background: var(--surface-2); border: 2px solid var(--gold); font: 600 32px/1 var(--wall-serif); color: var(--gold-ink); box-sizing: border-box; }
.koin i { width: 32px; height: 32px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; font: 700 16px/1 var(--wall-serif); font-style: normal;
  background: radial-gradient(circle at 35% 30%, var(--pat-orb-1, var(--wall-foil)), var(--gold) 60%); color: var(--ink); border: 1px solid var(--gold-ink); }
.countdown { position: absolute; left: 28px; right: 28px; bottom: 22px; display: flex; gap: 12px; align-items: baseline; padding-top: 16px; border-top: 1px solid var(--line-soft); }
.cd-name { font: 400 28px/1 var(--wall-serif); color: var(--ink); }
.cd-days { font: 600 36px/1 var(--wall-serif); color: var(--gold-ink); }

/* photo */
.wall .photo { left: 1340px; top: 152px; width: 536px; height: 380px; padding: 16px 16px 0; transform: rotate(1.1deg); }
.pic { position: relative; height: 262px; overflow: hidden; border-radius: 2px; background: linear-gradient(var(--surface-3), var(--gold) 140%); }
.pic .sun { position: absolute; left: 290px; top: 52px; width: 90px; height: 90px; border-radius: 50%; background: var(--surface); }
.pic .hill { position: absolute; bottom: 0; width: 0; height: 0; border-style: solid; }
.pic .h1 { left: 110px; border-width: 0 150px 160px; border-color: transparent transparent var(--accent-2); }
.pic .h2 { left: 250px; border-width: 0 120px 120px; border-color: transparent transparent var(--accent); opacity: .85; }
.pic.empty { background: var(--surface-2); display: flex; align-items: center; justify-content: center; }
.pic.empty span { font: italic 400 26px/1 var(--wall-serif); color: var(--ink-2); }
.open { position: absolute; left: 12px; bottom: 12px; padding: 8px 18px; border-radius: 999px; background: var(--bg-2); color: var(--on-bg); font: 400 24px/1 var(--wall-serif); }
.ptitle { margin: 14px 0 0; font: 600 34px/1 var(--wall-serif); color: var(--ink); }
.psub { margin: 6px 0 0; font: 400 22px/1 var(--wall-serif); color: var(--ink-2); }

/* verse */
.wall .verse { left: 1340px; top: 560px; width: 536px; height: 280px; padding: 22px 26px; }
.vtext { margin: 14px 0 0; font: italic 400 23px/1.36 var(--wall-serif); color: var(--ink);
  display: -webkit-box; -webkit-line-clamp: 7; -webkit-box-orient: vertical; overflow: hidden; }

/* dock: four doors */
.wall .dock { left: 44px; top: 868px; width: 1832px; height: 172px; display: grid; grid-template-columns: repeat(4, 1fr); gap: 30px; }
.door { position: relative; overflow: hidden; display: flex; align-items: center; gap: 26px; padding: 0 34px; box-sizing: border-box;
  border-radius: 8px; border: 3px solid var(--line);
  background: linear-gradient(180deg, var(--bg) 0%, var(--bg-2) 100%);
  box-shadow: inset 0 0 0 6px var(--wall-shade-3), inset 0 1px 0 var(--wall-speck-1), 0 10px 22px var(--wall-shade-2); }
.door-art { position: absolute; inset: 0; pointer-events: none; z-index: 0; }
.door > :not(.door-art) { position: relative; z-index: 1; }
.di { width: 62px; height: 62px; color: var(--on-accent); flex: none; }
.dt { font: 700 40px/1 var(--wall-serif); letter-spacing: .14em; text-transform: uppercase; color: var(--on-bg); }
.dt small { display: block; white-space: nowrap; margin-top: 10px; font: 400 24px/1 var(--wall-serif); letter-spacing: .02em; text-transform: none; color: var(--on-bg-2); }
.orb { width: 108px; height: 108px; border-radius: 50%; flex: none;
  background: radial-gradient(circle at 38% 32%, var(--pat-orb-1) 0%, var(--pat-orb-2) 35%, var(--pat-orb-3) 70%, var(--pat-orb-4) 100%);
  box-shadow: 0 0 34px 6px var(--pat-orb-halo); animation: orb 5s ease-in-out infinite; }
.door.pat { background: radial-gradient(circle at 18% 50%, var(--pat-wash), transparent 60%), linear-gradient(180deg, var(--bg) 0%, var(--bg-2) 100%); }
@keyframes orb { 50% { transform: scale(1.04); opacity: .92; } }

/* ---------- motion shared by the themes ---------- */
.faller { top: -40px; animation: fall linear infinite; }
@keyframes fall { from { transform: translate(0, 0) rotate(0); } to { transform: translate(var(--drift), 1160px) rotate(540deg); } }
.twinkle { animation: twinkle 3.6s ease-in-out infinite; }
@keyframes twinkle { 50% { opacity: .25; transform: scale(.7); } }
@media (prefers-reduced-motion: reduce) { .stage *, .stage *::before, .stage *::after { animation: none !important; } }

/* =====================================================================
   PEANUTS (October): Sunday-funnies autumn
   ===================================================================== */
[data-theme="peanuts"] .halftone { inset: 0; background: radial-gradient(var(--orn-5) 1.6px, transparent 2.2px) 0 0 / 14px 14px;
  -webkit-mask-image: linear-gradient(180deg, #000, transparent 70%); mask-image: linear-gradient(180deg, #000, transparent 70%); }
[data-theme="peanuts"] .scallop { left: 0; right: 0; top: 133px; height: 16px;
  background:
    radial-gradient(circle at 50% 0, var(--orn-6) 0 8px, var(--orn-4) 8.5px 10px, transparent 10.5px) 0 3px / 22px 13px repeat-x,
    linear-gradient(var(--orn-1), var(--orn-1)) 0 0 / 100% 4px no-repeat; }
[data-theme="peanuts"] .dusk { left: 0; right: 0; bottom: 0; height: 420px;
  background: linear-gradient(180deg, transparent, var(--orn-dusk) 85%); }
[data-theme="peanuts"] .scallop.p { top: 0; }
[data-theme="peanuts"] .leaf.t1 { fill: var(--orn-1); }
[data-theme="peanuts"] .leaf.t2 { fill: var(--orn-2); }
[data-theme="peanuts"] .leaf.t3 { fill: var(--orn-3); }
[data-theme="peanuts"] .pumpkin { top: 1044px; fill: var(--orn-1); filter: drop-shadow(2px 2px 0 var(--orn-4)); }
[data-theme="peanuts"] .card { border-color: var(--orn-4); box-shadow: 7px 7px 0 var(--orn-4); }
[data-theme="peanuts"] .cap { text-decoration: underline wavy var(--orn-1) 2px; text-underline-offset: 8px; color: var(--ink); }
[data-theme="peanuts"] .door { border-color: var(--orn-4); box-shadow: 7px 7px 0 var(--orn-4), inset 0 0 0 5px var(--orn-1); }
[data-theme="peanuts"] .door-art { background:
    radial-gradient(var(--orn-5) 1.8px, transparent 2.4px) 0 0 / 12px 12px,
    linear-gradient(135deg, transparent 84%, var(--orn-1) 84% 88%, transparent 88% 91%, var(--orn-2) 91% 95%, transparent 95%); opacity: .9; }
[data-theme="peanuts"] .timer { border-color: var(--orn-4); box-shadow: 5px 5px 0 var(--orn-4); background: var(--orn-2); }
[data-theme="peanuts"] .hdr { border-bottom-color: transparent; }

/* =====================================================================
   CHRIST-CENTRED (every Sunday): stained glass and morning light
   ===================================================================== */
[data-theme="christ"] .glass { inset: 0; opacity: .16;
  background:
    linear-gradient(45deg, transparent 48%, var(--bg-2) 48% 52%, transparent 52%) 0 0 / 72px 72px,
    linear-gradient(-45deg, transparent 48%, var(--bg-2) 48% 52%, transparent 52%) 0 0 / 72px 72px,
    conic-gradient(from 45deg, var(--orn-2) 0 25%, var(--orn-3) 0 50%, var(--orn-4) 0 75%, var(--orn-1) 0) 0 0 / 144px 144px; }
[data-theme="christ"] .rays { left: 960px; top: -260px; width: 2400px; height: 2400px; margin-left: -1200px; margin-top: -1200px; transform-origin: 50% 50%;
  background: repeating-conic-gradient(var(--orn-5) 0 4deg, transparent 4deg 12deg);
  -webkit-mask-image: radial-gradient(circle, #000 10%, transparent 55%); mask-image: radial-gradient(circle, #000 10%, transparent 55%);
  animation: rays 120s linear infinite; }
[data-theme="christ"] .rays.p { left: 195px; top: -120px; width: 1200px; height: 1200px; margin-left: -600px; margin-top: -600px; }
@keyframes rays { to { transform: rotate(360deg); } }
[data-theme="christ"] .twinkle { fill: var(--orn-1); opacity: .7; }
[data-theme="christ"] .cap { color: var(--accent-ink); }
[data-theme="christ"] .card { box-shadow: 0 0 0 4px var(--wall-shade-1), inset 0 0 0 5px var(--surface), inset 0 0 0 6px var(--orn-1), 0 10px 24px var(--wall-shade-2); }
[data-theme="christ"] .card::before, [data-theme="christ"] .card::after { content: ""; width: 12px; height: 12px; z-index: 3;
  background: conic-gradient(from 45deg, var(--orn-1) 0 25%, var(--orn-2) 0 50%, var(--orn-1) 0 75%, var(--orn-2) 0); transform: rotate(45deg); }
[data-theme="christ"] .card::before { left: 6px; top: 6px; }
[data-theme="christ"] .card::after { right: 6px; bottom: 6px; }
[data-theme="christ"] .verse { box-shadow: 0 0 0 4px var(--wall-shade-1), inset 0 0 0 5px var(--surface), inset 0 0 0 7px var(--orn-1), 0 0 46px 8px var(--orn-5), 0 0 22px var(--orn-1); }
[data-theme="christ"] .verse .vtext::first-letter { float: left; font: 700 64px/0.9 var(--wall-serif); font-style: normal; color: var(--accent-ink);
  margin: 4px 10px 0 0; padding: 4px 8px 2px; border: 2px solid var(--orn-1); background: var(--surface-2); }
[data-theme="christ"] .door-art { opacity: .2; -webkit-mask-image: linear-gradient(90deg, #000 0 8%, transparent 40%, transparent 70%, #000); mask-image: linear-gradient(90deg, #000 0 8%, transparent 40%, transparent 70%, #000);
  background:
    linear-gradient(45deg, transparent 47%, var(--bg-2) 47% 53%, transparent 53%) 0 0 / 46px 46px,
    linear-gradient(-45deg, transparent 47%, var(--bg-2) 47% 53%, transparent 53%) 0 0 / 46px 46px,
    conic-gradient(from 45deg, var(--orn-2) 0 25%, var(--orn-3) 0 50%, var(--orn-4) 0 75%, var(--orn-1) 0) 0 0 / 92px 92px; }
[data-theme="christ"] .door { border-color: var(--orn-1); box-shadow: inset 0 0 0 6px var(--wall-shade-3), inset 0 0 0 8px var(--orn-1), 0 10px 22px var(--wall-shade-2); }
[data-theme="christ"] .door::after { content: ""; position: absolute; left: 50%; top: -40%; width: 70%; height: 120%; margin-left: -35%; border-radius: 50%;
  background: radial-gradient(var(--orn-5), transparent 70%); pointer-events: none; }

/* =====================================================================
   USA (July): bunting, stars and fireworks
   ===================================================================== */
[data-theme="usa"] .stripes { inset: 0; opacity: .5;
  background: repeating-linear-gradient(180deg, var(--bg) 0 38px, var(--bg-2) 38px 76px); }
[data-theme="usa"] .twinkle { fill: var(--orn-5); }
[data-theme="usa"] .frieze .wire { fill: none; stroke: var(--orn-4); stroke-width: 2; }
[data-theme="usa"] .frieze .f0 { fill: var(--orn-1); }
[data-theme="usa"] .frieze .f1 { fill: var(--orn-2); }
[data-theme="usa"] .frieze .f2 { fill: var(--orn-3); }
[data-theme="usa"] .fw { animation: pop 2.8s ease-out infinite; }
[data-theme="usa"] .fw1 { color: var(--orn-1); }
[data-theme="usa"] .fw2 { color: var(--orn-2); animation-delay: -1s; }
[data-theme="usa"] .fw3 { color: var(--orn-4); animation-delay: -1.9s; }
@keyframes pop { 0% { transform: scale(.2); opacity: 0; } 15% { opacity: 1; } 70% { transform: scale(1); opacity: .9; } 100% { transform: scale(1.1); opacity: 0; } }
[data-theme="usa"] .card::before { content: ""; left: 0; right: 0; top: 0; height: 7px;
  background: linear-gradient(90deg, var(--orn-1) 0 33.3%, var(--orn-2) 33.3% 66.6%, var(--orn-3) 66.6%); }
[data-theme="usa"] .door-art {
  background:
    radial-gradient(var(--orn-5) 1.6px, transparent 2.4px) 6px 6px / 18px 16px no-repeat,
    linear-gradient(var(--orn-3), var(--orn-3)) 0 0 / 34% 54% no-repeat,
    repeating-linear-gradient(180deg, var(--orn-1) 0 13px, var(--orn-2) 13px 26px);
  opacity: .22; }
[data-theme="usa"] .door-art::before { content: ""; position: absolute; left: 0; top: 0; width: 34%; height: 54%;
  background: radial-gradient(var(--orn-5) 1.8px, transparent 2.4px) 0 0 / 18px 15px; opacity: 1; }
[data-theme="usa"] .hdr { border-bottom-color: transparent; }
[data-theme="usa"] .hdr::after { content: ""; position: absolute; left: 0; right: 0; bottom: -2px; height: 3px; pointer-events: none;
  background: linear-gradient(90deg, var(--orn-1) 0 33.3%, var(--orn-2) 33.3% 66.6%, var(--orn-3) 66.6%); }

/* =====================================================================
   CHRISTMAS (December): lights, snow and holly (proposed additions)
   ===================================================================== */
[data-theme="christmas"] .frieze .wire { fill: none; stroke: var(--orn-2); stroke-width: 2.5; }
[data-theme="christmas"] .bulb .cap { fill: var(--orn-3); }
[data-theme="christmas"] .bulb { animation: glow 2.2s ease-in-out infinite; }
[data-theme="christmas"] .b0 ellipse { fill: var(--orn-1); }
[data-theme="christmas"] .b1 ellipse { fill: var(--orn-3); }
[data-theme="christmas"] .b2 ellipse { fill: var(--orn-2); }
[data-theme="christmas"] .b3 ellipse { fill: var(--orn-5); }
[data-theme="christmas"] .b4 ellipse { fill: var(--orn-6); }
[data-theme="christmas"] .b5 ellipse { fill: var(--orn-7); }
@keyframes glow { 50% { opacity: .45; } }
[data-theme="christmas"] .snow { border-radius: 50%; background: var(--orn-4); opacity: .85; }
[data-theme="christmas"] .snowbank { left: 0; right: 0; bottom: 0; height: 30px;
  background: radial-gradient(ellipse 60px 26px at 50% 100%, var(--orn-4) 98%, transparent) 0 100% / 90px 30px repeat-x; opacity: .9; }
[data-theme="christmas"] .card::before { content: ""; left: 0; right: 0; top: 0; height: 8px;
  background: repeating-linear-gradient(-45deg, var(--orn-1) 0 8px, var(--orn-4) 8px 16px); }
[data-theme="christmas"] .door-art {
  background:
    radial-gradient(circle, var(--orn-1) 0 4px, transparent 5px) 12px 12px / 44px 28px repeat-x,
    radial-gradient(ellipse 30px 18px at 50% 0, var(--orn-2) 96%, transparent) 0 0 / 44px 22px repeat-x;
  -webkit-mask-image: linear-gradient(180deg, #000 0 34px, transparent 34px); mask-image: linear-gradient(180deg, #000 0 34px, transparent 34px); }
[data-theme="christmas"] .door::after { content: ""; position: absolute; left: 0; right: 0; bottom: 0; height: 20px;
  background: radial-gradient(ellipse 40px 16px at 50% 100%, var(--orn-4) 96%, transparent) 0 100% / 56px 20px repeat-x; opacity: .85; pointer-events: none; }

/* =====================================================================
   SUPERHERO (not scheduled): action lines and a city at night
   ===================================================================== */
[data-theme="superhero"] .speed { left: 960px; top: 540px; width: 3000px; height: 3000px; margin: -1500px 0 0 -1500px;
  background: repeating-conic-gradient(var(--orn-5) 0 2deg, transparent 2deg 9deg); }
[data-theme="superhero"] .halftone { inset: 0; background: radial-gradient(var(--orn-5) 1.6px, transparent 2.2px) 0 0 / 12px 12px; }
[data-theme="superhero"] .pow { fill: var(--orn-1); filter: drop-shadow(4px 4px 0 var(--orn-2)); animation: pow 3s ease-in-out infinite; }
[data-theme="superhero"] .pow-word { display: flex; align-items: center; justify-content: center; font: 900 23px/1 var(--wall-serif); color: var(--orn-4); letter-spacing: 0;
  transform: rotate(-8deg); animation: pow 3s ease-in-out infinite; }
@keyframes pow { 50% { transform: scale(1.08) rotate(-4deg); } }
[data-theme="superhero"] .skyline { left: 0; top: 1040px; fill: var(--orn-4); }
[data-theme="superhero"] .skyline .win { fill: var(--orn-1); opacity: .8; }
[data-theme="superhero"] .card { border-color: var(--orn-4); box-shadow: 0 0 0 3px var(--orn-4), 8px 8px 0 3px var(--orn-1); }
[data-theme="superhero"] .cap { background: var(--orn-1); color: var(--orn-4); box-shadow: 0 0 0 6px var(--orn-1), 3px 3px 0 6px var(--orn-4); }
[data-theme="superhero"] .door-art { background:
    repeating-linear-gradient(-60deg, var(--orn-5) 0 3px, transparent 3px 18px),
    linear-gradient(115deg, transparent 0 90%, var(--orn-2) 90% 93.5%, var(--orn-1) 93.5% 97%, transparent 97%); }
[data-theme="superhero"] .door { border-color: var(--orn-1); box-shadow: 6px 6px 0 var(--orn-4), inset 0 0 0 4px var(--orn-4); }

/* =====================================================================
   PICKLES (not scheduled): gingham, porch fence and a garden vine
   ===================================================================== */
[data-theme="pickles"] .gingham { inset: 0;
  background:
    repeating-linear-gradient(0deg, var(--orn-5) 0 24px, transparent 24px 48px),
    repeating-linear-gradient(90deg, var(--orn-5) 0 24px, transparent 24px 48px); }
[data-theme="pickles"] .frieze .wire { fill: none; stroke: var(--orn-2); stroke-width: 2.5; }
[data-theme="pickles"] .frieze .vl { fill: var(--orn-1); }
[data-theme="pickles"] .frieze .fl { fill: var(--on-accent); }
[data-theme="pickles"] .fence { left: 0; top: 1040px; fill: var(--orn-3); opacity: .9; }
[data-theme="pickles"] .card::before, [data-theme="pickles"] .card::after { content: ""; top: 0; width: 84px; height: 16px; z-index: 3;
  background: var(--orn-5); border: 1px solid var(--line-soft); backdrop-filter: none; }
[data-theme="pickles"] .card::before { left: 24px; transform: rotate(-4deg); background: var(--surface-3); opacity: .85; }
[data-theme="pickles"] .card::after { right: 24px; transform: rotate(5deg); background: var(--surface-3); opacity: .85; }
[data-theme="pickles"] .door-art { opacity: .12; background:
    repeating-linear-gradient(0deg, var(--orn-3) 0 14px, transparent 14px 28px),
    repeating-linear-gradient(90deg, var(--orn-3) 0 14px, transparent 14px 28px); }
[data-theme="pickles"] .door { border-color: var(--orn-1); }

/* ---------- phone 390x844 ---------- */
.phone { width: 390px; height: 844px; padding: 40px 14px 0; box-sizing: border-box; }
.phone > .card, .phone > header, .phone > nav { position: relative; z-index: 2; }
.p-top h1 { margin: 0; font: 700 27px/1 var(--wall-serif); letter-spacing: .18em; text-transform: uppercase;
  background: linear-gradient(180deg, var(--title-1, var(--wall-foil)) 15%, var(--title-2, var(--gold)) 85%); -webkit-background-clip: text; background-clip: text; color: transparent; }
.phone .sub { margin-top: 8px; font-size: 13px; }
.p-date { margin: 8px 0 16px; font: 400 17px/1 var(--wall-serif); color: var(--on-accent); }
.p-card { padding: 14px 16px; margin-bottom: 14px; }
.phone .cap { font-size: 13px; }
.phone .meta { font-size: 14px; }
.phone .vtext { font-size: 18px; -webkit-line-clamp: 4; margin-top: 10px; }
.phone .verse { height: auto; }
.prow { display: flex; gap: 12px; align-items: baseline; padding: 10px 0; border-bottom: 1px solid var(--line-soft); }
.prow.next { box-shadow: inset 4px 0 0 var(--accent); padding-left: 10px; background: var(--surface-2); margin: 8px -16px 0; padding-right: 16px; padding-left: 16px; }
.prow .time { width: 48px; font-size: 18px; }
.prow .what { font-size: 18px; }
.phone .dinner { position: static; margin-top: 10px; padding-top: 10px; gap: 10px; }
.phone .dl { font-size: 12px; }
.phone .dv { font-size: 16px; }
.pkids { display: flex; justify-content: space-between; margin-top: 12px; }
.pk { display: flex; flex-direction: column; align-items: center; gap: 4px; }
.pk .face.ring { width: 56px; height: 56px; border-width: 4px; }
.pk b { font: 600 16px/1 var(--wall-serif); color: var(--ink); }
.pk .koin { height: 30px; font-size: 17px; padding: 0 10px 0 4px; gap: 4px; margin: 0; }
.pk .koin i { width: 20px; height: 20px; font-size: 11px; }
.p-nav { position: absolute !important; left: 0; right: 0; bottom: 0; height: 64px; display: flex; z-index: 3;
  background: var(--bg-2); border-top: 2px solid var(--line); }
.p-nav span { flex: 1; display: flex; align-items: center; justify-content: center; font: 600 14px/1 var(--wall-serif); color: var(--on-bg); }
.phone .frieze { top: 0; left: 0; }
.phone[data-theme="pickles"] .card::before, .phone[data-theme="pickles"] .card::after { height: 10px; width: 56px; top: 0; }
.phone[data-theme="christ"] .card::before { left: 3px; top: 3px; }
.phone[data-theme="christ"] .card::after { right: 3px; bottom: 3px; }
.phone[data-theme="christ"] .card::before, .phone[data-theme="christ"] .card::after { width: 7px; height: 7px; }
.phone .faller { top: -30px; }
`;

const order = THEMES;
const stages = order.flatMap((t) => [wall(t, 'full'), wall(t, 'empty'), phone(t)]).join('\n');
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Theme mockup: proposed scheduled themes (not wired)</title>
<style>
${themeCss}
${CSS}
</style>
</head>
<body>
${SYMBOLS}
${stages}
</body>
</html>
`;

mkdirSync(join(REPO, 'var'), { recursive: true });
writeFileSync(join(REPO, 'var/theme-mockup.html'), html);
writeFileSync(join(REPO, 'var/theme-contrast.json'), JSON.stringify(report, null, 2) + '\n');

const fails = Object.entries(report).flatMap(([n, rows]) => rows.filter((r) => !r.pass).map((r) => `${n}: ${r.pair} ${r.ratio}`));
console.log(`wrote var/theme-mockup.html (${order.length} themes x 3 stages) and var/theme-contrast.json`);
for (const [n, rows] of Object.entries(report)) {
  const worst = rows.reduce((a, b) => (a.ratio <= b.ratio ? a : b));
  console.log(`${n.padEnd(10)} ${rows.length} pairs, lowest ${worst.ratio} (${worst.pair})`);
}
if (fails.length) {
  console.error('CONTRAST FAILS:\n' + fails.join('\n'));
  process.exit(1);
}
console.log('all checks pass (pairs >= 4.5:1, dimmed ink >= 3:1)');
