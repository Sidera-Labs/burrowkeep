import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { agentPerson } from '../../actor.ts';
import type { Actor } from '../../auth.ts';
import { audit } from '../../audit.ts';
import type { DB } from '../../db.ts';
import { badRequest, forbidden, notFound } from '../../lib/http.ts';
import { now, rid } from '../../lib/ids.ts';
import { nameFor } from '../../lib/guests.ts';
import { encodeMarker } from '../../lib/marker.ts';
import {
  completeFolder, exactKeys, fileText, folderEntries, jsonArray, markerRowsByLine,
  nonBlank, nonBlankTextOrNull, validIso,
} from '../../lib/restore.ts';
import type { BurrowModule, Ctx, ExportFile, RestorePeople, ViewCtx } from '../../module.ts';
import { ERA_MAX_YEAR, ERA_MIN_YEAR, parseEra } from '../../../shared/era.ts';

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
/** Five minutes: an oral-history answer, not a podcast (MERGE-PLAN §3.4). */
const VOICE_MAX_SECONDS = 300;
/** The Owlery's ceiling for the same kind of thing; one house rule for one house sound. */
const MAX_VOICE_BYTES = 5 * 1024 * 1024;
const SHELF_FILE = 'stories/shelf.md';
const LISTENED_FILE = 'stories/listened.json';
/** The line prefix a restore claims, and the one prose may never begin with. */
const MARKER_PREFIX = '<!-- stories-item:';

export type StoryRow = {
  id: string;
  teller: string;
  title: string;
  body_text: string;
  era_label: string | null;
  era_year: number | null;
  asset_id: string | null;
  /** The recording, a `media` row; NULL for a story that was only written down. */
  voice_media_id: string | null;
  /** How long the teller spoke, 1..VOICE_MAX_SECONDS. */
  seconds: number | null;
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

/**
 * Who may write: a person in the family.
 *
 * A guest holding `stories` may hear what the family recorded — that is the
 * point of the module, and `mayHearStory` says so. But a telling is the
 * family's own: a guest's name never becomes the teller of a house story, so
 * every write resolves through here and a guest is refused even with the
 * grant (the whole-house rule the guests' route walk holds every module to).
 */
function familyPerson(ctx: Ctx): string {
  const person = personFor(ctx);
  // guests: already filters guests: this IS the role check — a guest is refused on the next line
  const row = ctx.db.query<{ role: string }, [string]>('SELECT role FROM users WHERE id = ?').get(person);
  if (!row || row.role === 'guest') throw forbidden('stories are the family to tell.');
  return person;
}

/**
 * Whether this actor may correct or erase `teller`'s story: the teller himself,
 * or a grown-up.
 *
 * Agents resolve to the person they act for (actor.ts: every control a person
 * can operate is operable through that person's own agent, with the same reach
 * and no more) — so a Keeper's agent may fix the story it just filed, and a
 * child's agent may not touch anyone else's.
 */
function isParent(ctx: Ctx, teller: string): boolean {
  if (ctx.actor.kind === 'user') {
    return ctx.actor.user.role === 'admin' || ctx.actor.user.id === teller;
  }
  if (ctx.actor.kind !== 'agent') return false;
  if (ctx.actor.scopes.includes('*') || ctx.actor.scopes.includes('stories:keeper')) {
    return true;
  }
  return ctx.actor.user_id === teller;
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

/**
 * The voice note: a recording AND its length, or neither. The Owlery's rule,
 * kept identical here so a story's sound is held to the same bounds as a
 * letter's — both are a `media` row of kind `audio` under 5 MB.
 */
function voice(db: DB, input: { voice_media_id?: unknown; seconds?: unknown }, teller: string):
  { voice_media_id: string | null; seconds: number | null } {
  const hasId = input.voice_media_id !== undefined && input.voice_media_id !== null;
  const hasSeconds = input.seconds !== undefined && input.seconds !== null;
  if (!hasId && !hasSeconds) return { voice_media_id: null, seconds: null };
  if (hasId !== hasSeconds) throw badRequest('a voice note needs both its sound and its length');
  if (typeof input.voice_media_id !== 'string' || !input.voice_media_id) {
    throw badRequest('the voice note is malformed');
  }
  const seconds = input.seconds;
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)
    || !Number.isInteger(seconds) || seconds < 1 || seconds > VOICE_MAX_SECONDS) {
    throw badRequest(`a voice note is between 1 and ${VOICE_MAX_SECONDS} seconds`);
  }
  const media = db
    .query<{ kind: string; bytes: number; uploaded_by: string }, [string]>(
      'SELECT kind, bytes, uploaded_by FROM media WHERE id = ?',
    )
    .get(input.voice_media_id);
  if (!media || media.kind !== 'audio') throw badRequest('the voice note must be a recording');
  if (media.bytes > MAX_VOICE_BYTES) throw badRequest('the voice note is too large');
  // The same rule a letter's voice took from the security review: a story's sound is
  // the teller's own recording, not any id they happen to know.
  if (media.uploaded_by !== teller) throw badRequest('that recording is not yours to tell with');
  return { voice_media_id: input.voice_media_id, seconds };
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
    // guests: filtered by helper: the name passes through nameFor below, which hides a guest teller and gives a child Mom/Dad
    .query<{ id: string; name: string }, [string]>('SELECT id, name FROM users WHERE id = ?')
    .get(row.teller);
  const heard = db
    .query<{ one: number }, [string, string]>(
      'SELECT 1 AS one FROM stories_listened WHERE story_id = ? AND user_id = ?',
    )
    .get(row.id, viewer);
  // bun:sqlite answers `null` for no row (not `undefined`); `!= null` covers both.
  return {
    ...row,
    teller_name: teller ? nameFor(db, teller.id, teller.name, viewer) : row.teller,
    listened: heard != null,
  };
}

