# Development Setup Guide

This guide gets a new developer from a fresh clone to a populated local site
with one command, and explains how to test production-like behaviour locally.

## Prerequisites

- **Docker Engine / Docker Desktop** with Docker Compose v2 (`docker compose`)
- **Git**
- `curl` and `tar` (for the verification script and seed extraction; standard on Linux/macOS/WSL)
- Node.js is **not** required for container-only development. Install Node 22
  only if you want to run Strapi/Next or their tests directly on the host.

Windows users should run the commands from WSL or Git Bash.

## Quick start

```bash
git clone git@github.com:airi-utcn/ai-institute-site.git
cd ai-institute-site
./scripts/dev/setup.sh
```

The script is idempotent and safe to re-run. On a fresh checkout it:

1. Creates `.env` from `.env.example` and fills in random local secrets.
2. Builds the development images and starts Postgres, Mailpit, MySQL and Snipe-IT.
3. Restores the sanitized content snapshot from `dev-seed/seed.sql.gz`.
4. Extracts the real media starter pack and lightweight placeholders into
   `.dev/uploads` (so it never touches a maintainer's production-like
   `server/public/uploads`).
5. Creates the local Snipe-IT admin, sample equipment assets and an API key.
6. Starts Strapi, creates a local admin account, a Content API token and a
   revalidation webhook, then starts Next.js.
7. Waits for health checks and prints the URLs and credentials.

Then open **http://localhost:3000**. Run the smoke checks at any time:

```bash
./scripts/dev/verify.sh
```

### Local URLs and accounts

| Service | URL | Credentials |
|---|---|---|
| Site | http://localhost:3000 | — |
| Equipment | http://localhost:3000/equipment | reservation login: any `@example.test` email, e.g. `dev@example.test` |
| Strapi admin | http://localhost:1337/admin | `admin@example.test` / `DevAdmin123!` |
| Strapi API | http://localhost:1337/api | public read endpoints; see `.env` for the local API token |
| Snipe-IT | http://localhost:8000 | `admin` / `DevAdmin123!` |
| Mailpit (caught email) | http://localhost:8025 | — |

These accounts and keys are **development-only**. Never reuse the local `.env`
or `dev-seed/` for production.

### What is seeded

The database snapshot contains a broad slice of site content: thousands of
publications, people, projects, events, translations, drafts, graph links and
single types. What it does **not** contain:

- admin users, sessions, API tokens or webhooks from the live site
- real reservations or analytics events

`dev-seed/media-starter.tar.gz` contains a small curated set of real logos,
portraits, hero/content images and publication PDFs (real PDFs are included so
publication pages and download flows can be tested). Every other media path
referenced by the content gets a tiny valid placeholder (1x1 image, short PDF,
test MP4, etc.). To use the full real uploads folder on a maintainer machine,
set `DEV_UPLOADS_DIR=./server/public/uploads` in `.env` (setup respects existing
files and will not move or overwrite real uploads).

## Day-to-day development

Source directories are bind-mounted into the containers, so changes on the host
hot-reload in Strapi (`strapi develop`) and Next.js (`next dev --turbopack`).
Content-Type Builder changes made in Strapi admin are written back to
`server/src` on the host.

```bash
# View logs
docker compose -f compose.dev.yaml logs -f strapi
docker compose -f compose.dev.yaml logs -f nextjs

# Stop the stack (keeps the database and uploads)
docker compose -f compose.dev.yaml down

# Start it again
docker compose -f compose.dev.yaml up -d

# Stop and delete containers; local dev volumes are kept by 'down',
# use -v only if you also want to delete the seeded database and Snipe-IT data
docker compose -f compose.dev.yaml down -v
```

### Reset or refresh the seed

```bash
# Replace Postgres content and dev uploads with the committed seed again
./scripts/dev/setup.sh --reseed
```

`--reseed` does not reset Snipe-IT or Mailpit. If you need a clean Snipe-IT
too, remove its volumes (`docker compose -f compose.dev.yaml down -v`) and run
setup again. Setup will not silently overwrite an existing local database if
`dev-seed/` changes; it prints a warning and asks you to run `--reseed`.

## Testing production-like issues locally

- **Content pages / APIs / search / graph:** the seed contains the full content
  graph, so reproduce issues against real slugs and relations. Strapi API:
  `curl http://localhost:1337/api/publications?pagination[pageSize]=1`.
- **Emails:** Mailpit catches everything sent by Strapi/Snipe-IT at
  http://localhost:8025. Development uses Mailpit as SMTP with no auth;
  draft-notification cron is disabled by default
  (`DRAFT_NOTIFICATION_CRON_ENABLED=false`).
- **Institutional login / reservations:** a local-only OIDC provider is mounted
  at `/api/dev-oidc` inside the Next.js app (`AUTH_DEV_MODE=true`,
  `AUTH_OIDC_ISSUER=http://localhost:3000/api/dev-oidc`). Sign in on
  `/equipment` with any `@example.test` address; the full authorization-code +
  PKCE + ID-token verification flow runs against the real app code. It is
  disabled when `NODE_ENV=production` or `AUTH_DEV_MODE=false`.
- **Snipe-IT synchronization:** three sample assets (`AIRI-DEV-001` … `003`) are
  imported as "Ready to Deploy". Submit a reservation in the site, approve/
  check it out in Strapi admin → Reservations, then verify the status in
  Snipe-IT.
- **Previews / revalidation:** setup creates a local webhook pointing to
  `http://nextjs:3000/api/revalidate` with the dev `REVALIDATION_SECRET`.
