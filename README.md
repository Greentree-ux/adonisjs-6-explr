# Function & Competency Management

An AdonisJS 7 API serving an Angular 21 single-page application, backed by
PostgreSQL 16. Covers the competency framework (functions, roles, tasksets,
skills), employee data and invitations, assessments, learning periods and the
development planner with scheduled reminders.

## Toolchain

| | Version | Declared in |
|---|---|---|
| Node.js | `>=24 <25` (pinned 24.24.0) | `engines`, `.nvmrc` |
| npm | 11.21.3 (bundled with Node 24.24.0) | — |
| AdonisJS | 7 | `package.json` |
| TypeScript | 6 | `package.json` |
| PostgreSQL | 16 | — |

```bash
nvm install        # first time only: installs the version in .nvmrc
nvm use            # reads .nvmrc
```

AdonisJS 7 requires Node 24. TypeScript is executed in development by
`@poppinss/ts-exec`, registered in `ace.js`; `ts-node` is no longer used.
TypeScript stays on 6 deliberately — `typescript@latest` is 7, which AdonisJS 7
does not target.

### npm is the only supported package manager

Do not use yarn or pnpm. Both lockfiles are npm's, and `package.json` carries
npm-only settings: `allowScripts`, which approves `@swc/core`'s install script
for npm 11.21+.

Under AdonisJS 6 the build also depended on an npm `overrides` entry pinning
`strtok3` to `8.0.1`. AdonisJS 7 removed the need for it, and the pin was
removed with the upgrade (T5b.3): `@adonisjs/bodyparser` 11 → `file-type` 22
requires `strtok3` 10, and keeping the old pin made the application fail at
boot with `does not provide an export named 'createTokenizerView'`.

`engine-strict=true` is set in `.npmrc` (and `web/.npmrc`, since npm reads
project config from the working directory only), so an install on the wrong
Node version fails immediately instead of warning and continuing.

## Layout

This is two npm projects, not a workspace:

- **repo root** — the AdonisJS API. Owns its own `package.json` and lockfile.
- **`web/`** — the Angular application. Owns its own `package.json` and
  lockfile, and is the *only* place Angular is declared as a dependency.

`web/angular.json` sets `outputPath.base` to `../public`, so the Angular build
writes straight into the repo-root `public/` directory, which AdonisJS serves
as static files. `adonisrc.ts` declares `metaFiles: ['public/**']`, so
`node ace build` copies that directory into `build/`.

This means **the frontend must be built before the backend**.

## Setup

```bash
cp .env.example .env          # then fill in APP_KEY, DB_* and SMTP_*
npm ci                        # API dependencies
npm --prefix web ci           # Angular dependencies
node ace generate:key         # writes APP_KEY
node ace migration:run
```

