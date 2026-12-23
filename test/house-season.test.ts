import { afterAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { COOKIE } from '../server/auth.ts';
import { collectExport } from '../server/export.ts';
import { restore } from '../server/restore-drill.ts';
import { sha256 } from '../server/lib/ids.ts';
import { seedUsers, userId } from '../server/seed.ts';
import { seasonChoice, seasonForChoice, setSeasonChoice } from '../server/seasons.ts';
import { SEASON_CHOICES, SEASON_NAMES, THEME_NAMES } from '../shared/christmas.ts';
import { removeScratch } from './lib/scratch.ts';
import { themeBlock, tokenThemes, tokensCss } from './fixtures/christmas-looks.ts';

/**
 * A HOUSE SEASON IS A THEME THE WHOLE HOUSE WEARS.
 *
 * The `[data-theme]` blocks for Halloween and Christmas existed and were tested, but in
 * a starter install nothing ever answered a season, so only Everyday was reachable. A
 * Keeper's choice is now the first thing `houseSeason` asks.
 */
const dirs: string[] = [];
afterAll(() => { for (const dir of dirs.splice(0)) removeScratch(dir); });

function freshApp() {
  const dir = mkdtempSync(join(tmpdir(), 'burrow-season-'));
  dirs.push(dir);
  const app = createApp(join(dir, 'season.sqlite'));
  seedUsers(app.db);
  const raw = crypto.randomUUID();
  app.db
    .query("INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, '2099-01-01')")
    .run(sha256(raw), userId('Alex'), new Date().toISOString());
  return { app, cookie: `${COOKIE}=${raw}` };
}

const themeInDocument = async (app: ReturnType<typeof createApp>): Promise<string> =>
  (await (await app.fetch(new Request('http://burrow.local/'))).text()).match(/data-theme="([^"]+)"/)?.[1] ?? '';

describe('the house season', () => {
  test('the peanuts theme is a real block: every token the others carry, and AA on the accent', () => {
    const tokens = tokensCss();
    expect(tokenThemes(tokens)).toContain('peanuts');
    // Same shape as every other theme: the block names every token base names.
    const base = themeBlock('base', tokens);
    const peanuts = themeBlock('peanuts', tokens);
    for (const name of [...base.matchAll(/(--[a-z0-9-]+):/g)].map((m) => m[1]!)) {
      expect(peanuts, `${name} is declared in the peanuts theme`).toContain(`${name}:`);
    }
    // The one contrast rule the suite enforces for every theme (the impersonation banner).
    const hex = (block: string, name: string) => block.match(new RegExp(`${name}:\\s*(#[0-9a-f]{6})`, 'i'))![1]!;
    const lum = (value: string) => {
      const channels = value.slice(1).match(/.{2}/g)!.map((p) => Number.parseInt(p, 16) / 255)
        .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return channels[0]! * 0.2126 + channels[1]! * 0.7152 + channels[2]! * 0.0722;
    };
    const ratio = (a: string, b: string) => {
      const [x, y] = [lum(a), lum(b)];
      return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
    };
    expect(ratio(hex(peanuts, '--surface'), hex(peanuts, '--accent'))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(hex(peanuts, '--surface-3'), hex(peanuts, '--accent-ink'))).toBeGreaterThanOrEqual(4.5);
  });

  test('the contract knows the season, the theme and the choice', () => {
    expect(SEASON_NAMES).toContain('peanuts');
    expect(THEME_NAMES).toContain('peanuts');
    expect(SEASON_CHOICES).toContain('peanuts');
  });

  test('a Keeper can choose it, the house wears it, and auto puts it back', async () => {
    const { app, cookie } = freshApp();
    expect(seasonChoice(app.db)).toBe('auto');
    expect(await themeInDocument(app)).toBe('base');

    const set = await app.fetch(new Request('http://burrow.local/api/admin/season', {
      method: 'PATCH',
      headers: { host: 'burrow.local', cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ choice: 'peanuts' }),
    }));
    expect(set.status).toBe(200);
    expect(await set.json()).toEqual({
      choice: 'peanuts',
      choices: SEASON_CHOICES,
      season: { name: 'peanuts', theme: 'peanuts' },
    });

    // The served document and the panel agree, which is what a phone and the wall read.
    expect(await themeInDocument(app)).toBe('peanuts');
    const panel = await (await app.fetch(new Request('http://burrow.local/api/panel'))).json() as { season: unknown };
    expect(panel.season).toEqual({ name: 'peanuts', theme: 'peanuts' });

    const auto = await app.fetch(new Request('http://burrow.local/api/admin/season', {
      method: 'PATCH',
      headers: { host: 'burrow.local', cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ choice: 'auto' }),
    }));
    await auto.json();
    expect(await themeInDocument(app)).toBe('base');
  });

  test('a choice that is not a season is refused, and a stale row reads as auto', () => {
    const { app } = freshApp();
    expect(() => setSeasonChoice(app.db, 'festivus')).toThrow(/the season is one of/);
    // A row written by a newer build must not wedge an older one.
    app.db.query("INSERT INTO house_season (id, choice, set_at) VALUES (1, 'easter', ?)").run(new Date().toISOString());
    expect(seasonChoice(app.db)).toBe('auto');
  });

  test('a season with no module is still a season; auto and off defer', () => {
    expect(seasonForChoice('peanuts')).toEqual({ name: 'peanuts', theme: 'peanuts' });
    expect(seasonForChoice('auto')).toBeNull();
    expect(seasonForChoice('off')).toBeNull();
  });

  test('the choice survives a backup: season.md is written and a restore puts it back', async () => {
    const { app } = freshApp();
    setSeasonChoice(app.db, 'peanuts');
    const files = collectExport(app.db);
    const season = files.find((file) => file.path === 'season.md');
    expect(season, 'the archive carries the house season').toBeDefined();
    expect(season!.content).toContain('<!-- season: {"choice":"peanuts"');
    // Counted in the archive and written by a file are two different promises: the
    // restore drill found the first true and the second false, and refused.
    expect(season!.content).toContain('- choice: peanuts');

    // Write the archive and restore it, exactly as `bun run restore-drill` does.
    const dir = mkdtempSync(join(tmpdir(), 'burrow-season-archive-'));
    dirs.push(dir);
    for (const file of files) {
      if (typeof file.content !== 'string') continue;
      const full = join(dir, file.path);
      mkdirSync(join(full, '..'), { recursive: true });
      writeFileSync(full, file.content);
    }
    const restored = join(dir, 'restored.sqlite');
    restore(dir, restored, join(dir, 'restored-media'));
    const back = createApp(restored);
    expect(seasonChoice(back.db)).toBe('peanuts');
  });

  test('a season.md with no marker, or a marker naming nothing, refuses the restore', async () => {
    const { app } = freshApp();
    const dir = mkdtempSync(join(tmpdir(), 'burrow-season-bad-'));
    dirs.push(dir);
    for (const file of collectExport(app.db)) {
      if (typeof file.content !== 'string') continue;
      const full = join(dir, file.path);
      mkdirSync(join(full, '..'), { recursive: true });
      writeFileSync(full, file.content);
    }
    writeFileSync(join(dir, 'season.md'), '# The house\'s season\n\nno marker here\n');
    expect(() => restore(dir, join(dir, 'r1.sqlite'), join(dir, 'r1-media')))
      .toThrow(/season\.md has no season marker/);

    writeFileSync(join(dir, 'season.md'), '<!-- season: {"choice":"Peanuts!!"} -->\n');
    expect(() => restore(dir, join(dir, 'r2.sqlite'), join(dir, 'r2-media')))
      .toThrow(/names no valid choice/);
  });
});
