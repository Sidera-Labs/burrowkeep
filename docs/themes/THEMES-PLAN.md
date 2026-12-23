# BurrowKeep: seasonal and scheduled colour themes, implementation plan

Repo `Sidera-Labs/burrowkeep`, branch `kol/friendly-shannon-q9hvzc`, HEAD `9e4bbd3`. Written 2026-12-10 (a Thursday in December). This is a plan only. Nothing in the repository has been changed.

---

## 1. What is being built, and what is out of scope

### Built

A date-driven house theme. Every viewer (portal, sign-in page, kitchen wall) is painted from one rule table, evaluated on the **house day** in `BURROW_TZ`:

| Priority | When | Theme (`data-theme`) | Status |
|---|---|---|---|
| 1 | Every Sunday | `christ` (new block) | fixed by the user |
| (switch) | 25 December when it falls on a Sunday | `christmas` or `christ` | **open question Q1** |
| 2 | December | `christmas` (existing block, Fireside look) | fixed |
| 3 | October | `peanuts` (new block) | fixed |
| 4 | July | `usa` (new block) | fixed |
| 5 | otherwise | `base` (Harry Potter default, untouched) | fixed |
| none | `superhero`, `pickles` (new blocks) | selectable by adding a rule, no code change | rotation is **open question Q2** |
| none | `halloween` (existing block) | stays in tokens, not scheduled | fixed |

Plus:
- Five new `:root[data-theme="…"]` blocks in `design/tokens.css` that have the same shape as the existing blocks (`christ`, `peanuts`, `usa`, `superhero`, `pickles`). They change colour and ornament only.
- A rule engine that is a pure function of (house day, weekday, rules). A JSON rule table holds the rules. A family can override it locally without changing code.
- The client accepts any known theme word. The always-on wall repaints when the theme changes, which it does not do today (see 2.5).
- A copyright guard: a family art folder that git ignores, plus a test that proves it is ignored.
- Validation in `bun run verify-custom`, tests, and visual checks at 1920×1080 and 390×844 (deviceScaleFactor 2).

