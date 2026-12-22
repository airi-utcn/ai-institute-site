# Production operations

Operational notes for deployments using `compose.prod.yaml`.

## Database backup

`compose.prod.yaml` includes a `db-backup` service that:

- runs `pg_dump -Fc` once per day at 03:00,
- writes custom-format dumps to `./backups/backup_YYYY-MM-DD_HH-MM-SS.dump`,
- deletes backups older than 7 days.

### Restore a database backup

Run this on the server where the backups live:

```bash
docker compose -f compose.prod.yaml exec -T postgres \
  sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner' \
  < backups/backup_YYYY-MM-DD_HH-MM-SS.dump
```

This is a full database restore from a custom-format dump. Take a fresh backup
before restoring over a running database.

## Roll back application images

Production services use `:latest` images, and Watchtower updates them
automatically. To pin a service to a previously deployed image:

1. Find the desired image digest/tag in the GHCR package history.
2. Change the service's `image:` in `compose.prod.yaml`, for example:

   ```yaml
   image: ghcr.io/airi-utcn/ai-institute-site/web:abc123def
   image: ghcr.io/airi-utcn/ai-institute-site/server:abc123def
   ```

3. Recreate the service:

   ```bash
   docker compose -f compose.prod.yaml up -d
   ```

Check the [CI workflows guide](../.github/workflows/README.md) for how images are
built and mirrored.
