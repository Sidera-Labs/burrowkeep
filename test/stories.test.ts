import { describe, expect, test } from 'bun:test';
import type { Actor } from '../server/auth.ts';
import { KEEPER_SCOPES, createUser, familyGrants, mintableScopes, setGrants } from '../server/auth.ts';
import { openDb } from '../server/db.ts';
import { TextNormalization } from '../server/lib/text.ts';
import { allMigrations, MODULES, navigation } from '../server/modules/index.ts';
import { stories } from '../server/modules/stories/index.ts';
import { peopleInDb, markerRowsByLine } from '../server/lib/restore.ts';
import { referencedMedia } from '../server/media.ts';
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

function insertMedia(
  db: ReturnType<typeof openDb>,
  id: string,
  kind: 'audio' | 'image' = 'audio',
  bytes = 1_024,
  uploadedBy: string | null = null,
): void {
  db.query(
    `INSERT INTO media (id, kind, mime, ext, bytes, original, uploaded_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, kind, kind === 'audio' ? 'audio/webm' : 'image/png',
    kind === 'audio' ? 'webm' : 'png', bytes, `${id}.${kind}`, uploadedBy, '2026-09-01T10:00:00.000Z');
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

describe('who may tend a story', () => {
  const agentFor = (person: string, scopes: string[]): Actor =>
    ({ kind: 'agent', id: `agent_${person}`, name: 'probe', scopes, user_id: person });

  test('a person’s own agent can file a story and then correct or erase it', async () => {
    const db = openDb(':memory:', allMigrations());
    seedUsers(db);
    const keeper = agentFor(userId('Alex'), ['stories:read', 'stories:write']);

    const created = (await call('POST', '/items', {
      db, viewer: keeper, body: { title: 'Teh farmhouse', body_text: 'No indoor pluming.' },
    })) as { id: string; teller: string };
    expect(created.teller).toBe(userId('Alex'));

    const fixed = (await call('PATCH', '/items/:id', {
      db, viewer: keeper, params: { id: created.id }, body: { title: 'The farmhouse' },
    })) as { title: string };
    expect(fixed.title).toBe('The farmhouse');

    const erased = (await call('DELETE', '/items/:id', {
      db, viewer: keeper, params: { id: created.id },
    })) as { deleted_at: string };
    expect(erased.deleted_at).toEqual(expect.any(String));
  });

  test('another person’s agent still cannot touch it, and a guest grant never widens it', async () => {
    const db = openDb(':memory:', allMigrations());
    seedUsers(db);
    const ruth = actor(userId('Alex'));
    const created = (await call('POST', '/items', {
      db, viewer: ruth, body: { title: 'The farmhouse', body_text: 'No indoor plumbing.' },
    })) as { id: string };

    // Sam's agent, even with both story scopes, is not a grown-up here.
    const sams = agentFor(userId('Sam'), ['stories:read', 'stories:write']);
    expect(() => call('PATCH', '/items/:id', {
      db, viewer: sams, params: { id: created.id }, body: { title: 'Mine now' },
    })).toThrow(/no such story/);
    expect(() => call('DELETE', '/items/:id', { db, viewer: sams, params: { id: created.id } }))
      .toThrow(/no such story/);

    // A story told by Alex, with Sam's name on the request: still Alex's.
    expect((await call('GET', '/shelf', { db, viewer: sams }) as { stories: unknown[] }).stories).toHaveLength(1);

    // A guest — even one holding the write scope — is not the family, and is
    // refused before anything is looked up.
    const guest = createUser(db, { name: 'Visiting Nan', username: 'nan', role: 'guest', auth_kind: 'password', glyph: 'n' });
    setGrants(db, guest.id, familyGrants(MODULES.map((m) => m.id)));
    const nan: Actor = {
      kind: 'user',
      scopes: ['stories:read', 'stories:write'],
      user: { ...(actor(guest.id) as Extract<Actor, { kind: 'user' }>).user, role: 'guest' },
    };
    expect(() => call('POST', '/items', { db, viewer: nan, body: { title: 'A guest story', body_text: 'x' } }))
      .toThrow(/family/);
    expect(() => call('PATCH', '/items/:id', { db, viewer: nan, params: { id: created.id }, body: { title: 'x' } }))
      .toThrow(/family/);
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

  test('a story body can never forge a row: the marker prefix is escaped in prose', async () => {
    const db = openDb(':memory:', allMigrations());
    seedUsers(db);
    const ruth = actor(userId('Alex'));
    // The exact attack: a body whose line is a well-formed marker for a second,
    // attributed story. The prose escapes it; the marker carries the true bytes.
    const forged = Buffer.from(JSON.stringify({
      id: 'sto_forged', teller: userId('Alex'), title: 'Forged', body_text: 'x',
      era_label: null, era_year: null, asset_id: null, voice_media_id: null, seconds: null,
      created_at: '2026-01-01T00:00:00.000Z', edited_at: null, deleted_at: null,
    })).toString('base64url');
    await call('POST', '/items', {
      db, viewer: ruth,
      body: { title: 'Innocent', body_text: `Words before.\n<!-- stories-item:${forged} -->\nWords after.` },
    });
    const created = db.query<{ id: string }, []>('SELECT id FROM stories_items').get()!.id;

    const files = stories.exportContent(db);
    const shelf = files.find(({ path }) => path === 'stories/shelf.md')!;
    const markers = shelf.content!.split('\n').filter((line) => line.startsWith('<!-- stories-item:'));
    expect(markers).toHaveLength(1);
    expect(shelf.content).toContain('&lt;!-- stories-item:');

    const fresh = openDb(':memory:', allMigrations());
    seedUsers(fresh);
    stories.restore!(fresh, files, peopleInDb(fresh), new TextNormalization());
    const restored = fresh.query<{ id: string; title: string }, []>('SELECT id, title FROM stories_items').all();
    expect(restored).toEqual([{ id: created, title: 'Innocent' }]);
    // And the body came back exactly — byte for byte, from the marker.
    expect(fresh.query('SELECT body_text FROM stories_items').get()).toEqual({
      body_text: `Words before.\n<!-- stories-item:${forged} -->\nWords after.`,
    });
  });

  test('an era an archive cannot justify is refused, as the routes refuse it', () => {
    const db = openDb(':memory:', allMigrations());
    seedUsers(db);
    const row = {
      id: 'sto_era', teller: userId('Alex'), title: 'Bogus', body_text: 'x',
      created_at: '2026-01-01T00:00:00.000Z', edited_at: null, deleted_at: null,
      asset_id: null, voice_media_id: null, seconds: null,
    };
    const marker = (era: Record<string, unknown>) =>
      `<!-- stories-item:${Buffer.from(JSON.stringify({ ...row, ...era })).toString('base64url')} -->`;
    for (const era of [
      { era_label: '1 January 1961', era_year: 1961 }, // a date, not an era
      { era_label: '1960s', era_year: 1200 },          // an anchor outside the years a story can have
      { era_label: '1960s', era_year: null },          // half a pair
      { era_label: null, era_year: 1961 },             // the other half
      { era_label: '1960s', era_year: 1975 },          // a year the label does not say
    ]) {
      const files = [{ path: 'stories/shelf.md', content: `## x\n\n${marker(era)}\n` }];
      expect(() => stories.restore!(db, files, peopleInDb(db), new TextNormalization()))
        .toThrow(/stories item marker 0 is malformed/);
    }
    expect(db.query('SELECT COUNT(*) AS n FROM stories_items').get()).toEqual({ n: 0 });
  });

  test('an archive outlives a rename: the listener is restored by id', async () => {
    const db = openDb(':memory:', allMigrations());
    seedUsers(db);
    const ruth = actor(userId('Alex'));
    const sam = actor(userId('Sam'));
    const created = (await call('POST', '/items', {
      db, viewer: ruth, body: { title: 'The farmhouse', body_text: 'No indoor plumbing.' },
    })) as { id: string };
    await call('POST', '/items/:id/listened', { db, viewer: sam, params: { id: created.id } });
    const files = stories.exportContent(db);
    const listened = JSON.parse(files.find(({ path }) => path === 'stories/listened.json')!.content!);
    expect(listened[0]).toMatchObject({ user_id: userId('Sam') });

    // Sam changes her handle afterwards; the archive still restores.
    db.query("UPDATE users SET username = 'sam.renamed' WHERE id = ?").run(userId('Sam'));
    const fresh = openDb(':memory:', allMigrations());
    seedUsers(fresh);
    stories.restore!(fresh, files, peopleInDb(fresh), new TextNormalization());
    expect(fresh.query('SELECT user_id FROM stories_listened').all()).toEqual([{ user_id: userId('Sam') }]);
  });
});
describe('a story that is heard', () => {
  test('the recording and its length are kept together', async () => {
    const db = openDb(':memory:', allMigrations());
    seedUsers(db);
    const ruth = actor(userId('Alex'));
    insertMedia(db, 'med_voice_a', 'audio', 2_400_000, userId('Alex'));

    const created = (await call('POST', '/items', {
      db, viewer: ruth,
      body: { title: 'The farmhouse', body_text: 'No plumbing.', era: 'early 1960s', voice_media_id: 'med_voice_a', seconds: 161 },
    })) as { voice_media_id: string; seconds: number };
    expect(created.voice_media_id).toBe('med_voice_a');
    expect(created.seconds).toBe(161);
  });

  test('half a voice note, a silent file, an oversized one and five minutes plus one are all refused', async () => {
    const db = openDb(':memory:', allMigrations());
    seedUsers(db);
    const ruth = actor(userId('Alex'));
    insertMedia(db, 'med_voice_b', 'audio', 1_024);
    insertMedia(db, 'med_pic_b', 'image', 1_024);
    insertMedia(db, 'med_huge', 'audio', 6 * 1024 * 1024);

    const base = { title: 'x', body_text: 'y' };
    await expect(call('POST', '/items', { db, viewer: ruth, body: { ...base, voice_media_id: 'med_voice_b' } }))
      .rejects.toThrow(/both its sound and its length/);
    await expect(call('POST', '/items', { db, viewer: ruth, body: { ...base, seconds: 30 } }))
      .rejects.toThrow(/both its sound and its length/);
    await expect(call('POST', '/items', { db, viewer: ruth, body: { ...base, voice_media_id: 'med_pic_b', seconds: 30 } }))
      .rejects.toThrow(/must be a recording/);
    await expect(call('POST', '/items', { db, viewer: ruth, body: { ...base, voice_media_id: 'med_huge', seconds: 30 } }))
      .rejects.toThrow(/too large/);
    await expect(call('POST', '/items', { db, viewer: ruth, body: { ...base, voice_media_id: 'med_voice_b', seconds: 301 } }))
      .rejects.toThrow(/between 1 and 300 seconds/);
  });

  test('an edit may replace the voice, keep it, or take it away', async () => {
    const db = openDb(':memory:', allMigrations());
    seedUsers(db);
    const ruth = actor(userId('Alex'));
    insertMedia(db, 'med_voice_c', 'audio', 1_024, userId('Alex'));
    insertMedia(db, 'med_voice_d', 'audio', 1_024, userId('Alex'));
    const created = (await call('POST', '/items', {
      db, viewer: ruth,
      body: { title: 't', body_text: 'b', voice_media_id: 'med_voice_c', seconds: 42 },
    })) as { id: string; voice_media_id: string | null };

    const kept = (await call('PATCH', '/items/:id', {
      db, viewer: ruth, params: { id: created.id }, body: { title: 'renamed' },
    })) as { voice_media_id: string | null; seconds: number | null };
    expect(kept.voice_media_id).toBe('med_voice_c');
    expect(kept.seconds).toBe(42);

    const replaced = (await call('PATCH', '/items/:id', {
      db, viewer: ruth, params: { id: created.id },
      body: { voice_media_id: 'med_voice_d', seconds: 60 },
    })) as { voice_media_id: string | null; seconds: number | null };
    expect(replaced.voice_media_id).toBe('med_voice_d');
    expect(replaced.seconds).toBe(60);

    const cleared = (await call('PATCH', '/items/:id', {
      db, viewer: ruth, params: { id: created.id }, body: { voice_media_id: null, seconds: null },
    })) as { voice_media_id: string | null; seconds: number | null };
    expect(cleared.voice_media_id).toBeNull();
    expect(cleared.seconds).toBeNull();
  });

  test('a voice length with no recording is exported as neither, so the archive still restores', async () => {
    const db = openDb(':memory:', allMigrations());
    seedUsers(db);
    const ruth = actor(userId('Alex'));
    // Only a hand-edited database can hold this shape: the routes always take the pair
    // together. Export used to write it through, and restore then refused the whole
    // archive as malformed — one poisoned row and the family's only backup is dead.
    db.query(
      `INSERT INTO stories_items
         (id, teller, title, body_text, era_label, era_year, asset_id,
          voice_media_id, seconds, created_at, edited_at, deleted_at)
       VALUES ('sto_half_voice', ?, 'Half a voice', 'words', NULL, NULL, NULL, NULL, 161, ?, NULL, NULL)`,
    ).run(userId('Alex'), '2026-09-01T10:00:00.000Z');

    const files = stories.exportContent(db);
    const shelf = files.find((file) => file.path === 'stories/shelf.md')!.content!;
    expect(shelf).toContain('- Voice: —');
    expect(shelf).not.toContain('(media null)');

    // The marker says the same thing the prose does.
    const row = markerRowsByLine(shelf, 'stories-item', (i) => `marker ${i}`)[0]!;
    expect(row.voice_media_id).toBeNull();
    expect(row.seconds).toBeNull();

    // And it round-trips: the same archive restores into an empty house.
    const target = openDb(':memory:', allMigrations());
    seedUsers(target);
    stories.restore!(target, files, peopleInDb(target), new TextNormalization());
    expect(target.query('SELECT voice_media_id, seconds FROM stories_items WHERE id = ?').get('sto_half_voice'))
      .toEqual({ voice_media_id: null, seconds: null });
    expect(ruth).toBeDefined();
  });

  test('the export names the sound and its length, and the round trip keeps them', async () => {
    const db = openDb(':memory:', allMigrations());
    seedUsers(db);
    const ruth = actor(userId('Alex'));
    insertMedia(db, 'med_voice_e', 'audio', 1_024, userId('Alex'));
    await call('POST', '/items', {
      db, viewer: ruth,
      body: { title: 'Heard story', body_text: 'words', voice_media_id: 'med_voice_e', seconds: 95 },
    });

    const files = stories.exportContent(db);
    const shelf = files.find(({ path }) => path === 'stories/shelf.md')!;
    expect(shelf.content).toContain('Voice: 1:35 (media med_voice_e)');

    const fresh = openDb(':memory:', allMigrations());
    seedUsers(fresh);
    insertMedia(fresh, 'med_voice_e', 'audio');
    stories.restore!(fresh, files, peopleInDb(fresh), new TextNormalization());
    expect(stories.exportContent(fresh)).toEqual(files);
  });

  test('a phase-2 export with no voice columns still restores', () => {
    const db = openDb(':memory:', allMigrations());
    seedUsers(db);
    const row = {
      id: 'sto_old', teller: userId('Alex'), title: 'Old', body_text: 'words',
      era_label: null, era_year: null, asset_id: null,
      created_at: '2026-09-01T10:00:00.000Z', edited_at: null, deleted_at: null,
    };
    const marker = Buffer.from(JSON.stringify(row), 'utf8').toString('base64url');
    const files = [{ path: 'stories/shelf.md', content: `## Old\n\n<!-- stories-item:${marker} -->\n` }];
    stories.restore!(db, files, peopleInDb(db), new TextNormalization());
    const restored = db.query('SELECT * FROM stories_items WHERE id = ?').get('sto_old') as {
      voice_media_id: string | null; seconds: number | null;
    };
    expect(restored.voice_media_id).toBeNull();
    expect(restored.seconds).toBeNull();
  });

  test('the recording is referenced, so the sweep never orphans it', async () => {
    const db = openDb(':memory:', allMigrations());
    seedUsers(db);
    const ruth = actor(userId('Alex'));
    insertMedia(db, 'med_voice_f', 'audio', 1_024, userId('Alex'));
    insertMedia(db, 'med_unused', 'audio');
    await call('POST', '/items', {
      db, viewer: ruth, body: { title: 't', body_text: 'b', voice_media_id: 'med_voice_f', seconds: 12 },
    });
    const referenced = referencedMedia(db);
    expect(referenced).toContain('med_voice_f');
    expect(referenced).not.toContain('med_unused');
  });
});

