---
description: Resume the dockerisation / deployment-readiness sequence for this app
---

# Deployment prep — 39 tasks in 9 phases

Full rationale, per-task "done when" criteria and the risk notes live in the artifact:
**https://claude.ai/code/artifact/66deae2b-3f75-4361-893e-2ebd0469aa27**

## How to run this command

1. Read the checklist below and work out **where we currently are** — check the git branch,
   working tree state, and whether the files each task produces already exist
   (`.nvmrc`, `.dockerignore`, `Dockerfile`, `compose.yaml`, `.gitignore` entries, etc.).
2. Report the current position: which tasks are done, which is next.
3. If `$ARGUMENTS` names a phase or task (e.g. `phase 1`, `T2.1`), start there instead.
4. Do the next task, verify its "done when", then stop and report before moving on —
   unless told to continue through a whole phase.

## The standing constraint

**Nothing here may break local development.** Every configuration change is expressed as an
environment variable whose default reproduces today's local behaviour, so `npm run dev`
against local Postgres and Mailpit on `localhost:1025` keeps working at every step.
Phase 5 (T5.4) exists specifically to prove that.

## Critical path

```
T0.3 → T1.1 → T1.3 → T2.1 → T2.2 → T4.1 → T5.1 → T5.2 → T5b.1 → T5b.2 → T5b.5 → T6.2 → live
```

**Addition (2026-12-19):** Phase 5b (upgrade to AdonisJS 7 / Node 24) was inserted ahead of
Phase 6 and sits on the critical path. Phase 6 provisioning can still proceed in parallel —
only cutover waits for T5b.5.

The rest can move. Phase 3 is five independent changes, doable in any order or in parallel
with Phase 2. T1.2 and T5.5 are hygiene and never block a deploy. Phase 6 needs nothing
from the codebase and can be provisioned while Phase 4 is still being written.

**Correction (2026-09-19):** T1.4 was originally filed as hygiene. It is not — the dead Vite
hook hard-blocks `node ace build`, so **T1.4 precedes T0.3** on the critical path. The real
path is `T1.4 → T0.3 → T1.1 → T1.3 → T2.1 → …`. Two further build-blocking defects surfaced
behind it (root `tsconfig.json` compiling `web/`, and an Edge-template exception handler with
no view layer); both are fixed and recorded under T0.3.

**The one ordering that genuinely matters: T2.1 must land before T4.1.** Building an image
while generated bundles are still tracked produces a container serving whichever `main-*.js`
was last committed rather than the one the build just made — and because the page still
loads, the mistake surfaces as a UI that is inexplicably out of date.

---

## Phase 0 — Establish a baseline you can return to

Every later phase changes the build. Without a recorded known-good state you cannot tell
whether a Docker build failure is a Docker problem or something the repo already had.

- [x] **T0.1 — Branch the shipping work.** ✅ Done 2026-09-19. Deleted 5 stray shell-accident
  files and the loose root `.png`/`.svg` assets (backed up outside the repo), committed the
  development planner / assessment / learning period work as `402fbdc` on `main` (84 files,
  +12250), then branched `deploy-prep` and committed this checklist as `8cbac3e`.
  *Done when:* `git status` is clean on a branch that is not `main`. — clean, on `deploy-prep`.

- [x] **T0.2 — Take a durable database snapshot.** ✅ Done 2026-09-19.
  `~/db-backups/fcm1/fcm1-20260919-143801.dump` (custom format, 214 KB, sha256 recorded
  alongside). Restored into scratch db `fcm1_restore_test` with **zero errors**; all three
  matviews returned 4 / 144 / 116 for `fnid=3`, base tables matched (users 16, emp_data 106,
  tasksets 400), 34 tables + 3 matviews + 8 `pgboss` tables + 55 migrations present in both.
  Scratch db dropped after verification.
  *Done when:* the dump restores cleanly into a scratch database and `roleskills` returns 116
  rows for `fnid=3`. — verified.

- [x] **T0.3 — Record and verify the reference build.** ✅ Done 2026-09-19. Verified toolchain:
  Node 22.22.2, npm 11.7.0, PostgreSQL 16.15, Ubuntu 24.04.4. The four-step path now runs
  clean, but **three repo defects had to be fixed first** — all of them production-only, all
  masked by whichever failed earliest:
  1. the dead Vite build hook (see T1.4, pulled forward);
  2. root `tsconfig.json` had no `exclude`, so `node ace build` type-checked the Angular
     sources in `web/` as CommonJS with node types (~100 errors). Added
     `"exclude": ["node_modules","build","tmp","web"]`;
  3. `app/exceptions/handler.ts` rendered Edge templates `pages/errors/{not_found,server_error}`
     via `ctx.view` — no view layer, no templates, and gated on `app.inProduction`, so it would
     have crashed **only in production, only on a 404 or 500**. Replaced with
     `renderStatusPages = false`.

  Reference build measurements: Angular bundle `main-WI4F6RS4.js`, 558.21 kB raw / 123.98 kB
  transfer (over the 500 kB budget — warning only); `build/` receives `public/` via
  `metaFiles`; server boots with the pg-boss reminder worker; `GET /` returns the SPA (200) and
  the bundle is fetchable (558,213 bytes); `POST /api/auth/login` returns 200 with a session
  cookie that round-trips on a subsequent authenticated `GET /api/fnfnroles`.
  *Done when:* the built server boots, serves the Angular app, and a login succeeds. — all
  three verified.

## Phase 1 — Pin the toolchain

Four of these are live ambiguities in the repo today — the runtime is undeclared and two
package manifests disagree about Angular.

- [x] **T1.1 — Declare the Node version.** ✅ Done 2026-09-22. Added
  `"engines": { "node": ">=22.12 <23" }` to both `package.json` and `web/package.json`, plus a
  `.nvmrc` containing `22.22.2`.
  ⚠️ **Superseded by T5b.1 (2026-12-19): the pin is now Node 24** — `engines` `>=24 <25` in both
  manifests, `.nvmrc` `24.24.0`, Docker base `node:24-bookworm-slim` — because AdonisJS 7
  requires it. The mechanism below (engines + `engine-strict=true`) is unchanged; only the
  version moved. The 22.x figures in this entry are the record of what was done then.
  *Done when:* `npm ci` warns on a deliberately wrong Node version. — verified by temporarily
  inverting the range to `">=23 <24"` while running 22.22.2 (only one Node is installed, so
  the range was moved rather than the runtime); npm emitted
  `npm warn EBADENGINE ... required: { node: '>=23 <24' }, current: { node: 'v22.22.2' }`.
  Range restored; both manifests now dry-run with 0 EBADENGINE warnings.

  **Enforcement added beyond the original done-when.** `engines` alone is advisory — npm warns
  and installs anyway with exit code 0, so a server on Node 18 would print the warning, carry
  on, and fail at boot instead. Committed `.npmrc` and `web/.npmrc` with `engine-strict=true`
  (npm reads project config from the cwd only, never from parent directories, so `web/` needs
  its own copy). Verified: with the range inverted, both projects now fail with
  `npm error code EBADENGINE` and **exit 1** rather than warning; with the correct range both
  return exit 0. Also confirmed no transitive dependency's own `engines` trips the stricter
  setting — a real risk with ~830 packages across the two trees, checked rather than assumed.
  This makes T4.1's Docker build fail loudly on a wrong base image instead of producing a
  subtly broken one.

- [x] **T1.2 — Commit to npm as the only package manager.** ✅ Done 2026-09-22. Removed the
  `resolutions` (yarn) and `pnpm.overrides` blocks, keeping only npm's `overrides`. No README
  existed, so one was written — it states npm-only explicitly, with the reason (the pin resolves
  a transitive conflict under `@adonisjs/core` → `@adonisjs/bodyparser` → `file-type`), and
  documents the toolchain, the two-project layout, the frontend-before-backend build order and
  the Mailpit setup.
  *Done when:* only `overrides` remains and `npm ci` still resolves `strtok3` to 8.0.1. —
  `npm ls strtok3` reports `strtok3@8.0.1 overridden` after a clean install.

- [x] **T1.3 — Remove the duplicate Angular dependency set.** ✅ Done 2026-09-22. Re-verified
  first that nothing outside `web/` imports `@angular` (grep across `app/`, `config/`,
  `start/`, `bin/`, `database/`, `tests/`, `providers/` — no hits). Removed all five runtime
  Angular packages and `@angular/cli` + `@angular/compiler-cli` from root devDependencies.
  Also removed the orphaned `vite` devDependency — T1.4 deleted its config but left the package.
  *Done when:* `npm ci && node ace build` succeeds at the root and the Angular build is
  unaffected. — clean `npm ci` (780 packages, exit 0) then `node ace build` succeeded;
  `npm ls @angular/core` at the root is now empty, and the Angular build reproduced
  `main-WI4F6RS4.js` at 558.21 kB, the **identical content hash** as before, which is what
  proves the frontend was genuinely unaffected rather than merely still compiling.

- [x] **T1.4 — Retire the unused Vite scaffolding.** ✅ Done 2026-09-19, **pulled forward — it
  hard-blocked T0.3**, contrary to the "hygiene, never blocks a deploy" note below.
  `node ace build` died at `Could not resolve entry module "index.html"`: `adonisrc.ts` set
  `assetsBundler: false` but re-registered `onBuildStarting: [@adonisjs/vite/build_hook]` two
  lines later, and `vite.config.ts` was empty (imported `adonisjs` without calling it, no root,
  no entry), so Vite looked for a nonexistent root `index.html`. Confirmed dead before removing:
  `resources/` held 0 files, **zero `.edge` templates exist anywhere**, and no app code imported
  it. Removed the hook, the `vite_provider`, `vite_middleware` from `start/kernel.ts`,
  `vite.config.ts`, `config/vite.ts`, the empty `resources/`, and the `@adonisjs/vite`
  dependency.
  *Done when:* `node ace build` produces an identical `build/` tree without invoking Vite. —
  build completes clean.

- [x] **T1.5 — Confirm both lockfiles install from clean.** ✅ Done 2026-09-23. Deleted both
  `node_modules` trees outright and ran `npm ci` in each project: root 780 packages in 12s,
  `web/` 516 packages in 10s, **both exit 0 with no `npm install` fallback** (`npm ci` aborts
  outright when a lockfile is out of sync with its manifest, so a clean run is itself the
  proof). Both lockfiles are `lockfileVersion: 3`.

  The root lockfile absorbed the Phase 1 changes: **−5,563 / +689 lines**, with 40 removed
  entries referencing `@angular/*` or `vite` and **zero** added ones. `web/package-lock.json`
  is untouched, as it should be — the Angular project was never what changed. Both builds then
  ran from that clean install: `node ace build` reported `build completed`, and Angular again
  produced `main-WI4F6RS4.js` at 558.21 kB, the same content hash as before Phase 1 began.

  **Phase 1 is complete.**

## Phase 2 — Make the build the source of truth

Generated frontend bundles are tracked in git and the tracked copy has already diverged from
what the source produces. Until fixed, what gets deployed depends on git state rather than on
the Angular code.

- [x] **T2.1 — Stop tracking generated bundles.** ✅ Done 2026-09-23. Untracked all six files
  under `public/` and replaced the narrow `public/assets` ignore with `/public/` wholesale.

  **Deviated from the planned fix, with evidence.** The five patterns this task originally
  listed would have left `favicon.ico` tracked as a supposed source asset. It isn't:
  `public/favicon.ico` is byte-identical (md5 `05bcfe9a…`) to `web/public/favicon.ico` and is
  placed there by Angular's assets glob. More decisively, the Angular CLI **deletes the entire
  output directory before every build** — `deleteOutputPath` defaults to true, confirmed
  empirically by planting a canary file in `public/` and watching a build remove it. So a
  tracked file there cannot survive a build, and any hand-placed asset would vanish silently.
  Genuine static assets belong in `web/public/`, which Angular copies in.

  *Done when:* a fresh clone has no `public/*.js`, and the Angular build recreates the
  directory in full. — verified against an actual `git clone` of the branch: the clone contains
  **no `public/` directory at all** (0 tracked files matching it); `npm --prefix web ci &&
  npm --prefix web run build` recreated all six files **byte-for-byte identical** to the
  working copy (`diff -rq` clean); and `node ace build` in that clone then copied them into
  `build/public` via `metaFiles`. That is the same path the Docker build will take in T4.1.

- [x] **T2.2 — Add a single root build script.** ✅ Done 2026-09-23. Added
  `"build:all": "npm --prefix web ci && npm --prefix web run build && node ace build"`. Also
  normalised the neighbouring `build:web` from `cd web && npm run build` to
  `npm --prefix web run build` so both use the same idiom.
  *Done when:* `npm run build:all` from a clean tree produces a complete `build/` including
  the frontend. — verified after deleting `build/`, `public/`, `web/node_modules` and
  `web/.angular`: one command, exit 0, and `build/public` came out byte-identical to what
  Angular had just written (`diff -rq` clean).

  ⚠️ **Why this script is load-bearing, not convenience.** Running `node ace build` on its own
  — the obvious thing to do on a fresh clone, now that `public/` is gitignored (T2.1) —
  **succeeds**. It prints `[ success ] build completed` and exits 0, but `build/public` is
  simply absent, so the server boots and then 404s the SPA. There is no error to notice. The
  ordering is not a preference; the build is silently wrong without it. T4.1's Dockerfile must
  follow this same order, and should prefer `build:all` over hand-rolling the steps.

- [x] **T2.3 — Write `.dockerignore`.** ✅ Done 2026-09-24. Excludes both dependency trees, all
  build output, `.git`, secrets, docs, tooling metadata and root-level data/image files. Two
  additions beyond the original list, each for a specific reason recorded in the file:
  - **`public/`** — sending the host's Angular bundle risks the exact failure T2.1 fixed, an
    image serving whichever `main-*.js` was lying around rather than the one it built.
  - **`.env`** — must never enter a layer, since layers persist even if a later step deletes
    the file. `.env.example` is deliberately kept.

  Both `.npmrc` files are deliberately **kept** in the context, so T1.1's `engine-strict`
  enforcement applies to the image build too — a wrong base image fails at `npm ci` rather than
  at runtime.

  *Done when:* the reported Docker build context is a few megabytes, not hundreds. — **1.3 MB
  across 220 files, against 503 MB excluded** (repo total 611 MB). Docker is not installed on
  this machine, so this was *computed* rather than read off a `docker build` line: a matcher
  implementing Docker's rules (patterns relative to context root, `*` not crossing `/`, a
  matched directory pruning everything beneath it, `!` re-including).

  Then verified the stronger property — that the exclusions do not drop something the build
  needs, which spot checks cannot prove. The 220 files were materialized into an empty
  directory and built there in isolation: `npm ci` (780 packages) and `npm run build:all`
  both succeeded, producing `main-WI4F6RS4.js` at 558.21 kB and a complete `build/` with the
  frontend and entrypoint present. The context is provably sufficient.

## Phase 3 — Move deployment-specific config into the environment

Each adds a variable whose default reproduces today's local behaviour. That is what lets the
same image serve both this machine and the server. These five are independent — any order.

- [x] **T3.1 — Enable authenticated SMTP.** ✅ Done 2026-09-27. `SMTP_USERNAME` and
  `SMTP_PASSWORD` added to `start/env.ts` as optional strings; `config/mail.ts` now spreads an
  `auth` block in only when a username is present, instead of carrying it commented out. Both
  documented in `.env.example`.

  **Added a fail-fast guard:** a username with no password refuses to boot with a message naming
  both variables. Left unguarded that combination fails at *send* time, which means the app
  believes it delivered invitations, resets and reminders that never left — the worst shape this
  failure can take.

  *Done when:* mail still sends to Mailpit locally, and to a real relay with credentials set. —
  both verified for real, not by inspection. Mailpit was restarted with `--smtp-auth-file` so it
  genuinely **required** authentication, which is what makes the second half a real test rather
  than a relay politely accepting anything:

  | case | result |
  |---|---|
  | no credentials → plain relay | sent, arrived in Mailpit |
  | no credentials → auth-required relay | `530 5.7.0 Authentication required` |
  | credentials → auth-required relay | sent, arrived |
  | username, no password | refuses to boot, names both variables |

  That third row is the one that matters: it proves credentials are actually transmitted.

  **Edge case found and fixed.** `.env.example` ships `SMTP_USERNAME=` blank, and an empty value
  correctly counted as unset — but a *whitespace-only* value (a plausible half-filled template)
  tripped the guard and refused to boot, blaming `SMTP_PASSWORD` misleadingly. The username is
  now trimmed so blank-but-present means unset. The password is deliberately **not** trimmed,
  since surrounding whitespace could be significant in a generated secret.

