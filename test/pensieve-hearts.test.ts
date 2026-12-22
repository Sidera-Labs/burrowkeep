import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { COOKIE, createUser, familyGrants, setGrants } from '../server/auth.ts';
import { rid, sha256 } from '../server/lib/ids.ts';
import { peopleInDb } from '../server/lib/restore.ts';
import { TextNormalization } from '../server/lib/text.ts';
import { MODULES } from '../server/modules/index.ts';
import { pensieve } from '../server/modules/pensieve/index.ts';
import { MAX_ASKED } from '../server/modules/pensieve/hearts.ts';
import { syncPensieve } from '../server/modules/pensieve/sync.ts';
import { seedUsers, userId } from '../server/seed.ts';
import { fakeImmich, library, localToday, ZONE } from './fixtures/pensieve-immich.ts';

// Hearts (merge plan phase 5): the smallest per-person thing a family does about
// a photograph. One row per (photo, person), a count that is always a SUM, an
// export file that rebuilds the rows exactly, and nothing at all on the wall,
// which has no person to love anything.
const KEY = 'SENTINEL';
const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const fn of cleanups.splice(0).reverse()) fn();
});

function isolateEnv(vars: Record<string, string>): void {
  const saved = Object.entries(process.env).filter(([k]) => k.startsWith('BURROW_'));
  for (const [k] of saved) delete process.env[k];
  Object.assign(process.env, { BURROW_TZ: ZONE, ...vars });
  cleanups.push(() => {
    for (const k of Object.keys(process.env)) if (k.startsWith('BURROW_')) delete process.env[k];
    for (const [k, v] of saved) process.env[k] = v;
  });
}

type House = ReturnType<typeof house>;

function house() {
  const today = localToday();
  const lib = library(today);
  const fake = fakeImmich({ key: KEY, assets: lib.assets, smart: {} });
  cleanups.push(fake.stop);
  const cache = mkdtempSync(join(tmpdir(), 'pensieve-hearts-'));
  cleanups.push(() => rmSync(cache, { recursive: true, force: true }));
  isolateEnv({ BURROW_PENSIEVE_CACHE: cache, BURROW_IMMICH_URL: fake.url, BURROW_IMMICH_KEY: KEY });
  const app = createApp(':memory:');
  cleanups.push(() => app.db.close());
  seedUsers(app.db);
  const guest = createUser(app.db, { name: 'Heart Guest', username: 'heart.guest', role: 'guest', auth_kind: 'password', glyph: 'g' });
  setGrants(app.db, guest.id, familyGrants(MODULES.map((m) => m.id)));
  const ids: Record<string, string> = {
    Alex: userId('Alex'), Sam: userId('Sam'), Nora: userId('Nora'), Maya: userId('Maya'), guest: guest.id,
  };
  const cookies = new Map<string, string>();
  function cookie(who: string): string {
    if (!cookies.has(who)) {
      const raw = rid('session');
      app.db.query('INSERT INTO sessions(id,user_id,created_at,expires_at,acting_as) VALUES(?,?,?,?,NULL)')
        .run(sha256(raw), ids[who]!, new Date().toISOString(), '2100-01-01T00:00:00Z');
      cookies.set(who, `${COOKIE}=${raw}`);
    }
    return cookies.get(who)!;
  }
  async function json(path: string, who: string | null = 'Nora', init: { method?: string; body?: unknown } = {}) {
    const headers: Record<string, string> = {
      host: 'burrow.local', origin: 'http://burrow.local', 'content-type': 'application/json',
    };
    if (who !== null) headers.cookie = cookie(who);
    const response = await app.fetch(new Request(`http://burrow.local${path}`, {
      method: init.method ?? 'GET',
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    }));
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  }
  return { today, lib, app, db: app.db, ids, json };
}

const P = '/api/m/pensieve';
const photo = (h: House) => h.lib.y24[1]!.id;
/** The name the export would write for a person: their username, else their name. */
const usernameOf = (h: House, id: string) =>
  (h.db.query<{ username: string }, [string]>('SELECT username FROM users WHERE id = ?').get(id))!.username;

async function synced(): Promise<House> {
  const h = house();
  const outcome = await syncPensieve(h.db);
  expect(outcome.result).toBe('synced');
  return h;
}

