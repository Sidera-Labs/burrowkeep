# Keepsake → BurrowKeep integration report

Read-only analysis, 2026-12-10. Source: `Sidera-Labs/Keepsake` (HEAD `808bd38`). Target: `Sidera-Labs/burrowkeep` (HEAD `d7f74fd` "Initial public release"). At that commit BurrowKeep's files were identical to `Sidera-Labs/the-burrow` outside `.git`.

---

## 0. Top 5 to do first

Ranked by family value × ease. All five are **re-implementations of the idea**. Do not copy Keepsake code (see §1).

| # | Proposal | Home in BurrowKeep | Effort | Why first |
|---|---|---|---|---|
| 1 | **Photo stories.** "Who is this / about when / what do you remember", with an optional voice note, attached to a Pensieve (Immich) photo and shown in the wall memories viewer and on the portal. | `pensieve` as a new lane (`stories.ts`), beside `faces`, `front` and `motion` | M | Highest-value Keepsake idea (oral history over existing photos). The Burrow owns only small human data. Immich stays the record. |
| 2 | **Approximate-era dates** ("Early 1980s", "mid-70s") as a pure parser plus a chip picker. | Shared helper (`shared/` or `server/lib/`), used by #1 and #4 | S | Tiny, testable, needed by #1. Keepsake's version has an on-this-day bug, so build a better one (§3.2). |
| 3 | **Hearts on photos**: per-person reactions on Pensieve photos and stories. | `pensieve` (`pensieve_hearts`, keyed `(asset_id, user_id)`) | S | Fits the "shared content, per-person state" rule exactly. Cheap. Gives the kids an easy way to take part. |
| 4 | **Family voice memories / oral-history shelf**: longer recordings (up to about 5 min), no photo needed, browsable by person and era. | NEW module `stories` (working name), or an extension of the Owlery chest | M | Owlery voice letters cap at 60 s (`owlery/schema.sql`, `voice_seconds <= 60`) and are mail, not an archive. This fills the "Grandpa tells the farm story" gap. |
| 5 | **Easier view**: a per-device large-type, fewer-choices portal mode for grandparents and guests. | Core client (`client/src/`), with no server table | S–M | Grandparent guests already exist (`role='guest'`, `module_grants`). Stored in localStorage, so there is no export or restore impact. |

The next tier is curated wall slideshows (§3.6, L), opt-in transcription (§3.7, M) and on-this-day for stories (§3.8, S).

---

## 1. Licence check (decisive)

| Repo | Licence | Evidence |
|---|---|---|
| Keepsake | **GNU AGPL-3.0**, verbatim FSF text, 544 non-blank lines | Keepsake `LICENSE`. `package.json` has `"private": true` and no `license` field. |
| BurrowKeep | **MIT**, "Copyright (c) 2026 NetworkChuck" | `LICENSE`, `README.md:137-139` |

- **Copying Keepsake code into BurrowKeep is not compatible with BurrowKeep staying MIT.** Copied code makes a derivative work. Distributing it requires AGPL-3.0 for the combined work. AGPL §13 also obliges anyone who runs a modified version as a network service to offer its source to users. That conflicts with the MIT fork-and-customise model in `PROMPTS.md`.
- The reverse direction (MIT Burrow code into AGPL Keepsake) is permitted if the MIT notice is kept.
- **Relicensing escape hatch is uncertain.** Keepsake's git history has several contributors, some outside Sidera-Labs, and the repo has no CLA or copyright assignment. Sidera-Labs can relicense only code it holds copyright in, so get assignments or permission from contributors first.
- **Update (2026-12-21): Keepsake is now MIT.** PR #72 merged the MIT `LICENSE` into Keepsake `main`, and `package.json`, `mobile/package.json` and both lockfiles now declare `"license": "MIT"` (#73, #74). The table above records the state when this report was written. Reuse of Keepsake code is now governed by `docs/keepsake/MERGE-PLAN.md`, which supersedes the AGPL reasoning in this section. The contributor point above still stands: the relicence rests on the owner's statement that Sidera Labs holds the rights to all of Keepsake's code.
- **Recommendation: re-implement from behaviour and spec, not code.** Features and ideas are not copyrightable. Write fresh code in Burrow idioms (bun:sqlite, `BurrowModule`, Burrow tokens). Don't paste Keepsake source, regexes or component markup. This is not legal advice; confirm with counsel if Sidera-Labs plans to relicense.