- [x] **T3.2 — Require `APP_URL` in production.** ✅ Done 2026-09-27. Implemented as a custom
  validator on `APP_URL` in `start/env.ts` rather than a check in each controller — that is
  where a boot-time environment failure belongs, and it let all three controllers drop their
  duplicated `env.get('APP_URL', 'http://localhost:3333')` to a plain `env.get('APP_URL')`.
  The validator returns a `string`, so the call sites are type-safe without a fallback. Added to
  `.env.example`.

  The validator does three things beyond presence: falls back to `http://localhost:3333` in
  development, **rejects a malformed or non-http(s) value** (a bad URL produces broken links just
  as surely as a missing one), and **strips trailing slashes**, since every call site
  concatenates a path onto it and `https://example.com//reset-password` is what you get otherwise.

  *Done when:* a production boot without `APP_URL` refuses to start with a clear message. —
  verified, along with the surrounding matrix:

  | input | result |
  |---|---|
  | dev, unset | `http://localhost:3333` |
  | **prod, unset** | **refuses to boot, message names the variable and why** |
  | prod, set | uses it |
  | `https://x.com/` or `///` | normalised to `https://x.com` |
  | `"  https://x.com/  "` | trimmed and normalised |
  | prod, whitespace only | refuses to boot |
  | `not-a-url`, `fcm.example.com` | rejected, message shows the received value |
  | `ftp://x.com` | rejected, http/https only |

  Then proved it end to end on a **real delivered email**, not just config resolution: booted
  with `APP_URL=https://fcm.example.com/` (trailing slash deliberate), triggered
  `POST /api/auth/forgot-password`, and read the message out of Mailpit. The link was
  `https://fcm.example.com/reset-password?token=…` — correct host, single slash, no
  `localhost:3333` anywhere.

- [x] **T3.3 — Configure `trustProxy`.** ✅ Done 2026-09-27. `config/app.ts` now sets
  `trustProxy` from a new optional `TRUST_PROXY`, defaulting to `'loopback'` — today's exact
  behaviour. Documented in `.env.example`.

  **Reproduced the real failure, not a simulation.** Ran the app on `0.0.0.0` and put a proxy in
  front that reaches it over the host's LAN address `192.168.1.11`, so the peer is genuinely
  private-but-not-loopback, exactly as a sibling container is. The proxy terminated real TLS with
  a self-signed cert and sent `X-Forwarded-Proto: https` plus `X-Forwarded-For: 203.0.113.45`
  standing in for a browser:

  | | `TRUST_PROXY` unset | `TRUST_PROXY=loopback,uniquelocal` |
  |---|---|---|
  | `request.protocol()` | `http` ❌ | `https` ✅ |
  | `request.secure()` | `false` ❌ | `true` ✅ |
  | `request.ip()` | `192.168.1.11` (the proxy) ❌ | `203.0.113.45` (the client) ✅ |

  ⚠️ **Correction — this task's stated consequence does not hold for this app.** The description
  claimed the misdetected protocol leaves the session cookie "issued but never returned",
  producing a login that succeeds then bounces back to the form. Tested directly through the TLS
  proxy with `TRUST_PROXY` unset: **login returned 200, the session cookie round-tripped, and an
  authenticated follow-up request succeeded.** `secure: app.inProduction` in `config/app.ts` and
  `config/session.ts` is a *static* boolean — Adonis stamps `Secure` on the cookie regardless of
  the protocol it believes it is on — and the client genuinely is on HTTPS, so the browser
  returns it. Shield's HSTS header is sent either way, and **nothing in app code reads
  `request.protocol()` or `request.secure()`** (verified by grep).

  So the demonstrated cost of leaving this unset is **wrong client IPs wherever they are
  logged** — audit trails, rate-limit decisions, debugging. The protocol misdetection is real but
  latent; it becomes a live bug the moment any code builds an absolute URL from the request,
  redirects to HTTPS, or makes a cookie conditional on `request.secure()`. Fix it for those
  reasons — but do not trust **T6.2's** "breaks login" note as written either: what actually
  breaks login on plain HTTP is the browser refusing to *send* a `Secure` cookie, which is about
  HTTPS being present at all, not about `trustProxy`.

  **Also removed a footgun in the obvious value.** Adonis passes a `trustProxy` string straight
  to `proxyAddr.compile()`, which treats the whole string as ONE trust value — so
  `TRUST_PROXY=loopback,uniquelocal`, the natural thing to write, **threw at boot**. The list is
  now split and compiled here, with `proxy-addr` promoted from transitive to direct dependency
  (plus `@types/proxy-addr`), so the comma form behaves as it does in other frameworks.
  Validated: `loopback`, `loopback,uniquelocal`, `"loopback, uniquelocal"` (spaces trimmed) and
  `127.0.0.1,10.0.0.0/8` all boot; `not-an-ip` and `,,` fail at boot with messages naming the
  variable and the accepted forms.

  *Done when:* the app behind a proxy logs the correct client IP and issues a session cookie that
  survives a redirect. — client IP correct, session verified across requests.