- **Production builds:** `compose.yaml` still builds/starts the production
  simulation (`npm start` / `next start`). It reuses the local Postgres volume
  and reads `DEV_UPLOADS_DIR` from `.env`, so stop `compose.dev.yaml` first:
  ```bash
  docker compose -f compose.dev.yaml down
  docker compose up --build
  ```
  The production simulation does not enable the dev OIDC provider.

### Running tests

Unit tests live in `web/tests` and `server/tests` and have package scripts:

```bash
# On the host (Node 22 + npm install already done) or inside a container
cd web && npm run test:publication-query      # see web/package.json for all scripts
cd ../server && npm run test:analytics        # see server/package.json for all scripts
```

You can also run them inside the running containers without a host install:

```bash
docker compose -f compose.dev.yaml exec nextjs npm run test:publication-query
docker compose -f compose.dev.yaml exec strapi npm run test:analytics
```

## Strapi development notes

- **Draft & publish:** un-published documents have `publishedAt=null`; use
  `status=draft` with an authenticated token for admin-side requests. Public
  traffic must never send a status parameter.
- **Schema changes:** edit files in `server/src/api/*/content-types/` or use
  Content-Type Builder. The bind mount writes changes back to the host.
  Restart Strapi after content-type edits if it does not reload on its own.
  Adding an npm dependency requires rebuilding:
  `docker compose -f compose.dev.yaml build strapi`.
- **Database migrations:** application data migrations live in
  `server/database/migrations/` and run when Strapi starts.
- **API testing:** public reads work without a token; authenticated calls use
  `Authorization: Bearer $STRAPI_API_TOKEN` from `.env`.

## Environment variables

`.env.example` documents every setting with development defaults. The
development-only areas are:

- `AUTH_DEV_MODE`, `AUTH_OIDC_ISSUER`, `AUTH_CLIENT_ID`,
  `AUTH_CLIENT_SECRET`, `AUTH_ALLOWED_EMAIL_DOMAINS` — local OIDC provider
- `SMTP_HOST=mailpit`, `SMTP_PORT=1025`, empty username/password — caught email
- `DRAFT_NOTIFICATION_CRON_ENABLED=false`, `ANALYTICS_PLUGIN_ENABLED=false`,
  `ANALYTICS_ENABLED=false` — no cron/email/analytics side effects by default
- `DEV_*_PORT` variables — optional loopback port overrides
  (`DEV_NEXT_PORT`, `DEV_STRAPI_PORT`, `DEV_POSTGRES_PORT`,
  `DEV_SNIPEIT_PORT`, `DEV_MAILPIT_UI_PORT`, `DEV_MAILPIT_SMTP_PORT`).
  If you change `DEV_NEXT_PORT`, also update `AUTH_URL`,
  `AUTH_REDIRECT_URI` and `AUTH_OIDC_ISSUER` to match the host port;
  `AUTH_DEV_INTERNAL_URL` keeps server-side token/discovery calls inside the
  container.
- `DEV_UPLOADS_DIR` — where setup extracts seed media (default `.dev/uploads`)

Keep local secrets in `.env` and never commit it. For a deployed environment,
replace every placeholder secret and configure real SMTP and OIDC settings; see
`.env.example` for the full reference.

## Maintaining the development seed

`dev-seed/` is maintained by a script, not by hand. Regular contributors only
need the committed snapshot and `./scripts/dev/setup.sh`. Maintainers refreshing
the seed should see [`scripts/dev-seed/README.md`](scripts/dev-seed/README.md)
for:
- how to regenerate the sanitized dump + starter media from a production-like
  local database (`node scripts/dev-seed/build-seed.mjs`)
- how sanitization works (`scripts/dev-seed/sanitize.sql`)
- how to adjust media budgets/starter selection

## Troubleshooting

**A port is already in use.** Override the loopback port in `.env` using the
`DEV_*_PORT` variables listed above (and update auth URLs if changing the Next
port), then run `./scripts/dev/setup.sh` again.

**Strapi admin shows stale content / setup leaves my old database.** Setup does
not overwrite an existing Postgres volume. Run `./scripts/dev/setup.sh --reseed`
to replace it with the committed seed.

**Schema changes aren't reflected.** Restart Strapi:
`docker compose -f compose.dev.yaml restart strapi`. For dependency changes,
run `docker compose -f compose.dev.yaml build strapi` then restart.

**Media is broken / images are tiny placeholders.** That is expected for files
outside the starter pack. Starter images/PDFs are real; the rest are generated
placeholders. Add files to `.dev/uploads`, or point `DEV_UPLOADS_DIR` at a real
uploads folder.

**Snipe-IT has no assets / API errors.** Check `docker compose -f compose.dev.yaml logs snipe-it`. The setup script bootstraps the admin, Laravel Passport keys client and sample assets; if Snipe-IT data is stale, reset its volumes and re-run setup.

**Reset everything.** Stop and remove volumes, then start fresh:

```bash
docker compose -f compose.dev.yaml down -v
./scripts/dev/setup.sh
```

**Logs.** Always check service logs first:
`docker compose -f compose.dev.yaml logs -f strapi nextjs snipe-it postgres`.

## Need more help?

- [README](./README.md) — project overview
- [Documentation index](./docs/README.md) — all guides and component docs
- [CONTRIBUTING](./CONTRIBUTING.md) — workflow and standards
- [docs/authentication.md](./docs/authentication.md) — institutional login and OIDC options
- [docs/snipeit-integration.md](./docs/snipeit-integration.md) — equipment reservation architecture
- [docs/snipeit-user-manual.md](./docs/snipeit-user-manual.md) — inventory and reservation admin guide
- [docs/StrapiAuthorDocs/](./docs/StrapiAuthorDocs/) — content editing guides
- [scripts/dev-seed/README.md](./scripts/dev-seed/README.md) — maintainer seed workflow