---

## 2. Keepsake feature inventory and BurrowKeep coverage

"Stack-tied" means it depends on Next.js, Prisma/Postgres, Auth.js, S3/R2, Redis/BullMQ, Meilisearch, Resend, Sentry, Vercel or Expo. "Portable" means pure logic or UX.

| # | Keepsake feature | Behaviour | Data | Key files | Tied / portable | BurrowKeep today |
|---|---|---|---|---|---|---|
| K1 | Family spaces, roles, invites | Multi-space. Roles OWNER…GUEST. Email invite tokens, transfer ownership. | `FamilySpace`, `SpaceMembership`, `Invite` | `prisma/schema.prisma`, `pages/api/spaces/*`, `components/ShareSpaceDialog.tsx`, `components/views/FamilyView.tsx` | Tied (Auth.js, email) | **Covered differently.** Single household: `users.role` is admin/member/guest, `auth_kind` is password/pin, plus `module_grants` (`server/migrations/006_guests.sql`) and `server/lib/guests.ts`. Don't port. |
| K2 | Memories (photo story / voice / text / scan / slideshow types) | Composer with title, summary, quote, location, captured date, people, tags. Draft/published states. | `Memory`, `MemoryMedia`, `MemoryTag`, `Person`, `MemoryPerson` | `components/CreateMemoryModal.tsx`, `EditMemoryModal.tsx`, `pages/api/spaces/[spaceId]/memories/*` | Model portable; uploads tied (S3 presign) | **Gap.** Pensieve is a read-only Immich window. "Immich is the record; the Burrow holds exactly ONE durable thing of its own" (`server/modules/pensieve/schema.sql:1-9`). No family-authored memory store. → §3.1, §3.4 |
| K3 | Uploads and thumbnails | Presigned PUT to S3/R2, confirm step, `sharp` 320 px thumbnails | `MemoryMedia.storageKey/thumbnailKey` | `lib/storage.ts`, `pages/api/upload/*`, `lib/thumbnails.ts`, `components/MediaUploader.tsx` | Tied | **Partial.** Core content-addressed `media` table (`server/migrations/002_media.sql`). Image and audio only, magic-byte check (`server/media.ts:38`), 20 MB cap (`server/media.ts:71,93`). No video, no thumbnailing. |
| K4 | Voice memories | MediaRecorder state machine (permission → record → preview → save), up to 300 s, waveform | Audio `MemoryMedia` | `components/voice/VoiceRecorder.tsx`, `lib/hooks/use-voice-recorder.ts`, `components/easier/EasyRecordScreen.tsx` | Portable UX | **Partial.** Owlery voice letters, ≤60 s (`owlery/schema.sql`, `voice_media_id`, `voice_seconds`). Recorder in `client/src/screens/Owlery.tsx` (the only `MediaRecorder` use). Mail semantics; the per-person chest is `/chest` (`owlery/index.ts:1236`). → §3.4 |
| K5 | Heritage scanner + elder prompts + approximate dates | Wizard: intro → upload → review → prompts (Who? What year? What do you remember?) → save, grouped or separate. Era chips from 1940s. Optional voice note. | `Memory(type=SCAN)`, `approx:` tags, derived `capturedAt` | `pages/scan.tsx`, `components/scan/HeritagePrompts.tsx`, `lib/approx-date.ts` | Prompt and era logic portable; upload tied | **Gap.** No scans; Burrow cannot write to Immich (read-only key). Prompts and eras → §3.1, §3.2. Bulk scan → §3.9 (low rank). |
| K6 | Albums / slideshow builder | Ordered slides with captions, cover, intro/outro, auto-advance 3–15 s, drag reorder (@dnd-kit), full-screen play | `Album`, `AlbumMemory` | `pages/slideshow/index.tsx`, `pages/slideshow/[albumId].tsx` | UX portable; dnd-kit is a dependency | **Partial.** Wall memories viewer (`client/src/wall/memories/Memories.tsx`) and Daily Burrow front page (`client/src/wall/front/*`) play on-this-day sets only. No curated, captioned show. → §3.6 |
| K7 | Public share link for a slideshow | `/shared/[token]`, unauthenticated, revocable | `Album.shareToken` | `pages/shared/[token].tsx`, `pages/api/spaces/[spaceId]/albums/[albumId]/share.ts` | Tied to hosting | **Conflicts** with the LAN-only posture (AGENTS.md §3; panel routes 404 behind proxies). Don't port. |
| K8 | Play on TV (Chromecast CAF receiver, AirPlay) | Elder-friendly "Play on the TV" with fallbacks | none | `lib/play-on-tv.ts`, `lib/cast/*`, `lib/airplay.ts`, `components/slideshow/*`, `docs/cast-receiver.md` | Tied (Cast app ID, hosted HTTPS receiver) | **Covered differently.** `/panel` *is* the TV surface; open it in any TV browser. Don't port. |
| K9 | Comments and reactions | Comments (edit/delete own). Six-emoji reactions toggle (`lib/api.ts:118`). | `MemoryComment`, `MemoryReaction` | `components/MemoryEngagement.tsx`, `pages/api/spaces/[spaceId]/memories/[memoryId]/{comments,reactions}*` | Portable | **Gap** on photos. Music has household hearts (`music_hearts`), which is the same idea for tracks. → §3.3 |
| K10 | On-this-day resurfacing | Month/day match, timezone-aware, "N years ago today" | Query on `capturedAt ?? createdAt` | `lib/on-this-day.ts`, `pages/api/spaces/[spaceId]/on-this-day.ts` | Portable | **Covered** for photos: Pensieve `/today`, `/today/:year` (`pensieve/index.ts`), the wall photo card and the Daily Burrow. Extend to stories only → §3.8. |
| K11 | Timeline by year | Memories grouped by year | none | `components/views/TimelineView.tsx` | Portable | **Covered** for photos: Pensieve `/years`, `/year/:year` year rail. |
| K12 | Search | Meilisearch fuzzy, else ILIKE with weighted ranking (title 10, tag 8/5, person 6, quote 3, summary 2, location 1) | — | `lib/meilisearch.ts`, `lib/memory-search.ts:26-38` | Meili tied; ranking idea portable | **Covered** for photos via Immich smart search (Pensieve `/search`). New Burrow-owned text should use SQLite FTS5 (§3.1, §3.4). |
| K13 | Soft-delete with 30-day undo | Delete is reversible for 30 days; retention sweep purges | `Memory.isDeleted/deletedAt` | `lib/memory-retention.ts`, `lib/retention-sweep.ts`, `components/DeletedMemoriesArchive.tsx` | Portable | **Partial, per module.** Note board keeps one cleared sheet for Undo (`owlery/004_note.sql`); Remembrall has a today-only undo (`scriptorium_undo`); Calendar has a voice Undo window. Apply only inside new modules (§3.4); no generic port. |
| K14 | In-app notifications (+ email) | Bell, kinds INVITE_*, MEMBER_*, MEMORY_*; mark read | `Notification` | `lib/notifications.ts`, `components/NotificationsBell.tsx`, `pages/api/notifications/*` | Email tied (Resend) | **Partial.** The Perch (`server/perch.ts`) is a derived bell over modules. Only state is `bell_seen` (`server/migrations/003_bell.sql`). Add a channel for new stories (§3.4); no email. |
| K15 | Activity feed from audit log | Humanised admin feed | `AuditLog` | `components/ActivityFeed.tsx`, `pages/api/spaces/[spaceId]/activity.ts` | Portable | **Partial.** `audit_log` plus a grown-ups-only `/api/audit` (`test/burrow.test.ts:348-351`). A humanised Keeper view is a nicety (§3.10). |
| K16 | Story drafts | Assemble TEXT memories into ordered scenes with captions; DRAFT → IN_REVIEW → PUBLISHED | `StoryDraft.scenes` JSON | `components/views/StoriesView.tsx`, `components/easier/EasyStoriesScreen.tsx`, `lib/validators/story-draft.ts`, `lib/story-draft-access.ts` | Portable | **Gap.** Phase 2 of §3.4 (L). Low priority. |
| K17 | AI enrichment | Whisper transcription, GPT caption and tag suggestions, OCR of scans; job table and polling; stub when no key | `EnrichmentJob` | `lib/openai.ts`, `lib/jobs.ts`, `lib/jobs-runner.ts`, `lib/queue.ts`, `docs/ai-architecture.md` | Queue tied (Redis/BullMQ); prompts portable | **Partial.** `server/ai.ts` has Anthropic/OpenAI/Gemini `requestStructured` (`:461`), `requestImage`, `requestQuestions`, all optional and admin-triggered. **No speech-to-text.** Vestigial `school_narrations` STT types exist (`client/src/api.ts:945-968`, `server/media.ts:229`) with no registered module. → §3.7 |
| K18 | Face recognition (BIPA consent, Rekognition) | Off by default; consent records; 3-year retention | `FaceRecognitionConsent` | `lib/face-recognition.ts`, `docs/face-recognition-bipa.md` | Tied (AWS) | **Covered differently.** Faces come from the household's own Immich; Burrow stores only the mapping (`pensieve_faces`, `pensieve_people`). Don't port. |
| K19 | Easier view (elder mode) | localStorage toggle; big one-purpose screens (upload, scan, record, stories, find) | localStorage | `lib/easier-view.ts`, `components/easier/*`, `docs/accessibility.md` | Portable | **Gap** on the portal. The wall already meets 64 px targets and 20 px text (AGENTS.md §3). → §3.5 |
| K20 | Accessibility baseline | Focus-visible ring, reduced motion, `prefers-contrast`, skip link, focus traps, axe tests | — | `docs/accessibility.md`, `tests/a11y/axe.test.tsx`, `lib/hooks/use-focus-trap.ts` | Portable | Not audited here. An axe sweep of the Burrow portal is a sensible add-on to §3.5. |
| K21 | Per-user GDPR export and account delete | JSON dump with 24 h presigned URLs; delete account | — | `lib/account-export.ts`, `lib/account-delete.ts` | Tied (S3, hosted SaaS duties) | **Covered differently.** Whole-household Markdown/JSON export, restore drill, round trip (`server/export.ts`, `server/restore-drill.ts`). Don't port. |
| K22 | Mobile app (Expo) with bearer JWT | Feed, detail, search, on-this-day, photo and voice capture | — | `mobile/`, `lib/bearer-token.ts`, `docs/api-contracts.md` | Tied (Expo, JWT) | **Covered differently.** Responsive portal (`/` at 390×844); `agent_tokens` for automation. Don't port. |
| K23 | Ops platform | Redis rate limits, nonce CSP, CSRF, Sentry, `npm audit` gate, Docker/Vercel deploy, DB runbooks | — | `lib/rate-limit*.ts`, `lib/csp.ts`, `lib/csrf.ts`, `lib/sentry.ts`, `proxy.ts`, `docs/deployment.md` | Tied | **Covered differently.** `login_attempts`, LAN nets fence, snapshots. Don't port. |
| K24 | Recurring memories (memory of the week, year in review, anniversary recaps) | Product plan only | — | `public/product-plan.md:305-311` | Not implemented | Nothing to borrow. Daily Burrow could host it later. |

