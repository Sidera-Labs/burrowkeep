# BurrowKeep — how the two projects become one

Status: decision, 2026-12-21. Supersedes the "proposals" section of
[`KEEPSAKE-INTEGRATION.md`](./KEEPSAKE-INTEGRATION.md) where they disagree; that
report remains the feature inventory and the licence record.

## 1. The decision: one process, one database, one wall

**BurrowKeep is The Burrow, with four of Keepsake's ideas rebuilt inside it.**
Keepsake is not deployed next to it, not vendored, and not iframed.

Why, in order of how decisive each reason is:

1. **Licence — resolved.** Keepsake was AGPL-3.0, which made any copied code
   AGPL and obliged anyone running it as a network service to publish their
   modified source. That is no longer true: PR #72 ("chore: relicense Keepsake
   under MIT") was **merged on 2026-12-21** (`3b8f791`), and `package.json` now
   declares `"license": "MIT"` (`85acead`). GitHub reports the repo's licence as
   MIT. **Code reuse is permitted from here on**, under the merged terms:
   `Copyright (c) 2026 Sidera Labs and Keepsake contributors`.
   Two caveats carried over from the PR: individual contributor consent was not
   recorded commit by commit, and copies distributed before the merge remain
   AGPL-3.0. Neither affects a fresh port into this repository.
   **This does not change the plan, and the reason is now the stack, not the
   licence** — see 2. Where a Keepsake file is pure logic with no Next.js,
   Prisma, S3, Meili or Redis in it (the era parser, the heritage prompt copy,
   the search ranking weights), read it and port the behaviour directly rather
   than reinventing it; where it is welded to the SaaS stack, re-implement.
2. **Ops budget.** Keepsake's runtime is Next.js + Prisma/Postgres + S3/R2 +
   Meilisearch + Redis/BullMQ + Auth.js + Resend + Sentry, plus an Expo app.
   BurrowKeep is one Bun process and one SQLite file that starts in 30 seconds
   with zero keys on a Pi. Running both means two databases, two auth models,
   two backup stories, two security postures, and a reverse proxy — on the
   kitchen appliance. That is the opposite of the pitch.
3. **The wall is the product.** The thing replacing a Skylight is `/panel` at
   1920×1080. It already owns the calendar, chores, coins, dinner, notes, map
   and photos. Keepsake has no wall; its UI is a desktop SaaS portal. Making
   stories native to the wall is the merge — not making the wall a browser
   inside another app.

## 2. What Keepsake actually contributes

Keepsake's distinctive idea is **family-authored memory**: a photo or a voice
recording plus *who, about when, and what you remember*, kept as oral history
rather than as a photo library. The Burrow's Pensieve is a read-only window on
Immich — it has no place to put a family's own words. That gap is worth closing.

| Keepsake feature | BurrowKeep home | Phase |
|---|---|---|
| K2 Memories (photo story / voice / text / scan) | new **`stories`** module | 2 |
| K4 Voice memories (≤ 300 s, waveform) | `stories`, reusing one extracted recorder hook | 3 |
| K5 Heritage prompts + approximate eras | `stories` wizard; **`shared/era.ts`** | 1–2 |
| K9 Hearts / comments on memories | `pensieve` lane: `pensieve_hearts` | 5 |
| K19 Easier view (elder mode) | portal shell, `[data-easier]`, localStorage | 5 |
| K6 Curated slideshow ("Shows") | wall layer over Pensieve photos | later |

Rejected outright — the reasoning is now purely about the appliance, not the
licence (see §4 of the integration report for the per-feature detail):
multi-space + email invites, S3 presigned uploads, `sharp` thumbnails,
Meilisearch, Redis queues, AWS Rekognition/BIPA, public share tokens,
Chromecast CAF / AirPlay receivers, the Expo app, and per-user GDPR export —
the last is already exceeded by the household export + restore drill.

## 3. Where it lives on the wall (the board is full)

`WALL_CARDS` fills 1920×1080 (`client/src/wall/home/places.ts`), and card
geometry is pinned by `test/wall-beats-places.test.ts`. So stories do **not**
get a new card. They ride three existing surfaces:

1. **The photo card's foot** — a story strip: `Grandma Ruth · Early 1960s` then
   the first line clamped to the label box, and a ≥ 64 px play button when the
   story has a voice note. Absent story → the card draws exactly what it draws
   today (the lane is off, §4).
2. **The Daily Burrow** (idle front page, `client/src/wall/front/*`) — a
   "Told this week" headline, same masthead grammar as "On This Day".
3. **The portal** — `/stories` shelf (by person, by decade) and the record
   screen. Writes are portal/phone only in v1: the wall has no identity, and a
   wall write would have to sit behind `BURROW_WALL_NETS` plus a PIN session.

The dock keeps its three doors plus PAT. A fourth door would break the
approved stage geometry; stories are reached from the photo card and the nav.

## 4. Data model (one SQLite file, export-ready)

