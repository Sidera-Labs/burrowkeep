import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { agentPerson } from '../../actor.ts';
import { audit } from '../../audit.ts';
import type { DB } from '../../db.ts';
import { badRequest, notFound } from '../../lib/http.ts';
import { now, rid } from '../../lib/ids.ts';
import { encodeMarker } from '../../lib/marker.ts';
import {
  completeFolder, exactKeys, fileText, folderEntries, jsonArray, markerRowsByLine,
  nonBlank, nonBlankTextOrNull, validIso,
} from '../../lib/restore.ts';
import type { BurrowModule, Ctx, ExportFile, RestorePeople, ViewCtx } from '../../module.ts';
import { parseEra } from '../../../shared/era.ts';

/**
 * STORIES — the family's own words about the photographs.
 *
 * Keepsake's idea, rebuilt on this stack (`docs/keepsake/MERGE-PLAN.md` §2–4):
 * a photograph rarely has a date and a family will not invent one, so a story
 * carries who told it, about when (a label and a separate anchor year, never a
 * fake capture date) and what they remember. The picture itself stays where it
 * lives — an Immich UUID — and only the words are kept here.
 *
 * Phases: text first (this file); voice notes and the wall surfaces follow, and
 * each adds its own migration rather than leaving half-built columns behind.
 */

const TITLE_MAX = 120;
const BODY_MAX = 4000;
const SHELF_FILE = 'stories/shelf.md';
const LISTENED_FILE = 'stories/listened.json';

export type StoryRow = {
  id: string;
  teller: string;
  title: string;
  body_text: string;
  era_label: string | null;
  era_year: number | null;
  asset_id: string | null;
  created_at: string;
  edited_at: string | null;
  deleted_at: string | null;
};

/** What a person sees on the shelf: the row, her name, and whether she has heard it. */
export type StoryView = StoryRow & { teller_name: string; listened: boolean };

function personFor(ctx: Ctx): string {
  return ctx.actor.kind === 'user'
    ? ctx.actor.user.id
    : agentPerson(ctx.db, ctx.actor, null);
}

function isParent(ctx: Ctx, teller: string): boolean {
  if (ctx.actor.kind !== 'user') return false;
  return ctx.actor.user.role === 'admin' || ctx.actor.user.id === teller;
}

function objectValue(value: unknown, message: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw badRequest(message);
  return value as Record<string, unknown>;
}

function title(value: unknown): string {
  if (typeof value !== 'string') throw badRequest('a title is required');
  const text = value.trim().replace(/\s+/g, ' ');
  if (!text) throw badRequest('a title is required');
  if (text.length > TITLE_MAX) throw badRequest(`a title is at most ${TITLE_MAX} characters`);
  return text;
}

function bodyText(value: unknown): string {
  if (typeof value !== 'string') throw badRequest('what you remember is required');
  const text = value.trim();
  if (!text) throw badRequest('what you remember is required');
  if (text.length > BODY_MAX) throw badRequest(`a story is at most ${BODY_MAX} characters`);
  return text;
}

/**
 * "About when" — the label goes through the one parser the whole app shares, so
 * a shelf sorts the same way a seed, a test and an export do. An empty answer is
 * "nobody wrote it down", which is different from a year, and stays null.
 */
function era(value: unknown): { label: string | null; year: number | null } {
  if (value === undefined || value === null) return { label: null, year: null };
  if (typeof value !== 'string') throw badRequest('about when: give a year or a decade');
  const text = value.trim();
  if (!text) return { label: null, year: null };
  const parsed = parseEra(text);
  if (!parsed) {
    throw badRequest('about when: try a year like 1985, or a decade like 1980s or early 1960s');
  }
  return { label: parsed.label, year: parsed.year };
}

function assetId(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw badRequest('a photo is named by its id');
  const text = value.trim();
  if (!text) return null;
  if (!/^[0-9a-fA-F-]{8,64}$/.test(text)) throw badRequest('that does not look like a photo id');
  return text;
}

/** One story, as the shelf reads it: the teller's name and this person's own state. */
function storyView(db: DB, row: StoryRow, viewer: string): StoryView {
  const teller = db
    .query<{ name: string }, [string]>('SELECT name FROM users WHERE id = ?')
    .get(row.teller);
  const heard = db
    .query<{ one: number }, [string, string]>(
      'SELECT 1 AS one FROM stories_listened WHERE story_id = ? AND user_id = ?',
    )
    .get(row.id, viewer);
  // bun:sqlite answers `null` for no row (not `undefined`); `!= null` covers both.
  return { ...row, teller_name: teller?.name ?? row.teller, listened: heard != null };
}

