/**
 * HEARTS: a per-person "I love this one" on a photograph (merge plan phase 5,
 * from Keepsake's reactions).
 *
 * Pensieve's shared content is Immich's and stays there; this lane stores the
 * one thing the house adds — `pensieve_hearts`, keyed `(asset_id, user_id)`.
 * A count is always a SUM over rows, never a column, so two people hearting at
 * once can never lose one, and export/restore rebuilds the rows exactly.
 *
 * A heart is a signed-in family thing: the wall has no person, so the wall
 * draws no hearts and nothing here is offered on a login-free door.
 *
 * Lane shape (`server/lib/lane-seams.ts`): off, it adds no migration, route,
 * export file or panel field, and Pensieve answers exactly as before.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { audit } from '../../audit.ts';
import type { DB, Migration } from '../../db.ts';
import { badRequest, forbidden, notFound } from '../../lib/http.ts';
import { exactKeys, fileText, jsonRows, validIso } from '../../lib/restore.ts';
import type { TextNormalization } from '../../lib/text.ts';
import type { Ctx, ExportFile, RestorePeople, Route } from '../../module.ts';
import { uuid } from './items.ts';
import { wallImageIds } from './view.ts';

export const READY: boolean = true;

export const MIGRATIONS: Migration[] = [
  // 004 is held for lane F's Live Photo clips (server/modules/reserved-
  // migrations.ts), so hearts take the next free number in this module.
  { name: 'pensieve/005_hearts.sql', sql: readFileSync(join(import.meta.dir, '005_hearts.sql'), 'utf8') },
];

const FILE = 'pensieve/hearts.json';

/** The export paths `restoreHearts` reads. */
export const FILES: readonly string[] = [FILE];

/** How many photos one read may ask about: a screen, never the whole library. */
export const MAX_ASKED = 200;

/** What one photo's hearts answer with. */
export type HeartSummary = { count: number; mine: boolean };

/**
 * The family viewer, read live on every request — the same rule Pensieve's own
 * routes hold (a guest never reaches these scopes, and an agent answers as the
 * person it is bound to).
 */
function viewerOf(ctx: Ctx): string {
  const id = ctx.actor.kind === 'user' ? ctx.actor.user.id : ctx.actor.kind === 'agent' ? ctx.actor.user_id : null;
  const person = id
    // guests: already filters guests: this is the role check itself, and a guest is refused below
    ? ctx.db.query<{ id: string; role: string; disabled_at: string | null }, [string]>(
      'SELECT id, role, disabled_at FROM users WHERE id = ?',
    ).get(id)
    : null;
  if (!person || person.disabled_at || person.role === 'guest') {
    throw forbidden('Pensieve is for the family.');
  }
  return person.id;
}

/**
 * A photo the house still holds. The library lives in Immich, so the only
 * honest test of "is this a photo" is the last good sync: a heart on anything
 * else would be a row nothing can ever show.
 */
function photoOf(db: DB, raw: unknown): string {
  const id = uuid(raw);
  if (!id) throw badRequest('that is not a photo');
  if (!wallImageIds(db).has(id)) throw notFound('no such photo');
  return id;
}

/** Every heart on these photos, and whether this person is one of them. */
export function heartsFor(db: DB, assets: readonly string[], viewer: string): Record<string, HeartSummary> {
  const out: Record<string, HeartSummary> = {};
  if (assets.length === 0) return out;
  const marks = assets.map(() => '?').join(',');
  const rows = db
    .query<{ asset_id: string; n: number; mine: number }, (string | number)[]>(
      `SELECT asset_id, COUNT(*) AS n, SUM(CASE WHEN user_id = ? THEN 1 ELSE 0 END) AS mine
         FROM pensieve_hearts WHERE asset_id IN (${marks}) GROUP BY asset_id`,
    )
    .all(viewer, ...assets);
  for (const row of rows) out[row.asset_id] = { count: row.n, mine: row.mine > 0 };
  for (const asset of assets) out[asset] ??= { count: 0, mine: false };
  return out;
}

function summaryOf(db: DB, asset: string, viewer: string): HeartSummary {
  return heartsFor(db, [asset], viewer)[asset]!;
}

