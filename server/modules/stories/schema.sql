-- Stories: a family's own words about the photographs.
--
-- Shared content, per-person state (AGENTS.md §1): a story belongs to the
-- household once it is told, and every row records which person told it. What
-- one person has listened to is hers alone, so it lives in stories_listened
-- keyed by (story, person), never as a column on the story.
--
-- An era is stored as a label AND a separate anchor year, never as a fake
-- capture date: `1950s` must never resurface as "N years ago today" on the
-- first of January (see shared/era.ts). Only an exact year may do that.
--
-- Voice notes and photo links arrive in later phases; `asset_id` is an Immich
-- UUID when a story is told about one picture, NULL when it stands alone.

CREATE TABLE stories_items (
  id         TEXT PRIMARY KEY,
  teller     TEXT NOT NULL REFERENCES users(id),
  title      TEXT NOT NULL,
  body_text  TEXT NOT NULL,
  era_label  TEXT,
  era_year   INTEGER,
  asset_id   TEXT,
  created_at TEXT NOT NULL,
  edited_at  TEXT,
  deleted_at TEXT
);

CREATE INDEX stories_by_teller ON stories_items (teller, created_at);
CREATE INDEX stories_by_era ON stories_items (era_year, created_at);

CREATE TABLE stories_listened (
  story_id   TEXT NOT NULL REFERENCES stories_items(id),
  user_id    TEXT NOT NULL REFERENCES users(id),
  listened_at TEXT NOT NULL,
  PRIMARY KEY (story_id, user_id)
);
