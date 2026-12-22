# Development seed

This directory contains the maintainer tooling for rebuilding `dev-seed/`. If
you are a developer setting up the project, run `./scripts/dev/setup.sh` from
the repository root (see [SETUP.md](../../SETUP.md)); you do not need to run
anything here.

The files in `dev-seed/` let a new developer restore a sanitized snapshot of
the site's production-like content without access to production credentials or
database dumps.

| File | Purpose |
|---|---|
| `seed.sql.gz` | Sanitized PostgreSQL dump (~17 MB compressed, ~48 MB SQL) |
| `media-starter.tar.gz` | Representative real uploads: logos, portraits, hero/content images and 23 publication PDFs (~8 MB) |
| `media-placeholders.tar.gz` | Tiny valid placeholder files for every other upload path referenced by the database (~170 KB) |
| `manifest.json` | Checksums and counts for the artifacts above |

`scripts/dev/setup.sh` extracts the starter pack and the placeholders into
`DEV_UPLOADS_DIR` (default `.dev/uploads`). Because every path referenced by the
database exists in one of those archives, pages, images, PDF links and video
elements render without broken media while keeping the repository small.
Starter files are real files; placeholders are 1x1 images, a one-line PDF, a
short test video or placeholder text depending on the file extension.

## What is sanitized

`scripts/dev-seed/sanitize.sql` runs against a scratch copy of the source
database. It deletes:

- admin users, sessions, API tokens and transfer tokens
- revalidation webhooks (the production webhook URL embeds its secret)
- reservations (which include requester names and emails)
- analytics events, public plugin users, release/history/job tables

The bulk of content (publications, people, projects, media metadata,
translations, drafts, graph links, single types) stays intact. `setup.sh`
provisions local development credentials afterwards: a Strapi admin account,
a local API token and a revalidation webhook pointing to the local Next.js
container.

## Refreshing the seed (maintainers)

The source database and uploads are **not** required for normal development and
should never be committed. To refresh the committed artifacts using a
production-like local stack:

```bash
# The local postgres container is running and has the content database in
# container "ai-institute-site-postgres-1", database "strapi", and uploads in
# server/public/uploads (or pass --media-dir).
node scripts/dev-seed/build-seed.mjs

# Or start from a backup dump file:
node scripts/dev-seed/build-seed.mjs --from-dump backup.dump --media-dir server/public/uploads
```

Options: `--container`, `--source-db`, `--pg-user`, `--media-dir`,
`--from-dump`, `--out-dir`, `--skip-placeholders`.

The script copies the source database to a scratch database inside the
Postgres container, runs `sanitize.sql`, verifies that sensitive tables are
empty, dumps the scratch database, selects the starter media set within fixed
size budgets, generates placeholders, and removes the scratch database. The
source database is never modified.

Starter media selection is deterministic and budgeted (roughly 8 MB): recent
favicon/logo/hero/portrait/content images plus at least 20 real publication
PDFs (25–250 KB each). Adjust the categories in `buildMedia()` if the content
mix changes.

After rebuilding, run `./scripts/dev/setup.sh --reseed` against a development
stack to load the new seed. Commit the updated `dev-seed/` files together.