function shelf(db: DB, viewer: string): StoryView[] {
  if (!hasStoriesTable(db)) return [];
  const rows = db
    .query<StoryRow, []>(
      `SELECT id, teller, title, body_text, era_label, era_year, asset_id,
              created_at, edited_at, deleted_at
         FROM stories_items
        WHERE deleted_at IS NULL
        ORDER BY COALESCE(era_year, 9999), created_at DESC, id`,
    )
    .all();
  return rows.map((row) => storyView(db, row, viewer));
}

/** A module may be absent from an older database; every read stays quiet about that. */
function hasStoriesTable(db: DB): boolean {
  return db
    .query<{ one: number }, []>(
      "SELECT 1 AS one FROM sqlite_master WHERE type = 'table' AND name = 'stories_items'",
    )
    .get() != null;
}

function widget(ctx: ViewCtx) {
  if (!hasStoriesTable(ctx.db)) return { stories: 0, latest: null };
  const count = ctx.db
    .query<{ n: number }, []>('SELECT COUNT(*) AS n FROM stories_items WHERE deleted_at IS NULL')
    .get()!.n;
  const latest = ctx.db
    .query<{ title: string; era_label: string | null; name: string }, []>(
      `SELECT s.title, s.era_label, u.name
         FROM stories_items s JOIN users u ON u.id = s.teller
        WHERE s.deleted_at IS NULL
        ORDER BY s.created_at DESC, s.id LIMIT 1`,
    )
    .get();
  return {
    stories: count,
    latest: latest ? { title: latest.title, era_label: latest.era_label, teller: latest.name } : null,
  };
}

/**
 * The export: shelf.md, prose a person can read in 2036 with one marker per
 * story that carries the exact row back, and listened.json for the per-person
 * state. Audio and photo bytes are never here — a photo is an Immich id and a
 * voice note is `media/`, restored by the core before any module runs.
 */
function exportStories(db: DB): ExportFile[] {
  if (!hasStoriesTable(db)) return [];
  const rows = db
    .query<StoryRow & { teller_name: string }, []>(
      `SELECT s.*, u.name AS teller_name
         FROM stories_items s JOIN users u ON u.id = s.teller
        ORDER BY COALESCE(s.era_year, 9999), s.created_at, s.id`,
    )
    .all();
  const heard = db
    .query<{ story_id: string; user_id: string; user: string; listened_at: string }, []>(
      `SELECT l.story_id, l.user_id, u.username AS user, l.listened_at
         FROM stories_listened l JOIN users u ON u.id = l.user_id
        ORDER BY l.story_id, l.listened_at, l.user_id`,
    )
    .all();

  const stories = rows
    .map((row) => {
      const when = row.era_label ? `${row.era_label} (${row.era_year ?? '—'})` : '—';
      const deleted = row.deleted_at ?? '—';
      return (
        `## ${row.title}\n\n` +
        `- Told by: ${row.teller_name}\n` +
        `- About when: ${when}\n` +
        `- Photo: ${row.asset_id ?? '—'}\n` +
        `- Created: ${row.created_at}\n` +
        `- Edited: ${row.edited_at ?? '—'}\n` +
        `- Erased: ${deleted}\n\n` +
        `${row.body_text}\n\n` +
        `<!-- stories-item:${encodeMarker({
          id: row.id, teller: row.teller, title: row.title, body_text: row.body_text,
          era_label: row.era_label, era_year: row.era_year, asset_id: row.asset_id,
          created_at: row.created_at, edited_at: row.edited_at, deleted_at: row.deleted_at,
        })} -->`
      );
    })
    .join('\n\n');

  const shelfMd =
    '# Stories\n\n' +
    "The family's own words about the photographs. Oldest era first; an era is a\n" +
    'span, so only an exact year can come back as "N years ago today".\n\n' +
    (stories || '_No stories yet._') +
    '\n';

  const listenedJson = `${JSON.stringify(
    heard.map((row) => ({
      story_id: row.story_id, user: row.user, listened_at: row.listened_at,
    })),
    null,
    2,
  )}\n`;

  return [
    { path: SHELF_FILE, content: shelfMd },
    { path: LISTENED_FILE, content: listenedJson },
  ];
}