describe('hearts · one row per person, a count that is a sum', () => {
  test('a heart is yours alone; the count is everyone’s', async () => {
    const h = await synced();
    const id = photo(h);

    expect((await h.json(`${P}/hearts?assets=${id}`, 'Nora')).body).toEqual({
      hearts: { [id]: { count: 0, mine: false } },
    });

    expect((await h.json(`${P}/hearts/${id}`, 'Nora', { method: 'PUT' })).body).toEqual({ count: 1, mine: true });
    // Sam sees the count but not the heart as his.
    expect((await h.json(`${P}/hearts?assets=${id}`, 'Sam')).body).toEqual({
      hearts: { [id]: { count: 1, mine: false } },
    });
    expect((await h.json(`${P}/hearts/${id}`, 'Sam', { method: 'PUT' })).body).toEqual({ count: 2, mine: true });
    // Nora taking hers back leaves Sam's: rows, not a column.
    expect((await h.json(`${P}/hearts/${id}`, 'Nora', { method: 'DELETE' })).body).toEqual({ count: 1, mine: false });
    expect((await h.json(`${P}/hearts?assets=${id}`, 'Sam')).body).toEqual({
      hearts: { [id]: { count: 1, mine: true } },
    });
  });

  test('hearting twice is once, un-hearting what you never hearted changes nothing', async () => {
    const h = await synced();
    const id = photo(h);
    await h.json(`${P}/hearts/${id}`, 'Nora', { method: 'PUT' });
    expect((await h.json(`${P}/hearts/${id}`, 'Nora', { method: 'PUT' })).body).toEqual({ count: 1, mine: true });
    expect(h.db.query('SELECT COUNT(*) AS n FROM pensieve_hearts').get()).toEqual({ n: 1 });
    expect((await h.json(`${P}/hearts/${id}`, 'Maya', { method: 'DELETE' })).body).toEqual({ count: 1, mine: false });
    expect((await h.json(`${P}/hearts/${id}`, 'Maya', { method: 'DELETE' })).body).toEqual({ count: 1, mine: false });
    expect(h.db.query('SELECT COUNT(*) AS n FROM pensieve_hearts').get()).toEqual({ n: 1 });
  });

  test('one ask answers a whole screen, and the ids are de-duplicated', async () => {
    const h = await synced();
    const a = h.lib.y24[1]!.id;
    const b = h.lib.y24[2]!.id;
    await h.json(`${P}/hearts/${a}`, 'Nora', { method: 'PUT' });
    const { status, body } = await h.json(`${P}/hearts?assets=${a},${b},${a}`, 'Nora');
    expect(status).toBe(200);
    expect(body).toEqual({ hearts: { [a]: { count: 1, mine: true }, [b]: { count: 0, mine: false } } });
    expect(Object.keys(body.hearts)).toHaveLength(2);
  });

  test('an ask for more than a screenful is refused rather than served slowly', async () => {
    const h = await synced();
    const many = Array.from({ length: MAX_ASKED + 1 }, (_, i) => `id-${i}`).join(',');
    expect((await h.json(`${P}/hearts?assets=${many}`, 'Nora')).status).toBe(400);
  });
});

describe('hearts · what may be hearted, and by whom', () => {
  test('a photo the house no longer holds is not a photo here', async () => {
    const h = await synced();
    const gone = '00000000-0000-4000-8000-0000000000ff';
    expect((await h.json(`${P}/hearts/${gone}`, 'Nora', { method: 'PUT' })).status).toBe(404);
    expect((await h.json(`${P}/hearts?assets=${gone}`, 'Nora')).status).toBe(404);
  });

  test('a heart needs a photo id, not a sentence', async () => {
    const h = await synced();
    expect((await h.json(`${P}/hearts/not-a-photo`, 'Nora', { method: 'PUT' })).status).toBe(400);
  });

  test('a guest with every grant still cannot heart: a heart names a person in the family', async () => {
    const h = await synced();
    expect((await h.json(`${P}/hearts/${photo(h)}`, 'guest', { method: 'PUT' })).status).toBe(403);
    expect((await h.json(`${P}/hearts?assets=${photo(h)}`, 'guest')).status).toBe(403);
  });

  test('nobody signed in hearts nothing', async () => {
    const h = await synced();
    expect((await h.json(`${P}/hearts/${photo(h)}`, null, { method: 'PUT' })).status).toBe(401);
  });
});

