#!/usr/bin/env bash
#
# Create the application's own, non-superuser database role (T6.4).
#
# The postgres image runs this once, on first initialisation of an EMPTY data
# volume, after it has created the superuser (POSTGRES_USER) and the database
# (POSTGRES_DB). It never runs again on its own. It is idempotent, so it can be
# re-run by hand against an existing volume — e.g. to rotate the app password:
#
#   docker compose exec db bash /docker-entrypoint-initdb.d/10-app-role.sh
#
# The result:
#   - APP_DB_USER: LOGIN, and nothing else — not SUPERUSER, CREATEDB,
#     CREATEROLE, REPLICATION or BYPASSRLS. It OWNS POSTGRES_DB, which is what
#     migrations and pg-boss need (create tables, the "pgboss" schema,
#     functions, materialized views) and is all it can touch. It cannot connect
#     to the "postgres" maintenance database.
#   - POSTGRES_USER, the superuser, is refused on every TCP connection. It works
#     only over the unix socket inside this container (`docker compose exec db
#     psql ...`), so even someone who learned its password could not use it from
#     the app container or anywhere else on the network.

set -euo pipefail

: "${APP_DB_USER:?APP_DB_USER must be set (compose.yaml passes DB_USER)}"
: "${APP_DB_PASSWORD:?APP_DB_PASSWORD must be set (compose.yaml passes DB_PASSWORD)}"
: "${POSTGRES_USER:?}"
: "${POSTGRES_DB:?}"

if [ "$APP_DB_USER" = "$POSTGRES_USER" ]; then
  echo "10-app-role.sh: DB_USER ('$APP_DB_USER') must differ from the superuser in .env.db." >&2
  echo "The whole point is that the application does not connect as the superuser." >&2
  exit 1
fi

# Values go in as psql variables and are quoted by format(%I / %L), so a
# password containing quotes or backslashes cannot break out of the statement.
# \gexec runs each generated statement. Nothing here echoes the password.
psql -v ON_ERROR_STOP=1 -X -q \
  --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v app_user="$APP_DB_USER" -v app_pass="$APP_DB_PASSWORD" -v db="$POSTGRES_DB" <<'SQL'
SELECT format('CREATE ROLE %I LOGIN', :'app_user')
 WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'app_user') \gexec

-- Re-asserted on every run, so a re-run also repairs a role someone widened.
SELECT format(
  'ALTER ROLE %I WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT PASSWORD %L',
  :'app_user', :'app_pass') \gexec

-- Owning the database gives CREATE on it (pg-boss creates its own schema) and,
-- on Postgres 15+, ownership of the public schema via pg_database_owner.
SELECT format('ALTER DATABASE %I OWNER TO %I', :'db', :'app_user') \gexec

REVOKE CONNECT ON DATABASE postgres FROM PUBLIC;
SQL

# Refuse the superuser over TCP. pg_hba.conf is first-match, so the reject line
# must precede the image's catch-all "host all all all scram-sha-256".
hba="$PGDATA/pg_hba.conf"
reject="host all \"$POSTGRES_USER\" all reject"
if ! grep -qxF "$reject" "$hba"; then
  sed -i "/^host[[:space:]]\+all[[:space:]]\+all[[:space:]]\+all/i $reject" "$hba"
  grep -qxF "$reject" "$hba" || { echo "10-app-role.sh: could not update $hba" >&2; exit 1; }
fi
# Takes effect now on a re-run; on first init the server restarts anyway.
psql -X -q --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -c 'SELECT pg_reload_conf()' >/dev/null

echo "10-app-role.sh: role '$APP_DB_USER' owns '$POSTGRES_DB'; superuser '$POSTGRES_USER' is socket-only."
