# Traffic analytics

Issue #59 asks for traffic tracking that is easy to read and stays inside the
existing Strapi security boundary. The implementation is a small Strapi plugin
fed by the Next.js server, not an Umami/Matomo-style second application.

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
  └─ retention cron
```

There is **no new container, port, volume, or database**. Nginx already blocks
`/strapi/api/` from the public internet, so the ingest route is internal-only.
The dashboard (added in a follow-up PR) lives under `/strapi/admin`, behind
Strapi admin authentication.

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

## Enabling it

1. Generate two independent secrets:

   ```bash
   openssl rand -hex 32  # ANALYTICS_INGEST_SECRET
   openssl rand -hex 32  # ANALYTICS_HASH_SECRET
   ```

2. Set them in `.env`, then set `ANALYTICS_ENABLED=true`.
3. Recreate the web and Strapi services so both containers see the same
   `ANALYTICS_INGEST_SECRET`.
4. Optionally set `ANALYTICS_DEBUG=true` on the web service to log one line per
   collected pageview while validating a deployment.

Collection is off when `ANALYTICS_ENABLED` is not exactly `true`.

| Variable | Service | Default | Purpose |
| --- | --- | --- | --- |
| `ANALYTICS_ENABLED` | web | `false` | Master switch for collection |
| `ANALYTICS_INGEST_SECRET` | web + Strapi | empty | Shared secret for the internal ingest route |
| `ANALYTICS_HASH_SECRET` | Strapi | empty | HMAC key for visitor/session hashes |
| `ANALYTICS_RAW_RETENTION_DAYS` | Strapi | `365` | Raw event retention; `0` keeps forever |
| `ANALYTICS_TIMEZONE` | Strapi | `Europe/Bucharest` | Report-day boundary |
| `ANALYTICS_GEOIP_ENABLED` | Strapi | `true` | Country lookup |
| `ANALYTICS_GEOIP_DB` | Strapi | `<cwd>/data/geoip/dbip-country-lite.mmdb` | Optional MMDB path override |
| `ANALYTICS_EXCLUDE_PATHS` | web | empty | Comma-separated path prefixes to skip |
| `ANALYTICS_DEBUG` | web + Strapi | `false` | Verbose collection/GeoIP logs |

## GeoIP

Country lookup uses the free DB-IP Lite database and the `maxmind` reader. The
MMDB is downloaded by `scripts/fetch-geoip.js` during the Docker image build
(or manually with `npm run geoip:update`). The URL is pinned to a monthly file;
bump `DBIP_COUNTRY_URL` when updating.

If the file is missing or unreadable, country is stored as an empty string and
ingestion continues. No city or region data is stored.

Attribution: IP geolocation by [DB-IP](https://db-ip.com) (CC BY 4.0).

## Privacy notes

- No cookies and no browser storage.
- `DNT: 1` and `Sec-GPC: 1` requests are skipped.
- Logged-in users (`airi_session`) and preview sessions (`airi_preview`) are
  skipped.
- IP is used only transiently for country lookup and HMAC hashing, then
  discarded.
- Visitor hashes include the report day, so they cannot be used to follow a
  person across days.
- Sessions are approximate 30-minute buckets, not persistent identifiers.

This is designed to avoid a consent banner, but the privacy/legal owners should
still confirm the site's public privacy notice wording.

## Testing

```bash
# From web/
npm run test:analytics

# From server/
npm run test:analytics
```

Manual check:

```bash
# Should be 404 from outside the Docker network.
curl -i https://airi.utcluj.ro/strapi/api/analytics/collect

# Inspect collected rows.
docker compose exec postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  -c 'select day, path, country, is_bot, bot_name from analytics_events order by id desc limit 10;'
```

## Limitations

- Server-side collection counts prefetch-free page/RSC requests. Navigations
  served entirely from the client router cache may not produce a request.
- Bots that spoof a normal browser User-Agent are counted as human.
- Files served directly by nginx or Strapi (`/strapi/uploads/...`) are not
  pageviews.