/** The shelf is one screen, not the whole archive: it reads a bounded page. */
const SHELF_PAGE = 200;

/**
 * The shelf, in ONE statement.
 *
 * The earlier shape ran two more queries per row — the teller's name and this
 * viewer's listened row — so opening `/stories` cost 2N+2 statements and shipped
 * every body on the shelf in one answer. A LEFT JOIN keeps the `teller_name ??
 * teller` fallback the views already rely on (a person can be gone from `users`
 * and the row still names them), and the page bound keeps a phone's first paint
 * honest as the family keeps telling.
 */
function shelf(db: DB, viewer: string): StoryView[] {
  if (!hasStoriesTable(db)) return [];
  return db
    // guests: filtered by helper: the teller name is masked by nameFor on the way out, so a guest teller is not shown
    .query<StoryView & { teller_name: string | null; heard: number | null }, [string, number]>(
      `SELECT s.id, s.teller, s.title, s.body_text, s.era_label, s.era_year, s.asset_id,
              s.voice_media_id, s.seconds, s.created_at, s.edited_at, s.deleted_at,
              u.name AS teller_name,
              l.story_id AS heard
         FROM stories_items s
         LEFT JOIN users u ON u.id = s.teller
         LEFT JOIN stories_listened l ON l.story_id = s.id AND l.user_id = ?
        WHERE s.deleted_at IS NULL
        ORDER BY COALESCE(s.era_year, 9999), s.created_at DESC, s.id
        LIMIT ?`,
    )
    .all(viewer, SHELF_PAGE)
    .map((row) => ({
      ...row,
      teller_name: row.teller_name === null
        ? row.teller
        : nameFor(db, row.teller, row.teller_name, viewer),
      listened: row.heard != null,
    }));
}

/** A module may be absent from an older database; every read stays quiet about that. */
function hasStoriesTable(db: DB): boolean {
  return db
    .query<{ one: number }, []>(
      "SELECT 1 AS one FROM sqlite_master WHERE type = 'table' AND name = 'stories_items'",
    )
    .get() != null;
}

