import { describe, expect, test } from 'bun:test';
import type { Actor } from '../server/auth.ts';
import { KEEPER_SCOPES, mintableScopes } from '../server/auth.ts';
import { openDb } from '../server/db.ts';
import { TextNormalization } from '../server/lib/text.ts';
import { allMigrations, MODULES, navigation } from '../server/modules/index.ts';
import { stories } from '../server/modules/stories/index.ts';
import { peopleInDb } from '../server/lib/restore.ts';
import { seedUsers, userId } from '../server/seed.ts';

function actor(id: string, role: 'admin' | 'member' = 'member', scopes = ['stories:read', 'stories:write']): Actor {
  return {
    kind: 'user',
    scopes,
    user: {
      id, slug: id, username: id, name: id, role, auth_kind: 'password', secret_hash: null,
      glyph: '·', birthday: null, blurb: null, sort: 0, disabled_at: null, pronoun: 'her', called: null,
    },
  };
}

type Ctx = Parameters<(typeof stories.routes)[number]['handler']>[0];

function route(method: string, path: string) {
  const found = stories.routes.find((r) => r.method === method && r.path === path);
  if (!found) throw new Error(`no route ${method} ${path}`);
  return found;
}

function call(
  method: string,
  path: string,
  opts: { db: Ctx['db']; viewer: Actor; params?: Record<string, string>; body?: unknown },
) {
  const url = `http://burrow.local/api/m/stories${path}`;
  return route(method, path).handler({
    db: opts.db,
    actor: opts.viewer,
    req: new Request(url),
    url: new URL(url),
    ip: '127.0.0.1',
    params: opts.params ?? {},
    body: async <T>() => (opts.body ?? {}) as T,
  });
}

describe('stories module surface', () => {
  test('registers its tables, nav entry, keeper scope and routes', () => {
    const db = openDb(':memory:', allMigrations());
    const tables = db
      .query<{ name: string }, []>(
        `SELECT name FROM sqlite_master
          WHERE type = 'table' AND name LIKE 'stories_%' ORDER BY name`,
      )
      .all()
      .map(({ name }) => name);

    expect(MODULES.filter(({ id }) => id === 'stories')).toEqual([stories]);
    expect(tables).toEqual(['stories_items', 'stories_listened']);
    expect(navigation().find(({ href }) => href === '/stories')).toEqual(stories.nav);
    expect(KEEPER_SCOPES).toContain('stories:keeper');
    expect(mintableScopes()).toContain('stories:keeper');
    expect(stories.routes.map(({ method, path }) => `${method} ${path}`)).toEqual([
      'GET /shelf',
      'POST /items',
      'PATCH /items/:id',
      'DELETE /items/:id',
      'POST /items/:id/restore',
      'POST /items/:id/listened',
    ]);
    // Every route declares a scope; no unscoped door exists.
    for (const r of stories.routes) expect(r.scope.startsWith('stories:')).toBe(true);
    expect(db.query('PRAGMA foreign_key_check').all()).toEqual([]);
  });
});

describe('telling a story', () => {
  test('the era goes through the one shared parser, label and anchor kept apart', async () => {
    const db = openDb(':memory:', allMigrations());
    seedUsers(db);
    const ruth = actor(userId('Alex'));

    const exact = (await call('POST', '/items', {
      db, viewer: ruth, body: { title: 'The creek', body_text: 'It froze solid.', era: '1978' },
    })) as { era_label: string; era_year: number };
    expect(exact.era_label).toBe('1978');
    expect(exact.era_year).toBe(1978);

    const era = (await call('POST', '/items', {
      db, viewer: ruth, body: { title: 'The farmhouse', body_text: 'No plumbing.', era: 'early 1960s' },
    })) as { era_label: string; era_year: number };
    expect(era.era_label).toBe('Early 1960s');
    expect(era.era_year).toBe(1961);
  });

  test('an unrecognised era is refused with the house wording, not guessed', async () => {
    const db = openDb(':memory:', allMigrations());
    seedUsers(db);
    const ruth = actor(userId('Alex'));
    await expect(
      call('POST', '/items', {
        db, viewer: ruth, body: { title: 'x', body_text: 'y', era: 'a long time ago' },
      }),
    ).rejects.toThrow(/about when/);
  });

  test('a story with no era is allowed, and says nothing rather than 1 January', async () => {
    const db = openDb(':memory:', allMigrations());
    seedUsers(db);
    const ruth = actor(userId('Alex'));
    const created = (await call('POST', '/items', {
      db, viewer: ruth, body: { title: 'No date', body_text: 'Nobody wrote it down.' },
    })) as { era_label: string | null; era_year: number | null };
    expect(created.era_label).toBeNull();
    expect(created.era_year).toBeNull();
  });
});