---

## 3. Proposed integrations (ranked)

Every item below follows the AGENTS.md §2 checklist. Every mutating handler calls `audit(db, …)`. Bodies go through `ctx.body`. Media goes through `classifyMedia`. New UI screens get an HTML mockup first (AGENTS.md §4).

### Cross-cutting constraints found (read before any proposal)

1. **Media references are hard-coded in core.** `referencedMedia()` (`server/media.ts:175-245`) names each module's media columns explicitly (scriptorium, school, owlery). Any new module or lane that keeps audio or images **must add its table there**. Otherwise the export skips the bytes and the media sweep may orphan or discard them. This file is **not** on the AGENTS.md §2 checklist; add it as an explicit task.
2. **Media kinds are image and audio only.** `media.kind CHECK (kind IN ('image','audio'))` (`server/migrations/002_media.sql`). The 20 MB cap is at `server/media.ts:71`. Video would need a core table rebuild (SQLite cannot widen a CHECK; see the `006_guests.sql` pattern), a WebM/MP4 sniff, and an export-size policy. Keep video out of scope.
3. **Exports travel through git.** `server/export.ts:160` ("a dev checkout pulls the VM's nightly export via git"). Durable family photos (full-resolution scans) in the Burrow would bloat that repository. This is why proposals reference Immich asset ids rather than storing photos.
4. **The wall home board is full.** `WALL_CARDS` fills 1920×1080 (`client/src/wall/home/places.ts:126-134`). `WallView` is a closed union (`client/src/wall/contract.ts:20`). New wall surfaces must live inside the memories viewer or front page, or add a `WallView`, which is a contract change with its own tests.
5. **Pensieve is family-only.** It is in `FAMILY_ONLY_MODULES` (`server/auth.ts:68`). Guests (grandparents) cannot see Pensieve today. If grandparents should tell photo stories, that rule must change deliberately and explicitly. A new `stories` module can choose its own setting.
6. **Pensieve already has a lane seam pattern** (`server/lib/lane-seams.ts`; `faces`, `front` and `motion` in `pensieve/index.ts`). A lane adds migrations, routes, panel fields and export files only when `READY`. This is the lowest-friction way to grow Pensieve.