/** One story as the kitchen wall reads it: no per-person state, no ids to fetch. */
export type WallStory = {
  id: string;
  title: string;
  teller_name: string;
  era_label: string | null;
  seconds: number | null;
  /** The first sentence or so, cut at a word: the seal is a teaser, not the telling. */
  first_line: string;
};

const WALL_LINE_MAX = 96;
const WALL_WEEK = 7;

function firstLine(body: string): string {
  const flat = body.replace(/\s+/g, ' ').trim();
  if (flat.length <= WALL_LINE_MAX) return flat;
  const cut = flat.slice(0, WALL_LINE_MAX);
  const at = cut.lastIndexOf(' ');
  return `${(at > 40 ? cut.slice(0, at) : cut).trimEnd()}…`;
}

function wallStory(row: StoryRow & { teller_name: string }): WallStory {
  return {
    id: row.id,
    title: row.title,
    teller_name: row.teller_name,
    era_label: row.era_label,
    seconds: row.seconds,
    first_line: firstLine(row.body_text),
  };
}

/**
 * The wall's block: the newest story for the photo card's seal, and what was
 * told in the last week for The Daily Burrow. Read-only and identity-free — the
 * wall has no person — so nothing here is per-teller or per-listener state.
 */
function panel(ctx: ViewCtx) {
  if (!hasStoriesTable(ctx.db)) return { story: null, week: [] as WallStory[] };
  const newest = ctx.db
    // guests: filtered by helper: the wall has no viewer, so nameFor hides a guest teller from the kitchen
    .query<StoryRow & { teller_name: string }, []>(
      `SELECT s.*, u.name AS teller_name
         FROM stories_items s JOIN users u ON u.id = s.teller
        WHERE s.deleted_at IS NULL
        ORDER BY s.created_at DESC, s.id LIMIT 1`,
    )
    .get();
  const since = new Date(ctx.today.getTime() - WALL_WEEK * 24 * 60 * 60 * 1000).toISOString();
  const week = ctx.db
    // guests: filtered by helper: as above, nameFor hides a guest teller from the wall
    .query<StoryRow & { teller_name: string }, [string]>(
      `SELECT s.*, u.name AS teller_name
         FROM stories_items s JOIN users u ON u.id = s.teller
        WHERE s.deleted_at IS NULL AND s.created_at >= ?
        ORDER BY s.created_at DESC, s.id LIMIT 3`,
    )
    .all(since);
  // The wall prints no guest and no child's called word: the seam decides.
  const masked = (row: StoryRow & { teller_name: string }) =>
    wallStory({ ...row, teller_name: nameFor(ctx.db, row.teller, row.teller_name, null) });
  return {
    story: newest ? masked(newest) : null,
    week: week.map(masked),
  };
}

function widget(ctx: ViewCtx) {
  if (!hasStoriesTable(ctx.db)) return { stories: 0, latest: null };
  const count = ctx.db
    .query<{ n: number }, []>('SELECT COUNT(*) AS n FROM stories_items WHERE deleted_at IS NULL')
    .get()!.n;
  const latest = ctx.db
    // guests: filtered by helper: nameFor applies the guest rule and the children's words before a name is printed
    .query<{ title: string; era_label: string | null; name: string; teller: string }, []>(
      `SELECT s.title, s.era_label, u.name, s.teller
         FROM stories_items s JOIN users u ON u.id = s.teller
        WHERE s.deleted_at IS NULL
        ORDER BY s.created_at DESC, s.id LIMIT 1`,
    )
    .get();
  return {
    stories: count,
    latest: latest
      ? {
        title: latest.title,
        era_label: latest.era_label,
        teller: nameFor(ctx.db, latest.teller, latest.name, ctx.userId),
      }
      : null,
  };
}

/**
 * Prose never participates in the machine format.
 *
 * `shelf.md` carries its rows as `<!-- stories-item:… -->` markers that a
 * restore claims by line. A story's body is free text, so a line of it could
 * begin with that marker and either forge an attributed row on restore or make
 * the whole archive unrestorable. The visible copy therefore escapes the
 * prefix — `&lt;` renders as `<` in Markdown, so a person reading the file in
 * 2036 sees exactly what was written — while the marker's JSON carries the true
 * bytes, which is what a restore actually reads.
 */