/** The reader of `exportStories`: shelf.md markers, plus listened.json when present. */
function restoreStories(db: DB, files: readonly ExportFile[], people: RestorePeople): void {
  const entries = folderEntries(files, 'stories');
  if (entries.length === 0) return;
  completeFolder('stories', entries, ['listened.json', 'shelf.md'], ['shelf.md']);

  const content = fileText(files, SHELF_FILE)!;
  const markers = markerRowsByLine(
    content,
    'stories-item',
    (index) => `stories item marker ${index} is malformed`,
  );
  const listenedText = fileText(files, LISTENED_FILE);
  const listened = listenedText === undefined ? [] : jsonArray(listenedText, LISTENED_FILE);
  const keys = [
    'asset_id', 'body_text', 'created_at', 'deleted_at', 'edited_at',
    'era_label', 'era_year', 'id', 'teller', 'title',
  ];

  db.transaction(() => {
    for (const [index, row] of markers.entries()) {
      const malformed = `stories item marker ${index} is malformed`;
      if (!exactKeys(row, keys)
        || !nonBlank(row.id) || !nonBlank(row.title) || !nonBlankTextOrNull(row.body_text)
        || !nonBlankTextOrNull(row.era_label)
        || !(row.era_year === null || (typeof row.era_year === 'number' && Number.isInteger(row.era_year)))
        || !nonBlankTextOrNull(row.asset_id)
        || !validIso(row.created_at)
        || !(row.edited_at === null || validIso(row.edited_at))
        || !(row.deleted_at === null || validIso(row.deleted_at))) {
        throw new Error(malformed);
      }
      if (!people.hasId(row.teller)) throw new Error(malformed);
      db.query(
        `INSERT INTO stories_items
           (id, teller, title, body_text, era_label, era_year, asset_id, created_at, edited_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        row.id, row.teller, row.title, row.body_text,
        row.era_label as string | null, row.era_year as number | null,
        row.asset_id as string | null,
        row.created_at, row.edited_at as string | null, row.deleted_at as string | null,
      );
    }
    for (const [index, entry] of listened.entries()) {
      const row = objectValue(entry, `stories listened row ${index} is malformed`);
      const malformed = `stories listened row ${index} is malformed`;
      if (!exactKeys(row, ['listened_at', 'story_id', 'user'])
        || !nonBlank(row.story_id) || !validIso(row.listened_at)) {
        throw new Error(malformed);
      }
      const person = people.byUsername(row.user);
      if (!person) throw new Error(malformed);
      db.query(
        'INSERT INTO stories_listened (story_id, user_id, listened_at) VALUES (?, ?, ?)',
      ).run(row.story_id, person, row.listened_at);
    }
  }).immediate();
}

export const stories: BurrowModule = {
  id: 'stories',
  title: 'Stories',
  nav: { label: 'Stories', glyph: '🕯', href: '/stories', order: 72 },
  migrations: [
    {
      name: 'stories/001_schema.sql',
      sql: readFileSync(join(import.meta.dir, 'schema.sql'), 'utf8'),
    },
  ],
  routes: [
    {
      method: 'GET',
      path: '/shelf',
      scope: 'stories:read',
      handler: (ctx) => ({ stories: shelf(ctx.db, personFor(ctx)) }),
    },
    {
      method: 'POST',
      path: '/items',
      scope: 'stories:write',
      handler: async (ctx) => {
        const teller = personFor(ctx);
        const body = objectValue(await ctx.body<unknown>(), 'a story is required');
        const row: StoryRow = {
          id: rid('sto'),
          teller,
          title: title(body.title),
          body_text: bodyText(body.body_text ?? body.body),
          ...(() => {
            const when = era(body.era);
            return { era_label: when.label, era_year: when.year };
          })(),
          asset_id: assetId(body.asset_id),
          created_at: now(),
          edited_at: null,
          deleted_at: null,
        };
        ctx.db.query(
          `INSERT INTO stories_items
             (id, teller, title, body_text, era_label, era_year, asset_id, created_at, edited_at, deleted_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          row.id, row.teller, row.title, row.body_text, row.era_label, row.era_year,
          row.asset_id, row.created_at, row.edited_at, row.deleted_at,
        );
        audit(ctx.db, ctx.actor, 'stories.item.add', row.id, { user: teller });
        return storyView(ctx.db, row, teller);
      },
    },
    {
      method: 'PATCH',
      path: '/items/:id',
      scope: 'stories:write',
      handler: async (ctx) => {
        const id = ctx.params.id!;
        const existing = ctx.db
          .query<StoryRow, [string]>('SELECT * FROM stories_items WHERE id = ?')
          .get(id);
        if (!existing || existing.deleted_at !== null) throw notFound('no such story');
        if (!isParent(ctx, existing.teller)) throw notFound('no such story');
        const body = objectValue(await ctx.body<unknown>(), 'a story is required');
        const next: StoryRow = {
          ...existing,
          title: body.title === undefined ? existing.title : title(body.title),
          body_text: body.body_text === undefined && body.body === undefined
            ? existing.body_text
            : bodyText(body.body_text ?? body.body),
          ...(() => {
            if (body.era === undefined) {
              return { era_label: existing.era_label, era_year: existing.era_year };
            }
            const when = era(body.era);
            return { era_label: when.label, era_year: when.year };
          })(),
          asset_id: body.asset_id === undefined ? existing.asset_id : assetId(body.asset_id),
          edited_at: now(),
        };
        ctx.db.query(
          `UPDATE stories_items
              SET title = ?, body_text = ?, era_label = ?, era_year = ?, asset_id = ?, edited_at = ?
            WHERE id = ?`,
        ).run(next.title, next.body_text, next.era_label, next.era_year, next.asset_id, next.edited_at, id);
        audit(ctx.db, ctx.actor, 'stories.item.edit', id, { user: personFor(ctx) });
        return storyView(ctx.db, next, personFor(ctx));
      },
    },
    {
      method: 'DELETE',
      path: '/items/:id',
      scope: 'stories:write',
      handler: (ctx) => {
        const id = ctx.params.id!;
        const existing = ctx.db
          .query<StoryRow, [string]>('SELECT * FROM stories_items WHERE id = ?')
          .get(id);
        if (!existing || existing.deleted_at !== null) throw notFound('no such story');
        if (!isParent(ctx, existing.teller)) throw notFound('no such story');
        const erasedAt = now();
        ctx.db.query('UPDATE stories_items SET deleted_at = ? WHERE id = ?').run(erasedAt, id);
        audit(ctx.db, ctx.actor, 'stories.item.erase', id, { user: personFor(ctx) });
        return { id, deleted_at: erasedAt };
      },
    },
    {
      method: 'POST',
      path: '/items/:id/restore',
      scope: 'stories:write',
      handler: (ctx) => {
        const id = ctx.params.id!;
        const existing = ctx.db
          .query<StoryRow, [string]>('SELECT * FROM stories_items WHERE id = ?')
          .get(id);
        if (!existing) throw notFound('no such story');
        if (!isParent(ctx, existing.teller)) throw notFound('no such story');
        ctx.db.query('UPDATE stories_items SET deleted_at = NULL WHERE id = ?').run(id);
        audit(ctx.db, ctx.actor, 'stories.item.restore', id, { user: personFor(ctx) });
        return storyView(ctx.db, { ...existing, deleted_at: null }, personFor(ctx));
      },
    },
    {
      method: 'POST',
      path: '/items/:id/listened',
      scope: 'stories:read',
      handler: (ctx) => {
        const id = ctx.params.id!;
        const viewer = personFor(ctx);
        const existing = ctx.db
          .query<{ one: number }, [string]>('SELECT 1 AS one FROM stories_items WHERE id = ? AND deleted_at IS NULL')
          .get(id);
        if (!existing) throw notFound('no such story');
        const at = now();
        ctx.db.query(
          `INSERT INTO stories_listened (story_id, user_id, listened_at) VALUES (?, ?, ?)
             ON CONFLICT(story_id, user_id) DO UPDATE SET listened_at = excluded.listened_at`,
        ).run(id, viewer, at);
        audit(ctx.db, ctx.actor, 'stories.item.listened', id, { user: viewer });
        return { id, listened_at: at };
      },
    },
  ],
  widget,
  exportContent: exportStories,
  restore: restoreStories,
};
