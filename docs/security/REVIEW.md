# Security review — the Burrow

Three review rounds were run against the application before its first family
deployment: a full pass over 1,097 files (63 review packets), a verification pass
over the fixes, and a final pass over the fixes again. Every finding below was
static (no request was replayed against a running server unless it says otherwise)
and every one is now fixed on `merge/keepsake-plan`.

The dependency check that runs with each pass went from **4 vulnerable packages /
9 advisories** to **0 / 0** across 164 packages.

## What the review found

### High — an archive could forge a story

A story body containing a well-formed `<!-- stories-item:<base64> -->` line injected
an attributed row on restore, and a body merely *starting* with that prefix made
restore throw permanently. Fixed by treating visible prose as prose: it escapes the
prefix, and the marker's JSON is the only authority.

### Medium — restore validated less than the routes

An edited archive could reintroduce shapes the routes refuse (a fabricated era, an
out-of-range year). Restore now applies the same bounds and label/anchor parity.

### Medium — the media door's module gate was itself a bypass

The first fix filtered a gate out when the actor lacked the module's scope. A missing
verdict reads as "no one objects", so the guest the finding named still got card art
by id. The gate now always answers, and a `true` is downgraded to a refusal without
the scope.

### Medium — two login-free wall writes had no net fence

`POST /api/panel/m/tasks/open` (the four-digit PIN door) and the grocery list could be
worked by anyone the server answered: a PIN sweep of roughly nine hours, and a parent
PIN yields a parent wall session. Both are fenced to the wall's networks now.

### Medium — the document carried no framing or sniffing control

The served page now sets `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy` and a
CSP with `frame-ancestors 'none'`. The first CSP silently killed the wall's voice
feed (`connect-src 'self'` blocks `ws://127.0.0.1:6055`); it now names that port and
nothing wider. `test/document-headers.test.ts` asserts all of it on the real response.

### Medium — bodies were buffered with no application cap

JSON is now refused at 256 KB and multipart at 64 MB, measured *as they stream*, so an
honest `Content-Length` is not required for the bound to hold.

### Medium — a guest received every member's login handle

`/api/people` stripped three columns, so a guest (or a guest's token, or an unbound
token) got username, birthday, blurb and whether the account has a password. The
family keeps its roster; a guest gets id, name, glyph, role and slug.

### Medium — the image cap was tallied per token

Each bound agent token carried its own daily budget and its spend never appeared in
the Keeper's figures. The tally is the person's, tokens included.

### Low — sign-in answered faster for names that do not exist

Unknown, disabled and passwordless accounts now verify a throwaway hash of the same
algorithm before the same refusal, and the 429 no longer names the person.

### Low — a password reset did not end the sessions it invalidated

A stolen cookie used to outlive a Keeper's reset by up to a year. A reset now drops
that person's sessions, and passwords are capped at 256 characters.

### Low — the compression cache keyed on the spelling of the address

`//assets/x`, `/assets/./x` and `/assets/x/../y` each started a fresh
brotli-at-max-quality job and could evict the real entries. One canonical key now.

### Low — a letter's or a story's voice could be any recording the author knew

The media door then credited the sender with a claim on it. A voice must be the
teller's own upload.

### Low — a quiet allowance matched on a path prefix

The Pensieve's 30-second allowance was claimed by any unauthenticated subpath, before
routing or the actor was resolved. It matches the routes themselves now.

### Packaging

The runtime image installed devDependencies and shipped the vite tree; it is two
stages now, and the lockfile refresh takes the dependency check to zero advisories.

**Verified, not asserted:** the image builds (`docker build` clean), runs
(`/healthz` 200, `/api/panel` with every block including `stories`, the served document
carrying the CSP over real HTTP), and the runtime stage carries 12 `node_modules`
entries with no `vite`, `postcss` or `rollup`.

## Verified by running it

- **The whole suite is green**: 3,599 pass, 0 fail, 3 skipped (this host refuses to
  spawn `ffmpeg` even though it is on PATH — `EPERM` under an app-package directory).
- **The restore drill passes** on the seeded house, both generations, with generation 2's
  export byte-identical: `live → export → restore` and `generation 1 → export → restore`.
  It failed before this round with `stories item marker 0 is malformed` — the exporter
  wrote a voice *length* with no recording, which restore correctly refuses, so one
  poisoned row made the only backup unrestorable. The exporter now writes the pair the
  routes would have written.
- **The media sweep** reports 0 rows on the seeded house (nothing unreferenced for 24 h).
- **The wall's fence** refuses a panel write from a network it does not name
  (`panel-lan-guard`, `wall-touch-timer` and the tasks/koin suites drive it from a named
  and an unnamed address). Note for a Docker deployment: Docker Desktop's port proxy
  makes a published port look like loopback *inside* the container, so a wall door
  published that way answers as if the request came from the kitchen — the fence cannot
  tell them apart. Publish nothing but the portal, or run with `--network host`.


## What a Keeper must be told

- **`BURROW_WALL_NETS` is the whole lock on the login-free wall doors.** Set it to the
  kitchen's address or a narrow range, never `private`/a whole /24: anything on the
  wifi could then spend three PIN tries per ten seconds against a four-digit parent
  PIN (about nine hours to exhaust) and receive a short-lived parent wall session.
- **A guest granted `stories` reads every story body and hears every recording.** That
  is the module's stated design (household-readable content, family-only writes);
  grant it deliberately.
- **With `BURROW_TRUST_PROXY=1`, the app port is still on the LAN**, so a LAN client can
  spoof `cf-connecting-ip` to dodge the per-IP sign-in budget. The per-username budget
  still holds. Publish through Cloudflare Tunnel (its header is refused
  unconditionally) or keep the port off the LAN.
- **The image cap counts per person but its lock is per token**, so a person and their
  token together can overshoot by one request each.

## Accepted, with reasons

- `eraAnswersOnThisDay` still takes an `exact` flag the schema does not persist. No
  caller exists outside its test; fixing it needs a column or a signature change.
- `useVoiceNote` has no behavioural test: the repo has no DOM harness, and every UI
  test is `renderToStaticMarkup`, which runs no effects.
- Media referenced only by the retired `school_narrations` table has no module gate and
  is served to any `core:read` holder. The table is dead code with no migration.

## How to re-run this

```
hermes security scan start --path . --mode standard
```

The scan's dependency check (`osv-scanner` over `bun.lock`) is the cheapest continuous
signal: `bun audit` answers the same question in about a second.