function proseSafe(body: string): string {
  return body
    .split('\n')
    .map((line) => (line.startsWith(MARKER_PREFIX) ? `&lt;${line.slice(1)}` : line))
    .join('\n');
}

/**
 * An era row: a label and its anchor year, or neither. Restore holds the same
 * rules the routes do, because an archive must not be able to reintroduce the
 * date-shaped era this module exists to prevent (`1 January 1961`) or pin a
 * story to a year no story can have.
 */
function isEraRow(label: unknown, year: unknown): boolean {
  if (label === null && year === null) return true;
  if (typeof label !== 'string' || !nonBlank(label)) return false;
  if (typeof year !== 'number' || !Number.isInteger(year)) return false;
  if (year < ERA_MIN_YEAR || year > ERA_MAX_YEAR) return false;
  const parsed = parseEra(label);
  return parsed !== null && parsed.year === year;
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
    // guests: export/restore/migration: durable content keeps the name it was told under and restore writes it back
    .query<StoryRow & { teller_name: string }, []>(
      `SELECT s.*, u.name AS teller_name
         FROM stories_items s JOIN users u ON u.id = s.teller
        ORDER BY COALESCE(s.era_year, 9999), s.created_at, s.id`,
    )
    .all();
  const heard = db
    // guests: export/restore/migration: durable per-person listening state, named by username for the archive
    .query<{ story_id: string; user_id: string; user: string; listened_at: string }, []>(
      `SELECT l.story_id, l.user_id, u.username AS user, l.listened_at
         FROM stories_listened l JOIN users u ON u.id = l.user_id
        ORDER BY l.story_id, l.listened_at, l.user_id`,
    )
    .all();
  const stories = rows
    .map((row) => {
      // A voice is a recording AND a length, or neither. A row that carries only one of
      // them (possible only through a hand-edited database, never through the routes)
      // would be written here and then refused by restore as malformed — which turns a
      // poisoned row into a backup that cannot be restored at all. Export the pair that
      // the routes would have written.
      const voiceMediaId = row.voice_media_id ?? null;
      const seconds = voiceMediaId === null ? null : row.seconds;
      const when = row.era_label ? `${row.era_label} (${row.era_year ?? '—'})` : '—';
      const deleted = row.deleted_at ?? '—';
      const heard = seconds === null
        ? '—'
        : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} (media ${voiceMediaId})`;
      return (
        `## ${row.title}\n\n` +
        `- Told by: ${row.teller_name}\n` +
        `- About when: ${when}\n` +
        `- Photo: ${row.asset_id ?? '—'}\n` +
        `- Voice: ${heard}\n` +
        `- Created: ${row.created_at}\n` +
        `- Edited: ${row.edited_at ?? '—'}\n` +
        `- Erased: ${deleted}\n\n` +
        `${proseSafe(row.body_text)}\n\n` +
        `<!-- stories-item:${encodeMarker({
          id: row.id, teller: row.teller, title: row.title, body_text: row.body_text,
          era_label: row.era_label, era_year: row.era_year, asset_id: row.asset_id,
          voice_media_id: voiceMediaId, seconds,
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
      // The durable key first: a username can be changed at the Keeper's Desk,
      // and an archive written before a rename must still restore.
      story_id: row.story_id, user_id: row.user_id, user: row.user, listened_at: row.listened_at,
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
  // Two shapes: the phase-2 export had no voice columns, and an export written
  // before this phase must still restore (the contract reads older versions).
  const keys = [
    'asset_id', 'body_text', 'created_at', 'deleted_at', 'edited_at',
    'era_label', 'era_year', 'id', 'teller', 'title',
  ];
  const keysWithVoice = [...keys, 'seconds', 'voice_media_id'];

  db.transaction(() => {
    for (const [index, row] of markers.entries()) {
      const malformed = `stories item marker ${index} is malformed`;
      const rowKeys = Object.hasOwn(row, 'voice_media_id') ? keysWithVoice : keys;
      const voiceId = rowKeys === keysWithVoice ? row.voice_media_id : null;
      const seconds = rowKeys === keysWithVoice ? row.seconds : null;
      if (!exactKeys(row, rowKeys)
        || !nonBlank(row.id) || !nonBlank(row.title) || !nonBlankTextOrNull(row.body_text)
        || (row.title as string).length > TITLE_MAX
        || (row.body_text as string).length > BODY_MAX
        || !isEraRow(row.era_label, row.era_year)
        || !nonBlankTextOrNull(row.asset_id)
        || !validIso(row.created_at)
        || !(row.edited_at === null || validIso(row.edited_at))
        || !(row.deleted_at === null || validIso(row.deleted_at))
        || !(voiceId === null || nonBlank(voiceId))
        || !(seconds === null
          || (typeof seconds === 'number' && Number.isInteger(seconds)
            && seconds >= 1 && seconds <= VOICE_MAX_SECONDS))
        || ((voiceId === null) !== (seconds === null))) {
        throw new Error(malformed);
      }
      if (!people.hasId(row.teller)) throw new Error(malformed);
      db.query(
        `INSERT INTO stories_items
           (id, teller, title, body_text, era_label, era_year, asset_id,
            voice_media_id, seconds, created_at, edited_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        row.id, row.teller, row.title, row.body_text,
        row.era_label as string | null, row.era_year as number | null,
        row.asset_id as string | null,
        voiceId as string | null, seconds as number | null,
        row.created_at, row.edited_at as string | null, row.deleted_at as string | null,
      );
    }
    for (const [index, entry] of listened.entries()) {
      const row = objectValue(entry, `stories listened row ${index} is malformed`);
      const malformed = `stories listened row ${index} is malformed`;
      // Two shapes, as with the story markers: before phase 5 this file named a
      // listener by username only, and an archive must outlive a rename.
      const withId = Object.hasOwn(row, 'user_id');
      if (!exactKeys(row, withId ? ['listened_at', 'story_id', 'user', 'user_id'] : ['listened_at', 'story_id', 'user'])
        || !nonBlank(row.story_id) || !validIso(row.listened_at)
        || !nonBlank(row.user)
        || (withId && !nonBlank(row.user_id))) {
        throw new Error(malformed);
      }
      const person = withId
        ? (people.hasId(row.user_id) ? row.user_id : people.byUsername(row.user))
        : people.byUsername(row.user);
      if (!person) throw new Error(malformed);
      db.query(
        'INSERT INTO stories_listened (story_id, user_id, listened_at) VALUES (?, ?, ?)',
      ).run(row.story_id, person, row.listened_at);
    }
  }).immediate();
}

