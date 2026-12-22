import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  EASIER_VIEW_ATTR,
  EASIER_VIEW_STORAGE_KEY,
  applyEasierView,
  easierViewAppliesTo,
  readEasierView,
  startEasierView,
  switchedEasierView,
  writeEasierView,
  type EasierViewStore,
} from '../client/src/easier-view.ts';

const ROOT = join(import.meta.dir, '..');
const CSS = readFileSync(join(ROOT, 'client/src/easier-view.css'), 'utf8');
/** Comments explain the rules; they are not rules. Strip before parsing. */
const DECLARATIONS = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
const PROFILE = readFileSync(join(ROOT, 'client/src/screens/Profile.tsx'), 'utf8');

/** A device's localStorage, as a plain map so a "reload" can share the entries. */
function device(entries = new Map<string, string>()): { store: EasierViewStore; entries: Map<string, string> } {
  return {
    entries,
    store: {
      getItem: (key) => entries.get(key) ?? null,
      setItem: (key, value) => { entries.set(key, value); },
      removeItem: (key) => { entries.delete(key); },
    },
  };
}

/** A private browser: every call, and the property itself, can throw. */
function refused(): EasierViewStore {
  const deny = (): never => { throw new Error('SecurityError: storage is denied'); };
  return { getItem: deny, setItem: deny, removeItem: deny };
}

function root(): { dataset: Record<string, string | undefined> } {
  return { dataset: {} };
}

type Rule = { selector: string; body: string };

/** Flat `selector { declarations }` blocks — easier-view.css declares no at-rules. */
function rules(css: string): Rule[] {
  const out: Rule[] = [];
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    out.push({ selector: match[1]!.trim(), body: match[2]! });
  }
  return out;
}

const easierRules = rules(DECLARATIONS).filter((rule) => rule.selector.includes(`[${EASIER_VIEW_ATTR}="on"]`));

function declarations(rule: Rule): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of rule.body.split(';')) {
    const at = part.indexOf(':');
    if (at < 0) continue;
    out.set(part.slice(0, at).trim(), part.slice(at + 1).trim());
  }
  return out;
}

/** A font size as px against the browser's 16px default, so % and rem compare. */
function px(value: string): number {
  const match = value.match(/^([\d.]+)(px|rem|%)$/);
  expect(match, `unreadable font size: ${value}`).not.toBeNull();
  const number = Number(match![1]);
  if (match![2] === 'px') return number;
  if (match![2] === 'rem') return number * 16;
  return (number / 100) * 16;
}

describe('easier view — one device remembers one choice', () => {
  test('the choice round-trips through storage, and comes back after a reload', () => {
    const { store, entries } = device();
    expect(readEasierView(store)).toBe('off');

    writeEasierView('on', store);
    expect(readEasierView(store)).toBe('on');
    expect(entries.get(EASIER_VIEW_STORAGE_KEY)).toBe('on');

    // The same device, opened again: a fresh store over the same entries.
    expect(readEasierView(device(entries).store)).toBe('on');

    writeEasierView('off', store);
    expect(readEasierView(store)).toBe('off');
    // Off is the absence of a choice, not a second stored word.
    expect(entries.has(EASIER_VIEW_STORAGE_KEY)).toBe(false);
    expect(readEasierView(device(entries).store)).toBe('off');
  });

  test('a value this version did not write is off, not a guess', () => {
    for (const value of ['', 'ON', 'true', '1', 'easier', '{"on":true}']) {
      const { store } = device(new Map([[EASIER_VIEW_STORAGE_KEY, value]]));
      expect(readEasierView(store)).toBe('off');
    }
  });

  test('a refused store degrades to off and never throws', () => {
    const store = refused();
    expect(() => readEasierView(store)).not.toThrow();
    expect(readEasierView(store)).toBe('off');
    expect(() => writeEasierView('on', store)).not.toThrow();
    expect(() => writeEasierView('off', store)).not.toThrow();

    // No store at all — the server, a test, a browser that hands us nothing.
    expect(readEasierView(null)).toBe('off');
    expect(() => writeEasierView('on', null)).not.toThrow();
  });

  test('the switch is one flip, in both directions', () => {
    expect(switchedEasierView('off')).toBe('on');
    expect(switchedEasierView('on')).toBe('off');
  });

  test('applying puts the flag on the document root, where the stylesheet reads it', () => {
    const document = root();
    applyEasierView(document, 'on');
    expect(document.dataset.easierView).toBe('on');
    expect(EASIER_VIEW_ATTR).toBe('data-easier-view');
    // dataset.easierView and the attribute easier-view.css selects on are the
    // same name in two notations; a drift between them is a dead switch.
    expect(`data-${'easierView'.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`).toBe(EASIER_VIEW_ATTR);

    applyEasierView(document, 'off');
    expect(document.dataset.easierView).toBe('off');
  });

  test('boot paints the saved choice on a portal screen, and nothing at all on the wall', () => {
    const { store } = device(new Map([[EASIER_VIEW_STORAGE_KEY, 'on']]));

    const portal = root();
    expect(startEasierView(portal, '/family/nora', store)).toBe('on');
    expect(portal.dataset.easierView).toBe('on');

    expect(startEasierView(root(), '/', store)).toBe('on');
    expect(startEasierView(root(), '/grocery', store)).toBe('on');

    // The kitchen wall keeps the geometry it was designed for, whoever is in
    // the room and whatever this device asked for.
    const wall = root();
    expect(startEasierView(wall, '/panel', store)).toBe('off');
    expect(wall.dataset.easierView).toBeUndefined();
    expect(startEasierView(root(), '/panel/tasks', store)).toBe('off');
    expect(easierViewAppliesTo('/panel')).toBe(false);
    expect(easierViewAppliesTo('/panel/tasks')).toBe(false);
    expect(easierViewAppliesTo('/panels')).toBe(true);
  });
});