### 3.1 Photo stories on Immich photos (rank 1, M)

- **Behaviour.** On a Pensieve photo (portal person/year/search pages and the wall memories viewer), "Tell the story" asks three things: who is in it (free text plus family chips), about when (exact date or approximate era, §3.2), and what you remember. An optional voice note follows. Several family members can each add their own telling: shared content, one row per teller. The wall shows the story under the gallery label and offers a ≥64 px play button for the voice note.
- **Data.**
  - `pensieve_stories(id, asset_id CHECK uuid, author REFERENCES users, who_text, era_label NULL, era_year NULL, remember_text, voice_media_id NULL REFERENCES media, created_at, edited_at)`.
  - `asset_id` is the Immich UUID, with the same CHECK as `pensieve_faces.person_id` (`pensieve/002_faces.sql`).
  - Durable. Exported as `pensieve/stories.md`, readable without the app (photo id, Immich-visible date, teller, text), plus `media/<sha>.ext` for voice.
- **Touches.**
  - New `server/modules/pensieve/stories.ts` lane (MIGRATIONS, ROUTES, export, restore, panel field), wired through `laneList` and `laneFiles` in `pensieve/index.ts`.
  - `server/media.ts` `referencedMedia` (constraint 1).
  - No new module, so no `MODULES`, `KEEPER_SCOPES`, `admin.ts` or `nav.ts` changes. Existing `pensieve:read` and `pensieve:write` scopes apply. Editing or deleting another person's story should require a parent (reuse `requireParent`).
  - Client: `client/src/api.ts` types, `client/src/screens/Pensieve.tsx` and `PensieveHome.tsx`, `client/src/wall/memories/Memories.tsx` and `model.ts`. Optionally the front page headline (`client/src/wall/front/*`).
  - Wall: read-only display needs no new `WALL_BLOCK_PLACES`. Wall *recording* would be a wall write and must sit behind `BURROW_WALL_NETS` plus a PIN wall session. Recommend phone/portal-only writes in v1.
  - `server/restore-drill.ts`: nothing transient, so no `NOT_IN_THE_EXPORT` entry.
