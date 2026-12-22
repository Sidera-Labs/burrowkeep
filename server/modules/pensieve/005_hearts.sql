-- Hearts: the smallest per-person thing a family does about a photograph.
--
-- Shared content, per-person state (AGENTS.md §1): the photo is Immich's and
-- stays there; what the Burrow keeps is one row per (photo, person) — who has
-- loved it, and when. A count is always SUM over rows, never a mutable column,
-- so two people hearting at once can never lose one.
--
-- No foreign key on asset_id: the library is not in this database (Pensieve is
-- a read-only window on Immich), so a photo archived in Immich leaves a heart
-- behind. The reads join through the stored library, so a heart on a photo the
-- house no longer holds is never shown.
CREATE TABLE pensieve_hearts (
  asset_id TEXT NOT NULL,
  user_id  TEXT NOT NULL REFERENCES users(id),
  at       TEXT NOT NULL,
  PRIMARY KEY (asset_id, user_id)
);

CREATE INDEX pensieve_hearts_asset ON pensieve_hearts (asset_id);