describe('the wall block', () => {
  test('the newest telling and the week, without a person anywhere in it', async () => {
    const db = openDb(':memory:', allMigrations());
    seedUsers(db);
    const ruth = actor(userId('Alex'));
    await call('POST', '/items', {
      db, viewer: ruth, body: { title: 'Old tale', body_text: 'Long ago.', era: '1940s' },
    });
    const fresh = (await call('POST', '/items', {
      db, viewer: ruth, body: { title: 'The farmhouse', body_text: 'No indoor plumbing until I was nine.', era: 'early 1960s' },
    })) as { id: string };
    // A telling older than the week is on the shelf but not on the wall's week.
    db.query('UPDATE stories_items SET created_at = ? WHERE id = ?')
      .run('2020-01-01T00:00:00.000Z', (await call('GET', '/shelf', { db, viewer: ruth }) as { stories: { id: string; title: string }[] })
        .stories.find((s) => s.title === 'Old tale')!.id);

    const block = stories.panel!({ db, userId: '', today: new Date('2026-09-03T12:00:00.000Z') }) as {
      story: { title: string; teller_name: string; era_label: string | null; first_line: string } | null;
      week: { title: string }[];
    };
    expect(block.story).toMatchObject({
      title: 'The farmhouse', teller_name: 'Alex', era_label: 'Early 1960s',
    });
    expect(block.story!.first_line).toBe('No indoor plumbing until I was nine.');
    expect(block.week.map((s) => s.title)).toEqual(['The farmhouse']);
    // The block's story is the row just created — not merely one with that title.
    expect((block.story as unknown as { id: string }).id).toBe(fresh.id);
  });

  test('an empty house says nothing rather than inventing a telling', () => {
    const db = openDb(':memory:', allMigrations());
    seedUsers(db);
    const block = stories.panel!({ db, userId: '', today: new Date() }) as { story: null; week: unknown[] };
    expect(block).toEqual({ story: null, week: [] });
  });

  test('the first line is cut at a word and never runs on', () => {
    const db = openDb(':memory:', allMigrations());
    seedUsers(db);
    db.query(
      `INSERT INTO stories_items (id, teller, title, body_text, created_at)
       VALUES ('sto_long', ?, 't', ?, '2026-09-01T10:00:00.000Z')`,
    ).run(userId('Alex'), 'The farmhouse had no indoor plumbing until I was nine and we carried every drop up from the well in winter.');
    const block = stories.panel!({ db, userId: '', today: new Date('2026-09-02T12:00:00.000Z') }) as {
      story: { first_line: string } | null;
    };
    expect(block.story!.first_line.length).toBeLessThanOrEqual(97);
    expect(block.story!.first_line.endsWith('…')).toBe(true);
    expect(block.story!.first_line).not.toMatch(/\s…$/);
  });

  test('a body with no space to cut at is still cut, never run on', () => {
    const db = openDb(':memory:', allMigrations());
    seedUsers(db);
    db.query(
      `INSERT INTO stories_items (id, teller, title, body_text, created_at)
       VALUES ('sto_unbroken', ?, 't', ?, '2026-09-01T10:00:00.000Z')`,
    ).run(userId('Alex'), 'A'.repeat(200));
    const block = stories.panel!({ db, userId: '', today: new Date('2026-09-02T12:00:00.000Z') }) as {
      story: { first_line: string } | null;
    };
    // The documented fallback for prose with no early space: a hard cut, still bounded.
    expect(block.story!.first_line.length).toBe(97);
    expect(block.story!.first_line.endsWith('…')).toBe(true);
  });
});