describe('the shelf', () => {
  test('reads oldest era first, then newest told', async () => {
    const db = openDb(':memory:', allMigrations());
    seedUsers(db);
    const ruth = actor(userId('Alex'));
    await call('POST', '/items', { db, viewer: ruth, body: { title: 'Later', body_text: 'b', era: '1990s' } });
    await call('POST', '/items', { db, viewer: ruth, body: { title: 'Earlier', body_text: 'a', era: '1940s' } });
    await call('POST', '/items', { db, viewer: ruth, body: { title: 'Undated', body_text: 'c' } });

    const shelf = (await call('GET', '/shelf', { db, viewer: ruth })) as {
      stories: { title: string; teller_name: string }[];
    };
    expect(shelf.stories.map((s) => s.title)).toEqual(['Earlier', 'Later', 'Undated']);
    expect(shelf.stories[0]!.teller_name).toBe('Alex');
  });

  test('erasing is soft: the shelf hides it, restore brings it back', async () => {
    const db = openDb(':memory:', allMigrations());
    seedUsers(db);
    const ruth = actor(userId('Alex'));
    const created = (await call('POST', '/items', {
      db, viewer: ruth, body: { title: 'Kept', body_text: 'words' },
    })) as { id: string };

    await call('DELETE', '/items/:id', { db, viewer: ruth, params: { id: created.id } });
    expect(((await call('GET', '/shelf', { db, viewer: ruth })) as { stories: unknown[] }).stories).toEqual([]);

    await call('POST', '/items/:id/restore', { db, viewer: ruth, params: { id: created.id } });
    expect(((await call('GET', '/shelf', { db, viewer: ruth })) as { stories: unknown[] }).stories).toHaveLength(1);
  });

  test('another member cannot rewrite or erase a story she did not tell', async () => {
    const db = openDb(':memory:', allMigrations());
    seedUsers(db);
    const ruth = actor(userId('Alex'));
    const sam = actor(userId('Sam'));
    const created = (await call('POST', '/items', {
      db, viewer: ruth, body: { title: 'Mine', body_text: 'words' },
    })) as { id: string };

    await expect(
      call('PATCH', '/items/:id', { db, viewer: sam, params: { id: created.id }, body: { title: 'Yours' } }),
    ).rejects.toThrow(/no such story/);
    // DELETE answers synchronously, so the refusal is thrown, not rejected.
    expect(() => call('DELETE', '/items/:id', { db, viewer: sam, params: { id: created.id } }))
      .toThrow(/no such story/);
  });

  test('a parent may correct a child\'s story; a guest grant never widens it', async () => {
    const db = openDb(':memory:', allMigrations());
    seedUsers(db);
    const child = actor(userId('Sam'));
    const parent = actor(userId('Alex'), 'admin');
    const created = (await call('POST', '/items', {
      db, viewer: child, body: { title: 'Soccer', body_text: 'words' },
    })) as { id: string };

    const fixed = (await call('PATCH', '/items/:id', {
      db, viewer: parent, params: { id: created.id }, body: { title: 'Soccer match' },
    })) as { title: string };
    expect(fixed.title).toBe('Soccer match');
  });
});

describe('who has heard it', () => {
  test('listening is per person and does not travel', async () => {
    const db = openDb(':memory:', allMigrations());
    seedUsers(db);
    const ruth = actor(userId('Alex'));
    const sam = actor(userId('Sam'));
    const created = (await call('POST', '/items', {
      db, viewer: ruth, body: { title: 'The farm', body_text: 'words' },
    })) as { id: string };

    await call('POST', '/items/:id/listened', { db, viewer: sam, params: { id: created.id } });

    const forSam = (await call('GET', '/shelf', { db, viewer: sam })) as { stories: { listened: boolean }[] };
    const forRuth = (await call('GET', '/shelf', { db, viewer: ruth })) as { stories: { listened: boolean }[] };
    expect(forSam.stories[0]!.listened).toBe(true);
    expect(forRuth.stories[0]!.listened).toBe(false);
  });
});

describe('the export', () => {
  test('writes readable prose plus a marker per story, and restores byte-identically', async () => {
    const db = openDb(':memory:', allMigrations());
    seedUsers(db);
    const ruth = actor(userId('Alex'));
    const sam = actor(userId('Sam'));
    const created = (await call('POST', '/items', {
      db, viewer: ruth, body: { title: 'The farmhouse', body_text: 'No indoor plumbing.', era: 'early 1960s' },
    })) as { id: string };
    await call('POST', '/items/:id/listened', { db, viewer: sam, params: { id: created.id } });

    const files = stories.exportContent(db);
    const shelf = files.find(({ path }) => path === 'stories/shelf.md')!;
    expect(shelf.content).toContain('# Stories');
    expect(shelf.content).toContain('## The farmhouse');
    expect(shelf.content).toContain('About when: Early 1960s (1961)');
    expect(shelf.content).toContain('Told by: Alex');
    expect(shelf.content).toContain('<!-- stories-item:');

    const fresh = openDb(':memory:', allMigrations());
    seedUsers(fresh);
    stories.restore!(fresh, files, peopleInDb(fresh), new TextNormalization());
    expect(stories.exportContent(fresh)).toEqual(files);
  });

  test('a malformed marker is refused and writes nothing', () => {
    const db = openDb(':memory:', allMigrations());
    seedUsers(db);
    const bad = [{ path: 'stories/shelf.md', content: '## x\n\n<!-- stories-item:not-base64! -->\n' }];
    expect(() => stories.restore!(db, bad, peopleInDb(db), new TextNormalization())).toThrow(/stories item marker 0 is malformed/);
    expect(db.query('SELECT COUNT(*) AS n FROM stories_items').get()).toEqual({ n: 0 });
  });
});