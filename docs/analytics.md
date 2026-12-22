# Traffic analytics

Traffic tracking is implemented as a small Strapi plugin fed by the Next.js
server, not as a separate analytics application.

## Architecture

```text
Browser
  │
  ▼
Next.js (existing :3000)
  │  src/proxy.js
  │  - runs on page requests only
  │  - skips prefetch, /api, /_next, /login, preview/auth sessions, DNT/GPC
  │  - event.waitUntil(...) so the page never waits for analytics
  ▼
Strapi (existing :1337, internal Docker network)
  ├─ POST /api/analytics/collect
  │    requires x-analytics-secret, validates and normalizes the event
  ├─ analytics_events table (existing PostgreSQL)
  ├─ retention cron
  └─ GET /analytics/report
       requires an authenticated Strapi admin; returns aggregates only
```

Strapi admin
  └─ Traffic analytics page in the admin sidebar

There is **no new container, port, volume, or database**. The ingest route is
called only by the Next.js server over the internal Docker network using
`x-analytics-secret`; the report route enforces Strapi admin authentication
itself and returns aggregates only.

## What is stored

`analytics_events` contains one row per pageview:

- timestamp and report day
- path and first path segment
- external referrer hostname
- whitelisted UTM source/medium/campaign
- country code
- device, browser, OS, primary language
- daily visitor hash and approximate 30-minute session hash
- bot flag/name/category
- whether the request looked like an RSC navigation

It does **not** contain the IP address, User-Agent, full referrer URL, or query
string. Raw events are purged by the retention cron; set
`ANALYTICS_RAW_RETENTION_DAYS=0` to keep them forever.

## Admin dashboard