/**
 * Who may hear a story's recording — the media door's verdict (ISC-533).
 *
 * A story is household content, deliberately not family-only: a grandparent
 * guest with `stories` granted may hear what the family recorded, which is the
 * point of the module. `null` means this module does not reference the id at
 * all (it abstains, it does not vote to allow); an agent hears exactly what its
 * scopes reach and an unbound token hears nothing.
 */
export function mayHearStory(db: DB, actor: Actor, mediaId: string): boolean | null {
  const carried = db
    .query<{ n: number }, [string]>(
      'SELECT COUNT(*) AS n FROM stories_items WHERE voice_media_id = ?',
    )
    .get(mediaId)!.n;
  if (carried === 0) return null;
  if (actor.kind !== 'user' && actor.kind !== 'agent') return false;
  return actor.scopes.includes('*') || actor.scopes.includes('stories:read');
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
    {
      name: 'stories/002_voice.sql',
      sql: readFileSync(join(import.meta.dir, '002_voice.sql'), 'utf8'),
    },
    {
      // A phase-1-4 audit found both phase-1 indexes unread: the shelf sorts on
      // COALESCE(era_year, 9999) and the wall's reads are by created_at.
      name: 'stories/003_indexes.sql',
      sql: readFileSync(join(import.meta.dir, '003_indexes.sql'), 'utf8'),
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
        const teller = familyPerson(ctx);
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
          ...voice(ctx.db, { voice_media_id: body.voice_media_id, seconds: body.seconds }, teller),
          created_at: now(),
          edited_at: null,
          deleted_at: null,
        };
        ctx.db.query(
          `INSERT INTO stories_items
             (id, teller, title, body_text, era_label, era_year, asset_id,
              voice_media_id, seconds, created_at, edited_at, deleted_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          row.id, row.teller, row.title, row.body_text, row.era_label, row.era_year,
          row.asset_id, row.voice_media_id, row.seconds,
          row.created_at, row.edited_at, row.deleted_at,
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
        // Before the lookup: whether a story exists is not a guest's to learn.
        familyPerson(ctx);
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
          // A voice sent with the edit replaces the old one; an explicit pair of
          // nulls takes it away; leaving both out keeps whatever she recorded.
          ...(body.voice_media_id === undefined && body.seconds === undefined
            ? { voice_media_id: existing.voice_media_id, seconds: existing.seconds }
            : voice(ctx.db, { voice_media_id: body.voice_media_id, seconds: body.seconds }, existing.teller)),
          edited_at: now(),
        };
        ctx.db.query(
          `UPDATE stories_items
              SET title = ?, body_text = ?, era_label = ?, era_year = ?, asset_id = ?,
                  voice_media_id = ?, seconds = ?, edited_at = ?
            WHERE id = ?`,
        ).run(
          next.title, next.body_text, next.era_label, next.era_year, next.asset_id,
          next.voice_media_id, next.seconds, next.edited_at, id,
        );
        audit(ctx.db, ctx.actor, 'stories.item.edit', id, { user: familyPerson(ctx) });
        return storyView(ctx.db, next, familyPerson(ctx));
      },
    },
    {
      method: 'DELETE',
      path: '/items/:id',
      scope: 'stories:write',
      handler: (ctx) => {
        const id = ctx.params.id!;
        // Before the lookup: whether a story exists is not a guest's to learn.
        familyPerson(ctx);
        const existing = ctx.db
          .query<StoryRow, [string]>('SELECT * FROM stories_items WHERE id = ?')
          .get(id);
        if (!existing || existing.deleted_at !== null) throw notFound('no such story');
        if (!isParent(ctx, existing.teller)) throw notFound('no such story');
        const erasedAt = now();
        ctx.db.query('UPDATE stories_items SET deleted_at = ? WHERE id = ?').run(erasedAt, id);
        audit(ctx.db, ctx.actor, 'stories.item.erase', id, { user: familyPerson(ctx) });
        return { id, deleted_at: erasedAt };
      },
    },
    {
      method: 'POST',
      path: '/items/:id/restore',
      scope: 'stories:write',
      handler: (ctx) => {
        const id = ctx.params.id!;
        familyPerson(ctx);
        const existing = ctx.db
          .query<StoryRow, [string]>('SELECT * FROM stories_items WHERE id = ?')
          .get(id);
        if (!existing) throw notFound('no such story');
        if (!isParent(ctx, existing.teller)) throw notFound('no such story');
        ctx.db.query('UPDATE stories_items SET deleted_at = NULL WHERE id = ?').run(id);
        audit(ctx.db, ctx.actor, 'stories.item.restore', id, { user: familyPerson(ctx) });
        return storyView(ctx.db, { ...existing, deleted_at: null }, familyPerson(ctx));
      },
    },
    {
      method: 'POST',
      path: '/items/:id/listened',
      scope: 'stories:read',
      handler: (ctx) => {
        const id = ctx.params.id!;
        const viewer = familyPerson(ctx);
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
  panel,
  exportContent: exportStories,
  restore: restoreStories,
};