- **Risks.**
  - An Immich asset deleted or archived after a story was written leaves an orphan. Keep the story and show "photo no longer in the library"; never delete family words automatically.
  - Demo mode: demo photos are in-memory (`server/demo/index.ts:79`), and stories against demo asset ids must not be written durably (AGENTS.md §1 hard rule). Either disable writes in demo or keep demo stories in memory.
  - Family-only gate (constraint 5).
  - Wall text budget: story text must be clamped to fit the gallery label box with no scroll (AGENTS.md §3).

### 3.2 Approximate-era dates (rank 2, S)

- **Behaviour.** Accept "1985", "1980s", "Early 1980s", "mid-70s", "the late 60s". Show era chips. Store a label and a sortable year anchor.
- **Design correction versus Keepsake.** Keepsake writes an approximate date into `capturedAt` as `YYYY-01-01` (`lib/approx-date.ts`), and its on-this-day query matches on `COALESCE(capturedAt, createdAt)` month/day (`pages/api/spaces/[spaceId]/on-this-day.ts:40-41`). Every era-dated scan therefore resurfaces as "N years ago today" on **1 January**.
  - Store `era_label` and `era_year` separately from any exact date.
  - Exclude era-only rows from on-this-day.
  - Use a 2-digit-decade rule that does not depend on `new Date()` at parse time, so the export stays deterministic.