```sql
-- shared content, per-person state (AGENTS.md §1)
CREATE TABLE stories_items (
  id TEXT PRIMARY KEY,
  teller TEXT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  body_text TEXT NOT NULL,
  era_label TEXT,                          -- "Early 1960s"; NULL when unknown
  era_year INTEGER,                        -- sortable anchor, never a fake date
  voice_media_id TEXT REFERENCES media(id),
  seconds INTEGER CHECK (seconds IS NULL OR (seconds > 0 AND seconds <= 300)),
  created_at TEXT NOT NULL,
  edited_at TEXT,
  deleted_at TEXT                          -- 30-day undo, swept in start()
);
CREATE TABLE stories_links (story_id TEXT NOT NULL REFERENCES stories_items(id),
                            asset_id TEXT NOT NULL,              -- Immich UUID
                            PRIMARY KEY (story_id, asset_id));
CREATE TABLE stories_listened (story_id TEXT NOT NULL REFERENCES stories_items(id),
                               user_id TEXT NOT NULL REFERENCES users(id),
                               listened_at TEXT NOT NULL,
                               PRIMARY KEY (story_id, user_id));
```

The era fix is deliberate: Keepsake writes an approximate date into
`capturedAt` as `YYYY-01-01`, so every era-dated memory resurfaces as "N years
ago today" on 1 January. Here the label and the anchor year are separate
columns, era-only rows are **excluded** from on-this-day, and the parser is
pure (`shared/era.ts`, phase 1) so the export stays deterministic.

**Phase 4 landed as built:** `panel()` in the stories module serves the newest
telling plus the week (cut at a word, 96 characters); the photo card draws a
seal inside its own box (`client/src/wall/home/story-seal.css`), so a day with
no story renders byte-identically to the card that shipped; The Daily Burrow
prints up to three tellings in its side column. The block is read-only and
carries no person, and a tap on the seal belongs to the card's control, never
to a new target.

The wall mockup for phases 4 lives at
[`wall-stories-mockup.html`](./wall-stories-mockup.html) — four 1920×1080 stages:
the home board with the story seal on the photo card, the story layer it opens,
the Daily Burrow's "Told this week", and the composer with its era chips.

## 5. Phases and gates

| Phase | Work | Gate |
|---|---|---|
| 0 ✅ | Integration report, licence record, theme groundwork | — |
| 1 ✅ | `shared/era.ts` + `test/era.test.ts` | `bun test test/era.test.ts` |
| 2 ✅ | `stories` module, text-first: schema, routes, portal shelf + composer, home widget, export/restore, nav, keeper scope | `bunx tsc --noEmit`, `bun test test/stories.test.ts`, `bun run build` |
| 3 ✅ | Voice notes: `stories/002_voice.sql`, a voice validator (1–300 s, audio, ≤5 MB), `referencedMedia()` entry, a **media-door gate** (`mayHearStory`), one shared `useVoiceNote` hook, playback on the shelf | `bun test test/stories.test.ts test/media-door.test.ts`, round trip with audio, `bun run build` |
| — | **One recorder, resolved.** `client/src/voice-recorder.ts` holds the lifecycle machine (a take's generation, so a stale stop can never upload over the take that replaced it) and `useVoiceNote` is the only recorder in the app: the Owlery asks for `maxSeconds: 60`, a story for 300, and both share the microphone, MIME choice, upload and unmount cleanup. The Owlery's inline copy is gone; its unit tests followed the helpers to the new module.
| — | **Landed in phase 2:** `server/modules/stories/{schema.sql,index.ts}`, `client/src/screens/{Stories.tsx,stories.css}`, `api.ts` types and calls, the `/stories` route in `App.tsx`, the door in `nav.ts` (Together), `stories:keeper` in `auth.ts` and its label in `admin.ts`, `test/stories.test.ts` (11 cases). Text and eras only; no voice, no wall surface yet. |
| 4 ✅ | Wall: the story seal on the photo card, and "Told this week" on The Daily Burrow — read-only and identity-free, drawn only when a story exists | `bun test test/wall-photo.test.ts test/wall-front-page.test.tsx test/wall-beats-places.test.ts test/wall-network.test.ts` (geometry, no outside host, 20 px text) |
| 5 | Hearts, Easier view, on-this-day for stories | axe sweep, restore drill |

Every phase runs the repo's standing gates: `bunx tsc --noEmit`, `bun test`,
`bun run verify-custom`, and `bun run roundtrip` (export → restore → export is
byte-identical). Every mutating handler calls `audit()`; bodies go through
`ctx.body`; media through `classifyMedia`.

## 6. Existing content

Keepsake has no production dataset in the repo (seed data only). If a
`Sidera-Labs` deployment does hold live rows, the migration is a one-off script:
read its JSON account export, map `Memory → stories_items`/`stories_links`, keep
Immich asset ids as-is where the photo exists in the household's Immich, and
import era tags through `parseEra` rather than trusting `capturedAt`.

## 7. The sentence for the video

A Skylight shows the week. BurrowKeep shows the week **and** who is in the
photograph, what year it was, and what Grandma remembers about it — on the wall,
in the kitchen, with no subscription and nothing leaving the house.