# Server (Strapi)

Strapi v5 backend for the AIRi website. For local development, run
`./scripts/dev/setup.sh` from the repository root; see [SETUP.md](../SETUP.md)
for the full development guide.

## Useful commands

Run these from `server/` on the host, or through the development container
(`docker compose -f compose.dev.yaml exec strapi <command>`).

```bash
npm run develop              # start Strapi in development mode with auto-reload
npm run build                # build the admin panel
npm run start                # run the built app
npm run migrate:i18n         # localized static content migration
npm run repair:single-types  # repair duplicated single-type documents
npm run geoip:update         # refresh the analytics GeoIP database
```

Tests are split into individual scripts (`npm run test:analytics`,
`npm run test:slug`, `npm run test:preview`, etc.); see `package.json` for the
full list. Run one with `npm run test:analytics`, or through the container with
`docker compose -f compose.dev.yaml exec strapi npm run test:analytics`.

## Layout

- `src/api/` — content types, controllers, services and routes
- `src/plugins/analytics/` — traffic analytics plugin
- `src/admin/` — admin panel extensions and analytics dashboard
- `config/` — Strapi, database, email and plugin configuration
- `database/migrations/` — data migrations run on startup
- `scripts/` — provisioning and maintenance scripts

See the [Strapi documentation](https://docs.strapi.io/) for framework details.