- **Touches.** A pure module (e.g. `shared/era.ts`) plus a test file, and a small chip picker component using Burrow tokens: `--ink*` on cards, `--on-*` on the ground, no hex values, no background transitions (AGENTS.md §5).
- **Risks.** Locale wording. Keep the parser English-only and strict; reject rather than guess.

### 3.3 Hearts on photos and stories (rank 3, S)

- **Behaviour.** One heart per person per photo or story; the count and who hearted it show on the portal. Keepsake's six-emoji set is optional. A single heart matches Music's `music_hearts` and is simpler for kids.
- **Data.** `pensieve_hearts(asset_id, user_id, at, PRIMARY KEY(asset_id, user_id))`. This is per-person interaction state, the canonical Burrow pattern. Durable, exported as `pensieve/hearts.json`. Alternatively classify it as non-family-content with a reason in `NOT_IN_THE_EXPORT`, but exporting is the honest default.
- **Touches.** Same lane approach as §3.1, or the same lane. Client: Pensieve screens; read-only count on the wall memories viewer.
- **Risks.**
  - A heart from the wall needs identity, which the wall lacks. Keep hearts portal-only, or gate them behind a PIN wall session (as Tasks does).
  - Guests are masked through `server/lib/guests.ts`; reuse `maskGuest` when listing who hearted.

### 3.4 Family voice memories / oral-history shelf (rank 4, M; story drafts are an L phase 2)

- **Behaviour.** "Record a memory" saves a voice recording of up to about 5 min, with title, teller, era (§3.2) and optional typed text. It can optionally link to one or more Pensieve asset ids. The shelf is browsable by person and decade and searchable with SQLite FTS5 over title and text. Deletion goes to a 30-day "Undo delete" bin (Keepsake K13 idea), purged by `start()`.
- **Placement options.**
  - (a) NEW module `stories`: a clean contract and its own family/guest decision.
  - (b) Extend the Owlery: reuse its recorder and the `audience='everyone'` letter, but letters have private-read semantics and a 60 s CHECK.
  - Recommend (a).
- **Data.**
  - `stories_items(id, teller, title, body_text, era_label, era_year, voice_media_id, seconds CHECK <= 300, created_at, deleted_at NULL)`.
  - `stories_links(story_id, asset_id)`.
  - Optional per-person `stories_listened(story_id, user_id, at)`.
  - Durable: `stories/stories.md` plus media.
  - The FTS5 shadow tables are derived. List them in `NOT_IN_THE_EXPORT` ("derived index, rebuilt from stories_items at boot"), or exclude them from the restore-drill table scan; check how `restore-drill.ts:100` enumerates `sqlite_master`, since FTS5 creates several shadow tables.
- **Touches (full AGENTS.md §2 list).**
  - `server/modules/stories/index.ts` plus SQL.
  - `server/modules/index.ts` `MODULES`.
  - `server/auth.ts`: add `'stories:keeper'` to `KEEPER_SCOPES`. Decide whether it goes in `FAMILY_ONLY_MODULES`; leaving it out lets grandparent guests contribute, which is the point of the feature.
  - `server/admin.ts` `scopeOptions` label.
  - `client/src/nav.ts`: add `/stories` to the "Together" group and an icon in `NAV_ICON`.
  - `client/src/api.ts`, `App.tsx`, `screens/Home.tsx` widget.
  - `server/media.ts` `referencedMedia`.
  - `server/perch.ts`: a new `stories` channel; `markSeen` must accept it.
  - Wall: none in v1. Later, a story of the day on the Daily Burrow (front page) needs no new `WallView`.