Mail in development goes to [Mailpit](https://mailpit.axllent.org/) on
`localhost:1025`:

```bash
mailpit --smtp 127.0.0.1:1025     # web UI on http://localhost:8025
```

## Development

```bash
npm run dev                   # API with HMR on http://localhost:3333
npm --prefix web start        # Angular dev server, if working on the frontend
```

## Production build

Order matters — the Angular output must exist before `node ace build` runs:

```bash
npm --prefix web ci
npm --prefix web run build    # writes to ./public
node ace build                # compiles the API, copies ./public into ./build
cd build
npm ci --omit=dev
node bin/server.js
```

Migrations are deliberately **not** run from the server entrypoint. Apply them
as an explicit step before starting or upgrading, so concurrent instances
cannot race each other through them:

```bash
cd build && node ace migration:run
```

## Database migrations

Migrations are **not** run by the container. Nothing in the image or in
`compose.yaml` touches the schema, so starting or restarting the application
can never change it. Apply them as an explicit step before starting or
upgrading:

```bash
./scripts/migrate.sh                          # on the server, uses ./.env
./scripts/migrate.sh --env-file .env.docker   # local stack
```

The script brings the database up, takes a `pg_dump` into `backups/` with a
checksum beside it, applies the migrations, and then **verifies by counting**
applied migrations against the number of migration files in the image. It
refuses to report success unless those match.

That count is the point of the script, because the exit code cannot be
trusted. In production, `node ace migration:run` **without** `--force`
auto-answers its own confirmation prompt with "no", applies nothing, and exits
**0** — a deploy step checking `$?` would report success having done nothing,
and the application would then start against an empty schema. Worse, it starts
*healthily*: the container healthcheck serves the SPA without touching the
database. Never run the bare command; use the script.

### Database roles

The containerised database has two roles, and the application uses only one:

| Role | Defined in | Rights | Used by |
|---|---|---|---|
| `DB_USER` (app) | `.env` | login only; **owns `DB_DATABASE`** — no superuser, CREATEDB, CREATEROLE | the app, migrations, pg-boss |
| `POSTGRES_USER` (superuser) | `.env.db` (template `.env.db.example`) | everything | maintenance and backups, via `docker compose exec db` only |

The superuser's file is read only by the `db` container — the app loads all of
`.env` into its environment, so it must not hold the superuser password. On an
empty volume, `docker/postgres/initdb/10-app-role.sh` creates the app role from
the app's own `DB_USER`/`DB_PASSWORD` and makes it the database owner, and
rejects the superuser on every TCP connection: it works only over the socket
inside the container. The script is idempotent; re-run it to rotate the app
password after changing `DB_PASSWORD`:

```bash
docker compose exec db bash /docker-entrypoint-initdb.d/10-app-role.sh
```

A superuser shell:

```bash
docker compose exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```

**Restoring a dump** — restore *as the app role*, discarding the dump's own
owners and grants, so every object ends up owned by the role the app runs as.
With the app stopped:

```bash
docker compose stop app
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d postgres -v ON_ERROR_STOP=1 \
  -c "DROP DATABASE \"$POSTGRES_DB\" WITH (FORCE)" \
  -c "CREATE DATABASE \"$POSTGRES_DB\" OWNER \"$APP_DB_USER\""'
docker compose exec -T db sh -c 'pg_restore -U "$APP_DB_USER" -d "$POSTGRES_DB" \
  --no-owner --no-privileges --exit-on-error' < backups/<file>.dump
./scripts/migrate.sh        # verifies the migration count; applies any newer ones
docker compose up -d
```

Verified 2026-12-26 with the real data: all 44 tables and materialized views
matched the source row-for-row, no object was left owned by anyone else, and
the app and pg-boss worker started.

### Rolling back

**`node ace migration:rollback` is not the rollback procedure.** On a fresh
database every migration is applied in a single batch, and a bare
`migration:rollback` rolls back the last batch — which is all of them. Measured
on a freshly migrated database, one such command left 2 bookkeeping tables out
of 34 and destroyed all 3 materialized views. Those views are the application's
read path, so the symptom is an API quietly returning empty results rather than
an error.

To undo a deployment, follow [Going back to an earlier
version](#going-back-to-an-earlier-version).

If you ever genuinely need `migration:rollback`, take a fresh dump first and
pass an explicit `--batch` or `--step`. `migration:fresh`, `migration:reset`
and `migration:refresh` are not used by this project — `fresh` drops every
table.

### Managed Postgres

`scripts/migrate.sh` expects the `db` service from `compose.yaml`, which is
also where it gets `pg_dump`. Against a managed instance, take the provider's
snapshot instead and apply migrations with:

```bash
docker compose run --rm --no-deps app node ace migration:run --force
```

then confirm the applied count matches the migration files in the image —
`node ace migration:status` should show nothing pending.

## Background jobs

Development-plan reminders are delivered by a pg-boss worker that runs
**in-process**, started from `bin/server.ts` when `REMINDER_WORKER_ENABLED` is
true (the default). pg-boss owns its own `pgboss` schema, created at runtime
and outside the migration system.

### The deployed topology: exactly one application instance

`compose.yaml` runs a single `app` service with the worker enabled, and that
is the intended shape. Keep `REMINDER_WORKER_ENABLED=true`.

**Do not scale `app` to more than one replica.** pg-boss locks jobs, so
reminders would not be delivered twice, but every replica would register as a
worker and delivery would depend on which replicas happen to be up. More
importantly, the obvious fix does not work — see below.

### Why you cannot currently split web and worker processes

The natural multi-instance layout is `REMINDER_WORKER_ENABLED=false` on the web
instances plus one dedicated worker container. **That does not work today, and
the failure is silent.**

`REMINDER_WORKER_ENABLED` only decides whether the worker starts *at boot*. The
enqueue path calls `ReminderService.start()` itself, and `start()` registers a
worker with `boss.work()`. So a web instance booted with the flag false becomes
a worker the first time a request schedules a reminder — you would get one
worker per instance that has ever written a reminder, which is the situation
the flag was meant to prevent.

Supporting that topology needs a code change in
`app/services/reminder_service.ts`: separate connecting to pg-boss (needed by
any instance that enqueues) from registering a consumer (`boss.work()`, wanted
on one instance only), and have `bin/server.ts` always do the former and the
latter only when the flag is set. Until that exists, run one instance.

## Tests

```bash
node ace test        # 8 tests, three functional spec files, ~4s
```

**Treat a green run as a smoke check, not a safety net.** The suite is small
and its blind spots are large, so what it does *not* cover matters more than
what it does.

### What it covers

Three functional spec files, all through real HTTP requests. Two exercise the
development planner: manager overwrite and stage-5 approval, employee re-edit
triggering re-review, plan isolation across employees and managers, access
scoped to direct reports — including that a user with no `empId` is not
treated as the manager of users with no manager — and the formatting of
reminder sequences and the CSV export. The third checks that unknown `/api`
paths get a JSON 404 rather than the SPA's `index.html`.

### What it does not cover

- **The competency import** — the path that produces nearly all the data.
- **The three materialized views** (`fn_fnroles`, `roletasksets`,
  `roleskills`), which are the application's entire read path for competency
  data. A restore that silently leaves them empty would not fail a single test.
- **Reminder delivery.** This is the sharp one. There is a test named
  *"reminder sequences and csv export"*, and it passed throughout a period when
  **every reminder job failed at delivery** — the test checks sequencing and
  formatting, never that the worker can actually send. The bug was found by
  running the worker against a real queued job, not by the suite.
- Authentication, password reset, CSRF, migrations, and the `unit` suite, which
  is configured in `adonisrc.ts` but has no test files.

### Things to know before running it

- **There is no `.env.test`**, so the suite runs against whatever `.env` points
  at — normally your development database. Each test is wrapped in a global
  transaction and rolls back, so rows do not survive, but id sequences still
  advance (`nextval` is not transactional).
- The suite starts the pg-boss reminder worker indirectly, because the enqueue
  path starts one lazily. A teardown hook in `tests/bootstrap.ts` stops it.
  Without that hook the run reports `PASSED` and then hangs forever, since
  `adonisrc.ts` sets `forceExit: false` and the worker keeps the event loop
  alive. If you ever see a green run that will not exit, that hook is the first
  place to look.
- **Each run leaves 3 pg-boss jobs in the database.** pg-boss enqueues through
  its own connection pool, outside the test transaction, so the jobs commit
  while the reminders they name roll back. They are harmless — the worker finds
  no reminder and completes the job, and rolled-back ids are never reused — but
  they accumulate in `pgboss.job`. A dedicated test database would fix it.
- The suite starts its own HTTP server on `PORT` (3333 by default), so it
  cannot run while `npm run dev` holds that port. Use
  `PORT=3334 node ace test` to run both.

## Configuration

Two templates, both committed and both free of secrets:

| file | for |
|---|---|
| `.env.example` | local development — Mailpit, localhost database, `NODE_ENV=development` |
| `.env.production.example` | a deployed server — `HOST=0.0.0.0`, real relay, proxy trust |

Both list every variable `start/env.ts` validates. The application refuses to
boot when a required one is missing, so a half-filled file fails immediately
rather than at runtime.

On the server, copy the production template with a restrictive umask so it is
never briefly world-readable, and generate a key specific to that deployment:

```bash
umask 077 && cp .env.production.example .env
node ace generate:key          # writes APP_KEY into .env
```

Never reuse the development `APP_KEY`: sessions, signed URLs and remember-me
tokens all derive from it, so a shared key lets anyone holding the dev key forge
a production session.

## Deployment

### Updating the live site

On the server (`ssh fcm`). Save the running version under its own name first:
that saved copy is what makes going back possible.

```bash
cd ~/fcm
docker tag fcm-app:local fcm-app:prev-$(git rev-parse --short HEAD)
git pull --ff-only
docker compose build app
./scripts/migrate.sh            # only if the update adds files in database/migrations
docker compose up -d app
```

`prev-<commit>` holds the version built from that commit. This relies on the
checkout matching what is running, so never pull without also building.

### Going back to an earlier version

Use this when an update breaks the live site. Run everything on the server:

```bash
ssh fcm
cd ~/fcm
```

**Which part do you need?**

| Problem | Do |
|---|---|
| The site misbehaves after an update that did not change the database | Part A |
| Data was lost or damaged, but the app itself is fine | Part B |
| The update ran `scripts/migrate.sh` and applied migrations | Part B, steps 1-3, then Part A, then Part B, step 5 |

Part A loses no data. Part B **loses everything entered since the backup was
taken**, so try Part A first if you are unsure.

#### Part A: go back to the previous version of the app

Takes under a minute; the site is offline for a few seconds.

1. List the saved versions, newest first, and pick one:

   ```bash
   docker image ls fcm-app
   ```

   > Never rebuild or run a version from before commit `9473d5a`. Those predate
   > invitation-only accounts, so anyone on the internet could create an
   > account, including an administrator. The saved copies were deleted.

2. Keep the current version, so that this can be undone:

   ```bash
   docker tag fcm-app:local fcm-app:undo-rollback
   ```

3. Switch, replacing `prev-XXXXXXX` with the one you picked:

   ```bash
   docker tag fcm-app:prev-XXXXXXX fcm-app:local
   docker compose up -d --no-build app
   ```

4. [Check the site](#check-the-site).

To undo it:

```bash
docker tag fcm-app:undo-rollback fcm-app:local
docker compose up -d --no-build app
```

`prev-9edba84` and `prev-9473d5a` have no `/api/health`, so the uptime monitor
reports the site as down while they run, even though it works.

The code in `~/fcm` stays at the newer commit. The next update brings the
faulty version back unless it has been fixed, so fix it before updating.

#### Part B: restore the database from a backup

The site is offline throughout, usually for a minute or two. The current
database is set aside, not deleted.

1. List the backups and pick one. The name contains the date and time, in the
   server's clock:

   ```bash
   ls -l backups/
   ```

2. Stop the app and set the current database aside:

   ```bash
   docker compose stop app
   docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d postgres -v ON_ERROR_STOP=1 \
     -c "ALTER DATABASE \"$POSTGRES_DB\" RENAME TO before_restore" \
     -c "CREATE DATABASE \"$POSTGRES_DB\" OWNER \"$APP_DB_USER\""'
   ```

   If it says `before_restore` already exists, one is left from an earlier
   restore. Stop and decide whether it is still needed; see the last step.

3. Load the backup, replacing `FILE.dump`. It should print nothing:

   ```bash
   docker compose exec -T db sh -c 'pg_restore -U "$APP_DB_USER" -d "$POSTGRES_DB" \
     --no-owner --no-privileges --exit-on-error' < backups/FILE.dump
   ```

4. If the backup is older than the app's latest migration, and you are keeping
   the current app version, bring the database up to date:

   ```bash
   ./scripts/migrate.sh
   ```

5. Start the app and [check the site](#check-the-site):

   ```bash
   docker compose up -d --no-build app
   ```

A backup also brings back accounts deleted after it was taken, and old
passwords. Review the user lists after restoring.

To undo the restore:

```bash
docker compose stop app
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d postgres -v ON_ERROR_STOP=1 \
  -c "ALTER DATABASE \"$POSTGRES_DB\" RENAME TO failed_restore" \
  -c "ALTER DATABASE before_restore RENAME TO \"$POSTGRES_DB\""'
docker compose up -d --no-build app
```

Once you are sure the restored site is right, delete the set-aside database.
**This cannot be undone:**

```bash
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d postgres -c "DROP DATABASE before_restore"'
```

#### Check the site

1. `docker compose ps` shows `app`, `db` and `caddy` as **Up**, with `app` and
   `db` **(healthy)**. Allow about 30 seconds.
2. https://evolve-lift.com/login opens and you can sign in.
3. https://evolve-lift.com/api/health shows `{"status":"ok"}`.

If the app is not healthy, read its log: `docker compose logs --tail 50 app`.

#### Taking a backup by hand

Do this before any risky change to live data:

```bash
(umask 077; docker compose exec -T db sh -c 'pg_dump -U "$APP_DB_USER" -d "$POSTGRES_DB" -Fc' \
  > backups/fcm-manual-$(date +%Y%m%d-%H%M%S).dump)
ls -l backups/ | tail -3
```

Both parts, and their undo steps, were rehearsed on 2027-01-01 against a local
copy of the stack with real data.

### Readiness checklist

Deployment readiness is tracked as a checklist in
`.claude/commands/deploy-prep.md` — run `/deploy-prep`.

Remaining multi-timezone work (per-user timezones and their migrations) is
tracked separately in `.claude/commands/multi-timezone.md`, to be run after
deployment.
