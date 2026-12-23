-- The house's chosen season, set by a Keeper (season contract, shared/christmas.ts).
--
-- One row or none: none means 'auto', the behaviour every install had before this
-- table existed. The choice is deliberately NOT constrained by a CHECK: a season is a
-- word in the code (`SEASON_CHOICES`), and a new theme must not need a migration to be
-- selectable. `server/seasons.ts` validates against that list on write and ignores a
-- value it no longer recognises on read.
CREATE TABLE IF NOT EXISTS house_season (
  id      INTEGER PRIMARY KEY CHECK (id = 1),
  choice  TEXT NOT NULL,
  set_at  TEXT NOT NULL
);