### Out of scope (each needs its own approval)
- Any override UI, such as "pick a theme for today" on the wall or the portal. It would be a new control, so it needs the mockup gate (AGENTS.md §4), 64 px targets, 20 px text, a route with `audit()` and `ctx.body`, and probably a durable table with export and restore. It is not part of this change.
- Per-viewer Christmas looks (Evergreen or Gingerbread chosen per person). `LOOKS` exists in `shared/christmas.ts`, but no route or module picks one. December gets `christmas` (Fireside) for everyone.
- Serving family character art. This change only reserves a folder that git ignores. Serving that art would be a separate media feature, with magic-byte validation.
- Any change to the `base` tokens or the Harry Potter features (Pensieve, Remembrall, Owlery, Marauder's Map, Daily Burrow, Burrow Koin).
- Scheduling `halloween`.
- Decision 7 (removing the scripture wording restriction). It is **already done** at HEAD `9e4bbd3`: `design/tokens.css` contract item 3 now says scripture surfaces take the house theme. A grep finds no other restriction. The only remaining work is a final grep in S13.

---

## 2. Current state, with file references

### 2.1 Server
- `server/app.ts:66-96`. `HouseSeason = {name, theme}`. `EVERYDAY = {base, base}`. `THEME_WORD = /^[a-z][a-z0-9-]{0,39}$/`. `houseSeason(db, viewer, mods)` asks `m.season?.()` of each module in order. The first answer wins and no answer gives `EVERYDAY`. A malformed word is logged and falls back to `EVERYDAY`.
- `server/app.ts:110-117`. `documentViewer()` handles three cases:
  - `/panel*` → `{userId:null, family:true}`.
  - An Authorization header, no cookie or a non-user cookie → `{userId:null, family:false}`.
  - A user cookie → that person, with `family = role !== 'guest'`.
- There are three call sites, and **all of them pass `new Date()`**:
  - `:223`, the served `index.html`, via `staticFile(..., () => houseSeason(...).theme)`.
  - `:353`, `/api/session`. This is signed in only, guests included.
  - `:377-379`, `/api/panel`. This is the wall, `{userId:null, family:true}`, and it also returns `tz: houseTimeZone()`.
- `server/app.ts:657-664`. `stampTheme()` checks the word against `THEME_WORD` again before writing `data-theme` into `<html>`.
- `server/app.ts:666-700`. `staticFile()` stamps `data-theme` and `data-tz`. It sets `cache-control: no-cache` and `vary: Cookie` on HTML.
- `server/module.ts:41-50, 71-75`. This is the optional `season?: (SeasonCtx) => SeasonAnswer | null` hook, where `SeasonCtx = {db, userId, family, today: Date}` and `SeasonAnswer = {name, look?}`. **No module in `MODULES` (`server/modules/index.ts:21`) implements it.** A new module would have to bring `nav`, `routes` and `widget` and touch the full AGENTS.md §2 checklist. That is too heavy for a theme schedule.
- The house clock is `server/modules/calendar/time.ts:15`. `houseTimeZone()` reads `BURROW_TZ`, then the system zone, then `America/Chicago`, and **always `America/Chicago` under `NODE_ENV=test`**. It is read per call, so tests can switch zones. The arithmetic is `Intl` only and never assumes a 24-hour day. Existing helpers:
  - `houseDayOf()` in `server/modules/grocery/dinner.ts:55`.
  - `houseDay()` in `server/modules/calendar/countdowns.ts:80`.
  - `weekday(d)` in `server/modules/scriptorium/day.ts:16`, which returns Sunday = 0 in the house zone.
- There is **no household timezone setting in the DB**. The zone comes only from `BURROW_TZ`.

### 2.2 Shared
- `shared/christmas.ts` (the "kept minimal for the open-source starter" comment) defines these closed lists:
  - `SEASON_NAMES = ['base','halloween','christmas','peanuts']`, with `SEASON_THEMES` as an alias.
  - `THEME_NAMES` = those four plus `christmas-evergreen` and `christmas-gingerbread`.
  - `SEASON_CHOICES`, `LOOKS`, `BASE_SEASON`, `isSeasonTheme()`.
  - **Since the season setting landed (§8), `SEASON_CHOICES` is enforced on write by
    `server/seasons.ts` and no longer only declared.**
- `SeasonPayload = {name: SeasonName; theme: ThemeName}` is a closed union. The server returns plain strings.

### 2.3 Tokens
- `design/tokens.css` (499 lines) has these blocks:
  - `:root` structural tokens.
  - `base`, which also matches `:root:not([data-theme])`, at line 144.
  - `halloween` at 209, `christmas` at 277, `christmas-evergreen` at 353, `christmas-gingerbread` at 421.
- Each colour block declares the same 37 tokens, including `--wash`, `--candle-halo`, `--disabled-*` and `--cal-*`. The Christmas blocks also declare 13 `--xmas-*` tokens, which nothing in `client/src` reads.
- Contract rule 5 is at line 496.
- **An unknown `data-theme` word gets no colour tokens at all.** `:root:not([data-theme])` matches only when the attribute is missing. A typo in a rule would therefore paint an unthemed page, so the server must accept only words that have a block.

### 2.4 Tests that already sweep every theme block
These tests iterate `tokenThemes()` from `test/fixtures/christmas-looks.ts`, so the new blocks are checked automatically:
- `test/tasks-ui.test.ts:145-160` checks **13 pairs ≥ 4.5:1**: ink/surface, ink/surface-2, ink-2/surface, ink-2/surface-2, ink-2/surface-3, accent-ink/surface-2, surface/accent, on-bg/bg, on-bg/bg-2, on-bg-2/bg, on-bg-2/bg-2, on-bg-3/bg, disabled-ink/disabled-bg.
- `test/owlery-care.test.ts:~420-470` checks ink at 0.55 opacity over surface and over surface-2, each ≥ 3:1.
- `test/impersonation.test.ts:892-898` checks surface/accent ≥ 4.5.
- `test/map-ui.test.ts:778-790` requires exactly one `--wash` and one `--candle-halo` per block.
- `test/calendar-touch.test.ts:216-236` requires all six `--cal-*` and `--on-cal-*` tokens in every block, and each block must be longer than 200 characters.

**`test/guests-rbac.test.ts:35, 250, 377` expects the session season to be `{base, base}` against the real clock.** Once the schedule is live, this test fails every Sunday and in July, October and December, including today. It has to pin the clock with `setSystemTime`, which `bun:test` provides and `test/owlery-care.test.ts:98` already uses.

`test/smooth-page-region.test.ts:245` lists the App state names `season` and `seasonHeard`. Keep those names.

No test calls `houseSeason`, `stampTheme` or `documentViewer` directly.

### 2.5 Client
- `client/src/App.tsx:54-71`. `seasonFromDocument()` accepts only `SEASON_THEMES` and labels every non-base theme `'christmas'`. `usePaintedSeason()` sets `document.documentElement.dataset.theme`.
- `client/src/App.tsx:257-268`. The session reader sets the season (signed in only), and the hook paints it. **On wall pages it paints nothing** (`wallPage ? null`).
- `client/src/App.tsx:390`. On sign-out the theme is reset to `was.name`. Because of the `'christmas'` labelling above, that would turn `peanuts` into `christmas`.
- `client/src/wall/WallPage.tsx:9-13` has a second copy of `seasonFromDocument()`.
- `client/src/wall/WallPage.tsx:161, 196`. The season is read again on every panel poll (`PANEL_POLL_MS = 45_000`, `client/src/wall/home/reader.ts:10`). **It is only written to `data-season` on the stage div at `:332`, and no CSS reads that attribute.**
  - **Gap 1:** a wall left on overnight keeps Saturday's theme all Sunday, until something reloads the page.
  - **Gap 2:** `client/src/wall/home/fresh.ts`, as tested in `test/wall-fresh.test.ts:26`, deliberately ignores the season stamp when deciding whether to reload. So a theme change never triggers a reload either.
- `client/src/main.tsx:12-14`. The theme belongs to the server, and nothing the device stores decides it.
- `client/src/api.ts:111-116` (`SessionPayload.season?`) and `:3708-3712` (`panel().season?`).
- `client/index.html:2` builds with `data-theme="base"`.

### 2.6 Tooling and data
- `tools/verify-custom.ts` checks `family.json`, map parity, CSS (no background transitions, no raw hex outside `tokens.css`), AGENTS.md path and table references, and `tsc`. It does not check themes.
- `data/` holds `family.json` and the gitignored `family.local.json` pattern (`.gitignore`). `var/` and `*.png` (outside `docs/`) are gitignored.
- `server/restore-drill.ts:43` has `NOT_IN_THE_EXPORT`.
- **`node_modules/` and `client/dist/` are absent.** Run `bun install` before any gate.
- `origin` has **one branch only**, `kol/friendly-shannon-q9hvzc`. There is no base branch for a PR.

### 2.7 Mockup (approved-pending)
- `var/theme-mockup.html` (gitignored) is generated by `tools/theme-mockup.mjs`, which also writes its contrast report to `var/theme-contrast.json`.
- The report checks **9 pairs** and says all five palettes pass.
- **I re-ran the generator's own `derive()` against the repo's 13-pair sweep. Two palettes would fail `bun test`:**
  - `peanuts`: on-bg-3/bg **3.33**.
  - `pickles`: ink-2/surface-3 **4.24** and on-bg-3/bg **3.35**.
  - `christ`, `usa` and `superhero` pass all 13. All five pass the owlery dimmed-ink check (≥ 3.23).
- The mockup has only 1920×1080 wall stages. There is no 390×844 phone stage and no empty-data state, both of which AGENTS.md §4 requires. The screenshots in `shoot.cjs` use deviceScaleFactor 1.
- The mockup's date line reads "Sunday · 13 December". Under the fixed rule, that day paints `christ`, not `christmas`.

---

## 3. Open questions and their recommended defaults

Each one is a human decision. The code ships so that each answer is a single value.

**Q1. Christmas Day on a Sunday (the Christmas Day gate, G3).**
- The rule table has one switch, `"christmasDayOnSunday": "christmas" | "christ"`. Tests cover both values.
- **Recommended default: `"christmas"`.** The feast keeps its own month theme, and it is already a Christ-centred day. This is a recommendation only, and the human sets the value.
- No urgency: 25 December next falls on a Sunday in **2033**, then 2039.
- Same kind of clash, for information only, since "Sunday overrides" is fixed: 4 July 2027 and 31 October 2027 are Sundays and will paint `christ`. The Advent Sundays in December (13 and 20 December 2026) paint `christ` instead of `christmas`. If the human wants the switch to cover other dates, it can take a list of MM-DD values. Do not widen it without asking.

**Q2. Superhero and Pickles rotation.**
- **Recommended default: no rotation.** Ship both blocks plus a documented example rule (a date range, or a birthday's MM-DD) in `data/seasons.example.json`. A parent then enables either one by copying it into `data/seasons.local.json`. No code change is needed, which is decision 6.

**Q3. PR base branch.**
- **Recommended default:** the repo owner creates `main` at `d7f74fd` ("Initial public release"), or names another base. The PR then goes from `kol/friendly-shannon-q9hvzc` into it.
- Until then, push commits to the feature branch only, and do not open a PR.
- The agent should not create a default branch on a public repo by itself.

These are design defaults made in S4. Revisit them only if the human objects:
- Rules are stored in a file, not a table (see S4).
- Every viewer gets the same scheduled theme: guests, the signed-out sign-in page, and the wall.

---

## 4. Step table

Gates: **G1** = mockup approval, **G2** = copyright sign-off, **G3** = Christmas Day switch (Q1), **G4** = final visual sign-off, **Q2/Q3** = open questions. A step "behind" a gate cannot merge (or, for React and tokens, cannot be written) before that gate.

| id | title | model | effort | gate | acceptance |
|---|---|---|---|---|---|
| S0 | Install and baseline gates on HEAD | haiku | low | none | `bun install` ok. Exit codes of the 5 gates on `9e4bbd3` recorded, with any failures that were already there listed |
| SQ | Open-question brief (Q1–Q3) | sonnet | low | produces G3, Q2, Q3 | Human has a one-page brief. Each answer is recorded as a single value |
| S1 | Mockup revision: fix 2 failing palettes, 13-pair check, phone and empty states | sonnet | medium | none (feeds G1) | Generator reports 13 pairs + dimmed ink + surface/accent, all passing for all 5 palettes. Stages at 390×844 and empty-data. PNGs at DSF 2 |
| G1 | **Mockup approval** | human | n/a | hard gate | Human says yes to `var/theme-mockup.html` + PNGs |
| S2 | Copyright pre-review memo | opus | medium | feeds G2 | Memo covers names, palettes, ornament, comments, screenshots, history |
| G2 | **Copyright sign-off** | human | n/a | hard gate | Human signs off on the memo |
| S3 | Copyright guard commit | sonnet | low | G2 | `git check-ignore data/family-art/x.png` exits 0. New test passes |
| S4 | Date-rule design | opus | high | none | Design note (in the S7 commit message or header comment) answers every point in §5 S4 |
| S5 | Five token blocks in `design/tokens.css` | haiku | low | G1, G2 | Diff only adds 5 blocks before the contract comment. The 5 sweep tests pass |
| S6 | Theme vocabulary + parity test | sonnet | low | G1 | `KNOWN_THEMES` equals `tokenThemes()` (test). `tsc` clean |
| S7 | Rule engine, rule file, `houseSeason` wiring, clock-pinned tests | sonnet | medium | S4; merge after S6; switch value from G3, example from Q2 | `bun test test/seasons*.test.ts test/guests-rbac.test.ts` passes, including DST, midnight and both switch values |
| S8 | Client plumbing: accept known themes, wall repaint, day turn | sonnet | medium | G1 | Tests for `seasonFromDocument` and wall repaint pass. `bunx tsc --noEmit` clean |
| S9 | verify-custom rule validation + docs | sonnet | low | S7 | `bun run verify-custom` passes. A broken fixture rule fails it |
| S10 | Export/restore parity check | opus | medium | S7 | Gate 5 passes. `NOT_IN_THE_EXPORT` unchanged. Written note on where rules are backed up |
| S11 | Security and correctness review | opus | medium | S7, S8 | No new route. `test/panel-lan-guard.test.ts` and `test/burrow.test.ts` pass. Bad rule word gives `base`. Findings fixed or waived |
| S12 | Visual check, wall 1920×1080 + phone 390×844, DSF 2 | opus | medium | S5, S8 | scrollWidth/Height = 1920/1080 for every theme. Geometry probe shows 0 positional deltas. PNGs ready for G4 |
| G4 | **Final visual sign-off** | human | n/a | hard gate | Human approves the S12 PNGs |
| S13 | Full verification gates | sonnet | low | G4 | All 5 gates exit 0 in order. Final grep shows no scripture restriction |
| S14 | Push; PR | haiku | low | S13; PR behind Q3 | `git push origin kol/friendly-shannon-q9hvzc` ok. PR opened only once Q3 names a base |

Commits, one per reviewable unit: S3, S5, S6, S7, S8, S9, plus any S11 fixes. S0, S1, S2, S4, S10, S12 and S13 produce notes or artefacts, not repo commits. `var/` and the scratchpad are not tracked.

---

## 5. Step details

### S0. Install and baseline (haiku, low)
- **Purpose:** record which gates already fail on HEAD, so later failures are not blamed on this work.
- **Effort:** low, because this is run-and-record with no design choices.
- **Commands:** `bun install`, then gates 1–5 in order. Capture the exit code and the last 30 lines of each.
- **Touches:** nothing tracked. `bun.lock` must not change. If it does, stop and report.
- **Depends on:** nothing.

### SQ. Open-question brief (sonnet, low)
- **Purpose:** give the human §3 in plain words, with the recommended default for each question and what each answer costs.
- **Effort:** low, because the content is already worked out here.
- **Output:** answers to Q1 (G3), Q2 and Q3, each as one value.
- **Depends on:** nothing. Runs in wave 1.

### S1. Mockup revision (sonnet, medium)
- **Purpose:** bring the mockup up to the AGENTS.md §4 requirements, and make sure the palettes the human approves are the ones `bun test` will accept.
- **Effort:** medium, because the colour tuning is bounded. The rule is to keep the hue and adjust lightness until the pairs pass.
- **Touches:** the scratchpad generator and `var/theme-mockup.html` (both untracked).
- **Changes:**
  1. Replace `PAIRS` in the generator with the 13 pairs from `test/tasks-ui.test.ts:148`, plus the 0.55-opacity ink check (≥ 3) and surface/accent (≥ 4.5).
  2. Fix `peanuts` on-bg-3/bg (3.33) and `pickles` ink-2/surface-3 (4.24) and on-bg-3/bg (3.35). For example, lower the `on-bg-3` mix weight per palette, or darken `bg`.
  3. Add a 390×844 phone stage and an empty-data state for each theme.
  4. Have `shoot.cjs` screenshot at `deviceScaleFactor: 2`.
  5. Write each block's exact token list, all 37 tokens, to a sidecar file such as `proposed-blocks.css` in the scratchpad. S5 then copies values without re-deriving them.
- **Note for G1:** the date chip "Sunday · 13 December" paints `christ`. The caption should say so, so the human approves knowing that.
- **Depends on:** nothing. Runs in wave 1.
- **Acceptance:** the generator exits 0 with zero failures across all checks, and the PNGs exist.

### G1. Mockup approval (human, hard gate)
- Nothing in `design/tokens.css` or `client/src/` is written until this gate passes. This is AGENTS.md §4 and decision 9.
- If the human changes a palette, re-run S1.

### S2. Copyright pre-review (opus, medium)
- **Purpose:** support decision 8 with evidence.
- **Effort:** medium, because it needs judgement on trade dress and naming, but the surface is small: five palettes and their comments.
- **Check:**
  - The palettes are original combinations. They must not reproduce a trademarked logo's exact colours in a recognisable arrangement.
  - No character names, logos or art appear in token comments, tests, docs, `client/public/`, or screenshots under `docs/`.
  - The theme IDs `peanuts` and `superhero` are fixed by the user. Flag them as a residual risk for the human, and do not rename them.
  - `git log -p` on the branch contains no art.
  - The mockup caption and the PNGs are untracked.
- **Output:** a memo for G2.

### G2. Copyright sign-off (human, hard gate)
- This gate sits in front of S3 and S5.

### S3. Copyright guard (sonnet, low)
- **Purpose:** make the "art stays out of the repo" rule mechanical.
- **Effort:** low, because this is a small, patterned change.
- **Touches:**
  - `.gitignore`: add `data/family-art/` with a comment that mirrors the `family.local.json` one.
  - A new `test/theme-art-ignored.test.ts`, modelled on `test/export-not-ignored.test.ts`.
  - The AGENTS.md §1 paragraph. verify-custom checks file paths in AGENTS.md, so write the folder as prose, not as a backticked path to a file.
- **What the test does:**
  - `git check-ignore` on a sample path inside the folder must succeed.
  - No theme block in `tokens.css` contains `url(`.
  - No file under `client/public/` has a theme word in its name.
- **Acceptance:** the new test passes and `bun run verify-custom` passes.

### S4. Date-rule design (opus, high)
- **Effort:** high, because errors in time zones and precedence are silent and only show up on particular days. It is not xhigh, because the scope is one pure function and one loader.
- **The design must settle each of these points:**
  1. **Where the rules live.** **Recommended:** a tracked `data/seasons.json` holding the defaults in §1, an optional gitignored `data/seasons.local.json` that replaces it whole (the same precedence as `family.local.json` in `server/seed.ts`), and a tracked `data/seasons.example.json` showing superhero and pickles rules. This adds **no SQLite table**, so there is nothing for export, restore or the restore-drill. The alternative is a `house_season_rules` table, which would need routes, audit, export/restore and UI under the mockup gate, so it is out of scope.
  2. **Rule shape.** An ordered array where the first match wins. Each rule is `{ "name": "sunday", "theme": "christ", "when": { "weekday": 0 } }`. `when` takes `month` (1–12), `weekday` (0–6), `monthDay` ("MM-DD"), or `from`/`to` ("MM-DD", wrapping across the new year). Fields combine with AND. Add the single top-level `christmasDayOnSunday` switch from Q1. The engine applies it as a synthetic rule in front of the Sunday rule when its value is `christmas`.
  3. **What "today" is.**
     - Instant: `SeasonCtx.today` (the server's `new Date()`).
     - House day: `houseDayOf(today)`, YYYY-MM-DD in `houseTimeZone()`.
     - Weekday: `weekday(today)`, from `scriptorium/day.ts`.
     - Month: from the house day string.
     - Never use `getUTCDay()` or `getDay()`.
     - DST: `Intl` handles it. Test 1 Nov 2026 and 14 Mar 2027, both Sundays and both DST changes in Chicago, at 00:30 and 23:30 local. Test Saturday 23:30 Chicago (= Sunday 05:30 UTC), which must **not** be Sunday. Test 30 Sep 23:59 → 1 Oct 00:00.
     - No household timezone setting exists. `BURROW_TZ` stays the only source, and the design says so.
  4. **Where the engine plugs in.**
     - Add a pure `shared/seasons.ts`: `themeForDay(day, weekday, rules) → {name, theme}`. It has no DB or clock access, so the client could reuse it.
     - `houseSeason()` asks the module hooks first, as the contract already says. When no module answers, it asks the rule engine. When no rule matches, it returns `EVERYDAY`.
     - Document that a future module answer (for example a Christmas looks module) overrides the schedule, including on Sundays. Its author must re-apply the Sunday rule.
     - Do not create a new `BurrowModule` for this. It would need `nav`, `routes`, `widget` and the AGENTS.md §2 checklist for no benefit.
  5. **Viewers.**
     - The scheduled theme is house décor and does not depend on the viewer. The wall (`userId:null, family:true`), signed-in family, guests (`family:false`) and the signed-out sign-in page (`documentViewer` "nobody") all get the same theme. That way the wall and the portal always match.
     - Record the trade-off for S11: an unauthenticated visitor to the sign-in page can tell it is Sunday-themed or July-themed.
  6. **Validation and fallback.**
     - A rule's theme must pass `THEME_WORD` **and** be in `KNOWN_THEMES` from S6.
     - An invalid file is logged once and the schedule is skipped. The house shows `base`; it never shows an unthemed page.
     - Cache the loaded file by mtime. `houseSeason` runs on every `index.html` and every `/api/session`.
  7. **Clock in tests.** Use `setSystemTime` from `bun:test`. Do not add any production "fake now" environment variable.
  8. **Day turnover.** The server needs nothing, because every call recomputes. The client needs S8.
- **Output:** a short design note, checked by the S7 implementer before coding.

### S5. Token blocks (haiku, low)
- **Purpose:** add `christ`, `peanuts`, `usa`, `superhero` and `pickles` to `design/tokens.css`.
- **Effort:** low, because this is copying approved values from S1's `proposed-blocks.css`.
- **Rules:**
  - Each block has the same 37 tokens as `halloween`, with exactly one `--wash` and one `--candle-halo`, and no `--xmas-*`.
  - Insert them after `christmas-gingerbread` and before the "CONTRACT FOR PHASE 1" comment.
  - Give each a header comment. The palette must be described without character names.
  - **Do not touch** the `:root`, `base` or other blocks (contract rule 5).
- **Depends on:** G1, G2.
- **Acceptance:**
  - `git diff -U0 design/tokens.css` shows only added lines.
  - `bun test test/tasks-ui.test.ts test/owlery-care.test.ts test/impersonation.test.ts test/map-ui.test.ts test/calendar-touch.test.ts` passes.
  - `bun run verify-custom` passes.

### S6. Theme vocabulary + parity (sonnet, low)
- **Purpose:** give one list of known theme words to the server, the client and verify-custom.
- **Effort:** low, because it is a list plus one test.
- **Touches:**
  - `shared/christmas.ts`, or a new `shared/themes.ts` that it re-exports. `THEME_NAMES` gains the 5 words, and `KNOWN_THEMES` is exported. Leave `SEASON_CHOICES` and `LOOKS` as they are.
  - Widen `SeasonPayload` so that `name` is `string` and `theme` is `ThemeName`.
  - A new `test/theme-parity.test.ts`: `KNOWN_THEMES` sorted equals `tokenThemes()` sorted.
- **Depends on:** S5.
- **Acceptance:** the parity test passes and `bunx tsc --noEmit` is clean.

### S7. Rule engine and wiring (sonnet, medium)
- **Purpose:** implement S4.
- **Effort:** medium, because the design is fixed, but date tests need care.
- **Touches:**
  - New: `shared/seasons.ts`, `server/seasons.ts` (the loader, with mtime cache and validation), `data/seasons.json`, `data/seasons.example.json`.
  - `.gitignore`: add `data/seasons.local.json`.
  - `server/app.ts`: `houseSeason` falls back to the engine. This must not change `stampTheme`, `staticFile` or `THEME_WORD`.
  - New tests: `test/seasons.test.ts` and `test/seasons-house.test.ts`.
  - `test/guests-rbac.test.ts`: pin the clock to a Wednesday in August, for example `2026-08-19T17:00:00Z`.
- **Tests must cover:**
  - Every row of the §1 table.
  - Both values of the `christmasDayOnSunday` switch, using 25 Dec 2033.
  - The DST and midnight cases from S4.3.
  - A `BURROW_TZ` other than Chicago, for example `Pacific/Auckland` on a Sunday that is still Saturday in UTC.
  - A malformed or unknown theme → `base`, plus a log line.
  - A module `season` answer overrides the schedule.
  - Panel, session and served `index.html` all carry the same theme for the same instant.
- **Depends on:** S4. The logic can start in wave 1 while G1 is pending, but it merges after S6. The switch value comes from G3, and until G3 the file carries the recommended default with a `TODO(G3)` in the commit message. Q2 decides only the example file.
- **Acceptance:** the targeted `bun test` passes, then the full `bun test`.

### S8. Client plumbing (sonnet, medium)
- **Purpose:** make the new words paint, and keep long-lived screens up to date.
- **Effort:** medium, because the wall's refresh path is subtle. See AGENTS.md §5 trap 4 on reading values inside setState updaters.
- **Touches:**
  - `client/src/App.tsx`: `seasonFromDocument` accepts any `KNOWN_THEMES` word and keeps the name the server gave. It no longer forces `'christmas'`. The sign-out reset at `:390` keeps the theme.
  - `client/src/wall/WallPage.tsx`: remove the duplicate `seasonFromDocument` and import the shared one. On each panel apply, set `document.documentElement.dataset.theme = season.theme` through the same `usePaintedSeason` hook, so the wall switches within one `PANEL_POLL_MS` (45 s) of house midnight.
  - For portal tabs left open: re-read the session when the house day changes. Reuse an existing day-turn signal if there is one, otherwise a check on `visibilitychange` or focus.
  - Do not touch `fresh.ts`. A season change must still not force a reload.
  - Keep the state names `season` and `seasonHeard`.
- **Depends on:** G1, S6.
- **Acceptance:** new tests prove three things:
  - (a) `seasonFromDocument` returns `{christ, christ}` for a `christ` stamp.
  - (b) A wall panel read carrying a new season updates `<html data-theme>`.
  - (c) After sign-out the theme is not changed to `christmas`.
- Also `bunx tsc --noEmit` and `bun run build`.

### S9. verify-custom and docs (sonnet, low)
- **Effort:** low, because it follows the `validateSingleFamilyFile` pattern already in `tools/verify-custom.ts`.
- **Add `verifySeasons()`:**
  - It reads `seasons.local.json` if present, otherwise `seasons.json`, plus the example file.
  - It checks the JSON shape, month 1–12, weekday 0–6, valid MM-DD, the switch value, and that each theme is in `KNOWN_THEMES` and has a tokens block.
- **Docs:** a short "Seasonal themes" paragraph in AGENTS.md §1 and in README. Every backticked path must exist, because verify-custom checks them.
- **Acceptance:** `bun run verify-custom` passes, and a unit test feeding a bad rule fixture makes it report an issue.

### S10. Export and restore parity (opus, medium)
- **Purpose:** prove that no durable state was added without export and restore.
- **Effort:** medium. Under the recommended design this is a confirmation. It rises to **high**, and becomes code (`exportContent`, `restore`, `NOT_IN_THE_EXPORT`), only if the human chose a rule or override table instead.
- **Check:**
  - `extractKnownTables()` is unchanged from S0.
  - Gate 5 (`bun run seed && bun run export && bun run restore-drill && bun run roundtrip`) passes.
  - Note that `data/seasons.local.json`, like `family.local.json`, is backed up with `data/` and is not part of the export. Put that in the AGENTS.md text from S9.

### S11. Security and correctness review (opus, medium)
- **Effort:** medium, because there are no new routes and the review is bounded. Use **high** if an override route ever enters scope.
- **Review:**
  1. A theme word from the file reaches served HTML only through `THEME_WORD` and `KNOWN_THEMES`. The `stampTheme` double-check is kept.
  2. `/api/panel` is unchanged and its LAN and proxy-header guard still applies (`test/panel-lan-guard.test.ts`).
  3. There are no new non-GET handlers, so the audit sweep in `test/burrow.test.ts` still passes.
  4. HTML caching is still `vary: Cookie` and `no-cache`, so a cached Saturday page cannot be served on Sunday.
  5. The sign-in page reveals the theme. Accept this or raise it with the human.
  6. Run `/code-review` at high on the branch diff.
- **Output:** findings, each fixed in a small commit or waived in writing.

### S12. Visual check (opus, medium)
- **Purpose:** confirm that the "colour only, never layout" rule holds on the real app.
- **Effort:** medium, because the probe does the mechanical work and opus judges the screenshots.
- **Method:**
  - Run `bun run build && bun run start` with no `.env`, so the demo providers are used.
  - Playwright, with viewports `/panel` at 1920×1080 and `/` (signed in as a demo parent) at 390×844, `deviceScaleFactor: 2`.
  - For each of `base`, `christ`, `peanuts`, `usa`, `christmas`, `superhero` and `pickles`:
    - (a) Server path: pin the theme with a temporary `data/seasons.local.json` holding one catch-all rule, then delete it.
    - (b) Assert `<html data-theme>` matches.
    - (c) Assert `document.documentElement.scrollWidth === 1920` and `scrollHeight === 1080` on the wall.
    - (d) Run a geometry probe that records the box of every element and compares it with `base`. Expect **0 positional deltas**, the same probe the `tokens.css` header describes.
    - (e) Save a PNG.
  - Also check that today's real date (a December weekday) paints `christmas` with no override.
- **Output:** a contact sheet + PNGs for G4.

### G4. Final visual sign-off (human, hard gate)
- A person looks at the DSF 2 wall and phone PNGs.

### S13. Full verification gates (sonnet, low)
- **Effort:** low, because this is running and reading the gates. Any failure goes back to the owning step.
- Run in order: `bun run verify-custom`; `bunx tsc --noEmit` (exit 0, no output); `bun run build`; `bun test`; `bun run seed && bun run export && bun run restore-drill && bun run roundtrip`.
- Compare against the S0 baseline.
- Final grep shows no scripture or print-craft restriction (decision 7).

### S14. Push and PR (haiku, low)
- **Effort:** low, because it is mechanical.
- Run `git push origin kol/friendly-shannon-q9hvzc`. Commit trailers follow the session attribution.
- **Open the PR only after Q3 names a base.** Its body lists G1–G4 with dates, the Q1–Q3 answers and the gate outputs.

---

## 6. Parallelism and critical path

- **Wave 1 (5 parallel):** S0, SQ, S1, S2 (on the S1 palettes), S4. S7's logic can start once S4 is done, still inside the G1 wait, because it touches no React and no tokens.
- **After G1 + G2 (up to 3 parallel):** S3, S5 → S6.
- **After S6 (2–3 parallel):** S7 finishes and merges, and S8 runs.
- **After S7 + S8 (4 parallel):** S9, S10, S11, S12.
- **Peak concurrency:** about 5 agents. Typical: 3–4.

**Critical path:** S1 → **G1** (human) → S5 → S6 → S8 → S12 → **G4** (human) → S13 → S14 (→ Q3 for the PR).

The two human gates dominate the elapsed time. The server line (S4 → S7 → S9/S10/S11) runs beside it and is not critical, unless G3 is still unanswered when S13 runs. In that case the recommended default ships and is called out.

---

## 7. Risks

1. **Approving palettes that fail the test suite.** The current contrast report checks 9 pairs, but the repo enforces 13. `peanuts` and `pickles` would fail as they stand. S1 fixes this before G1. If S1 is skipped, G1 has to happen twice.
2. **The wall keeps a stale theme.** Today the wall never repaints `data-theme` after load (§2.5). Without S8, the wall shows the wrong theme all of Sunday (or all of Monday) until something reloads it.
3. **Date-dependent test breakage.** `test/guests-rbac.test.ts` assumes `base`. It goes red today, a December Thursday, as soon as S7 lands, unless it pins the clock. Any other test that serves `index.html` and asserts `data-theme="base"` needs the same fix. S7 greps for these.
4. **Off-by-a-zone Sunday.** A Sunday computed in UTC flips at 18:00 or 19:00 Saturday in Chicago. Prevented by `houseDayOf`/`weekday` in `BURROW_TZ` and by the S7 tests. Note that `scriptorium/day.ts` reads the zone per call, but its docs say callers pin it at load. S4 confirms that is fine here.
5. **Unthemed page.** A theme word with no block leaves the colour tokens unset. Prevented by `KNOWN_THEMES` with parity (S6), runtime validation (S7) and verify-custom (S9).
6. **Precedence surprises.** Advent Sundays, 4 July 2027 and 31 October 2027 paint `christ` because the user's rule says so. Surface this in SQ so it is a known effect, not a bug report. A future `season` module would override the schedule, as documented in S4.
7. **Copyright.** Theme IDs that are trademark words (`peanuts`) stay by the user's decision. Art must never enter the repo. S3's test guards the folder, but it cannot guard a mis-placed file elsewhere. S2/G2 and review cover that.
8. **Privacy.** The unauthenticated sign-in page shows the scheduled theme (S11 item 5).
9. **No base branch.** The PR is blocked until Q3. The work still lands safely as pushed commits on the feature branch.
10. **Toolchain.** `node_modules` and `client/dist` are missing. S0 must install first. A `bun.lock` change from `bun install` would be an unrelated diff and must not be committed.

## 8. Landed: the strip, and the setting the whole plan was missing

The plan assumed a `season` **module** would answer `SeasonCtx` (S4), and priced it as
too heavy: a module must bring `nav`, `routes` and `widget` and the full AGENTS.md §2
checklist, and would appear in the navigation as a feature. None of that is needed to
choose a theme.

What landed instead, in one commit:

- **`peanuts`, the Sunday strip** — a block with exactly the 38 tokens `halloween`
  declares and no `--xmas-*` (those belong to Christmas's snow and foil). Newsprint
  cream, inked outlines, collar red for actions, sky for the second action, Woodstock
  yellow, hard offset ink shadows. Contrast was chosen by arithmetic against the
  **deepest** cream, not the top one — and it is the only block in the file that clears
  4.5 : 1 for accent-on-`--surface-3` (5.49; halloween 3.53, christmas 3.55) and for
  `--on-accent`-on-`--accent` (4.57; halloween 2.56, christmas 3.25).
- **`server/seasons.ts` + `house_season`** — one row, a Keeper's choice: `auto` (defer to
  modules, else Everyday), `off` (Everyday deliberately), or a named season. Precedence is
  the setting, because a setting is a decision and a module's answer is a date. No `CHECK`
  on the word, deliberately: a new season must not need a migration. A word a build does
  not know reads as `auto`, so a rollback is safe.
- **`PATCH /api/admin/season`** — Keeper-only (anonymous 401, member 403, audited
  `admin.season.set` with before/after).
- **The archive carries it** — `season.md`, marker-authoritative. The restore drill caught
  the first attempt: `house_season` was counted but never written, so generation 1 said
  `counts ✗` and the family's choice would have been lost by a disaster restore. That is
  exactly the class of bug the drill exists for.

Still open from this plan: the schedule (S7), the wall repaint (S8), the 13-pair contrast
report (S1) and `pickles`. §7.7 stands — the id is a trademark word by the user's
decision for a private house; **no art with characters or logos enters the repo**, and the
palette mock lives in the ignored `var/`.