export const ROUTES: Route[] = [
  // The hearts on a screen's photos, asked once for the whole screen.
  { method: 'GET', path: '/hearts', scope: 'pensieve:read', handler: ctx => {
    const viewer = viewerOf(ctx);
    const raw = (ctx.url.searchParams.get('assets') ?? '').split(',').filter(Boolean);
    if (raw.length > MAX_ASKED) throw badRequest(`ask about at most ${MAX_ASKED} photos at a time`);
    const assets = [...new Set(raw.map(value => photoOf(ctx.db, value)))];
    return { hearts: heartsFor(ctx.db, assets, viewer) };
  } },
  // Love it. Hearting twice is the same as once: the row is the record.
  { method: 'PUT', path: '/hearts/:asset', scope: 'pensieve:write', handler: ctx => {
    const viewer = viewerOf(ctx);
    const asset = photoOf(ctx.db, ctx.params.asset);
    ctx.db.transaction(() => {
      ctx.db.query(
        `INSERT INTO pensieve_hearts (asset_id, user_id, at) VALUES (?, ?, ?)
           ON CONFLICT(asset_id, user_id) DO NOTHING`,
      ).run(asset, viewer, new Date().toISOString());
      audit(ctx.db, ctx.actor, 'pensieve.heart.add', asset, { user: viewer });
    }).immediate();
    return summaryOf(ctx.db, asset, viewer);
  } },
  // Take it back. Un-hearting one that was never there is the same as never having hearted it.
  { method: 'DELETE', path: '/hearts/:asset', scope: 'pensieve:write', handler: ctx => {
    const viewer = viewerOf(ctx);
    const asset = photoOf(ctx.db, ctx.params.asset);
    ctx.db.transaction(() => {
      ctx.db.query('DELETE FROM pensieve_hearts WHERE asset_id = ? AND user_id = ?').run(asset, viewer);
      audit(ctx.db, ctx.actor, 'pensieve.heart.remove', asset, { user: viewer });
    }).immediate();
    return summaryOf(ctx.db, asset, viewer);
  } },
];

/**
 * `pensieve/hearts.json`: one row per heart, named by username, newest last.
 * No file when nobody has hearted anything, so an older house exports exactly
 * as it did before this lane existed.
 */
export function exportHearts(db: DB): ExportFile[] {
  const rows = db
    // guests: export/restore/migration: durable per-person content, named by username so a rename cannot poison an archive
    .query<{ asset_id: string; person: string; at: string }, []>(
      `SELECT h.asset_id, COALESCE(u.username, u.name) AS person, h.at
         FROM pensieve_hearts h JOIN users u ON u.id = h.user_id
        ORDER BY h.asset_id, h.at, h.user_id`,
    )
    .all();
  if (!rows.length) return [];
  const out = rows.map((row) => ({ asset: row.asset_id, person: row.person, at: row.at }));
  return [{ path: FILE, content: `${JSON.stringify(out, null, 2)}\n` }];
}

/** Reads exactly the file named in `FILES`; called inside Pensieve's one restore transaction. */
export function restoreHearts(db: DB, files: readonly ExportFile[], people: RestorePeople, _text: TextNormalization): void {
  const content = fileText(files, FILE);
  if (content === undefined) return;
  const rows = jsonRows(content, FILE).map((row, index) => {
    const where = `${FILE} row ${index}`;
    if (!exactKeys(row, ['asset', 'person', 'at'])) throw new Error(`${where} is malformed`);
    const asset = uuid(row.asset);
    if (!asset) throw new Error(`${where} names no photo`);
    const person = people.byUsername(row.person);
    if (!person) throw new Error(`${where} names no one in the family`);
    if (!validIso(row.at)) throw new Error(`${where} has no time`);
    return { asset, person, at: row.at as string };
  });
  const seen = new Set<string>();
  for (const row of rows) {
    const key = `${row.asset}\u0000${row.person}`;
    if (seen.has(key)) throw new Error(`${FILE} repeats a heart`);
    seen.add(key);
    db.query('INSERT INTO pensieve_hearts (asset_id, user_id, at) VALUES (?, ?, ?)')
      .run(row.asset, row.person, row.at);
  }
}