describe('easier view — the stylesheet it depends on', () => {
  test('every easier-view rule keys on the attribute the module writes', () => {
    expect(easierRules.length).toBeGreaterThanOrEqual(3);
    for (const rule of easierRules) expect(rule.selector).toContain(`[${EASIER_VIEW_ATTR}="on"]`);
  });

  test('the base font size is raised, and the px-cut type is carried with it', () => {
    const base = easierRules.find((rule) => rule.selector === `html[${EASIER_VIEW_ATTR}="on"]`);
    expect(base).toBeDefined();
    const size = declarations(base!).get('font-size');
    expect(size).toBeDefined();
    // 16px default → at least 18px, and not an absurd jump.
    expect(px(size!)).toBeGreaterThanOrEqual(18);
    expect(px(size!)).toBeLessThanOrEqual(24);

    // Most of the portal's type is cut in px, so the stage has to carry the
    // same factor or the switch would only move what inherits.
    const stage = easierRules.find((rule) => rule.selector.endsWith('.app'));
    expect(stage).toBeDefined();
    const zoom = declarations(stage!).get('zoom');
    expect(zoom).toBeDefined();
    expect(Number(zoom)).toBeGreaterThanOrEqual(1.15);
    expect(Number(zoom)).toBeLessThanOrEqual(1.5);
  });

  test('every touch surface in the portal is held to at least 64px', () => {
    const targets = easierRules.filter((rule) => declarations(rule).has('min-height') || declarations(rule).has('min-width'));
    expect(targets.length).toBeGreaterThan(0);

    const sized = targets.filter((rule) => {
      const declared = declarations(rule);
      return Number((declared.get('min-height') ?? '0').replace('px', '')) >= 64
        && Number((declared.get('min-width') ?? '0').replace('px', '')) >= 64;
    });
    expect(sized.length).toBeGreaterThan(0);

    // The rule has to reach the real controls, not one decorative corner.
    const selector = sized.map((rule) => rule.selector).join(', ');
    expect(selector).toContain('button');
    expect(selector).toMatch(/\ba\b/);
    expect(selector).toContain('input');

    // And anything already reading the house token follows too.
    const base = easierRules.find((rule) => rule.selector === `html[${EASIER_VIEW_ATTR}="on"]`);
    expect(declarations(base!).get('--tap-target')).toBe('64px');
  });

  test('the wall is out of scope: every rule is scoped inside the portal stage', () => {
    const base = easierRules.find((rule) => rule.selector === `html[${EASIER_VIEW_ATTR}="on"]`);
    for (const rule of easierRules) {
      // The root rule only sets the base type and the tap token; the wall's own
      // card boxes are cut in px and it renders outside .app, but the base type
      // must still not leak - it is guarded off the wall route in easier-view.ts.
      if (rule === base) continue;
      expect(rule.selector).toContain('.app');
    }
  });

  test('no colour or face is written by hand, and nothing is transitioned', () => {
    const declarationsText = rules(DECLARATIONS).map((rule) => rule.body).join('\n');
    expect(declarationsText).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(declarationsText).not.toMatch(/\brgba?\(/i);
    expect(declarationsText).not.toMatch(/\bhsla?\(/i);
    expect(declarationsText).not.toMatch(/transition/i);
    for (const match of DECLARATIONS.matchAll(/font-family:\s*([^;]+);/g)) {
      expect(match[1]!.trim()).toMatch(/^var\(--(display|body|hand)\)$/);
    }
  });
});

describe('easier view — reachable from the Profile screen', () => {
  test('the Profile card carries the switch, wired to this module', () => {
    expect(PROFILE).toContain("from '../easier-view.ts'");
    expect(PROFILE).toContain("import '../easier-view.css'");
    for (const used of ['readEasierView', 'writeEasierView', 'applyEasierView', 'switchedEasierView']) {
      expect(PROFILE).toContain(used);
    }
    expect(PROFILE).toContain('<EasierViewToggle />');
  });

  test('it is a real button, announced as pressed, with its state in words', () => {
    const component = PROFILE.slice(PROFILE.indexOf('export function EasierViewToggle'));
    expect(component.length).toBeGreaterThan(0);
    expect(component).toContain('type="button"');
    expect(component).toContain('aria-pressed={on}');
    expect(component).toContain('role="status"');
    // The word, not just a colour, says which way the switch is.
    expect(component).toContain("on ? 'On' : 'Off'");
  });
});
