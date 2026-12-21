#!/usr/bin/env bash
# Smokes-test the running development stack without changing data.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"
ENV_FILE="${ENV_FILE:-$ROOT/.env}"
case "$ENV_FILE" in
  /*) ;;
  *) ENV_FILE="$ROOT/${ENV_FILE#./}" ;;
esac
readonly ENV_FILE
COMPOSE=(docker compose --env-file "$ENV_FILE" -f "$ROOT/compose.dev.yaml")

env_get() {
  local key="$1" fallback="${2:-}" raw
  raw="$(awk -v k="$key" 'index($0, k "=") == 1 { print substr($0, length(k) + 2); exit }' "$ENV_FILE" 2>/dev/null || true)"
  [[ -n "$raw" ]] || { printf '%s' "$fallback"; return; }
  raw="${raw%$'\r'}"
  raw="$(printf '%s' "$raw" | sed -e 's/[[:space:]]\+#.*$//' -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/")"
  printf '%s' "$raw"
}

NEXT_PORT="$(env_get DEV_NEXT_PORT 3000)"
STRAPI_PORT="$(env_get DEV_STRAPI_PORT 1337)"
SNIPEIT_PORT="$(env_get DEV_SNIPEIT_PORT 8000)"
MAILPIT_PORT="$(env_get DEV_MAILPIT_UI_PORT 8025)"
NEXT_URL="$(env_get AUTH_URL "http://localhost:${NEXT_PORT}")"
STRAPI_URL="http://localhost:${STRAPI_PORT}"
SNIPEIT_URL="http://localhost:${SNIPEIT_PORT}"
MAILPIT_URL="http://localhost:${MAILPIT_PORT}"

FAILURES=0
pass() { printf '\033[1;32m✔\033[0m %s\n' "$1"; }
fail() { printf '\033[1;31m✖\033[0m %s\n' "$1" >&2; FAILURES=$((FAILURES + 1)); }
check_status() {
  local label="$1" url="$2" expected="${3:-200}" code
  code="$(curl -sS -o /dev/null --max-time 15 -w '%{http_code}' "$url" 2>/dev/null || echo 000)"
  if [[ "$code" == "$expected" ]]; then pass "$label ($code)"; else fail "$label: expected $expected, got $code ($url)"; fi
}

command -v curl >/dev/null 2>&1 || { echo "curl is required for verify.sh" >&2; exit 1; }

echo "Checking HTTP services"
check_status "Next.js homepage" "$NEXT_URL/"
check_status "Next.js equipment page" "$NEXT_URL/equipment"
check_status "Strapi admin" "$STRAPI_URL/admin"
check_status "Snipe-IT login" "$SNIPEIT_URL/login"
check_status "Mailpit" "$MAILPIT_URL/"

echo "Checking seeded content"
STATUS="$(curl -sS -o /tmp/.airi-verify-people.json --max-time 15 -w '%{http_code}' "$STRAPI_URL/api/people?pagination%5BpageSize%5D=1" 2>/dev/null || echo 000)"
TOTAL="$(grep -o '"total":[0-9]*' /tmp/.airi-verify-people.json 2>/dev/null | tail -n 1 | cut -d: -f2 || true)"
rm -f /tmp/.airi-verify-people.json
if [[ "$STATUS" == "200" && "${TOTAL:-0}" -gt 10 ]]; then
  pass "Strapi content API returns $TOTAL people"
else
  fail "Strapi content API returned status $STATUS / $TOTAL people"
fi

STATUS="$(curl -sS -o /tmp/.airi-verify-equipment.json --max-time 15 -w '%{http_code}' "$NEXT_URL/api/equipment" 2>/dev/null || echo 000)"
ASSET_COUNT="$(grep -o '"available":' /tmp/.airi-verify-equipment.json 2>/dev/null | wc -l | tr -d ' ' || true)"
rm -f /tmp/.airi-verify-equipment.json
if [[ "$STATUS" == "200" && "${ASSET_COUNT:-0}" -gt 0 ]]; then
  pass "Equipment catalog returns $ASSET_COUNT Snipe-IT assets"
else
  fail "Equipment API returned status $STATUS / $ASSET_COUNT assets"
fi

echo "Checking seeded media"
STARTER_PDF="$(tar -tzf "$ROOT/dev-seed/media-starter.tar.gz" | grep '\.pdf$' | head -n 1 | sed 's#^\./##')"
PLACEHOLDER_PDF="$(tar -tzf "$ROOT/dev-seed/media-placeholders.tar.gz" | grep '\.pdf$' | head -n 1 | sed 's#^\./##')"
STARTER_SIZE="$(curl -sS -o /dev/null --max-time 15 -w '%{http_code} %{size_download}' "$STRAPI_URL/uploads/$STARTER_PDF" 2>/dev/null || echo '000 0')"
read -r CODE SIZE <<<"$STARTER_SIZE"
if [[ "$CODE" == "200" && "${SIZE:-0}" -gt 1000 ]]; then pass "Starter PDF served ($SIZE bytes)"; else fail "Starter PDF failed: $STARTER_SIZE"; fi
CODE="$(curl -sS -o /dev/null --max-time 15 -w '%{http_code}' "$STRAPI_URL/uploads/$PLACEHOLDER_PDF" 2>/dev/null || echo 000)"
if [[ "$CODE" == "200" ]]; then pass "Placeholder PDF served"; else fail "Placeholder PDF returned $CODE"; fi

echo "Checking sanitized seed state"
DB_CHECK="$("${COMPOSE[@]}" exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -q -At' <<'SQL'
SELECT 'admin_users=' || count(*) FROM admin_users;
SELECT 'admin_non_dev=' || count(*) FROM admin_users WHERE email NOT LIKE '%@example.test';
SELECT 'dev_tokens=' || count(*) FROM strapi_api_tokens WHERE name = 'Dev Next.js local';
SELECT 'webhooks=' || count(*) FROM strapi_webhooks;
SELECT 'prod_webhook=' || count(*) FROM strapi_webhooks WHERE url LIKE '%airi.utcluj.ro%';
SELECT 'analytics=' || count(*) FROM analytics_events;
SELECT 'reservations_non_dev=' || count(*) FROM reservations WHERE user_email IS NOT NULL AND user_email NOT LIKE '%@example.test';
SQL
)"
for assertion in "admin_non_dev=0" "dev_tokens=1" "prod_webhook=0" "analytics=0" "reservations_non_dev=0"; do
  if grep -qx "$assertion" <<<"$DB_CHECK"; then pass "Database check: $assertion"; else fail "Database check failed: $assertion"; fi
done

echo "Checking institutional sign-in flow (dev OIDC)"
JAR="$(mktemp)"
trap 'rm -f "$JAR"' EXIT
AUTHORIZE_URL="$(curl -sS -c "$JAR" -o /dev/null --max-time 15 -w '%{redirect_url}' "$NEXT_URL/api/auth/login?returnTo=%2Fequipment" 2>/dev/null || true)"
if [[ -z "$AUTHORIZE_URL" ]]; then
  fail "Could not start OIDC login"
else
  CALLBACK_URL="$(curl -sS -b "$JAR" -c "$JAR" -o /dev/null --max-time 15 -w '%{redirect_url}' "${AUTHORIZE_URL}&dev_email=dev%40example.test" 2>/dev/null || true)"
  if [[ "$CALLBACK_URL" == *"/api/auth/callback?"* ]]; then
    CALLBACK_STATUS="$(curl -sS -b "$JAR" -c "$JAR" -o /dev/null --max-time 15 -w '%{http_code}' "$CALLBACK_URL" 2>/dev/null || echo 000)"
    if [[ "$CALLBACK_STATUS" == "307" ]] && grep -q 'airi_session' "$JAR"; then
      pass "Dev OIDC login created a session"
      RES_STATUS="$(curl -sS -b "$JAR" -o /dev/null --max-time 15 -w '%{http_code}' "$NEXT_URL/api/reservations" 2>/dev/null || echo 000)"
      if [[ "$RES_STATUS" == "200" ]]; then pass "Authenticated reservations endpoint returned 200"; else fail "Authenticated reservations endpoint returned $RES_STATUS"; fi
    else
      fail "OIDC callback did not create a session (status $CALLBACK_STATUS)"
    fi
  else
    fail "Dev OIDC authorize did not redirect back to the callback"
  fi
fi

echo "Checking Mailpit API"
check_status "Mailpit API" "$MAILPIT_URL/api/v1/messages"

if [[ "$FAILURES" -gt 0 ]]; then
  printf '\n\033[1;31m%d check(s) failed.\033[0m\n' "$FAILURES" >&2
  exit 1
fi
printf '\n\033[1;32mAll development checks passed.\033[0m\n'
