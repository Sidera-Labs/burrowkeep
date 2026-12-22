/**
 * Easier view — the portal's elder mode (the Keepsake project's "elder mode",
 * ported). One switch, kept on this device only, that raises the portal's base
 * type and holds its touch targets at 64px: a grandparent or a guest can read
 * and tap the same screens everyone else uses, without the house changing for
 * anybody else.
 *
 * Client-only by design: no route, no table, nothing in an export or a restore.
 *
 * The flag lives on `<html data-easier-view="on|off">` — the same idiom the
 * house season uses for `data-theme` (`document.documentElement.dataset` in
 * App.tsx), because one attribute on the document root has to reach every
 * screen and every pop-up. `easier-view.css` keys on it.
 *
 * `startEasierView` runs once when this module is first imported. App.tsx
 * imports Profile.tsx statically, which imports this file, so the flag is on
 * `<html>` before any portal screen paints: a phone that had it on opens with
 * it on, rather than losing it on the next reload.
 *
 * THE KITCHEN WALL IS DELIBERATELY OUT. `/panel` is a fixed 1920×1080 stage
 * whose card boxes and no-scroll geometry are a contract (AGENTS.md §3), so
 * `easierViewAppliesTo` refuses that route and every rule in the stylesheet is
 * scoped under `.app`, which the wall never renders inside. Two independent
 * guards, because a wall that reflows is a wall that clips.
 *
 * Storage is best-effort. A private browser can deny `localStorage` on the
 * property read itself, not only on a call, so a denied store reads as 'off'
 * and a denied write is swallowed: the switch still changes the screen in front
 * of you, it simply does not survive the tab closing.
 */

/** The key this device remembers the choice under. */
export const EASIER_VIEW_STORAGE_KEY = 'burrow:easier-view';

/** The attribute `applyEasierView` writes; easier-view.css selects on it. */
export const EASIER_VIEW_ATTR = 'data-easier-view';

export type EasierView = 'on' | 'off';

/** Only these two calls are ever made on a store, so a test can hand us a stub. */
export type EasierViewStore = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

/** `document.documentElement` is shaped like this; a bare object satisfies a test. */
export type EasierViewRoot = { dataset: Record<string, string | undefined> };

/**
 * The wall is a different contract. `/panel` and anything under it keeps the
 * type it was designed for, whoever is standing in the kitchen.
 */
export function easierViewAppliesTo(path: string): boolean {
  return path !== '/panel' && !path.startsWith('/panel/');
}

/** The one switch, written down once so Profile and the tests agree. */
export function switchedEasierView(view: EasierView): EasierView {
  return view === 'on' ? 'off' : 'on';
}

/**
 * `window.localStorage` itself throws in some private modes, so the property
 * read is guarded too. No store at all reads as 'off' below.
 */
function browserStore(): EasierViewStore | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * What this device asked for. Anything but an explicit 'on' is 'off' — a
 * missing key, a refused store, or a value some other version wrote.
 */
export function readEasierView(store: EasierViewStore | null = browserStore()): EasierView {
  try {
    return store?.getItem(EASIER_VIEW_STORAGE_KEY) === 'on' ? 'on' : 'off';
  } catch {
    return 'off';
  }
}

/**
 * Remember the choice for this device. A refused write is not an error the
 * person should see: the screen still switches, the setting just won't return.
 */
export function writeEasierView(view: EasierView, store: EasierViewStore | null = browserStore()): void {
  try {
    if (view === 'on') store?.setItem(EASIER_VIEW_STORAGE_KEY, 'on');
    else store?.removeItem(EASIER_VIEW_STORAGE_KEY);
  } catch {
    // private mode, a full quota, or a locked-down browser: nothing to say.
  }
}

/** Put the flag where the stylesheet can see it, on the document root. */
export function applyEasierView(root: EasierViewRoot, view: EasierView): void {
  root.dataset.easierView = view;
}

/**
 * The boot step: read this device's choice and paint it, once per document.
 * Returns what was applied, which is 'off' on the wall whatever storage says.
 */
export function startEasierView(
  root: EasierViewRoot,
  path: string,
  store: EasierViewStore | null = browserStore(),
): EasierView {
  if (!easierViewAppliesTo(path)) return 'off';
  const view = readEasierView(store);
  applyEasierView(root, view);
  return view;
}

// Import side effect, on purpose: see the header. Guarded so `bun test` and the
// server can import this file with no DOM at all.
if (typeof document !== 'undefined') {
  startEasierView(document.documentElement, globalThis.location?.pathname ?? '/');
}