Open **Traffic analytics** in the Strapi admin sidebar (in local development:
<http://localhost:1337/admin/analytics>).

- Every authenticated Strapi admin can open the page; no extra content-manager
  permission is required.
- Date ranges: last 7 days, 30 days, 90 days, or 12 months. The report day uses
  `ANALYTICS_TIMEZONE`.
- The page shows people pageviews, daily visitors, sessions, bot hits and AI
  crawler hits, a daily trend chart, and breakdowns for bots/AI crawlers, top
  pages, referrers, countries, UTM campaigns, devices, browsers, operating
  systems, and languages.
- Bots and AI crawlers are a first-class section and are excluded from the
  people breakdowns. A normal browser User-Agent that spoofs a crawler is
  still counted as people; a crawler that spoofs a normal browser is counted as
  people.
- Visitors are counted from a hash that rotates every report day, so the
  visitor count is a sum of daily unique visitors, not a cross-day unique
  person count. Sessions are approximate 30-minute buckets.
- The report endpoint returns aggregate numbers only and sets
  `Cache-Control: no-store`.
- The homepage widget is intentionally not used; the admin page is the single
  traffic view.

### Report API

`GET /analytics/report?days=30` (local development:
`http://localhost:1337/analytics/report?days=30`)

- `days` is optional; default `30`, valid range `1`–`365`.
- Requires a valid Strapi admin session. It returns `401` without one.
- Invalid `days` returns `400`.
- Response shape (`{ data: ... }`): `range`, `totals`, `series`, `human`
  breakdowns, and `bots` breakdowns. The dashboard uses this directly; no raw
  event rows or hashes are returned.

## Enabling it

Analytics is disabled by default in development (`ANALYTICS_ENABLED=false`,
`ANALYTICS_PLUGIN_ENABLED=false`). The development seed has an empty
`analytics_events` table.

1. Generate two independent secrets (local setup already fills random values
   into `.env`, but you can replace them):

   ```bash
   openssl rand -hex 32  # ANALYTICS_INGEST_SECRET
   openssl rand -hex 32  # ANALYTICS_HASH_SECRET
   ```

2. Set them in `.env`, then set `ANALYTICS_ENABLED=true` (Next.js) and
   `ANALYTICS_PLUGIN_ENABLED=true` (Strapi).
3. Recreate the web and Strapi services so both containers see the same
   `ANALYTICS_INGEST_SECRET`:

   ```bash
   docker compose -f compose.dev.yaml up -d --force-recreate nextjs strapi
   ```

4. Optionally set `ANALYTICS_DEBUG=true` on the web service to log one line per
   collected pageview while validating locally. Debug logs include the
   transient IP and User-Agent, so turn debug off afterwards.

Collection is off when `ANALYTICS_ENABLED` is not exactly `true`.

| Variable | Service | Default | Purpose |
| --- | --- | --- | --- |
| `ANALYTICS_ENABLED` | web | `false` | Master switch for collection |
| `ANALYTICS_PLUGIN_ENABLED` | Strapi | `false` in dev compose | Enable the Strapi analytics plugin |
| `ANALYTICS_INGEST_SECRET` | web + Strapi | empty | Shared secret for the internal ingest route |
| `ANALYTICS_HASH_SECRET` | Strapi | empty | HMAC key for visitor/session hashes |
| `ANALYTICS_RAW_RETENTION_DAYS` | Strapi | `365` | Raw event retention; `0` keeps forever |
| `ANALYTICS_TIMEZONE` | Strapi | `Europe/Bucharest` | Report-day boundary and dashboard dates |
| `ANALYTICS_GEOIP_ENABLED` | Strapi | `true` | Country lookup |
| `ANALYTICS_GEOIP_DB` | Strapi | `<cwd>/data/geoip/dbip-country-lite.mmdb` | Optional MMDB path override |
| `ANALYTICS_EXCLUDE_PATHS` | web | empty | Comma-separated path prefixes to skip |
| `ANALYTICS_DEBUG` | web + Strapi | `false` | Verbose collection/GeoIP logs |

## GeoIP

Country lookup uses the free DB-IP Lite database and the `maxmind` reader. The
MMDB is downloaded by `server/scripts/fetch-geoip.js` during the Docker image build
(or manually with `npm run geoip:update`). The script uses the current month's
DB-IP file and falls back to the previous month if the current file is not yet
available; `DBIP_COUNTRY_URL` overrides the URL and `GEOIP_FORCE=true` forces a
fresh download. The MMDB is ignored by git.

If the file is missing or unreadable, country is stored as an empty string and
ingestion continues. No city or region data is stored.

Attribution: IP geolocation by [DB-IP](https://db-ip.com) (CC BY 4.0).

## Privacy notes

- No analytics cookies and no browser storage. Analytics does not read the
  `NEXT_LOCALE` preference cookie or the reservation session cookie
  (`airi_session`); language comes from `Accept-Language`. The existing
  preview cookie (`airi_preview`) is only checked to skip preview requests.
- `DNT: 1` and `Sec-GPC: 1` requests are skipped.
- Preview sessions (`airi_preview`) are skipped. Signed-in visitors are counted
  like any other visitor to the public site.
- IP is used only transiently for country lookup and HMAC hashing, then
  discarded.
- Visitor hashes include the report day, so they cannot be used to follow a
  person across days.
- Sessions are approximate 30-minute buckets, not persistent identifiers.
- The admin page shows aggregates only; no IP, User-Agent, raw visitor hash,
  or per-event row is exposed in the report.

This is designed to avoid a consent banner, but the privacy/legal owners should
still confirm the site's public privacy notice wording.

## Testing

```bash
# From web/
npm run test:analytics

# From server/
npm run test:analytics
```

The server tests cover ingest normalization, hashing, retention, report
queries against an in-memory SQLite database, admin route auth policy, and the
dashboard formatting helpers.

Manual checks:

```bash
# Collection is internal to the Docker network; an unauthenticated request
# without the ingest secret should be rejected.
curl -i -X POST http://localhost:1337/api/analytics/collect

# Report data requires a Strapi admin session (401 without one).
curl -i http://localhost:1337/analytics/report?days=30

# Inspect collected rows.
docker compose -f compose.dev.yaml exec -T postgres \
  psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  -c 'select day, path, country, is_bot, bot_name from analytics_events order by id desc limit 10;'
```

## Limitations

- Server-side collection counts prefetch-free page/RSC requests. Navigations
  served entirely from the client router cache may not produce a request.
- Bots that spoof a normal browser User-Agent are counted as human.
- Files served directly by Strapi (`/uploads/...`) are not pageviews.
- Visitor counts are daily, not cross-day unique people, because the hash
  rotates every report day.