- **Recorder.** Extract the Owlery's `MediaRecorder` code into a shared hook rather than writing a third copy. Mind Safari/iPad `audio/mp4` and the brand-trim fix noted in `server/media.ts` ("bit Leo's iPad").
- **Risks.**
  - About 5 min of Opus/AAC is roughly 2–5 MB, under the 20 MB cap. Export size grows in git (constraint 3), but audio is modest.
  - Raising per-item length is a product decision; keep a hard CHECK.
- **Phase 2 (L): story drafts (K16).** Order several stories and photos into a captioned "chapter". Defer.

### 3.5 Easier view for grandparents and guests (rank 5, S–M)

- **Behaviour.** A toggle on Profile (per device, localStorage, like Keepsake `lib/easier-view.ts`) that:
  - raises the base font size,
  - enlarges targets to ≥64 px (the wall's figure; Keepsake uses 60 px in `lib/play-on-tv.ts`),
  - collapses navigation to 3–4 big actions (Photos, Record a memory, Letters, Calendar).
- **Touches.** Client only: `client/src/screens/Profile.tsx`, the app shell (`family-shell.css`), and an `[data-easier]` attribute.
  - No server, export or restore impact.
  - Must use tokens only and avoid background transitions across `[data-*]` swaps (AGENTS.md §5.2). Use `overflow-x: clip` and `100dvh` (§5.6).
- **Risks.** CSS regression across all screens. Mockup first at 390×844 and 1280×800 (AGENTS.md §4). Optionally add axe tests (K20) at the same time.

### 3.6 Curated wall slideshows ("Shows") (rank 6, L)

- **Behaviour.** A parent builds a show from Pensieve photos: order, per-slide caption, intro and outro cards, and auto-advance of 3–15 s (Keepsake K6). The wall plays it as a layer like the memories viewer: family movie night, holiday throwback, a birthday reel tied to a Calendar countdown.
- **Data.** `pensieve_shows(id, title, intro, outro, advance_ms CHECK 3000..15000, created_by, created_at)` and `pensieve_show_slides(show_id, seq, asset_id, caption)`. Immich ids only. Durable: `pensieve/shows.md`.
- **Touches.**
  - Pensieve lane.
  - A wall read in `panelApi` (GET, behind `BURROW_WALL_NETS` like the memories read).
  - A new `WallView` value (`'show'`) in `client/src/wall/contract.ts:20`, plus `WALL_BLOCK_PLACES.pensieve`, the idle-return and reload rules (`client/src/wall/reload-rule.ts`), and a launcher. The dock has only three doors, so launch from the photo card or front page rather than adding a door.
  - Portal editor with touch-friendly reorder: up/down buttons (no new dependency needed). Keepsake uses `@dnd-kit`; BurrowKeep's dependency list is deliberately tiny (`package.json`).
- **Risks.**
  - Wall contract tests and the no-scroll budget.
  - Immich assets disappearing mid-show.
  - Interaction with the night rest hours (`pensieve_front`).

### 3.7 Opt-in voice transcription (rank 7, M)

- **Behaviour.** A parent presses "Transcribe" on a story or voice letter. The text is stored beside the audio, is editable, and becomes searchable (§3.4 FTS).
- **Touches.**
  - Add an STT call to `server/ai.ts`. The provider registry exists (`AI_PROVIDERS`, `setAiFetch` for tests). Add an audio path with the same opt-in env keys.
  - Update the README privacy table, since this is a new outbound destination.
  - Run it in the request with a timeout (`server/lib/request-timeout.ts`) or a tiny in-process queue in `start()`. No Redis.
  - The vestigial `school_narrations` / `stt_*` types (`client/src/api.ts:945-968`) suggest prior STT work in a private lane. Check whether that code exists elsewhere before writing new code.
- **Risks.**
  - Privacy: elders' voices leave the house. It must be off by default, admin-triggered and visibly labelled, like the existing AI rules. Zero network calls in default mode (`README.md` privacy section).
  - A local Whisper option (whisper.cpp on a Pi 5) is slower but keeps data in the house; worth offering.

### 3.8 On-this-day for stories (rank 8, S, after 3.1 / 3.4)

- Add stories whose **exact** date matches today to Pensieve's today view and the Daily Burrow ("Grandma told this story 3 years ago today"). Era-only rows are excluded (§3.2).
- Cross-module read: Pensieve reading `stories_items` the way Perch reads `owlery_letters`. Guard with a table-exists check so removing either module stays clean (ISC-42).

### 3.9 Heritage scan intake (rank 9, L; probably skip)

- Bulk upload of scanned prints with batch metadata (Keepsake K5). In BurrowKeep the photo record is Immich.
- Options:
  - (a) Use an Immich upload API key, which changes Pensieve from read-only to read-write. That is a security and posture change; `pensieve/index.ts` documents the key as header-only and read-only.
  - (b) Store scans in Burrow `media`, which runs into constraints 2 and 3.
- **Recommendation:** document "scan with the Immich app, then tell the story in the Burrow (§3.1)" instead.

### 3.10 Humanised activity feed for Keepers (rank 10, S, low value)

- Map `audit_log` actions to plain sentences on `/admin`. It must respect guest masking (`server/lib/guests.ts`) and stay grown-ups-only (`test/burrow.test.ts:348-351`).

### Rejected as duplicates (already fully covered)

- Spaced repetition: Keepsake has none. The Remembrall (`scriptorium`, FSRS-6.0, Anki-style) has no Keepsake counterpart, so there is no overlap.
- On-this-day for photos, year timeline, photo search, face/person mapping, household export and restore, per-household roles: all already in BurrowKeep (see K10, K11, K12, K18, K21, K1).

---

## 4. Do NOT port (Keepsake-specific)

| Item | Why |
|---|---|
| Auth.js sessions, signup, email verification, password reset, bearer JWT (`auth.ts`, `lib/bearer-token.ts`, `pages/api/auth/*`) | Burrow has its own users, sessions, PINs and agent tokens; no email infrastructure on a LAN appliance. |
| Multi-space model, email invites, ownership transfer (K1) | Burrow is one household by design. Guests plus `module_grants` cover visiting relatives. |
| Prisma/Postgres, S3/R2 presigned uploads, `sharp` thumbnails, Meilisearch, Redis/BullMQ, Resend, Sentry, Vercel config | Violate "starts in 30 seconds, zero keys, single SQLite file, runs on a Pi". `sharp` native binaries are an extra Pi and Docker burden. |
| Public share tokens (`/shared/[token]`) | Breaks the LAN-only wall security model (AGENTS.md §3) and the zero-outbound default. |
| Chromecast CAF receiver and AirPlay bridge | Needs a registered Cast app ID and a hosted HTTPS receiver; the Burrow wall is already a browser on the TV. |
| AWS Rekognition face recognition and BIPA consent store | Burrow delegates faces to the family's own Immich; storing biometrics would add legal exposure for nothing. |
| Per-user GDPR export and account deletion | SaaS compliance features; Burrow's household export and restore drill already exceed them for a self-hosted family. |
| Expo mobile app | The Burrow portal is responsive; a native app adds a store, signing and token lifecycle. |
| Nonce CSP, CSRF and rate-limit modules as code | Burrow has its own security model; re-evaluate ideas only through `SECURITY.md`, not by copying. |
| `next dev` AGENTS.md block | Next.js-specific. |

---

## 5. Things I could not verify

- I did not run either app or any test or verification command (the task was read-only). Effort estimates come from reading code.
- I did not read in full `pages/scan.tsx` (837 lines), the slideshow editor (664), `lib/api.ts` (762), or BurrowKeep's `scriptorium/index.ts` (3869) and `owlery/index.ts` (1366). Conclusions about them come from headers, routes and schemas.
- I did not check whether `restore-drill.ts` table enumeration handles FTS5 shadow tables. Confirm before choosing FTS5 in §3.4.
- The origin of the `school_narrations` / STT references in BurrowKeep is unknown; no module registers that table.
- Copyright ownership of individual Keepsake commits: only author names and emails from `git log` were inspected; no CLA or assignment file exists in the repo.