describe('hearts · the wall and the export', () => {
  test('the wall has no hearts: it has no person to love anything', async () => {
    const h = await synced();
    const id = photo(h);
    await h.json(`${P}/hearts/${id}`, 'Nora', { method: 'PUT' });
    const panel = await h.app.fetch(new Request('http://burrow.local/api/panel', { headers: { host: 'burrow.local' } }));
    const body = (await panel.json()) as { blocks: Record<string, unknown> };
    expect(JSON.stringify(body.blocks)).not.toContain('heart');
  });

  test('the export names the person and the time, and restore rebuilds the rows exactly', async () => {
    const h = await synced();
    const id = photo(h);
    await h.json(`${P}/hearts/${id}`, 'Nora', { method: 'PUT' });
    await h.json(`${P}/hearts/${id}`, 'Sam', { method: 'PUT' });
    await h.json(`${P}/hearts/${h.lib.y24[2]!.id}`, 'Nora', { method: 'PUT' });

    const text = new TextNormalization();
    const files = (pensieve.exportContent as (db: unknown, t: TextNormalization) => { path: string; content: string }[])(h.db, text);
    const hearts = files.find((f) => f.path === 'pensieve/hearts.json')!;
    expect(hearts).toBeDefined();
    const rows = JSON.parse(hearts.content) as { asset: string; person: string; at: string }[];
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => typeof r.at === 'string' && r.at.endsWith('Z'))).toBe(true);
    expect(new Set(rows.map((r) => r.person)))
      .toEqual(new Set([usernameOf(h, h.ids.Nora!), usernameOf(h, h.ids.Sam!)]));

    const fresh = createApp(':memory:');
    cleanups.push(() => fresh.db.close());
    seedUsers(fresh.db);
    pensieve.restore!(fresh.db, files, peopleInDb(fresh.db), new TextNormalization());
    const again = (pensieve.exportContent as (db: unknown, t: TextNormalization) => { path: string; content: string }[])(fresh.db, new TextNormalization());
    expect(again.find((f) => f.path === 'pensieve/hearts.json')!.content).toBe(hearts.content);
  });

  test('a house that has hearted nothing exports no hearts file at all', async () => {
    const h = await synced();
    const files = (pensieve.exportContent as (db: unknown, t: TextNormalization) => { path: string }[])(h.db, new TextNormalization());
    expect(files.map((f) => f.path)).not.toContain('pensieve/hearts.json');
  });

  test('a malformed hearts file is refused inside the one transaction, writing nothing', async () => {
    const h = await synced();
    const id = photo(h);
    const fresh = createApp(':memory:');
    cleanups.push(() => fresh.db.close());
    seedUsers(fresh.db);
    const bad = { path: 'pensieve/hearts.json', content: JSON.stringify([{ asset: id, person: 'Nobody At All', at: '2026-01-01T00:00:00.000Z' }]) };
    expect(() => pensieve.restore!(fresh.db, [bad], peopleInDb(fresh.db), new TextNormalization()))
      .toThrow(/names no one in the family/);
    expect(fresh.db.query('SELECT COUNT(*) AS n FROM pensieve_hearts').get()).toEqual({ n: 0 });
  });

  test('a repeated heart in the file is refused rather than silently collapsed', async () => {
    const h = await synced();
    const id = photo(h);
    const fresh = createApp(':memory:');
    cleanups.push(() => fresh.db.close());
    seedUsers(fresh.db);
    const row = { asset: id, person: usernameOf(h, h.ids.Nora!), at: '2026-01-01T00:00:00.000Z' };
    const twice = { path: 'pensieve/hearts.json', content: JSON.stringify([row, { ...row, at: '2026-01-02T00:00:00.000Z' }]) };
    expect(() => pensieve.restore!(fresh.db, [twice], peopleInDb(fresh.db), new TextNormalization()))
      .toThrow(/repeats a heart/);
  });
});