- [x] **T3.4 — Decide the server timezone deliberately.** ✅ Done 2026-09-27. Scope agreed with
  the user: groundwork for multiple timezones, no schema change. Initial users are India-based,
  others will follow.

  ⚠️ **The premise was wrong, and the correction is good news.** This task said "every timestamp
  in `fcm1` is stored at `+05:30`". Actually **78 columns are `timestamptz`** — they store
  absolute instants, and `+05:30` is only how psql *renders* them because the DB session zone is
  `Asia/Kolkata`. Nothing is stored at an offset. Those 78 columns are already
  timezone-correct, and the Angular `| date` pipe already renders them in the *viewer's* zone, so
  a London user would see London times today. The display layer needed nothing.

  **The real issue was the boundary between two different kinds of value.** The other 8 columns
  are `date` — `users`/`emp_data.date_of_joining` and `last_role_change`, and the four
  `dp_action_plans` milestone dates. Those are calendar facts: "15 June" is the same day wherever
  read, and `date` is the *correct* type. Converting them to `timestamptz` would have been the
  damaging move — a London viewer would see a joining date slip to the 14th. But a reminder
  derived from one must fire at a real instant, and nothing decided which instant. Lucid handed
  the date over as midnight in the process zone, so reminders landed at midnight-in-whatever-TZ:
  the two existing rows sit at `05:30+05:30`, which is exactly **00:00 UTC**. Accidental, not chosen.

  **What changed.** Three settings that separate concerns previously conflated:

  | variable | default | role |
  |---|---|---|
  | `TZ` | `UTC` | **process** zone — instants and logs unambiguous |
  | `APP_TIMEZONE` | `Asia/Kolkata` | **business** zone — anchors calendar dates to instants |
  | `REMINDER_SEND_HOUR` | `9` | deliberate local send hour, replacing midnight |

  `APP_TIMEZONE` is validated against the IANA database at boot, so `Asia/Kolkatta` fails
  immediately instead of silently becoming UTC and shifting every reminder.
  `REMINDER_SEND_HOUR` rejects `24`, `abc` and `9.5`.

  All timezone anchoring now lives in **one function**, `ReminderService.anchorCalendarDate`,
  which already takes a zone parameter defaulting to `APP_TIMEZONE`. Adding per-user timezones
  later is a `users.timezone` column plus passing it here — not a refactor.

  Verified:

  | case | result |
  |---|---|
  | date 2026-06-15, Asia/Kolkata, h9 | `09:00+05:30` = `03:30Z`, calendar day kept |
  | same, Europe/London | `09:00+01:00` = `08:00Z`, day kept |
  | same, America/New_York, h18 | `18:00-04:00` = `22:00Z`, day kept |

  **Two ordering bugs fixed while in here.** The day offset is applied *before* anchoring, so
  "three days before the milestone" stays a statement about dates rather than about 72 hours —
  correct across a DST boundary. And repeat intervals are now computed in the business zone
  rather than on a UTC instant: for a monthly reminder crossing the UK clock change, zone-aware
  arithmetic keeps **09:00 local** where the previous code drifted to **10:00**. Invisible for
  Asia/Kolkata, which has no DST; not invisible once users span zones that do.

  **Migration risk: none here.** Existing rows keep their old midnight-UTC anchor until
  recalculated. Both are in the past and pg-boss has no queued jobs. On a system with *future*
  reminders, they would keep the old hour until their action plan is next edited — benign, but
  worth knowing rather than discovering.

  *Note for T4.2:* the DB session zone is `Asia/Kolkata` while the app runs UTC. Harmless for
  `timestamptz` correctness — it only affects how psql prints values — but confusing when
  debugging, so set the Postgres container's timezone deliberately.

  **Remaining timezone work is tracked separately in
  [multi-timezone.md](multi-timezone.md) — run `/multi-timezone` after deployment.** It carries
  per-user timezones and their migration, plus one latent bug found while investigating this
  task: `LearningPeriodService.formatPeriodLabel` formats a `timestamptz` in the process zone, so
  a period started before 05:30 IST is labelled with the previous day.

  *Done when:* a reminder scheduled for a known local time fires at that time in the container.
  — **partially verified; the container half defers to T5.3.** The scheduling logic is proven
  here: a calendar date now resolves to `REMINDER_SEND_HOUR` in `APP_TIMEZONE` and converts to the
  right UTC instant, across three zones and a DST boundary. What cannot be checked until a
  container exists is that the *deployed* process actually runs with `TZ=UTC` and that a reminder
  fires when expected end to end. **T5.3 already covers this** ("schedule a reminder and confirm
  it fires at the intended local time") — that is where this closes.

- [x] **T3.5 — Write a production `.env.example` and generate a fresh `APP_KEY`.** ✅ Done
  2026-09-27. Added `.env.production.example` as a separate, grouped template with production
  defaults — `HOST=0.0.0.0`, `NODE_ENV=production`, `LOG_LEVEL=info`, `TZ=UTC`,
  `TRUST_PROXY=loopback,uniquelocal` — and every secret left blank with the reason it matters
  beside it. `.env.example` stays the development template.

  **`APP_KEY` is deliberately blank, not pre-generated.** A committed example containing a real
  key is a key people will actually deploy. The file carries the command instead
  (`node ace generate:key --show`). Generation was exercised with `--show` specifically so the
  dev `.env` was not rewritten — the plain command writes into `.env` and would have invalidated
  every existing local session. Verified by md5 that `.env` was untouched.

  **Audited rather than eyeballed.** Compared `start/env.ts` against both templates
  programmatically, and separately compared every `env.get()` call site against the schema.
  Three findings:

  1. ⚠️ **`APP_NAME` was read but never validated.** `config/logger.ts` does
     `env.get('APP_NAME')`, yet it was absent from the schema *and* from `.env.example` — so a
     setup from the template produced log lines with **no service name**, invisible locally and
     unhelpful in aggregated production logs. Now declared with a default (not required, so an
     existing `.env` without it still boots) and present in both templates.
  2. **`MAIL_FROM_ADDRESS` / `MAIL_FROM_NAME` were validated but undocumented.** Added to both.
     Production needs them: the fallback `noreply@example.com` is rejected by real relays as an
     unverified sender, and that bounce reads like a credentials fault.
  3. **`DB_CONNECTION=pg` was documented but dead.** `config/database.ts` hardcodes
     `connection: 'postgres'`; nothing reads the variable. Removed, with a comment saying why, so
     nobody sets `mysql` and waits for an effect. (`mysql2` is still an unused dependency — not
     removed here, worth a look at some point.)

  *Done when:* the file lists every variable `start/env.ts` validates, with no real secrets
  committed. — both templates cover all **23** validated variables (plus `TZ`, correctly
  unvalidated since Node reads it directly, before `.env` is even loaded). Secret scan clean: all
  secret-bearing fields blank, and neither template contains the real dev `APP_KEY` or
  `DB_PASSWORD`.

  **Proved the template actually works**, rather than only that it is complete: filled its blanks
  with local values, swapped it in as `.env`, and booted — the app came up in production mode on
  `0.0.0.0:3404` with the pg-boss worker started and `GET /` returning 200. That is what caught
  the missing `APP_NAME`, since the log line came out without its name field. The real `.env` was
  restored immediately afterwards and verified byte-identical by md5.

  **Phase 3 is complete.**

## Phase 4 — Containerize

A transcription of the verified Phase 0 build path, each runtime pinned by major version so
the server cannot substitute its own.

- [x] **T4.1 — Write the multi-stage Dockerfile on Debian, not Alpine.** ✅ Done 2026-09-28.
  Three stages on `node:22-bookworm-slim` exactly as specified: `web-build` compiles Angular
  into `/app/public`, `server-build` runs `node ace build`, and a clean `runtime` stage takes
  only `build/` plus `npm ci --omit=dev`, with `CMD ["node", "bin/server.js"]`.

  **Docker is installed on this machine now (29.8.1), unlike at T2.3** — so everything below is
  measured against real builds and a running container rather than computed.

  Four things the task description did not anticipate, each of which would have produced a
  broken or subtly wrong image:

  1. **The Angular output path escapes its own project.** `web/angular.json` sets
     `outputPath.base` to `../public`, so the bundle lands *outside* `web/`. The host layout
     has to be reproduced in the stage (`WORKDIR /app/web`, not `/app`) or the build writes to
     a directory the next stage never looks at.
  2. **`node ace build` does not copy `.npmrc` into `build/`.** The runtime `npm ci --omit=dev`
     would therefore have run *without* T1.1's `engine-strict`, quietly undoing the enforcement
     on the one install that ends up in the shipped image. Copied in explicitly.
  3. **`HOST` must be `0.0.0.0` in the image.** The development default binds loopback inside
     the container's own network namespace, which is unreachable from outside it — the app
     looks healthy in its logs and refuses every connection.
  4. **`TZ=UTC` is baked in**, per T3.4's decision. The business timezone stays a separate
     runtime concern (`APP_TIMEZONE`), which is the separation that task established.

  Migrations are deliberately **not** in the entrypoint — that is T4.3, and the comment in the
  Dockerfile says so, so nobody helpfully adds them later.

  *Done when:* `docker build` succeeds from a clean clone and the image runs
  `node bin/server.js`. — both verified, against an actual `git clone` of the branch built with
  `--no-cache`:

  | check | result |
  |---|---|
  | clean clone, `--no-cache` build | succeeds; context **1.36 MB**, matching T2.3's computed 1.3 MB |
  | Angular bundle inside the image | `main-WI4F6RS4.js`, md5 `23f78905…` — **identical to the reference build** |
  | `node bin/server.js` | `started HTTP server on 0.0.0.0:3333`, pg-boss worker started |
  | `GET /` | 200, the SPA index |
  | `GET /main-WI4F6RS4.js` | 200, 558,213 bytes |
  | `pgboss` schema | 8 tables created in the throwaway database |
  | wrong base image (`node:20`) | both `npm ci` stages fail `EBADENGINE`, exit 1, **no image produced** |
  | secrets | no `.env*` in the image |
  | process user | uid 1000 (`node`), not root |
  | `SIGTERM` | exits in 1.4 s, not Docker's 10 s kill timeout |

  That bundle md5 is the line that matters: it proves the image built its own frontend and got
  byte-for-byte what the source produces, which is precisely the failure mode T2.1 was fixed to
  prevent. The `node:20` row proves T1.1's `engine-strict` does the job it was added for — a
  wrong base image fails loudly at install instead of producing a subtly broken image.

  The dev database on `127.0.0.1:5432` was never touched: the boot test ran against a throwaway
  `postgres:16` container on its own network, removed afterwards. Both test images were deleted.
  No graceful-shutdown shim (`tini`/`dumb-init`) is needed — Adonis handles `SIGTERM` as PID 1,
  which the 1.4 s stop demonstrates.

  ⚠️ **Finding for follow-up — the runtime image is 630 MB, and ~107 MB of that is dead weight.**
  `node_modules` in the *production* image is 230 MB, of which `@swc/core` is 107 MB — it ships
  **both** native variants, `core-linux-x64-gnu` (48 MB) and `core-linux-x64-musl` (59 MB).
  Nothing at runtime uses it. It arrives because **`ts-node` sits in the root `dependencies`,
  not `devDependencies`**, and pulls `@swc/core` and `typescript` in as peers. The built
  entrypoint does not need it: `build/ace.js` is rewritten by the assembler to a bare
  `await import('./bin/console.js')` and **never registers the `ts-node/esm` hook** — only the
  dev-time root `ace.js` does. (`@adonisjs/assembler` and `typescript` are also present but
  legitimately so: `@adonisjs/core` declares the assembler as a regular dependency, which is
  upstream's choice, not this repo's.)

  Not changed here. Moving a dependency between sections is a Phase 1 concern, it changes the
  root lockfile, and it needs its own clean `npm ci` plus a rebuild to confirm nothing at
  runtime reaches for `ts-node` — which is work with its own verification, not a footnote to
  this task. The image is correct as it stands; it is merely fatter than it needs to be.

- [x] **T4.2 — Compose the app with a pinned `postgres:16`.** ✅ Done 2026-09-29. Added
  `compose.yaml` (three services — `db` on `postgres:16`, `app` built from T4.1's Dockerfile,
  `caddy` on `caddy:2-alpine`) and a `Caddyfile`. Named volumes `pgdata`, `caddy_data` and
  `caddy_config`; a TCP healthcheck on the database; `depends_on: condition: service_healthy`
  gating the app.

  **The healthcheck needed `-h 127.0.0.1`, and that turned out to be load-bearing rather than
  stylistic.** On first run the postgres entrypoint starts a *temporary* bootstrap server that
  listens on the unix socket only. The obvious `pg_isready -U … -d …` talks to that socket, so
  it reports "accepting connections" during initialisation — the healthcheck would pass,
  `depends_on` would release the app, and the temporary server would then be shut down and
  restarted underneath it. Measured rather than assumed, with a 20-second init script:

  | during init | `pg_isready` (socket) | `pg_isready -h 127.0.0.1` |
  |---|---|---|
  | t=6s | **accepting** ❌ | refused ✅ |
  | t=9s | **accepting** ❌ | refused ✅ |
  | t=12s | **accepting** ❌ | refused ✅ |
  | t=18s (init done) | accepting | accepting ✅ |

  So the socket form is wrong for exactly the window the healthcheck exists to cover.

  **Other decisions worth recording.**
  - **Postgres timezone set deliberately**, closing T3.4's note: `-c timezone=UTC -c
    log_timezone=UTC` as explicit server flags rather than relying on whatever the OS TZ was at
    `initdb` time. It changes nothing about correctness — the 78 `timestamptz` columns store
    absolute instants either way — only that psql now prints the same instants the app logs.
  - **Neither 5432 nor 3333 is published.** Caddy is the only ingress, so the proxy cannot be
    bypassed, and the container's Postgres cannot collide with the development one on the host.
    Maintenance goes through `docker compose exec db psql`.
  - **Database credentials interpolate from the app's own `DB_*` variables** into `POSTGRES_*`,
    so the two cannot drift into "password authentication failed". Each uses `${VAR:?message}`,
    which fails before anything starts.
  - **The app healthcheck uses Node's global `fetch`.** `node:22-bookworm-slim` has neither
    curl nor wget, and adding one purely for a healthcheck would be a dependency for its own
    sake.
  - **`HOST` and `TRUST_PROXY` are pinned in the service rather than left to the env file**,
    because both fail invisibly: the wrong `HOST` gives a 502 with a clean application log, and
    the default `TRUST_PROXY=loopback` silently logs Caddy's address as every client's IP,
    since a sibling container is not loopback.
  - Managed Postgres (T6.4) stays available: drop the `db` service and its `depends_on`, point
    `DB_HOST` at the provider. Noted in the file.
  - Migrations are deliberately absent from every service (T4.3), with a comment saying so, so
    that nobody helpfully adds them to the entrypoint later.

  ⚠️ **Compose interpolation and container environment are two different mechanisms**, and
  conflating them is easy. `--env-file` sets what Compose substitutes into `compose.yaml`;
  `env_file:` sets what exists inside the container. On the server they coincide, because `.env`
  *is* the production file (T6.3) and `docker compose up -d` needs no flags. Locally they must
  not, or the stack would consume the development `.env`. `env_file: ${ENV_FILE:-.env}` ties the
  two together so one flag is enough:

  ```
  cp .env.production.example .env.docker   # fill in; set ENV_FILE=.env.docker, DB_HOST=db
  docker compose --env-file .env.docker up -d
  ```

  `.env.docker` was added to **both** `.gitignore` and `.dockerignore` — it holds the same
  secrets as `.env`, so it must reach neither git nor an image layer.

  ⚠️ **Found while testing: the development `.env` is not parseable by Compose.** Line 16 is a
  comment missing its `#` (`For local development, you can use Mailpit or similar:`). Adonis's
  dotenv reader ignores the line; Compose rejects the whole file with `unexpected character ","
  in variable name`, and then proceeds with **no variables at all**. Left alone — it is the
  developer's gitignored local file and the documented workflow never has Compose read it — but
  the failure mode matters if the same slip ever reaches a production `.env`. It degrades safely
  here: the `${VAR:?}` guards turn "no variables" into an immediate error naming each missing
  one, rather than a database quietly created with unintended credentials. Verified by running
  Compose against `.env.production.example`, whose deliberately blank values produce exactly
  that, naming `DB_USER`, `DB_PASSWORD` and `DB_DATABASE`.

  ⚠️ **Non-standard published ports change the redirect target.** Caddy's automatic HTTP→HTTPS
  redirect names the canonical port, so locally `http://localhost:8080/` returns 308 to
  `https://localhost/`, not `https://localhost:8443/`. Correct on the server, where the ports
  *are* 80 and 443; locally, request the HTTPS URL directly. Noted in `compose.yaml` so T5.3
  does not read it as a bug.

  *Done when:* `docker compose up` brings up all three and the app connects. — verified:

  | check | result |
  |---|---|
  | `docker compose up -d` | all three up; ordering visible as `db Waiting → db Healthy → app Started` |
  | **the app connects** | pg-boss created its **8 tables** in the container's Postgres — a real authenticated connection, not just a boot |
  | database timezone | `timezone` and `log_timezone` both `UTC` |
  | HTTPS through Caddy | 200 over HTTP/2, certificate **validated against Caddy's internal CA root** (`ssl_verify_result=0`), not `--insecure` |
  | Angular bundle through the proxy | 200, 558,213 bytes |
  | named volume for Postgres data | marker row written → `docker compose down` → `up` → **row still present** |
  | healthchecks | `app` and `db` both report `healthy` |
  | missing `DB_*` | Compose refuses to start and names each variable |
  | secrets | no `.env*` inside the built image |
  | development untouched | dev `.env` md5 unchanged (`02c6d37c…` before and after); container 5432 unpublished, the development Postgres was never contacted |

  Validating the certificate against Caddy's own root rather than passing `--insecure` is what
  makes the HTTPS row meaningful — it proves TLS termination genuinely works, which is what
  T5.3's login and session checks will depend on.

  Afterwards the stack was taken down with `down -v` and the test image removed, so no
  throwaway state remains. `.env.docker` is left in place for T5.1.

- [x] **T4.3 — Run migrations as an explicit one-off.** ✅ Done 2026-09-30. Added
  **`scripts/migrate.sh`** as the one documented command, and a **Database migrations** section
  in the README covering it, the rollback position and the managed-Postgres variation. Nothing
  in the image or in `compose.yaml` touches the schema. There are 55 migrations (verified
  against `adonis_schema` on 2026-09-19; the artifact's "59" is stale).

  The script does three things that have to happen together, because each one fails silently
  on its own: it takes a `pg_dump` into `backups/` with a checksum beside it, applies
  migrations with `--force`, and then **verifies by counting** applied migrations against the
  migration files in the image. It refuses to report success unless those match.

  **That count is the whole point, because the exit code is useless here.** Measured
  2026-09-30: in production, non-interactively, `migration:run` *without* `--force`
  auto-answers its own prompt with "no", creates **0 tables**, and exits **0**. A deploy step
  checking `$?` would report success having done nothing.

  ⚠️ **And the application would look fine.** Booted against a completely unmigrated database,
  the app container reaches **`healthy`** — the healthcheck serves the SPA and never touches
  Postgres. So the silent no-op produces a green stack serving a UI whose every API call comes
  back empty. That is worth carrying into **T7.3**, which already calls for an uptime check
  "against a route that touches the database" — this is the concrete reason why.

  **On rollback, recorded in the README rather than left to memory:** `migration:rollback` is
  *not* the rollback procedure. On a fresh database all 55 migrations occupy a single batch and
  the bare command rolls back the last batch — measured, that took 34 tables and 3 materialized
  views down to 2 bookkeeping tables and none. Recovery is restoring the dump this script took
  plus redeploying the previous image tag (T7.4). `migration:fresh`, `reset` and `refresh` are
  documented as not used.

  *Done when:* a documented command applies migrations and the app image never mutates schema.
  — both verified against a throwaway Compose database:

  | check | result |
  |---|---|
  | fresh, empty database | 0 → **55** applied, exit 0, dump written |
  | re-run, already current | 55 → 55, exit 0 — idempotent |
  | migration genuinely fails | **exit 1**, dump already taken, error surfaced, no false success |
  | dump integrity | `sha256sum -c` verifies |
  | **app image mutates schema?** | booted against an empty database: **0 application tables, no `adonis_schema`, 0 matviews** |
  | runtime migrator | no code in `app/`, `bin/`, `start/`, `config/` or `providers/` invokes it |

  **One honest exception to "never mutates schema":** pg-boss creates its own `pgboss` schema
  (8 tables) at runtime, outside the migration system. That is the job system's own
  bookkeeping, not application schema, and it is why a `migration:rollback` would strip the app
  schema while leaving the job schema behind.

  **Two defects found and fixed while writing the script**, both of which would have made it
  fail in exactly the situation it exists for:
  1. The "count applied migrations, tolerating a missing table" query was written as one
     statement with a `CASE` guard. Postgres parses and plans the whole statement before
     evaluating anything, so naming a missing relation in a branch that never runs **still
     fails at parse time** — the script died on its first run against a first deployment, the
     one case the guard was for. Split into an existence check followed by the count.
  2. The checksum sidecar recorded a repo-relative path, so `sha256sum -c` only verified from
     the repository root — useless once **T7.2** copies dumps off the host. Now written from
     inside the backup directory as a bare filename.

  `backups/` is excluded from git and from the Docker build context; the dumps hold the full
  production dataset.

  ⚠️ **Scope limit:** the script expects the `db` service from `compose.yaml`, which is also
  where it gets `pg_dump` — the app image has no Postgres client. For managed Postgres (T6.4)
  the README documents the manual path instead: the provider's snapshot, then
  `docker compose run --rm --no-deps app node ace migration:run --force`, then confirming the
  count. Not abstracted, because T6.4 is still an open decision and guessing at its shape would
  have meant writing untested code.

- [x] **T4.4 — Settle the reminder worker topology.** ✅ Done 2026-09-30.
  **Decision: exactly one application instance, worker enabled.** `compose.yaml` runs a single
  `app` service and `REMINDER_WORKER_ENABLED=true` in both templates, which matches. Written up
  in a rewritten **Background jobs** section of the README, and — more usefully — as a comment
  on the `app` service itself, which is where someone would go to add `deploy: replicas:`.

  ⚠️ **This task's own recommendation does not work, and that is the main finding.** The
  description says that for more than one instance you set `REMINDER_WORKER_ENABLED=false` on
  web instances and run one dedicated worker container. **That flag is not an off switch.** It
  only decides whether the worker starts *at boot*:

  ```
  bin/server.ts  app.booted()  →  ReminderService.start()          gated by the flag
  controller     scheduleReminder() → enqueueReminder()
                                 →  await this.start()             NOT gated
                                 →  boss.work(queueName, handler)  ← registers a worker
  ```

  `enqueueReminder` calls `start()` itself, and `start()` registers a consumer with
  `boss.work()`. So a "web" instance booted with the flag false becomes a worker the first time
  a request schedules a reminder — reached from
  `development_planner_controller.ts:1368`. You would end up with one worker per instance that
  has ever written a reminder: precisely the situation the flag was supposed to prevent, and
  silent, because an extra worker looks exactly like a working one.

  Supporting a web/worker split needs a change in `app/services/reminder_service.ts`:
  separate *connecting* to pg-boss (needed by anything that enqueues) from *registering a
  consumer* (`boss.work()`, wanted on one instance only), then have `bin/server.ts` always do
  the former and the latter only when the flag is set. Not done here — the deployed topology is
  a single instance, so it would be untested code for a configuration nobody is running. It is
  written down in the README instead, next to the reason.

  **Two defects fixed rather than just described.**

  1. ⚠️ **The flag silently meant the opposite of what was written.** It was read as
     `(env.get(...) ?? 'true') !== 'false'`, so `FALSE`, `0`, `no` and `off` all **enabled** the
     worker. Someone disabling it in the most natural way would have got the thing they were
     turning off. It is now validated in `start/env.ts` like the rest of Phase 3's variables:
     `true`/`false` only (trimmed, case-insensitive), defaulting to true, anything else refuses
     to boot naming the variable and the value received.
  2. **Shutdown was gated on the same flag**, so a process booted with the worker "disabled"
     that had lazily started one would never call `ReminderService.stop()` — the pg-boss
     instance was left to process exit rather than stopped cleanly. `app.terminating` now stops
     unconditionally; `stop()` is already a no-op when nothing is running.

  *Done when:* the intended topology is written down and the variable is set to match. —
  verified against the container, not by inspection:

  | case | result |
  |---|---|
  | `REMINDER_WORKER_ENABLED=maybe` | **refuses to boot**, exit 1, message names the variable and the received value |
  | `REMINDER_WORKER_ENABLED=FALSE` | worker **not** started, no `pgboss` schema created — previously this would have enabled it |
  | `REMINDER_WORKER_ENABLED=true` | `pg-boss worker started`, `pgboss` schema created |
  | SIGTERM with the worker running | `pg-boss worker stopped` logged, container exits in 0.93 s |
  | development `.env` (variable absent) | resolves to boolean `true` — local behaviour unchanged |

  The last row is the standing constraint: the dev `.env` does not set this variable at all, so
  the new validator returns its default and `npm run dev` is unaffected. T5.4 re-checks it.

  **Phase 4 is complete.**

## Phase 5 — Prove parity (THE GATE — do not pass with failures)

Everything so far is verified on this machine, against the real data, before a server is
involved. Failures here are cheap; the same failures after cutover are not.

- [x] **T5.1 — Run the image against a throwaway Postgres 16.** ✅ Done 2026-10-01. Stack up on
  **8080/8443** (`CADDY_HTTP_PORT` / `CADDY_HTTPS_PORT` in `.env.docker`), migrations applied
  with `scripts/migrate.sh` from T4.3 (0 → **55**, its own count check passing), sysadmin
  created, and the full path exercised through Caddy over HTTPS.

  ⚠️ **The gate earned its place immediately: creating the sysadmin failed.**
  `database/seeders/role_seeder.ts` — the project's only bootstrap path, which seeds the three
  app roles and the first `sysadmin@example.com` account — died on a fresh database with:

  ```
  insert into "emp_data" ... - null value in column "co_id" of relation "emp_data"
                               violates not-null constraint
  ```

  A later migration made `emp_data.co_id` **NOT NULL with a foreign key to `cos`**, and the
  seeder was never updated, so the first employee record cannot exist before an organisation
  does. This never showed up in development because that database already had its rows from
  before the constraint landed — it only fails on a database created from scratch, which is
  **exactly and only what a production cutover is**. The symptom would have arrived at the
  worst possible moment: a freshly provisioned server with no way to log in.

  Fixed in the seeder: it now creates (or reuses) a `Bootstrap Organisation` row and attaches
  the sysadmin's `emp_data` to it. The name is deliberately obvious placeholder text, since
  real organisations arrive through the application and the competency imports (T7.1).
  `users.co_id` is left null on purpose — that column *is* nullable, and a `sys_admin` is not
  scoped to one organisation.

  *Done when:* the containerized app serves the Angular UI and a login succeeds over the proxy.
  — both verified against the container through Caddy, never against the dev server:

  | check | result |
  |---|---|
  | Angular UI over HTTPS | 200, HTTP/2, **certificate validated against Caddy's internal CA** (`ssl_verify_result=0`), `<title>Web</title>` |
  | bundle the page references | `main-WI4F6RS4.js`, 200, 558,213 bytes through the proxy |
  | migrations | `scripts/migrate.sh` → 0 → 55, verified by count |
  | sysadmin created | `sys_admin` role, bootstrap org, `emp_data` row |
  | **login over the proxy** | **200**, `{"role":"sys_admin","mustChangePassword":true}` |
  | session cookie | `adonis-session` set **Secure + HttpOnly**, plus `XSRF-TOKEN` |
  | session round-trip | `GET /api/auth/me` with the jar → **200**, returns the user |
  | control, no cookie | same request → **401** |
  | Caddy in the path | the login request appears in Caddy's access log |

  That control row is what makes the round-trip mean anything: without it, a 200 could simply
  be an unauthenticated endpoint. 401 without the cookie and 200 with it proves the session
  genuinely survived the proxy.

  **The development database stayed untouched**, as required: `users` still 16 and `cos` still
  2 on `127.0.0.1:5432`, and the dev `.env` md5 unchanged across the whole exercise. The
  container's Postgres is never published to the host, so the two cannot be confused.

  **Note for T5.2 and T5.3: the stack is left running.** Phase 5 continues against it —
  tearing it down would mean re-migrating for no reason. Bring it down with
  `docker compose --env-file .env.docker down -v` when Phase 5 is finished. The sysadmin
  password is the seeder's `Change@Me123` and the account carries `mustChangePassword`, so
  routes behind `middleware.forceChangePassword()` will redirect until it is changed — worth
  knowing before T5.3 reads a redirect as a failure.

- [x] **T5.2 — Restore the real data and check the views.** ✅ Done 2026-10-01. Verified the
  T0.2 dump's checksum first (`sha256sum -c` → OK), stopped the app so nothing could write
  mid-restore, dropped the `public` and `pgboss` schemas, and ran
  `pg_restore --no-owner --no-privileges` into the container's Postgres. **Exit 0, no errors
  on output.**

  Checked the dump's table of contents *before* restoring, because this task's warning is
  precisely that a restore can omit the views: all three appear both as `MATERIALIZED VIEW`
  and as `MATERIALIZED VIEW DATA` entries, which is the refresh step that populates them.

  | inventory | T0.2 recorded | restored here |
  |---|---|---|
  | public tables | 34 | **34** |
  | materialized views | 3 | **3** |
  | `pgboss` tables | 8 | **8** |
  | `adonis_schema` rows | 55 | **55** |

  *Done when:* counts match and the Lead Associate role displays its 31 tasksets. — both:

  | check | expected | result |
  |---|---|---|
  | `fn_fnroles` where fnid=3 | 4 | **4** |
  | `roletasksets` where fnid=3 | 144 | **144** |
  | `roleskills` where fnid=3 | 116 | **116** |
  | `users` / `emp_data` / `tasksets` | 16 / 106 / 400 | **16 / 106 / 400** |

  **Lead Associate, through Caddy over HTTPS with a real session** —
  `GET /api/fnfnroles/3/4` returned 200 with `fnName: "Chemical - Trombay"`,
  `roleName: "Lead Associate"`, and **31 distinct tasksets**. `GET /api/fnfnroles` returned 10
  roles including all four Chemical–Trombay ones, which is the list the UI loads first.

  **Worth pinning down, because the raw number looks wrong:** the endpoint returns **36 rows**,
  not 31. `roletasksets` carries one row per sub-function × taskset — Lead Associate spans 6
  sub-functions — and **5 of those rows have a NULL `taskset`**. So 36 rows − 5 null = 31
  distinct tasksets, which is the figure this task names. SQL's `count(distinct taskset)` and
  the API payload agree on 31; they only disagree with a naive row count. (55 rows across the
  whole matview have a null taskset, so this is a property of the source data, not of this
  role.)

  ⚠️ **Verified through the API, not through a browser.** No browser automation is available
  in this environment, so "displays" was checked by calling the exact endpoints the Angular app
  calls, over HTTPS through the proxy, with a logged-in session — the app's real read path end
  to end. Pixels were not inspected.

  ⚠️ **Finding for T7.1: three sequences sit behind their table's maximum id.**

  | sequence | last_value | max(id) |
  |---|---|---|
  | `fn_cats_id_seq` | 1 | 7 |
  | `ks_cats_id_seq` | 1 | 9 |
  | `wlevels_id_seq` | 1 | 12 |

  29 of 32 sequences are correct. **This is not a restore defect** — the development database
  is byte-for-byte in the same state, which is itself the proof that the restore was faithful
  rather than lossy. It is pre-existing: those three reference tables were populated with
  explicit ids by the competency import and never through their sequences, so the next insert
  Lucid makes into any of them asks for id 1 and hits a duplicate key violation. **T7.1 loads
  more workbooks into exactly these tables.** The fix is a `setval` per sequence, deliberately
  not applied here — it is a change to real data that belongs with the import work, not
  smuggled into a verification step.

  **Two things T5.3 needs to know.**
  1. The dump **already contains `sysadmin@example.com`** (id 11, created 2026-04-10), so
     re-running `role_seeder` *updated* that account rather than inserting one — `users` stayed
     at 16. It did add one `cos` row, so the container has 3 where development has 2.
  2. The account's password is now **`Parity@Test456`** and `mustChangePassword` is cleared.
     T5.1's warning proved real: the protected competency routes returned
     **403 `E_MUST_CHANGE_PASSWORD`** until the password was changed, which is
     `middleware.forceChangePassword()` working correctly, not a failure.

  **The development database stayed untouched** throughout: `users` 16, `cos` 2,
  `roleskills` for fnid=3 still 116 on `127.0.0.1:5432`, and the dev `.env` md5 unchanged.
  The stack is left running for T5.3.

- [x] **T5.3 — Exercise the paths that only break in production.** ✅ Done 2026-10-03, all four
  against the container through Caddy over HTTPS, never the dev server. A Mailpit container was
  attached to the Compose network and `SMTP_HOST=mailpit` set in `.env.docker` (the local test
  file only — `compose.yaml` is untouched, since production uses a real relay).

  ⚠️ **This gate found a bug that makes every reminder fail to deliver.** See check 4.

  **1. Session survives a redirect — PASS.** Logged in over HTTPS, then started a request on
  **plain HTTP** and followed the redirect: Caddy returned **308** to `https://localhost/...`,
  curl followed it, and the app answered **200** with the authenticated user. The `Secure`
  cookie was correctly *withheld* on the HTTP hop (which never reached the app) and presented
  on the HTTPS hop. `adonis-session` is `Secure` + `HttpOnly`.

  *Testing note for whoever repeats this:* `curl --resolve` cannot do this — it refuses a
  `host:port:addr:port` entry, so the redirect to the canonical `:443` is unreachable when
  Caddy is published on 8443. `--connect-to localhost:443:127.0.0.1:8443` is the flag that
  works.

  ⚠️ **2. CSRF — the configured behaviour is correct, but it protects nothing.** The exemption
  works exactly as written: an `/api/` POST with no CSRF token returns **200**, and shield is
  armed (an `XSRF-TOKEN` cookie is issued). But the premise of this check — "submit a form that
  trips CSRF" — **cannot be satisfied, because no such form exists**:

  | | count |
  |---|---|
  | routes in total | 40 |
  | state-changing (POST/PUT/PATCH/DELETE) | 21 |
  | **state-changing routes NOT under `/api/`** | **0** |

  The only non-`/api/` route in the application is the SPA catch-all `GET /*`. So
  `exceptRoutes: url.startsWith('/api/')` exempts **21 of 21** state-changing routes and CSRF
  currently guards nothing. Shield sits in the *router* middleware stack, which runs only on
  matched routes, so a POST to a non-existent path returns 404 rather than a CSRF error — the
  mechanism is sound and would engage the moment a non-`/api/` state-changing route is added.

  **What actually protects these routes is `sameSite: 'lax'` on the session cookie**
  (`config/session.ts`), which stops a cross-site POST from carrying the session at all. That
  is a real defence, so this is not an open hole — but the protection is the cookie attribute,
  not shield, and anyone reading `shield.ts` would conclude otherwise.

  **3. Password reset uses `APP_URL` — PASS, end to end.** `POST /api/auth/forgot-password`
  through the proxy delivered mail from `noreply@fcm.local` (so `MAIL_FROM_ADDRESS` is
  honoured). The emitted link was
  `https://localhost:8443/reset-password?token=…&email=…` — the configured `APP_URL` exactly,
  **no `localhost:3333`, no doubled slash**. Then the link was actually *used*: the token was
  posted to `/api/auth/reset-password` (200) and a subsequent login with the new password
  succeeded (200). The link is correct *and* functional, not merely well-formed.

  ⚠️ **4. Reminder fires at the intended local time — PASS, but only after fixing a bug that
  made delivery impossible.**

  The first scheduled reminder was created and enqueued correctly and then **the job failed**:

  ```
  E_MISSING_MODEL_ATTRIBUTE: Relation "DpActionPlan.plan" expects "developmentPlanId"
  to exist on "DpActionPlan" model, but is missing.
  ```

  `@belongsTo(() => DevelopmentPlan)` was declared with no `foreignKey`. Lucid derives the key
  from the **related** model's name, giving `developmentPlanId` — but the column is `plan_id`
  and the models declare `planId`. The worker preloads this relation to find the recipient, so
  **every reminder job would have failed at delivery**, in production, silently: the row is
  written, the job is queued, the send throws inside the worker, and nothing in the request
  path ever notices. Nobody would learn that reminders had never been sent.

  It never surfaced in development because the worker had no jobs to process — exactly the
  condition T3.4 recorded ("pg-boss has no queued jobs"). Only running the worker against a
  real enqueued job reveals it, which is this task's entire purpose.

  **The same defect is in five models** — `dp_action_plan`, `dp_other_skill`,
  `dp_focus_skills_proficiency`, `dp_focus_skills_target`, `dp_target_role` — all declaring
  `planId` and all relying on the wrong derived key. Only `dp_action_plan.plan` is currently
  used (by `ReminderService`); the other four are landmines that throw the first time anyone
  preloads them, and TypeScript cannot catch any of it because the name resolves at runtime.
  All five now name `foreignKey: 'planId'` explicitly, with the reason in a comment.

  After the fix the reminder delivered **within 5 seconds**: pg-boss job `completed`, mail in
  Mailpit — *"Development Plan Reminder: Sample dev task"* to the plan owner — and
  `last_sent_at` written.

  **And it fires at the right local time.** With `TZ=UTC` confirmed inside the container and
  `APP_TIMEZONE=Asia/Kolkata`, `REMINDER_SEND_HOUR=9`:

  | reminder | `next_scheduled_at` (UTC) | in Asia/Kolkata |
  |---|---|---|
  | legacy row 3 | `2026-06-05 00:00:00+00` | **05:30** ← old accidental midnight-UTC anchor |
  | legacy row 4 | `2026-08-21 00:00:00+00` | **05:30** ← same |
  | **newly scheduled** | `2026-08-24 03:30:00+00` | **09:00** ✅ |

  That contrast is T3.4's migration note made visible: pre-existing rows keep their old anchor,
  newly written ones land on the chosen hour. `anchorCalendarDate` was also checked directly in
  the container — `2026-06-15` → `09:00+05:30` = `03:30Z` with the calendar day kept, and
  `Europe/London` → `09:00+01:00` = `08:00Z` — reproducing T3.4's host-side table inside the
  deployed process. **This closes the container half of T3.4, which was explicitly deferred
  here.**

  *Done when:* all four pass against the container, not the dev server. — 1, 3 and 4 pass; 2's
  configured behaviour is verified but the check as written is unsatisfiable, recorded above
  rather than waved through.

  Test rows were removed afterwards (`dp_reminders` back to its restored 2) and the dev
  database was untouched throughout. **The stack and the Mailpit container are left running**
  for T5.4/T5.5; note that `.env.docker` now points `SMTP_HOST` at `mailpit`.

- [x] **T5.4 — Confirm local development still works.** ✅ Done 2026-10-03. Stopped the Compose
  stack and the container Mailpit, started host Mailpit (`mailpit --smtp 127.0.0.1:1025`), and
  walked the four T5.3 paths against `npm run dev` on `http://localhost:3333` with local
  Postgres on `127.0.0.1:5432`.

  **The strongest evidence turned up by accident.** A `npm run dev` had been running
  **continuously since 28 September** — before Phase 2 — and it is still serving. Its child
  process restarted at `11:43:07`, the exact moment the T5.3 model fix was written, so it has
  hot-reloaded its way through every change in Phases 1–5 and still works. A *fresh*
  `npm run dev` was also started and booted cleanly in 1.17 s with the pg-boss worker up; it
  only picked a different port because 3333 was already taken, and was then stopped so the
  developer's original process was left as found.

  | path | result |
  |---|---|
  | **1. login + session** | 200 over plain HTTP; `GET /api/auth/me` 200 with the cookie, **401 without** |
  | **2. CSRF** | `/api/` POST with no token → 200, the same exemption behaviour as the container |
  | **3. password reset link** | `http://localhost:3333/reset-password?token=…`, no doubled slash; token **used end to end**, reset 200, subsequent login 200 |
  | **4. reminder** | scheduled, delivered **in under 5 s**, pg-boss job `completed`, mail in Mailpit |

  *On path 1:* "survives a redirect" has no local analogue — there is no TLS proxy and so no
  HTTP→HTTPS redirect. What was verified instead is the thing the redirect was testing: the
  session persists across requests, and the cookie is correctly **not** `Secure` locally
  (`secure: app.inProduction` is false) where it *was* `Secure` in the container. That
  difference is the configuration working as designed, not drift.

  *On path 2:* unchanged from T5.3 — the exemption behaves as configured, and still no route
  exists that could trip CSRF.

  **The real question this task asks is whether anything now quietly assumes the container.
  Nothing does, and here is the proof:** `start/env.ts` validates **23** variables and the dev
  `.env` sets only **14**. All **9** absent ones fall back to pre-containerisation behaviour,
  and every one of them was exercised in this run rather than assumed:

  | absent variable | observed fallback |
  |---|---|
  | `APP_URL` | `http://localhost:3333` — seen in the delivered reset link |
  | `APP_TIMEZONE` / `REMINDER_SEND_HOUR` | `Asia/Kolkata` / `9` — anchored `2026-06-15` to `03:30Z` |
  | `REMINDER_WORKER_ENABLED` | true — worker started, reminder delivered |
  | `TRUST_PROXY` | `loopback` — app boots, no proxy present |
  | `SMTP_USERNAME` / `SMTP_PASSWORD` | unset — unauthenticated Mailpit accepted the mail |
  | `MAIL_FROM_ADDRESS` / `MAIL_FROM_NAME` | fallback `noreply@example.com` — seen on the message |

  **Timezone refinement to T3.5.** That task cautioned that `TZ` in `.env` is loaded after Node
  starts and so is "platform-dependent". On this toolchain it demonstrably *does* take effect:
  the host system zone is `Asia/Kolkata`, yet the dev process reports
  `EFFECTIVE_ZONE=UTC, offset 0`. Dev and container therefore agree at UTC. Keeping `TZ` in the
  container environment as well (T3.5, T4.1) remains the right belt-and-braces.

  One rendering difference, expected and harmless: psql against the dev database prints
  `2026-06-05 05:30:00+05:30` where the container prints `2026-06-05 00:00:00+00`. Same
  instant — the dev database's session zone is `Asia/Kolkata` while T4.2 set the container's to
  UTC deliberately. Exactly the confusion T3.4 predicted and T4.2 removed for the deployment.

  *Done when:* the local workflow is identical to what it was before T0.1. — yes. No new
  required variable, no new step, no container dependency; the same two commands
  (`mailpit`, `npm run dev`) against the same local Postgres.

  **The development database was returned to its exact baseline.** A disposable account
  (`t54-check@example.com`) was created rather than changing any existing password — the dev
  `sysadmin` password is not the seeder default, and resetting a real account's credentials to
  run a test would have been a poor trade. Counts before and after are identical: users 16,
  emp_data 106, dp_reminders 2, password_resets 1, pgboss jobs 0.

  Housekeeping: removed an orphaned `fcm-app-run-…` container left behind by T5.3's hung
  one-off. **State now: containers stopped, host Mailpit running, the developer's original
  `npm run dev` still running.** T5.5 (`node ace test`) needs none of the containers.

- [x] **T5.5 — Run the test suite, and know what it does not cover.** ✅ Done 2026-10-03. The
  suite now passes — **4 tests, 2 functional spec files, ~8 s, exit 0, repeatable** — and its
  limits are written up in the README's rewritten **Tests** section.

  ⚠️ **It did not pass when I started. All 4 tests failed**, and the suite had clearly been
  broken for some time: its fixtures predate two schema changes, in exactly the way T5.1's
  seeder did.

  | failure | cause |
  |---|---|
  | `null value in column "co_id" of relation "emp_data"` | the scenario builds a `cos` row but never passed `coId` to `EmpData.create` — **the same defect as T5.1's `role_seeder`** |
  | `No active performance-learning period is configured for this company` | misleading message. `getCurrentPeriodForUser` returns null **only when `user.coId` is falsy**, and auto-creates a period otherwise. The real cause was `User.create` not setting `coId` either |

  Both fixed in both spec files (4 sites each). Worth noting that the second error names a
  missing learning period, which is not what was wrong — the period would have been created
  automatically had the user been attached to a company.

  ⚠️ **Then the suite passed and refused to exit.** Not a hang during the run: it printed
  `PASSED / Tests 4 passed (4) / Time 3s` and then sat there indefinitely. The giveaway was the
  **last line of the log, written after the summary**:

  ```
  [ReminderService] pg-boss worker started
  ```

  This is T4.4's lazy worker again. No test starts the worker deliberately; the enqueue path
  calls `ReminderService.start()` itself, so the reminder test leaves a supervised pg-boss
  instance holding a database connection, and `forceExit: false` in `adonisrc.ts` makes Japa
  wait for the event loop to drain. **In CI that is a green suite that never finishes** — the
  worst shape, since the job burns its timeout and the result looks like infrastructure
  flakiness rather than a code problem.

  Diagnosing it took two wrong turns worth recording: a global count of
  `adonisjs-6-explr-reminder-worker` connections is **useless here**, because the long-running
  dev server holds several of its own, and the parent `node ace test` process holds no
  connections at all — the child (`bin/test.js`) does. Attributing handles to the child pid is
  what settled it.

  Fixed with a `runnerHooks.teardown` in `tests/bootstrap.ts` that calls
  `ReminderService.stop()` — closing the resource rather than papering over it with
  `forceExit: true`. The run now ends with `pg-boss worker stopped` and exits 0.

  *Done when:* the suite passes and its limits are recorded in the README. — both. The README
  now separates what the suite covers, what it does not, and what to know before running it.
  **The sharpest limit is recorded in its own words:** there is a test named *"reminder
  sequences and csv export"*, and it passed throughout the entire period when every reminder
  job failed at delivery (T5.3). It checks sequencing and formatting, never that the worker can
  send. Nothing in the suite touches the competency import or the three materialized views
  either, so a restore that leaves them empty would not fail a single test — which is exactly
  why T5.2 and T5.3 do the real verification.

  Also recorded: there is **no `.env.test`**, so the suite runs against whatever `.env` points
  at, normally the development database. Each test is wrapped in a global transaction and rolls
  back — verified, all four table counts identical before and after three consecutive runs —
  though id sequences still advance, since `nextval` is not transactional. The `unit` suite is
  configured in `adonisrc.ts` but has no test files.

  **Phase 5 is complete — the parity gate passed with no outstanding failures.** Across it the
  gate caught four real defects that development had never surfaced: the seeder's missing
  `co_id` (T5.1), the `planId` foreign key that broke every reminder delivery (T5.3), and these
  two fixture faults plus the non-exiting suite. All were production- or
  fresh-database-only — none would have appeared before cutover.

## Phase 5b — Upgrade to AdonisJS 7 before cutover

Added 2026-12-19. AdonisJS 7 shipped on 2026-02-25 and requires **Node 24**. Phase 5 proved
parity on v6 / Node 22, but **Node 22 reaches end of life on 2027-04-30** and v6's own EOL is
announced as "TBD" — deploying on either means a forced upgrade within months, against live
data. Nothing is in production yet, so this is the cheapest moment the upgrade will ever have.
Upgrade guide: https://docs.adonisjs.com/v6-to-v7

Scope, from a scan of the codebase on 2026-12-19: most of the guide (Inertia, Edge, Vite,
Bouncer, flash messages, removed helpers, `makeUrl`, `Request`/`Response` imports) **does not
apply** to this API + Angular app. What does is listed per task below.

**The phase is a gate in the same sense as Phase 5:** T5b.5 re-runs Phase 5 against the
upgraded image, and Phase 6 does not start on v7 until it passes. If the upgrade stalls, the
v6 work on `deploy-prep` remains deployable unchanged.

- [x] **T5b.1 — Branch and move the toolchain to Node 24.** ✅ Done 2026-12-19. Branch
  `adonis-v7` created. Node **24.24.0** (latest LTS, "Krypton") installed through **nvm**
  rather than replacing the system NodeSource 22 — `/usr/bin/node` is still 22.22.2, reachable
  for the v6 `deploy-prep` branch with `nvm use system`. `.nvmrc` pinned to `24.24.0`, both
  `engines` set to `>=24 <25` (plus the root lockfile's copy), Dockerfile `NODE_IMAGE` →
  `node:24-bookworm-slim`, two comments updated. `@types/node` deferred to T5b.2 with the rest
  of the dependency changes.
  Verified: both `npm ci`s pass from clean on 24.24.0 under `engine-strict` — **the root one
  too**, so the v6 packages tolerate Node 24 — and `web`'s `npm run build` succeeds (only the
  pre-existing `fnfnroles-show.scss` budget warning).
  Machine-level changes, outside the repo: `prefix=~/.npm-global` removed from `~/.npmrc` (nvm
  refuses to run with it) and the `~/.npm-global/bin` PATH line in `~/.bashrc` commented out;
  backups at `~/.npmrc.bak-20261219` and `~/.bashrc.bak-20261219`. Angular CLI 21.0.4, Claude
  Code 2.1.274 and Copilot reinstalled globally under nvm at the same versions; nvm default is
  24.24.0. `~/.npm-global` is left on disk as a fallback.
  ⚠️ **Finding for T5b.5: npm 11.21 (bundled with Node 24.24) skips dependency install scripts
  unless approved** (`allowScripts`). Locally it skipped `esbuild` (web — the build still works,
  esbuild resolves its platform binary from optional dependencies) and `@swc/core` (root —
  removed in T5b.2 anyway). The `node:24` image ships the same npm, so the Docker build must be
  watched for the same thing; if a package genuinely needs its script, approve it in the
  project `.npmrc` rather than disabling the check.
  Original task: Branch `adonis-v7` off
  `deploy-prep`. Install Node 24 locally — the machine runs Node 22.22.2 from the NodeSource apt
  repo (`/usr/bin/node`), whose source is currently disabled (`nodesource.list.distUpgrade`), so
  this needs sudo. Then move every place T1.1 pinned 22: `.nvmrc`, `engines` in **both**
  `package.json` and `web/package.json`, `NODE_IMAGE` in the Dockerfile, and `@types/node`.
  Angular 21 supports Node 24, so `web/` should follow without code changes.
  *Done when:* `node -v` reports 24.x, and both `npm ci`s pass under `engine-strict` — the web
  one at least; the root one only once T5b.2 lands, since v6 packages may reject Node 24.

- [x] **T5b.2 — Upgrade the packages and replace the TypeScript loader.** ✅ Done 2026-12-19.
  Versions taken from the official v7 API starter kit (`adonisjs/starter-kits`, `api/`), which
  was read alongside the upgrade guide:

  | package | v6 | v7 |
  |---|---|---|
  | `@adonisjs/core` | ^6.17.1 | ^7.7.2 |
  | `@adonisjs/lucid` / `auth` / `mail` | 21 / 9 / 9 | ^22.5.1 / ^10.1.1 / ^10.4.1 |
  | `@adonisjs/session` / `shield` / `static` | 7 / 8 / 1 | ^8.4.0 / ^9.0.1 / ^2.0.2 |
  | `@adonisjs/assembler` / `tsconfig` / `eslint-config` | 7 / 1 / 2-beta | ^8.6.2 / ^2.0.0 / ^3.1.0 |
  | `@vinejs/vine` | ^3 | ^4.4.0 |
  | `@japa/runner` / `plugin-adonisjs` / `assert` | 3 / 3 / 4.0 | ^5.4.0 / ^5.2.0 / ^4.2.0 |
  | `typescript` / `eslint` / `hot-hook` | 5.9 / 9 / 0.4 | **^6.0.3** / ^10.15.0 / ^1.1.0 |
  | `@types/node` | ^22 | ^24.19.5 |

  Removed `ts-node` (from **dependencies**), `ts-node-maintained` and `@swc/core`; added
  `@poppinss/ts-exec` and `youch` as dev dependencies. `ace.js` now does
  `import '@poppinss/ts-exec'` — note it was actually registering **`ts-node/esm`** through
  `node:module`'s `register()`, with the `ts-node-maintained` import commented out, so the
  guide's literal find-and-replace would not have matched.
  **TypeScript is 6, not 7.** `typescript@latest` is now 7.1 (the native rewrite); the starter
  kit and the guide both target 5.9/6.0, so 7 is deliberately not taken.
  The two halves had to land in one install: core 7 has an optional peer on assembler 8 and the
  Japa plugin a peer on core 7, so upgrading either set alone fails `ERESOLVE`. Done by writing
  every version into `package.json` and running a single `npm install`, which kept the rest of
  the lockfile in place rather than regenerating it.
  Verified: both `npm ci`s pass from clean on Node 24.24.0; `node ace --help` exits 0 and
  `node ace list` registers **44 commands** — core, Lucid (`migration:*`, `db:*`, `schema:*`)
  and Mail (`make:mail`) all load through ts-exec. (In v7, `ace list` prints JSON when stdout
  is not a TTY.)
  - **`@swc/core` is still installed — as a dev dependency of `@poppinss/ts-exec`** (`~1.16`).
    That resolves T4.1's image-size finding rather than reintroducing it: before, it reached
    the *production* tree through `ts-node` in `dependencies` (107 MB of the 230 MB runtime
    `node_modules`); now `npm ci --omit=dev` leaves it out. Confirm the smaller image in T5b.5.
  - **The T5b.1 `allowScripts` finding, handled:** `package.json` now carries
    `"allowScripts": { "@swc/core": true }`, exactly as the starter kit does; `npm
    install-scripts ls` reports nothing unreviewed. Approved by name, not by version (npm's own
    `approve` writes `@swc/core@1.16.31`, which a patch release would re-trigger). Its
    postinstall only checks that the native binding loads and fetches a WASM fallback if not —
    a no-op on glibc.
  - **`npm audit`: 38 vulnerabilities (1 critical, 22 high) on v6 → 4 on v7.** None of the four
    is in an AdonisJS package: `csv-parse` (moderate; fix is the 7.x major — the CSV import
    path), `mysql2` (high; **unused** — `config/database.ts` hardcodes `postgres`, so it can
    simply be removed), and `js-yaml` / `picomatch` (high; dev tooling only). Left for a
    separate change; not this task's scope.
  - Not yet attempted, by design: `npm run build`, `typecheck` and booting the app — those
    depend on T5b.3's config changes and are its "done when".
  - The Dockerfile header comment still describes the `@swc/core` 1.10.1 pin; T5b.6 updates it.

  Original task: All `@adonisjs/*`
  packages (core, lucid, auth, session, shield, mail, static, assembler, tsconfig,
  eslint-config, prettier-config), `@vinejs/vine` and `@japa/plugin-adonisjs` to their v7-era
  versions. Remove `ts-node`, `ts-node-maintained` and `@swc/core`; add `@poppinss/ts-exec`
  and point `ace.js` at it in place of `ts-node-maintained/register/esm`. Add `youch` as a dev
  dependency — it is no longer bundled.
  Note: `ts-node` currently sits in **dependencies**, not devDependencies — it goes entirely.
  Dropping `@swc/core` also removes the exact-1.10.1 pin that drove T4.1's "Debian, not Alpine"
  decision. **Keep Debian anyway** — the reason weakening is not a reason to change a proven
  base image mid-upgrade; revisit after cutover if at all.
  *Done when:* both lockfiles install from clean (the T1.5 standard) and `node ace --help` runs.

- [x] **T5b.3 — Apply the configuration changes.** ✅ Done 2026-12-19.
  - **`adonisrc.ts`:** `hooks: { init: [indexEntities()] }` added, with a comment recording why
    `indexPages()`, the Vite hook, `generateRegistry()` and `indexPolicies()` are absent (no
    Inertia, Vite, Tuyau or Bouncer). Test globs now `.spec.{ts,js}`. `assetsBundler: false`
    removed — its comment about the Angular build moved into the hooks comment. No v6 hooks
    existed to rename.
  - **`package.json`:** `#generated/*` → `./.adonisjs/server/*.js` added; `#database/*` was
    already present.
  - **Encryption:** `config/encryption.ts` created with the **`legacy`** driver keyed by
    `APP_KEY` (checked against core 7.7.2's own `drivers.legacy({ keys })` signature, and its
    `app_provider` throws at boot without this file). `appKey` and the now-unused `Secret`
    import removed from `config/app.ts`; nothing else imported `appKey`. On boot the session,
    XSRF and encrypted cookies are issued in the same `s:` / `e:` formats as v6.
  - **`.adonisjs/` is git- and docker-ignored.** `indexEntities()` regenerates its 3 barrel
    files on every `serve` and `build`, so it is build output like `build/`. The Docker build
    regenerates it inside `node ace build`.

  **Two type errors surfaced, from TypeScript 6 and Lucid 22 — both fixed:**
  - `development_planner_controller.ts` `saveStage`: `catch (error)` read `error.message`, but
    TS 6 defaults `strict` on, making catch variables `unknown`. Now uses the codebase's
    existing `error instanceof Error ? … : …` idiom.
  - `org_admin_controller.ts:242`: the CSV import merges `empId: number | null` into `User`,
    whose model declared `empId: number`. **The model was wrong** — `users.emp_id` is
    `.nullable()` in its migration and the code already guards `!currentUser.empId`. Lucid 22
    types `merge()` strictly; Lucid 21 did not. Model corrected to `number | null`.
  - That correction exposed **a real bug in `getTeamMembers`**: for a user with no `empId`,
    `.where('mgrId', null)` compiles to `WHERE mgr_id IS NULL`, listing **every unmanaged user**
    as their team. Now returns an empty list, mirroring `assessment_controller.ts:166`.

  **The `strtok3` override had to go.** First boot failed with `The requested module
  'strtok3/core' does not provide an export named 'createTokenizerView'`. `package.json`
  carried `"overrides": { "strtok3": "8.0.1" }` (from 2025-04-15, consolidated in T1.2) for a
  v6-era conflict under `bodyparser` → `file-type`. v7's `bodyparser` 11 → `file-type` 22 needs
  `strtok3` ^10, so the pin that fixed v6 broke v7. Removed; the tree now resolves a single
  `strtok3@10.10.1` with nothing invalid in `npm ls`. The README's npm-only section, which
  cited the pin as its reason, is rewritten.

  Verified from clean (`rm -rf node_modules .adonisjs && npm ci`): `tsc --noEmit` exit 0;
  `npm run build:all` exit 0 with `build/public/index.html` and `build/config/encryption.js`
  present; `npm run dev` boots against the local database — SPA `200 text/html`,
  `/api/auth/me` `401` JSON, an invalid login payload `422` with field errors, and a wrong
  password `400` `E_INVALID_CREDENTIALS` (same status as v6) after a successful `EmpData`
  query. A successful login was **not** exercised (no known dev password) — T5b.5 covers it.
  - ⚠️ **Finding — pre-existing authorization bug, not caused by v7 and not fixed here.**
    `development_planner_controller.ts` lines ~363, ~983 (`saveStage`) and ~1484 authorize a
    manager with `subjectUser.mgrId !== currentUser.empId`. Both columns are nullable and
    `null !== null` is false, so **a user with no `empId` passes the check for any user whose
    `mgr_id` is null** — viewing and overwriting their plan. The dev database has 1 user of 16
    with no `emp_id` and 1 with no `mgr_id`. `assessment_controller.ts:293` does it correctly
    (`!currentUser.empId || …`). Fix before cutover, as its own change.
    ✅ **Fixed 2026-12-19, in its own commit after T5b.3.** There were **four** such checks,
    not three — `getStage`, `saveStage`, `finalize` and `exportCsv` — all now go through one
    `isManagerOf(manager, subject)` helper that requires the manager's `empId` to be non-null.
    `User.mgrId` corrected to `number | null` to match the column. Regression test added to
    `development_planner_phase7.spec.ts`; it was run against the unfixed controller first and
    **failed there with a 200** on another user's plan, so it does catch the hole. Suite now
    5 tests, all passing on v7.
  - **ESLint 10 runs but reports 1788 problems**, 1748 of them auto-fixable Prettier
    formatting (e.g. the one-line `commands: [...]` in `adonisrc.ts`). Very likely
    pre-existing — the codebase does not appear to have been formatted to this config — and
    not a "done when". A mass reformat does not belong inside the upgrade.
  - **For T5b.4:** the `node ace serve --hmr` watcher ignored `SIGTERM` and needed `SIGKILL`
    when run headless. Dev-only, but worth a look alongside the server's shutdown check.

  Original task:
  - `adonisrc.ts`: add a `hooks` block with at least `indexEntities()`; rename any
    `onSourceFileChanged` / `onDevServerStarted` / `onBuildCompleted` / `onBuildStarting`
    hooks; change test globs from `(.ts|.js)` to `.{ts,js}`; delete `assetsBundler` if present.
  - `package.json` `imports`: add `#generated/*`, `#database/*` (and `#transformers/*` only if
    transformers are adopted — they are not part of this upgrade).
  - Encryption: remove `export const appKey` from `config/app.ts:14` (nothing else imports it)
    and create `config/encryption.ts` using the **`legacy`** driver with
    `keys: [env.get('APP_KEY')]`. Legacy keeps anything encrypted under v6 — session cookies,
    signed values — readable, which is what lets the T5.2 dump and existing sessions survive.
  *Done when:* `npm run build:all` succeeds and the app boots locally on `npm run dev`.

- [x] **T5b.4 — Clear the behavioural changes.** ✅ Done 2026-12-19. **No code change was
  needed** — each item was checked against the installed v7 source and, where it can be, by
  running the built server (`node build/bin/server.js` on port 3334, so as not to disturb a
  dev server on 3333).
  - **`request.all()` — safe as is.** With `autoProcess: true` (config/bodyparser.ts) every
    multipart request has its files streamed to tmp and, in v7, merged into `all()`. Neither
    call site consumes it wholesale: `saveStage` reads six named fields (`selectedSkillIds`,
    `selectedRoleIds`, `selectedSkills`, `subfunctions`, `otherSkills`, `actionPlans`) behind
    `Array.isArray`-style guards and never spreads or merges the payload into a model;
    `finalize` reads only `isManager`. A file under one of those keys degrades exactly as
    malformed JSON already does. The SPA sends JSON; the only upload endpoint is
    `importEmpData`, via `request.file()`. `request.only()` would add nothing.
  - **Shutdown order — changed, and v7's order is the safer one.** Core registers its own
    `terminating` hook that closes the HTTP server, *after* ours (ours is in `tap()`, before
    `httpServer().start()`). v6 ran them in registration order — stop pg-boss, then close
    HTTP — which left a window where a still-running request that saves a reminder lazily
    starts a **new** pg-boss instance nobody stops. v7's reverse order drains requests first,
    then stops pg-boss. Either way all `terminating` hooks finish before provider shutdown
    (`Application.terminate()` awaits `runReverse`, then `providersManager.shutdown`;
    `@poppinss/hooks` awaits each handler in a `for` loop), so pg-boss is stopped while Lucid's
    connections are still open. Measured: `SIGTERM` → **exit 0 in 563 ms**,
    `pg-boss worker stopped` logged. A `NODE_DEBUG=adonisjs:core,adonisjs:app` trace shows
    `closing http server process` before `shutting down "DatabaseServiceProvider"`; the
    pg-boss line *prints* after that only because pino buffers stdout while debuglog writes
    stderr synchronously — the code path proves the order, not the line order.
  - **JSON error responses — `/api` unchanged, the rest now content-negotiated.**
    `HttpExceptionHandler.handle` answers everything under `/api` itself, so a protected route
    without a session is `401` JSON `{"message":"An error occurred"}` whether `Accept` is JSON
    or HTML. The `403 E_MUST_CHANGE_PASSWORD` and role 403s are written directly with
    `response.forbidden()` and never reach the handler. Outside `/api`, v7's change shows:
    JSON `Accept` → JSON 404, HTML `Accept` → HTML 404. In production mode both are bare
    (`{"message":"Cannot POST:/not-an-api-route"}`, `<p>…</p>`) — **no stack frames**; dev
    mode adds them, as intended.
  - **Route names — no conflict.** `node ace list:routes` boots; 40 routes, 39 with explicit
    `api.*` names, all unique. The one unnamed route is the `*` SPA fallback, a closure v7 has
    no controller to name from.
  - **VineJS `BaseModifiers` — not used.** Nothing imports it or any `@vinejs/vine/build/*`.

  **Findings, none caused by v7 and none fixed here:**
  - ⚠️ **`GET /api/<anything unknown>` returns `200` with the SPA's `index.html`.** The
    `router.get('*', …)` fallback at `start/routes.ts:155` matches every unmatched GET,
    `/api` included, so a mistyped or removed API URL looks like success with an HTML body
    rather than a JSON 404. Fix: return a JSON 404 for `/api` paths inside the fallback.
    ✅ **Fixed 2026-12-19, in its own commit after T5b.4.** The fallback now answers
    `404 {"message":"Not found"}` for `/api` and `/api/…` (exact prefix, so an SPA path like
    `/apiary` still gets `index.html`). New `tests/functional/spa_fallback.spec.ts` failed
    against the old route (`/api: expected 200 to equal 404`) and passes now; suite 8/8.
  - **A failed `listen` leaves the process alive.** With the worker enabled, pg-boss starts in
    the `booted` hook *before* the HTTP server binds; on `EADDRINUSE` the server errors but
    pg-boss keeps the event loop open, so the process neither serves nor exits. Unlikely inside
    the container (nothing else binds 3333 there), but Docker would then see a live process
    failing its healthcheck rather than a crash it could restart. Worth closing in T7.3.
  - **`node ace serve` ignores `SIGTERM`** — reproduced: watcher and child both survive
    `SIGTERM`; `SIGINT` (Ctrl+C) stops both. `bin/console.ts` maps `SIGTERM` to
    `app.terminate()`, which replaces Node's default exit but does not end the long-running
    `serve` command. Same line in the v7 starter kit, so upstream behaviour; **dev only** —
    the image runs `bin/server.js`, which handles `SIGTERM` correctly (above).
  - **The `pg` "client is already executing a query" deprecation is test-only.** Traced to
    `getStage5AvailableFocusSkills`'s `Promise.all` of three queries: in production each takes
    its own pooled connection, but under `withGlobalTransaction()` all share one. The only
    explicit transaction (`learning_period_service.ts`) awaits sequentially. It becomes a
    **test failure** under `pg` 9, which turns the warning into an error — sequence those
    three queries, or accept it then.

  Original task: Each needs a look, not just a compile:
  - **`request.all()` now merges multipart files.** Two call sites:
    `development_planner_controller.ts:976` (`saveStage` passes the whole payload on) and
    `:1475`. Confirm neither route accepts uploads, or switch to `request.only()`.
  - **Shutdown hooks run in reverse order.** `bin/server.ts:47` gates the pg-boss worker's
    shutdown in `app.terminating()`; confirm a SIGTERM still drains the worker before the
    database connection closes (`docker compose stop app`, then read the log).
  - **JSON requests no longer get HTML error pages.** The SPA expects JSON; confirm the
    exception handler's responses are unchanged for 401 / 403 `E_MUST_CHANGE_PASSWORD` / 422.
  - **Automatic route names** can collide with explicit `.as()` names or between controllers;
    `node ace list:routes` must boot without a conflict error.
  - **VineJS dropped `BaseModifiers`** — grep the validators.
  *Done when:* each item above is checked and recorded here, with a fix where one was needed.

- [x] **T5b.5 — Re-run the parity gate on v7.** ✅ Done 2026-12-19. **The gate passed with
  no outstanding failures, and no code change was needed** — every T5.x "done when" holds on
  AdonisJS 7 / Node 24, re-run the same way as the originals (Caddy on 8080/8443 with
  `.env.docker`, certificates validated against Caddy's internal CA rather than skipped).

  **The image.** `docker compose build` exit 0. The previous image was tagged
  `fcm-app:v6-parity` first and kept, as the last-known-good v6 artifact.

  | | v6 (T4.1) | v7 |
  |---|---|---|
  | image | 630 MB | **489 MB** |
  | runtime `node_modules` | 230 MB, `@swc/core` 107 MB of it | **126 MB, no `@swc`** — T4.1's finding, closed by T5b.2 |
  | Node | 22 | **24.24.0** |
  | Angular bundle | `main-WI4F6RS4.js` 558.21 kB | **identical hash and size** |

  Two build warnings, both benign: `web/`'s `npm ci` skips 5 unapproved install scripts
  (`@parcel/watcher`, `esbuild` ×2, `lmdb`, `msgpackr-extract` — watch-mode and build-cache
  accelerators; the identical bundle hash is the proof they are not needed), and
  `npm warn using --force` is `npm cache clean --force` on Dockerfile:99, which npm requires.

  **T5.1 — fresh database.** v6 stack and volumes removed (`down -v`), Postgres 16 started
  alone, `scripts/migrate.sh` **0 → 55** with its count check passing, `role_seeder` created
  the bootstrap organisation, roles and sysadmin on the empty database (the step that failed in
  the original T5.1). Through Caddy over HTTPS: UI 200 on HTTP/2 with `ssl_verify=0`, bundle
  200 at 558,213 bytes, login 200 (`sys_admin`, `mustChangePassword: true`), `adonis-session`
  **Secure + HttpOnly + SameSite=Lax**, `/api/auth/me` **200 with the jar, 401 without**,
  login present in Caddy's access log.

  **T5.2 — real data.** T0.2 dump checksum OK; app stopped; TOC shows 3 `MATERIALIZED VIEW`
  and 3 `MATERIALIZED VIEW DATA`; `public` and `pgboss` dropped; `pg_restore --no-owner
  --no-privileges` exit 0. Inventory **34 / 3 / 8 / 55** and data **4 / 144 / 116**,
  **16 / 106 / 400** — all identical to T0.2. New for v7: `migrate.sh` against the restored
  database reports **55 → 55, "Already up to date"** — Lucid 22 recognises every migration v6
  recorded and re-applies nothing, which is the property a real upgrade depends on. Protected
  routes returned `403 E_MUST_CHANGE_PASSWORD` until the seeded password was changed (200).
  Lead Associate via `GET /api/fnfnroles/3/4`: `Chemical - Trombay` / `Lead Associate`, **36
  rows across 6 sub-functions, 5 null tasksets, 31 distinct** — T5.2's figures exactly;
  `/api/fnfnroles` lists 10 roles including all four Chemical–Trombay ones.

  **T5.3 — production-only paths**, against the container with Mailpit on the Compose network
  (`-p 127.0.0.1:18025:8025` for reading mail):
  1. **Session across redirect — PASS.** `http://localhost:8080/api/auth/me` → Caddy **308**
     → HTTPS → **200** as the signed-in user (`--connect-to localhost:443:127.0.0.1:8443`).
  2. **CSRF — unchanged.** `/api` POST without a token → 200; `list:routes` in the container:
     40 routes, 21 state-changing, **0 outside `/api/`**. Still guards nothing; `sameSite:
     'lax'` remains the real defence. Recorded, as in T5.3, rather than waved through.
  3. **Password reset via `APP_URL` — PASS end to end.** From `noreply@fcm.local`; link
     `https://localhost:8443/reset-password?token=…&email=…`, no `localhost:3333`, no doubled
     slash; token used (200), new password logs in (200), **old password now rejected (400)**.
  4. **Reminder at the intended local time — PASS.** A disposable employee
     (`t5b5-check@example.com`, container DB only) saved a stage-5 action plan through Caddy
     with milestone 1 = today and a 0-day email reminder. Delivered **in ~1 s**: *"Development
     Plan Reminder: T5b5 reminder check"* in Mailpit, pg-boss job `completed`, `last_sent_at`
     written, `once` reminder deactivated. The job's singleton key
     `reminder-14-1797651000000` decodes to **03:30 UTC = 09:00 Asia/Kolkata** —
     `REMINDER_SEND_HOUR` honoured, container `TZ=UTC`. This is the worker's
     `actionPlan → plan → user` preload, the exact path T5.3's foreign-key bug broke.

  **T5.4 — local development.** Host Mailpit (`--smtp 127.0.0.1:1025`) and a **fresh
  `npm run dev` on 3334**, so the code under test was exactly HEAD. A disposable account
  (`t5b5-local@example.com`, Sample Co, `emp_id` 990002) was given its password *through the
  app's own reset flow* rather than by touching any real account:

  | path | result |
  |---|---|
  | 3. reset link | `http://localhost:3333/reset-password?…` — the `APP_URL` fallback; from the fallback `noreply@example.com`; token used, 200 |
  | 1. login + session | 200; `/me` **200 with cookie, 401 without**; cookie HttpOnly, correctly **not** `Secure` locally |
  | 2. CSRF | `/api` POST without token → 200, same as the container |
  | 4. reminder | delivered **in ~2 s** |

  Its rows (plan 121, action plan 162, reminder 45, its pg-boss job, user 34, the `emp_data`
  row) were deleted afterwards; the dev database's ten-figure baseline matched exactly and the
  dev `.env` md5 was unchanged.

  **T5.5 — test suite.** `node ace test` **8/8, exit 0, ~4 s, twice**, and it exits rather
  than hanging (T5.5's teardown still works under v7).

  ⚠️ **Finding — the suite leaks pg-boss jobs into the development database.** Each run leaves
  **3 `development-plan-reminder` jobs** behind. The reminder rows roll back with
  `withGlobalTransaction()`, but pg-boss enqueues through **its own connection pool**, outside
  that transaction, so the jobs commit. T5.5's isolation check counted four application tables
  and not `pgboss.job`, which is why it never showed. Pre-existing, not v7. **Harmless as
  things stand**: the worker finds no reminder and completes the job, and since `nextval` is
  never rolled back, a leaked job's `reminderId` can never match a real reminder. All 18 found
  (12 already present at this task's baseline — every one from this session's own test runs,
  at 12:46, 12:47, 13:04, 13:07 and 13:19 UTC) pointed at non-existent reminders and were
  deleted; `pgboss.job` is back to T5.4's **0**. Fix later by giving the suite its own database
  (`.env.test`, which T5.5 noted is absent) or by enqueueing through the transaction.

  **State left behind.** Compose stack and Mailpit container removed with their volumes
  (`down -v`); images `fcm-app:local` (v7, 489 MB) and `fcm-app:v6-parity` (630 MB) kept.
  `migrate.sh` wrote two dumps to the git-ignored `backups/`: `…20261219-184331` (the empty
  fresh database) and `…20261219-184436` (**a copy of the restored T0.2 data** — treat it as
  sensitive as the real database). The developer's own `npm run dev` on 3333 was found **no
  longer running** partway through this task; nothing here targeted it (every stop was by
  the PID on port 3334, or SIGINT to that watcher), but it was not restarted on their behalf.

  Original task: Repeat **T5.1–T5.5** against the v7 image:
  throwaway Postgres 16, restore of the real dump with the view counts, the four
  production-only paths (HTTPS + Secure cookie, proxy trust, `APP_URL` links, **reminder
  delivery end to end** — the test suite does not cover it), local development unchanged, and
  the test suite green. `scripts/migrate.sh` must still report the migration count matching.
  *Done when:* every T5.x "done when" holds again on v7, with no outstanding failures.

- [x] **T5b.6 — Merge back and update the docs.** ✅ Done 2026-12-19. **Phase 5b is
  complete.**
  - **Docs** (committed on `adonis-v7` first, so the merge carried everything): README now
    says AdonisJS 7 on Node `>=24 <25` / 24.24.0 with npm 11.21.3, `nvm install` for first
    setup, ts-exec in place of ts-node, TypeScript held at 6 and why; its Tests section is
    updated to 8 tests in three files and gains the leaked-pg-boss-jobs and port-3333 notes.
    The Dockerfile header and the Stage 2 comment no longer describe the `@swc/core` 1.10.1
    pin as current, and record why Debian stays anyway; the `.dockerignore` comment likewise;
    `compose.yaml`'s healthcheck comment says Node 24. T1.1 carries a superseded note rather
    than a rewrite, so its record stays intact. A repo-wide search for Node 22 / `ts-node` /
    AdonisJS 6 finds only past-tense history (here, the Dockerfile header, the README's
    `strtok3` paragraph and `config/encryption.ts`'s description of the legacy format).
  - **Merge:** `git merge --ff-only adonis-v7` — `deploy-prep` had not moved since T5b.1
    branched, so it fast-forwarded and the history stays linear, one commit per task, as
    the rest of this branch is. `adonis-v7` is left in place, now identical to `deploy-prep`.
  - **Verified on `deploy-prep` itself, from clean** (both `node_modules`, `.adonisjs` and
    `build` deleted): root and web `npm ci` exit 0 on Node 24.24.0; `tsc --noEmit` 0;
    `npm run build:all` 0 with bundle `main-WI4F6RS4.js`; `node ace test` **8/8** on the
    default port 3333. The Docker build re-ran `COPY . ./` and `node ace build` (the merge
    changed context files) and then **hit the cache on the runtime layer** — the rebuilt
    `build/` was byte-identical to T5b.5's, so the final image *is* the artifact the parity
    gate tested: `fcm-app:local`, 489 MB, Node 24.24.0, `@adonisjs/core` 7.7.2,
    `config/encryption.js` present.
  - The test run left its 3 pg-boss jobs in the dev database (T5b.5's finding); removed,
    `pgboss.job` back to 0.

  **Phase 6 can start on v7.** Nothing in the server-side steps changes: the image, Compose
  file and `migrate.sh` procedure are the same shape; the only difference a server sees is a
  `node:24` base image.

  Original task: Merge `adonis-v7` into `deploy-prep`; update
  the README (Node 24, `ts-exec`), the Dockerfile header comment, and T1.1's note that Node is
  pinned to 22.
  *Done when:* `deploy-prep` builds and runs v7, and nothing in the repo still claims Node 22.

## Phase 6 — Provision the server

Only now does a remote machine enter the picture, and only as a host for an artifact that has
already been proven.

- [x] **T6.1 — Provision the host and lock it down.** ✅ Done 2026-12-21. Host
  `vmi3639565` at **13.140.57.195** — Ubuntu 24.04.5 LTS, x86_64, 4 vCPU, 7.8 GB RAM, 96 GB
  disk. Reach it with **`ssh fcm`** (alias in the developer's `~/.ssh/config` → `deploy@`,
  key `~/.ssh/id_ed25519`, ed25519, passphrase-protected, fingerprint
  `SHA256:wce6yYm6g9V27A5GA3rCLIvwhIu2GLQAwEOAhG3KRJw`, held in the desktop's GNOME Keyring
  agent).

  **As found:** not a blank machine — up 8 weeks with 3 newer kernels and `libc6` installed
  but not running, 38 further updates pending, `ufw` inactive, no Docker, a locked `ubuntu`
  sudoer, only `sshd` listening publicly.
  ⚠️ **Password SSH login was open to the internet, root included.** Two cloud-image drop-ins
  disagree — `50-cloud-init.conf` says `PasswordAuthentication yes`, `60-cloudimg-settings.conf`
  says `no` — and sshd keeps the **first** value it reads. The retained auth logs (22 Nov →
  21 Dec) show **214,184 failed password attempts from 2,200 IPs** and **no accepted login
  except the developer's** (103.47.153.161); `last` (wtmp) shows only one other root login
  ever, 106.215.180.181 on 6 Oct, the provisioning day — **confirmed by the developer as the
  hosting provider**. No unknown keys, users, crontabs or services were found.

  **Done, in order, each verified before the next:**
  1. **Passwords off first.** `/etc/ssh/sshd_config.d/00-hardening.conf` — named `00-` so it
     is read before the cloud-init file — sets `PasswordAuthentication no`,
     `KbdInteractiveAuthentication no`. `sshd -t`, reload; a password-only attempt now gets
     `Permission denied (publickey)`.
  2. **Fully patched.** 38 updates applied (`--force-confold`, so local SSH config is kept),
     then one reboot onto **6.8.0-155**; nothing pending afterwards; hardening survived it.
  3. **`deploy` user** (uid 1001): password locked, the developer's key only, `sudo` group,
     `/etc/sudoers.d/90-deploy` → `NOPASSWD:ALL` (developer's choice — the passphrase-protected
     key is the gate, and it lets admin steps run over SSH). Proven in a fresh session
     (login + `sudo -n`) **before** root was shut out.
  4. **Root and everyone else shut out.** Same file now also `PermitRootLogin no` and
     `AllowUsers deploy`, applied *through* `deploy`'s sudo. Root by key →
     `Permission denied (publickey)`; `deploy` by key → OK.
  5. **Firewall:** `ufw` default deny incoming / allow outgoing; allow 22/tcp, 80/tcp,
     443/tcp, 443/udp (HTTP/3), v4 and v6; enabled at boot; SSH re-verified through it.
  6. **Automatic security updates:** `unattended-upgrades` was already installed, enabled,
     active and ran today — daily, security + ESM origins. ⚠️ **It never reboots**
     (`Automatic-Reboot` unset), which is exactly how 8 weeks of kernels piled up. Left as is
     for now: enabling it means brief unannounced downtime. Decide before cutover (Phase 7).
  7. **Docker Engine 29.10.2 + Compose 5.8.1** from Docker's own apt repo (signing key
     `9DC8 5822 9FC7 DD38 854A E2D8 8D81 803C 0EBF CD88`, Docker's published fingerprint), not
     Ubuntu's `docker.io`. `docker` and `containerd` enabled at boot; `deploy` in the `docker`
     group. **`/etc/docker/daemon.json` rotates container logs (`json-file`, 10 MB × 5)** — this
     is T7.3's log-rotation item, done now because it applies only to containers created
     after it is set.

  *Done when:* the host runs `docker compose` and exposes nothing else. — both:
  - A throwaway Compose project ran `hello-world` **as `deploy`, without `sudo`**, exit 0;
    removed afterwards (0 containers, 0 images left).
  - On the host only `sshd` listens on a public address. **Probed from outside** (bash
    `/dev/tcp`): 22 open; 80 and 443 *closed* (allowed, nothing listening until Caddy);
    3333, 5432, 2375/2376, 8080, 8443, 25, 53, 111, 3306, 6379, 8025, 9000 all *filtered*.
  - ⚠️ **For T6.2 onward: Docker bypasses `ufw` for published ports** — it writes its own
    iptables rules. That is harmless here only because `compose.yaml` publishes 80/443 and
    nothing else; **never add a `ports:` entry to `db` or `app`**, or it is exposed to the
    internet whatever `ufw status` says.
  - The provider's own (cloud) firewall, if it has one, was not visible from the host.

  Original task: A small Linux VM with Docker Engine;
  firewall open on 80, 443 and SSH only; key-based SSH with password auth disabled; automatic
  security updates.
  *Done when:* the host runs `docker compose` and exposes nothing else.

- [x] **T6.2 — Point DNS at the host and terminate TLS.** ✅ Done 2026-12-23. Hostname
  **`evolve-lift.com`** (DNS at Hostinger, nameservers `*.dns-parking.com`).
  - **DNS.** A `13.140.57.195`, TTL 60 (lowered from 14400 for the move; raise it once live).
    No AAAA and no CAA, so nothing steers validation elsewhere or forbids Let's Encrypt.
    `www` is a CNAME to the apex. Checked authoritatively and via 1.1.1.1 and 8.8.8.8.
  - **TLS via a placeholder Caddy**, since the app cannot run before T6.3's `.env` exists:
    container `caddy-placeholder` (`caddy:2-alpine`, `--restart unless-stopped`) with
    `~/caddy-placeholder/Caddyfile` on the host — `admin off`, the apex answers a fixed
    "HTTPS is working" text, `www` 301-redirects to the apex keeping the path/query.
    It mounts **`fcm_caddy_data` / `fcm_caddy_config`, the exact volumes Compose project `fcm`
    uses**, so the issued certificate and ACME account are reused at cutover rather than
    re-requested (keeps clear of Let's Encrypt rate limits).
  - **Certificates:** Let's Encrypt (`YE2`), `CN=evolve-lift.com`, valid to 2027-03-23, plus
    one for `www`. No ACME email set — Let's Encrypt stopped sending expiry emails in 2025, and
    Caddy renews on its own; renewal health is a monitoring job (Phase 7), not an inbox.
  - **Verified from outside:** `http://` → 308 to `https://`; `https://` 200 over HTTP/2,
    certificate chain verifies; `www` (http and https) lands on the apex. Port probe:
    22/80/443 open; 3333, 5432, 2019, 8080 closed/filtered — unchanged apart from 80/443.
  - Added `/etc/sysctl.d/90-udp-buffers.conf` (`net.core.{r,w}mem_max=7500000`) — Caddy's
    HTTP/3 (quic-go) warned the default UDP buffers were too small.
  - ⚠️ **At cutover (Phase 7):** `docker rm -f caddy-placeholder` first (it holds 80/443),
    then start the stack with `CADDY_SITE_ADDRESS=evolve-lift.com`. **The repo `Caddyfile`
    has no `www` block** — add one (or accept that `www` stops working) before cutover.

  Original task: ⚠️ *breaks login.* An A record for the
  chosen hostname, then Caddy issuing a certificate automatically. HTTPS is not optional:
  `secure: app.inProduction` on the session cookie means that over plain HTTP the browser will
  not return it, and nobody can log in.
  *Done when:* the site loads over HTTPS with a valid certificate and HTTP redirects to it.

- [x] **T6.3 — Place secrets on the server only.** ✅ Done 2026-12-23 (mail relay added 2026-12-26).
  - **Code on the host:** `~/fcm` is a clone of the public repo over HTTPS (branch
    `deploy-prep`, at `cfa5c38`). No deploy key is needed while the repo is public.
  - **`~/fcm/.env`** was built *on the server* from `.env.production.example` under `umask 077`
    (mode `600`, owner `deploy`; git reports it as ignored). The secrets were generated there
    with `openssl rand` and have never been printed, copied off the host, or seen in chat:
    `APP_KEY` (32 alphanumeric chars, fresh — not the dev key) and `DB_PASSWORD` (40 chars).
    Also set: `DB_HOST=db`, `DB_USER=fcm`, `DB_DATABASE=fcm`, `APP_URL=https://evolve-lift.com`,
    `MAIL_FROM_NAME`, and `CADDY_SITE_ADDRESS=evolve-lift.com` (the latter is read by Compose
    for interpolation only). `docker compose config --quiet` passes and resolves all of them.
  - **Outgoing mail — Google Workspace SMTP relay** (added 2026-12-26). Chosen to avoid buying a
    mailbox before launch: the owner's existing Workspace sends for the app.
    - `.env`: `SMTP_HOST=smtp-relay.gmail.com`, `SMTP_PORT=587` (STARTTLS; the mail config
      does not support 465), `SMTP_USERNAME`/`SMTP_PASSWORD` **blank on purpose** — the relay
      authenticates by **source IP 13.140.57.195**, so no mail credential exists on the host.
      `MAIL_FROM_ADDRESS=messagefrom@evolve-lift.com`, `MAIL_FROM_NAME=Evolve Lift`.
      Backup taken first, now at `~/env-backups/.env.bak-20261225-104131` (dir 700, file 600 — moved out of the clone, where git did not ignore it).
    - **Workspace:** `evolve-lift.com` added as a *secondary* domain (not an alias domain, which
      would mirror every user); `messagefrom@` is an alternate address on the owner's account, so
      replies and bounces land in their inbox. SMTP relay allows the server IP, own domains only.
    - **DNS at Hostinger** — Hostinger's "no mail" defaults (`MX 0 .`, `v=spf1 -all`,
      DMARC `p=reject`) made any `@evolve-lift.com` mail undeliverable; now: Google site
      verification TXT, `MX 1 smtp.google.com`, `v=spf1 include:_spf.google.com ~all`,
      DKIM at `google._domainkey`, DMARC `p=none` (tighten to `quarantine` once reports pass).
    - ⚠️ **IPv6 gotcha:** the *host* reaches Google over IPv6 (`2400:d321:2363:9565::1`), which
      the relay rejects because only the IPv4 address is allowlisted. Containers on Docker's
      default network have no IPv6 route and egress via IPv4, so the app is unaffected — but
      tests run from the host must force IPv4 (`openssl s_client -4`), or add the IPv6 address.
    - ~~A container-style random EHLO hostname is accepted, so `config/mail.ts` needs no `name`.~~
      **Wrong (corrected 2026-12-30).** The probe sent the bare hostname, but nodemailer never
      does: if the hostname has no dot it sends `EHLO [127.0.0.1]`, which Google's relay
      *intermittently* refuses with `421 4.7.0 Try again later (EHLO)`. Seen once
      in a probe from the app container. Fixed in `47e88c6`: `name` = `APP_URL`'s host.
    - **Verified:** relay probe from the host accepted `messagefrom@evolve-lift.com` (it was
      rejected until the domain was added to Workspace); a real test message sent from the host
      via the relay **arrived in the owner's inbox** on 2026-12-26. This proves relay, domain and
      DNS — not the app's own mail code, which is first exercised after cutover (send one
      invitation or password reset as a smoke test).
  - `DB_USER` currently doubles as `POSTGRES_USER`, so it is a superuser. Splitting out a
    non-superuser app role is **T6.4**.
  - **Image audit** (`fcm-app:local`, filesystem exported and searched): no `.env*`, key,
    `.pem` or dump files; neither the dev `APP_KEY` nor the `.env.docker` DB password appears
    in any file; image `Config.Env` holds only non-secret defaults (`NODE_ENV`, `TZ`, `HOST`,
    `PORT`). `.dockerignore` excludes `.env*`, so a build on the server cannot copy it in.
  - **History audit (all branches; the repo is PUBLIC):** the only env files ever added are the
    two `*.example` templates; no private-key blocks; the local `APP_KEY`s and DB password
    appear in no commit. Committed literal passwords are test fixtures (`Passw0rd!`) and the
    bootstrap seeder's `Change@Me123` (forced change on first login). **None of the 16 real
    users' password hashes matches either** (checked by verifying the hashes locally), so the
    data going to production has no account with a publicly known password.

  Original task: The production `.env` lives on the host with
  restrictive permissions, never in the image or the repository: `APP_KEY`, database password,
  SMTP credentials.
  *Done when:* the image contains no secret and `git log` shows none was ever committed.

- [x] **T6.4 — Choose managed or containerized Postgres.** ✅ Done 2026-12-26 — verified
  locally and on the server (last bullet).
  - **Decision: containerised Postgres 16 on the host.** The database is 12 MB (largest
    table 330 rows) on a 4 vCPU / 7.8 GB RAM / 91 GB-free SSD host — even ×1000 growth fits.
    Managed would add ~$15–30/month, a second provider (this host's provider has no managed
    Postgres), and DB traffic over the public internet, for nothing the app needs yet. The
    owner expects significant data growth: what that raises is the **loss window**, not
    capacity — handled by T7.2 (nightly off-host dumps) and, once data entry is heavy,
    continuous WAL archiving (pgBackRest / WAL-G) plus provider snapshots. Revisit managed
    if an uptime guarantee, multiple app servers, or hands-off PITR is needed; moving is one
    dump/restore plus `DB_HOST`.
  - **"Over TLS" dropped from the done-when**: app and database share the host's private
    Docker network and 5432 is never published; TLS only matters for a remote database.
  - **Two roles:**
    - `DB_USER` (app; `fcm` on the server) — LOGIN only: not SUPERUSER, CREATEDB,
      CREATEROLE, REPLICATION or BYPASSRLS. **Owns `DB_DATABASE`**, which is exactly what
      migrations and pg-boss need (no migration uses extensions or role/ownership DDL, and
      the real dump contains none), and it cannot connect to the `postgres` database.
    - `POSTGRES_USER` (superuser; `fcm_admin`) — in **`.env.db`**, read *only* by the `db`
      service via `env_file`. Not in `.env`, because the app loads all of `.env` into its
      environment. Template `.env.db.example`; locally `.env.docker.db` via
      `DB_ADMIN_ENV_FILE` in `.env.docker`. Both files git- and docker-ignored.
  - **`docker/postgres/initdb/10-app-role.sh`** (mounted at `/docker-entrypoint-initdb.d`,
    runs on an empty volume only; idempotent for manual re-runs / password rotation): creates
    the app role from the app's own `DB_USER`/`DB_PASSWORD`, re-asserts its NO-attributes,
    makes it database owner, revokes `CONNECT` on `postgres` from PUBLIC, and inserts
    `host all "<superuser>" all reject` ahead of the image's catch-all in `pg_hba.conf` —
    **the superuser works only over the socket inside the container.** Values are passed as
    psql variables and quoted with `format(%I/%L)`; refuses to run if DB_USER equals the
    superuser.
  - `scripts/migrate.sh` unchanged in behaviour: dump + count queries as the superuser over
    the socket; migrations in the app container as the app role. README gained a
    "Database roles" section with the **restore-as-app-role** procedure Phase 7 will use.
  - **Verified locally on an empty volume:** init script ran; roles as above; from a
    separate container on the Compose network the app role connects (super=false), the
    superuser is **rejected by pg_hba**, the app role is refused `CONNECT` to `postgres`,
    `CREATE ROLE`, `CREATE DATABASE` and `COPY … TO PROGRAM`, but can create a schema and
    table. The app container's environment contains no superuser credential.
    *Test A* (fresh): `migrate.sh` 0→55 as the app role, seeder, stack up, HTTPS login via
    Caddy 200, `/api/auth/me` 200, pg-boss created its schema and the worker started.
    *Test B* (real data, the cutover path): DB recreated owned by the app role,
    `pg_restore --no-owner --no-privileges` as the app role exit 0, **all 44 tables/matviews
    match the source row-for-row** (users 16, emp_data 106, tasksets 400), 0 relations or
    pgboss functions owned by anyone else, `migrate.sh` 55/55, app healthy, worker started.
    Local stack, volumes and test dumps removed afterwards.
  - **Server:** `~/fcm/.env.db` generated on the host (mode 600, `fcm_admin`, 40-char
    password never displayed). Pulled `1449021` into `~/fcm` (`.env` and `.env.db` both
    git-ignored there) and ran `docker compose up -d db` on an empty volume: init script ran;
    Postgres 16.16; `fcm` has no attributes and owns `fcm`; `fcm_admin` is superuser and
    **rejected by pg_hba over TCP**; from a container on `fcm_default` the app role connects
    (super=false), is refused `CONNECT` to `postgres` and `CREATE ROLE`, and can create a
    schema and table. 5432 is not published, and probed from outside it is closed/filtered.
    **The `db` container is left running with an empty `fcm` database** — the real data is
    restored into it at cutover (README, "Restoring a dump"); the app is not started yet.

  Original task: Either is defensible — managed gives
  backups and patching, containerized keeps the stack self-contained. Pin major version 16 in
  both cases; if managed, confirm the provider permits the `pgboss` schema and the extensions
  the migrations use.
  *Done when:* the app connects over TLS to a Postgres 16 instance with a dedicated
  non-superuser role.

## Phase 7 — Cut over and operate

Shipping is not the last step; being able to recover is. The competency data represents
substantial manual work and exists in exactly one place.

- [ ] **T7.1 — Decide when the remaining workbooks are loaded.** Chemical–Trombay is in. The
  rest of the folder still needs its `fns` row and two mapping sheets per workbook. Loading them
  locally and restoring one dump is far easier to verify than running imports against production.
  *Done when:* you have chosen, and the import path is repeatable either way.

- [ ] **T7.2 — Automate backups and rehearse a restore.** ⚠️ *irreplaceable data.* Nightly
  `pg_dump` to storage off the host, with retention. Then actually restore one into a scratch
  database and confirm the view counts. An unrehearsed backup is a hypothesis.
  *Done when:* a restore drill has succeeded end to end at least once.

- [x] **T7.3 — Set up logs, restarts and a health endpoint.** ✅ 2027-01-01 (details under
  Reviewer launch; recovery proven by a full server reboot, not by killing the container). Docker restart policy
  `unless-stopped`, log rotation so `LOG_LEVEL=info` cannot fill the disk, and an uptime check
  against a route that touches the database.
  *Done when:* killing the app container brings it back, and an outage reaches you.

- [x] **T7.4 — Write down the rollback.** ✅ 2027-01-01: README "Going back to an earlier
  version". Version switch and database restore, each with its undo, rehearsed on an isolated
  local stack (row counts matched, nothing owned by another role). Saved live images are
  `fcm-app:prev-<commit>`. The three from before `9473d5a` (open sign-up) were deleted from
  the server at the owner's request; `prev-9473d5a`, `prev-9edba84`, `prev-9bd78c2` remain. Original task: Tag every image with a version rather than relying on
  `latest`, so rollback is redeploying the previous tag plus, if a migration ran, restoring the
  pre-upgrade dump. One page in the README.
  *Done when:* the procedure is written and the previous tag is known to still exist.

### Reviewer launch (added 2026-12-27) — status and pending tasks

**Goal:** open the app at `https://evolve-lift.com` to a *small* number of critics and
potential customers for feedback on features and look and feel, while Phase 7 continues.

**Decisions (owner, 2026-12-27/29):**
- Launch with the data as it is — **all three frameworks** (GIS, DNM, Chemical - Trombay) and
  the company name **Tata Power unchanged**; no anonymisation (few, hand-picked reviewers).
- **T7.1 decided:** launch now with what is loaded; remaining workbooks come later. ⚠️ Once
  reviewers have accounts, new workbooks **must be imported into the live database** — the
  "load locally and restore one dump" path would wipe reviewers' accounts and data.
- Each reviewer gets their **own invited login** (no shared account). Feedback **by email**
  (replies to the invitation / to the sender alias reach the owner's inbox). No app change.
- Postgres stays containerised (T6.4).

**Stage 1 — launch copy of the data. ✅ Done 2026-12-29.** Local scratch database
**`fcm_launch`** (copy of the dev DB `fcm1`, which is untouched); this is what goes live.
- Removed the two `@sample.co` logins, their 5 employee records and their 2 development
  plans (children cascaded; no orphans). Cleared 1 password-reset and 3 invitation tokens.
  Result: 14 users, 101 employee records, 8 development plans; 3 fns / 400 tasksets / 330
  skill definitions unchanged.
- **System admin** moved from `sysadmin@example.com` to the **owner's Workspace address**
  (both `users` and `emp_data`, one transaction, same account id 11, so history is kept).
  Password reset to a temporary one, then changed by the owner (forced change honoured).
  No `example.com` system admin remains.
- Left in place: the "Sample Co" company row and one `example.com` employee record in it
  (no logins, no frameworks) — remove if wanted.
- Preview locally: `DB_DATABASE=fcm_launch PORT=3334 REMINDER_WORKER_ENABLED=false node ace serve`
  → `http://localhost:3334` (env vars override `.env` for that run only).

**Pending tasks, in order:**
1. ✅ Owner confirmed login to the launch copy with the new system-admin address (2026-12-29).
2. ✅ **Stage 2 — go live. LIVE at https://evolve-lift.com since 2026-12-29.**
   - `6f4a1af`: `www` block in the repo `Caddyfile` (`CADDY_WWW_ADDRESS`, default
     `www.localhost`; server `.env` has `www.evolve-lift.com`); template documents both.
   - Image built on the host from `deploy-prep` (173 s, 489 MB, no env files inside).
   - `fcm_launch` dumped (`fcm_launch-golive-20261229-040606.dump`, sha256 verified on
     arrival) into `~/fcm/backups/` (dir 700, file 600); restored *as the app role*; all 44
     tables/matviews match the launch copy row-for-row (users 14, emp_data 101, tasksets
     400); 0 objects owned by anyone else; `migrate.sh` 55/55.
   - `caddy-placeholder` removed; `docker compose up -d`: app healthy, pg-boss worker
     started, Caddy reused the T6.2 certificates (no re-issue).
   - Verified from outside: HTTP→HTTPS 308; SPA and `/login` deep link 200 over HTTP/2;
     `/api/auth/me` 401 JSON; unknown `/api/*` 404 JSON; `www` (http/https) → apex 301 keeping
     path/query; login path reaches the DB (unknown email → 403); session/XSRF cookies
     `Secure`, `HttpOnly` (session), `SameSite=Lax`; ports 22/80/443 open, 3333/5432/2019
     closed/filtered.
   - 2026-12-29: owner signed in as system admin and created the second address as Tata
     Power org admin; the account was created but **the email never arrived**. First
     blamed on the relay's 421; **that was wrong** — the 234-byte API reply is the "email has
     been sent" variant (the failure variant is 240), so Google accepted it. Deleting the three demo org admins failed with
     a 500 (see known issues).
   - 2026-12-30: owner deleted `orgadmin3` in the UI; at the owner's request the other two
     demo org admins and the new one were deleted in the DB (backup
     `fcm-pre-orgadmin-delete-20261230-045024.dump` first), with `orgadmin2`'s 2 demo plans;
     1 learning-period reset request cascaded away. Only the system admin remains.
   - **`47e88c6` deployed 2026-12-30:** SMTP EHLO name from `APP_URL` (verified 5/5 from the
     running container) and logging at the four call sites that swallowed send failures.
     Previous image kept as `fcm-app:prev-20261230`. Tests 8/8.
   - 2026-12-30 03:59 UTC: owner re-created the org admin; again accepted by Google (234-byte
     reply, nothing logged) and again not seen in the external (non-Workspace) mailbox. SPF,
     DKIM and DMARC records resolve correctly from the server. So the loss is **after** Google
     accepts: spam folder, delay, or a bounce to the sender alias.
   - ✅ **Resolved 2026-12-30: both emails were in the external mailbox's spam folder.**
     Sending works; the open problem is **inbox placement**. Before inviting reviewers:
     confirm SPF/DKIM/DMARC all pass in the received headers, and tell each reviewer
     personally to expect the invitation and to check spam.
   - `b3cce96`: all six emails rebuilt (`app/mails/app_email.ts`): HTML + plain text, inviter and
     company named, values escaped, no passwords. Tests 13/13. **Deployed 2026-12-30**
     (`e638498`; previous image `fcm-app:prev-47e88c6`). ⏳ **Owner:** send one invitation to
     an external mailbox and see where it lands.
3. **Stage 3 — before inviting anyone:** T7.2 nightly off-host backups + one restore drill
   (owner to choose where backups are stored), T7.3 uptime monitor + restart check, T7.4
   version-tagged images and rollback page.
   - ⏸️ **T7.2 on hold (owner, 2027-01-01):** the hosting provider says it takes daily backups;
     owner has asked for their location and access details. Not verified yet. On reply, confirm
     how long they are kept, that they are off this server, and how a restore works; then do
     the restore drill. Until then the only backups we control are on the server itself.
   - **T7.3, 2027-01-01:** `/api/health` (`9bd78c2`) answers 200 only when the database does,
     503 otherwise; the owner's UptimeRobot monitor checks it every 5 minutes and shows Up.
     Owner rebooted the server: all three containers came back by themselves, about 35 s
     offline, pending system updates applied. ✅ An UptimeRobot
     alert from a deliberately failing test monitor reached the owner's inbox (2027-01-01).
   - The reboot exposed that a dropped DB connection crashed the whole app (unhandled pg-boss
     `error` event), and that a failed worker start was never retried. Both fixed in the commit
     "keep the app up when the reminder worker loses the database"; drilled against a
     throwaway Postgres stopped and started under the running app. Tests 26/26.
4. **Stage 4 — invite reviewers** from the org-admin account. Decide reviewers' role first:
   org admin sees everything; a regular user is limited by Tata Power's `same_location`
   policy (Chemical - Trombay sits at a different location from GIS/DNM — confirm what a
   user can see). Check the invitation email invites replies with feedback.
5. ✅ T6.4 tick and these notes committed and pushed (2026-12-29).

**Known issues — recorded, deliberately not fixed yet:**
- ⚠️ **Org admins pass as each other's manager.** Org admins and the system admin are all
  stored with `emp_id = 0` / `mgr_id = 0`, so `isManagerOf` (`subject.mgrId ===
  manager.empId`) treats any org admin as the manager of every other org admin and the
  system admin — across companies — in the development planner (view, save, finalize,
  export). Owner chose not to fix for now. Fix before reviewers get org-admin rights.
- ⚠️ **Never run `node ace db:seed` against production.** `role_seeder.ts` does
  `updateOrCreate` on `sysadmin@example.com` with `Change@Me123`, which is published in this
  public repo: it would create a system admin with a known password. Consider a guard that
  refuses to seed when `NODE_ENV=production`.
- ✅ Fixed in `b3cce96`: the org-admin email no longer carries the starting password. It has a
  single-use, 3-day set-password link; the typed password is a fallback only.
- ✅ Fixed and deployed 2026-12-30/31: org admins can no longer see or change the system admin,
  who needs no `emp_data` row and has no company (`8b3abf2`); accounts are invitation-only
  (`9473d5a`). Previous image: `fcm-app:prev-e638498`. `emp_data` is still the sign-in
  allow-list for everyone else, so removing an employee's record blocks their login.
- ✅ Added and deployed 2026-12-30 (`9edba84`, previous image `fcm-app:prev-9473d5a`): org
  admins can tick registered employees and **Remove** them (login, employee record, plans and
  assessments together); Send Invitations is always visible. The 9 leftover demo logins, with
  6 plans and 6 assessments, were deleted from the live DB (backup
  `fcm-pre-demo-logins-delete-20261230-124030.dump`). Removing an employee on the *Employee
  Data* page still deletes only the record, not the login. Tests 21/21.
- ⚠️ **Deleting an org admin who owns a development plan returns a 500.**
  `deleteOrgAdmins` issues one `DELETE FROM users WHERE id IN (…)`;
  `development_plans_user_id_foreign` is NO ACTION, so one admin with a plan aborts the whole
  batch and the UI shows a server error. Deleting also cascades away
  `learning_period_reset_requests` where the user was first approver. Needs a decision
  (refuse with a clear message, or delete plans too) and a fix. Deleted users' `emp_data`
  rows are left behind (they stay on the login allow-list without a login).
- ⚠️ **Security headers missing on `/` (found at go-live).** Shield is a *router* middleware,
  but `/` (index.html, the login screen) is served by the static middleware before routing,
  so it has no HSTS, `X-Frame-Options` or `nosniff` — the login page can be framed
  (clickjacking). Routed responses (`/login`, `/api/*` 404, etc.) do have them; the
  `/api/auth/me` 401 does not. Simplest fix: set the three headers in the `Caddyfile`.
- `scripts/migrate.sh` writes its dumps `664`; the server's `~/fcm/backups` is `700`, so they
  are not exposed, but the script should `umask 077`.
- Browser tab title is Angular's default **"Web"** (`web/src/index.html`) — reviewers will
  see it; set a real product name before inviting them.
- Earlier follow-ups still open: unattended-upgrades never auto-reboots (decide before
  cutover); tighten DMARC for `evolve-lift.com` from `p=none` to `p=quarantine` once reports
  pass; raise the DNS TTL from 60; sequence fixes for `fn_cats` / `ks_cats` / `wlevels`;
  remove unused `mysql2`; ESLint/Prettier formatting backlog; test suite leaks pg-boss jobs
  into the dev DB; server does not exit on `EADDRINUSE`.

---

## Keeping this file current

As tasks complete, tick their boxes here (`- [x]`) so the next `/deploy-prep` invocation can
tell where the work stands without re-deriving it.
