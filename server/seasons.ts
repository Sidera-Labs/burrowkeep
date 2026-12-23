import type { DB } from './db.ts';
import { badRequest } from './lib/http.ts';
import {
  SEASON_CHOICES,
  type SeasonChoice,
  type SeasonPayload,
} from '../shared/christmas.ts';

/**
 * THE HOUSE'S SEASON.
 *
 * A season is a theme the whole house wears: `christmas`, `halloween`, `peanuts`. Until
 * this table existed the only way a season appeared was a module answering `season()`
 * (the Christmas module, upstream), so a starter install could never wear one — the
 * `[data-theme]` blocks were written, tested, and unreachable.
 *
 * The rule now:
 *
 * - `auto`  — no season: whatever a registered module answers, else Everyday (`base`).
 * - `off`   — deliberately Everyday, whatever the calendar says.
 * - a name  — that season, for the whole house, until a Keeper changes it.
 *
 * A Keeper's explicit choice wins over a module's own answer, because the setting is a
 * decision while the module's answer is a date. `off` exists so that "no season" is
 * expressible without deleting the setting.
 */
export const SEASON_DEFAULT: SeasonChoice = 'auto';

function isChoice(value: unknown): value is SeasonChoice {
  return typeof value === 'string' && (SEASON_CHOICES as readonly string[]).includes(value);
}

/** The stored choice; `auto` when the row is missing or holds a word we no longer know. */
export function seasonChoice(db: DB): SeasonChoice {
  if (!hasTable(db)) return SEASON_DEFAULT;
  const raw = db
    .query<{ choice: string }, []>('SELECT choice FROM house_season WHERE id = 1')
    .get()?.choice;
  return isChoice(raw) ? raw : SEASON_DEFAULT;
}

/**
 * The season a choice names, or `null` when the house has not chosen one (`auto`, `off`)
 * and a module may still answer. `peanuts` is a season with no module: the strip is a
 * theme and nothing else, which is exactly what a season should be allowed to be.
 */
export function seasonForChoice(choice: SeasonChoice): SeasonPayload | null {
  if (choice === 'auto' || choice === 'off') return null;
  return { name: choice, theme: choice };
}

/** Record the house's choice. The caller audits it; this only writes. */
export function setSeasonChoice(db: DB, choice: unknown, at: Date = new Date()): SeasonChoice {
  if (!isChoice(choice)) {
    throw badRequest(`the season is one of: ${SEASON_CHOICES.join(', ')}`);
  }
  db.query(
    `INSERT INTO house_season (id, choice, set_at) VALUES (1, ?, ?)
     ON CONFLICT(id) DO UPDATE SET choice = excluded.choice, set_at = excluded.set_at`,
  ).run(choice, at.toISOString());
  return choice;
}

function hasTable(db: DB): boolean {
  return db
    .query<{ name: string }, [string]>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?",
    )
    .get('house_season') !== null;
}
