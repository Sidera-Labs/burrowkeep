-- The indexes the module actually reads (a phase-1-4 audit finding).
--
-- The two declared in schema.sql never served a query the module runs:
-- `stories_by_era (era_year, created_at)` cannot serve the shelf's
-- `ORDER BY COALESCE(era_year, 9999), created_at DESC` because the ordering is
-- an expression, and `stories_by_teller` only helps the export.
--
-- What runs continuously is different: the wall reads the newest story and the
-- week every 45 s, the widget counts on every home load, the shelf sorts, and
-- `mayHearStory` looks up `voice_media_id` on every `/api/media/:id` fetch.
CREATE INDEX stories_by_created ON stories_items (created_at DESC);
CREATE INDEX stories_by_voice ON stories_items (voice_media_id);

-- Kept, because an install that already ran 001 has it and dropping an index is
-- a write the module does not need; the two above are what the reads use.
