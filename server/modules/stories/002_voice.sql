-- Phase 3: a story may also be HEARD.
--
-- The recording is a `media` row like every other sound in the house
-- (content-addressed, magic-byte checked, 5 MB cap, swept when unreferenced).
-- What lives here is only the reference and the length the teller actually
-- spoke, so the shelf can show 2:41 without loading the file.
--
-- SQLite cannot add a CHECK with ALTER TABLE, so the 1..300 s bound is enforced
-- in the route (`voice()` in index.ts) exactly as the Owlery enforces its 60 s
-- bound, and the export refuses a row outside it on restore.
ALTER TABLE stories_items ADD COLUMN voice_media_id TEXT;
ALTER TABLE stories_items ADD COLUMN seconds INTEGER;
