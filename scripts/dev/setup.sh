#!/usr/bin/env bash
# One-command local development bootstrap.
#
#   ./scripts/dev/setup.sh            # first run / bring the stack back up
#   ./scripts/dev/setup.sh --reseed   # reset Postgres + dev uploads from dev-seed/
#
# Creates .env from .env.example with local random secrets, loads the committed
# sanitized seed, provisions local Strapi/Snipe-IT accounts and tokens, and
# starts the development stack.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

ENV_FILE="${ENV_FILE:-$ROOT/.env}"
case "$ENV_FILE" in
  /*) ;;
  *) ENV_FILE="$ROOT/${ENV_FILE#./}" ;;
esac
readonly ENV_FILE
readonly COMPOSE_FILE="$ROOT/compose.dev.yaml"
COMPOSE=(docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE")
readonly RESEED_NOTE="Run ./scripts/dev/setup.sh --reseed to replace the local database and media."

RESEED=0
for arg in "$@"; do
  case "$arg" in
    --reseed) RESEED=1 ;;
    -h|--help)
      sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "Unknown option: $arg (try --help)" >&2
      exit 2
      ;;
  esac
done

log() { printf '\033[1;36m▸\033[0m %s\n' "$*"; }
ok() { printf '\033[1;32m✔\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m!\033[0m %s\n' "$*" >&2; }
die() { printf '\033[1;31m✖\033[0m %s\n' "$*" >&2; exit 1; }

command -v docker >/dev/null 2>&1 || die "Docker is required."
docker compose version >/dev/null 2>&1 || die "Docker Compose v2 is required."

env_get() {
  local key="$1" fallback="${2:-}" raw
  raw="$(awk -v k="$key" 'index($0, k "=") == 1 { print substr($0, length(k) + 2); exit }' "$ENV_FILE" 2>/dev/null || true)"
  [[ -n "$raw" ]] || { printf '%s' "$fallback"; return; }
  raw="${raw%$'\r'}"
  raw="$(printf '%s' "$raw" | sed -e 's/[[:space:]]\+#.*$//' -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/")"
  printf '%s' "$raw"
}

set_env() {
  local key="$1" value="$2" tmp
  tmp="$(mktemp)"
  awk -v k="$key" -v v="$value" '
    index($0, k "=") == 1 { print k "=" v; found = 1; next }
    { print }
    END { if (!found) print k "=" v }
  ' "$ENV_FILE" > "$tmp"
  mv "$tmp" "$ENV_FILE"
}

gen_hex() { od -An -N"$1" -tx1 /dev/urandom | tr -d ' \n'; }
gen_b64() { head -c "$1" /dev/urandom | base64 | tr -d '\r\n'; }
is_placeholder() {
  case "${1:-}" in
    ""|changeme*|*changeme*|*toBeModified*|*tobemodified*|your_*) return 0 ;;
    *) return 1 ;;
  esac
}

ensure_secret() {
  local key="$1" kind="${2:-hex}" bytes="${3:-32}" current
  current="$(env_get "$key" "")"
  if is_placeholder "$current"; then
    case "$kind" in
      b64) set_env "$key" "$(gen_b64 "$bytes")" ;;
      base64prefix) set_env "$key" "base64:$(gen_b64 "$bytes")" ;;
      appkeys) set_env "$key" "$(gen_hex 16),$(gen_hex 16)" ;;
      hex) set_env "$key" "$(gen_hex "$bytes")" ;;
    esac
  fi
}

init_env() {
  if [[ ! -f "$ENV_FILE" ]]; then
    cp "$ROOT/.env.example" "$ENV_FILE"
    ok "Created .env from .env.example"
  fi

  ensure_secret APP_KEYS appkeys
  ensure_secret API_TOKEN_SALT hex
  ensure_secret ADMIN_JWT_SECRET hex
  ensure_secret TRANSFER_TOKEN_SALT hex
  ensure_secret JWT_SECRET hex
  ensure_secret ENCRYPTION_KEY b64 32
  ensure_secret AUTH_SECRET b64 32
  ensure_secret REVALIDATION_SECRET hex
  ensure_secret PREVIEW_SECRET hex
  ensure_secret ANALYTICS_INGEST_SECRET hex
  ensure_secret ANALYTICS_HASH_SECRET hex
  ensure_secret SNIPEIT_APP_KEY base64prefix 32
  ensure_secret SNIPEIT_DB_PASSWORD hex 16
  ensure_secret SNIPEIT_DB_ROOT_PASSWORD hex 16
}

file_sha() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  else
    shasum -a 256 "$1" | awk '{print $1}'
  fi
}

psql_query() {
  printf '%s\n' "$1" | "${COMPOSE[@]}" exec -T postgres sh -c \
    'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -q -At'
}

wait_for_strapi() {
  local i
  for i in $(seq 1 120); do
    if "${COMPOSE[@]}" exec -T strapi node -e \
      "fetch('http://127.0.0.1:1337/_health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" \
      >/dev/null 2>&1; then
      return 0
    fi
    sleep 2
  done
  return 1
}

wait_for_snipeit() {
  local i
  for i in $(seq 1 90); do
    if "${COMPOSE[@]}" exec -T snipe-it sh -c \
      'curl -sS -o /dev/null --max-time 2 http://127.0.0.1/login' \
      >/dev/null 2>&1; then
      return 0
    fi
    sleep 2
  done
  return 1
}

extract_keep_existing() {
  local archive="$1" target="$2"
  if tar --version 2>/dev/null | grep -q "GNU tar"; then
    tar -xzf "$archive" -C "$target" --skip-old-files
  else
    tar -xkzf "$archive" -C "$target"
  fi
}

log "Preparing environment file"
init_env

UPLOADS_DIR_RAW="$(env_get DEV_UPLOADS_DIR "./.dev/uploads")"
case "$UPLOADS_DIR_RAW" in
  /*) UPLOADS_DIR="$UPLOADS_DIR_RAW" ;;
  *) UPLOADS_DIR="$ROOT/${UPLOADS_DIR_RAW#./}" ;;
esac
DEV_ADMIN_EMAIL="admin@example.test"
DEV_ADMIN_PASSWORD="DevAdmin123!"
DEV_SNIPE_ADMIN_USER="admin"
DEV_SNIPE_ADMIN_PASSWORD="DevAdmin123!"

for artifact in seed.sql.gz media-starter.tar.gz media-placeholders.tar.gz manifest.json; do
  [[ -f "$ROOT/dev-seed/$artifact" ]] || die "Missing dev-seed/$artifact"
done

log "Building development images"
"${COMPOSE[@]}" build

log "Starting Postgres, Mailpit, MySQL and Snipe-IT"
"${COMPOSE[@]}" up -d --wait --wait-timeout 180 postgres mailpit mysql-snipeit

SEED_HASH="$(file_sha "$ROOT/dev-seed/seed.sql.gz")-$(file_sha "$ROOT/dev-seed/media-starter.tar.gz")-$(file_sha "$ROOT/dev-seed/media-placeholders.tar.gz")"
mkdir -p "$ROOT/.dev"
MARKER="$ROOT/.dev/seed.loaded"
MARKER_HASH="$(cat "$MARKER" 2>/dev/null || true)"
PUBLIC_TABLES="$(psql_query "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public';" 2>/dev/null | tr -d '[:space:]' || echo 0)"
PUBLIC_TABLES="${PUBLIC_TABLES:-0}"

APPLY_SEED=0
if [[ "$RESEED" == "1" ]]; then
  APPLY_SEED=1
elif [[ "$PUBLIC_TABLES" == "0" ]]; then
  APPLY_SEED=1
elif [[ ! -f "$MARKER" ]]; then
  warn "A local database already exists, so setup is leaving it untouched."
  warn "Run ./scripts/dev/setup.sh --reseed if you want the committed development seed instead."
elif [[ "$MARKER_HASH" != "$SEED_HASH" ]]; then
  warn "dev-seed/ changed since this database was loaded; keeping existing data."
  warn "Run ./scripts/dev/setup.sh --reseed to load the updated seed."
fi

if [[ "$APPLY_SEED" == "1" ]]; then
  log "Loading sanitized content seed into Postgres"
  "${COMPOSE[@]}" stop strapi nextjs >/dev/null 2>&1 || true
  "${COMPOSE[@]}" exec -T postgres sh -c \
    'dropdb -U "$POSTGRES_USER" --force --if-exists "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" "$POSTGRES_DB"'
  gzip -dc "$ROOT/dev-seed/seed.sql.gz" | "${COMPOSE[@]}" exec -T postgres sh -c \
    'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -q' >/dev/null

  log "Installing starter media and placeholders into $UPLOADS_DIR"
  if [[ "$UPLOADS_DIR" == "$ROOT/server/public/uploads" ]]; then
    warn "DEV_UPLOADS_DIR points at server/public/uploads; keeping existing real files."
    mkdir -p "$UPLOADS_DIR"
    extract_keep_existing "$ROOT/dev-seed/media-starter.tar.gz" "$UPLOADS_DIR"
    extract_keep_existing "$ROOT/dev-seed/media-placeholders.tar.gz" "$UPLOADS_DIR"
  else
    rm -rf "$UPLOADS_DIR"
    mkdir -p "$UPLOADS_DIR"
    tar -xzf "$ROOT/dev-seed/media-starter.tar.gz" -C "$UPLOADS_DIR"
    tar -xzf "$ROOT/dev-seed/media-placeholders.tar.gz" -C "$UPLOADS_DIR"
  fi
  printf '%s\n' "$SEED_HASH" > "$MARKER"
  ok "Content seed and media ready"
fi

log "Bootstrapping local Snipe-IT"
"${COMPOSE[@]}" up -d snipe-it
wait_for_snipeit || {
  "${COMPOSE[@]}" logs --tail=60 snipe-it >&2 || true
  die "Snipe-IT did not become ready."
}
mysql_query() {
  printf '%s\n' "$1" | "${COMPOSE[@]}" exec -T mysql-snipeit sh -c \
    'MYSQL_PWD="$MYSQL_PASSWORD" mysql -N -B -u"$MYSQL_USER" "$MYSQL_DATABASE"'
}
SNIPEIT_CHANGED=0
SNIPEIT_ADMIN_EXISTS="$(mysql_query "SELECT count(*) FROM users WHERE username = '${DEV_SNIPE_ADMIN_USER}';" 2>/dev/null | tr -d '[:space:]' || echo 0)"
if [[ "${SNIPEIT_ADMIN_EXISTS:-0}" == "0" ]]; then
  "${COMPOSE[@]}" exec -T snipe-it php artisan snipeit:create-admin \
    --first_name=Dev --last_name=Admin \
    --email="admin@example.test" \
    --username="$DEV_SNIPE_ADMIN_USER" \
    --password="$DEV_SNIPE_ADMIN_PASSWORD" \
    --no-interaction >/dev/null
  SNIPEIT_ADMIN_EXISTS=1
  ok "Created Snipe-IT admin ($DEV_SNIPE_ADMIN_USER / $DEV_SNIPE_ADMIN_PASSWORD)"
fi

SNIPEIT_USER_ID="$(mysql_query "SELECT id FROM users WHERE username = '${DEV_SNIPE_ADMIN_USER}' LIMIT 1;" | tr -d '[:space:]')"
SNIPEIT_SETTINGS_COUNT="$(mysql_query "SELECT count(*) FROM settings;" 2>/dev/null | tr -d '[:space:]' || echo 0)"
if [[ "${SNIPEIT_SETTINGS_COUNT:-0}" == "0" ]]; then
  mysql_query "INSERT INTO settings (site_name, alert_email) VALUES ('AIRi Dev', 'dev@example.test');"
fi
SNIPEIT_API_KEY_CURRENT="$(env_get SNIPEIT_API_KEY "")"
if is_placeholder "$SNIPEIT_API_KEY_CURRENT"; then
  # Fresh volumes do not include Laravel Passport's API client/keys.
  "${COMPOSE[@]}" exec -T snipe-it php artisan passport:keys --force >/dev/null
  "${COMPOSE[@]}" exec -T snipe-it php artisan passport:client --personal --name="AIRi Dev Personal Access" --no-interaction >/dev/null
  "${COMPOSE[@]}" exec -T snipe-it sh -c \
    'chown -R docker:root /var/lib/snipeit/keys && chmod 640 /var/lib/snipeit/keys/oauth-private.key && chmod 644 /var/lib/snipeit/keys/oauth-public.key'
  SNIPEIT_KEY="$("${COMPOSE[@]}" exec -T snipe-it php artisan snipeit:make-api-key \
    --user_id="$SNIPEIT_USER_ID" --name=dev-setup --key-only --no-interaction \
    | tr -d '\r' | awk 'NF { line = $0 } END { print line }')"
  [[ -n "$SNIPEIT_KEY" && "$SNIPEIT_KEY" != *" "* ]] || die "Could not generate a Snipe-IT API key."
  set_env SNIPEIT_API_KEY "$SNIPEIT_KEY"
  SNIPEIT_CHANGED=1
  ok "Generated Snipe-IT API key and saved it to .env"
fi

SNIPEIT_SEEDED="$(mysql_query "SELECT count(*) FROM assets WHERE asset_tag LIKE 'AIRI-DEV-%';" 2>/dev/null | tr -d '[:space:]' || echo 0)"
if [[ "${SNIPEIT_SEEDED:-0}" == "0" ]]; then
  "${COMPOSE[@]}" exec -T snipe-it sh -c 'cat > /tmp/airi-dev-assets.csv' < "$ROOT/scripts/dev/snipeit-assets.csv"
  "${COMPOSE[@]}" exec -T snipe-it php artisan snipeit:import /tmp/airi-dev-assets.csv \
    --item-type=Asset --user_id="$SNIPEIT_USER_ID" --no-interaction >/dev/null
  ok "Imported sample equipment assets into Snipe-IT"
fi

log "Starting Strapi and provisioning development access"
"${COMPOSE[@]}" up -d strapi
wait_for_strapi || {
  "${COMPOSE[@]}" logs --tail=80 strapi >&2 || true
  die "Strapi did not become ready."
}

ADMIN_COUNT="$(psql_query "SELECT count(*) FROM admin_users;" | tr -d '[:space:]')"
CURRENT_STRAPI_TOKEN="$(env_get STRAPI_API_TOKEN "")"
token_is_valid() {
  local token="$1"
  [[ -n "$token" ]] || return 1
  "${COMPOSE[@]}" exec -T -e CHECK_TOKEN="$token" strapi node -e \
    "fetch('http://127.0.0.1:1337/api/reservations',{headers:{authorization:'Bearer '+(process.env.CHECK_TOKEN||'')}}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" \
    >/dev/null 2>&1
}
PROVISION_CHANGED=0
if [[ "$RESEED" == "1" || "${ADMIN_COUNT:-0}" == "0" ]] || is_placeholder "$CURRENT_STRAPI_TOKEN" \
  || ! token_is_valid "$CURRENT_STRAPI_TOKEN"; then
  PROVISION_OUTPUT="$("${COMPOSE[@]}" exec -T -e REVALIDATION_SECRET="$(env_get REVALIDATION_SECRET "")" \
    -e DEV_ADMIN_EMAIL="$DEV_ADMIN_EMAIL" -e DEV_ADMIN_PASSWORD="$DEV_ADMIN_PASSWORD" \
    strapi node scripts/provision-dev.js)"
  NEW_STRAPI_TOKEN="$(printf '%s\n' "$PROVISION_OUTPUT" | sed -n 's/^STRAPI_API_TOKEN=//p' | tail -n 1)"
  [[ -n "$NEW_STRAPI_TOKEN" ]] || die "Strapi provisioning did not return an API token."
  set_env STRAPI_API_TOKEN "$NEW_STRAPI_TOKEN"
  PROVISION_CHANGED=1
  ok "Created Strapi admin ($DEV_ADMIN_EMAIL / $DEV_ADMIN_PASSWORD), API token and revalidation webhook"
fi

log "Starting the full development stack"
if [[ "$PROVISION_CHANGED" == "1" ]]; then
  "${COMPOSE[@]}" up -d --no-deps --force-recreate --wait --wait-timeout 240 strapi nextjs
fi
"${COMPOSE[@]}" up -d --wait --wait-timeout 240

NEXT_PORT="$(env_get DEV_NEXT_PORT 3000)"
STRAPI_PORT="$(env_get DEV_STRAPI_PORT 1337)"
SNIPEIT_PORT="$(env_get DEV_SNIPEIT_PORT 8000)"
MAILPIT_PORT="$(env_get DEV_MAILPIT_UI_PORT 8025)"

cat <<EOF

$(ok "Development environment is ready!")

  Site:               http://localhost:${NEXT_PORT}
  Equipment:          http://localhost:${NEXT_PORT}/equipment
  Strapi admin:       http://localhost:${STRAPI_PORT}/admin
  Strapi API:         http://localhost:${STRAPI_PORT}/api
  Snipe-IT:           http://localhost:${SNIPEIT_PORT}
  Mailpit (email):    http://localhost:${MAILPIT_PORT}

  Strapi admin login: ${DEV_ADMIN_EMAIL} / ${DEV_ADMIN_PASSWORD}
  Snipe-IT login:     ${DEV_SNIPE_ADMIN_USER} / ${DEV_SNIPE_ADMIN_PASSWORD}
  Reservation login:  dev@example.test (local dev OIDC provider; any @example.test email)

  Logs:  docker compose -f compose.dev.yaml logs -f strapi nextjs
  Reset: ./scripts/dev/setup.sh --reseed
EOF
