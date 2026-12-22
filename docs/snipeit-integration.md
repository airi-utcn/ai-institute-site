# Snipe-IT Integration Guide

This project integrates Strapi CMS with Snipe-IT for automated equipment management.

## Architecture
- **Frontend (Next.js):** Fetches available assets directly and submits reservation requests to Strapi.
- **Backend (Strapi):** Handles reservation lifecycles. When a reservation status changes to `checked_out` or `returned`, Strapi automatically triggers an API call to Snipe-IT to update the asset's status.
- **Snipe-IT Container:** Runs on the Docker internal network (`http://snipe-it:80`) and maintains the actual hardware inventory.

## Setup Requirements
Ensure your `.env` file contains the following:
```env
SNIPEIT_URL=http://snipe-it:80
SNIPEIT_API_KEY=your_snipeit_api_key_here
SNIPEIT_DB_DATABASE=snipeit
SNIPEIT_DB_USER=snipeit
SNIPEIT_DB_PASSWORD=your_secure_password
SNIPEIT_DB_ROOT_PASSWORD=your_secure_root_password
SNIPEIT_APP_KEY=base64:your_32_byte_random_base64_key
```

## Local Development Setup
Running `./scripts/dev/setup.sh` (see [SETUP.md](../SETUP.md)) bootstraps Snipe-IT
automatically. It creates the admin account (`admin` / `DevAdmin123!`), generates
a personal API key and writes it to `SNIPEIT_API_KEY` in `.env`, fills in the
missing settings row and Laravel Passport keys/permissions, and imports sample
assets `AIRI-DEV-001`…`AIRI-DEV-003` as **Ready to Deploy**. The equipment page
and reservation workflow work immediately.

**Manual first-time configuration** (only needed if you are not using the dev
setup script, e.g. on a custom environment):
- Access Snipe-IT: Open http://localhost:8000 in your browser.
- Complete the initial setup wizard to create an admin account (or run
  `docker compose -f compose.dev.yaml exec snipe-it php artisan snipeit:create-admin --first_name=Dev --last_name=Admin --email=admin@example.test --username=admin --password='DevAdmin123!'`).
- Generate the API Key: Profile (top right) -> Manage API Keys -> Create New Token, copy it, and paste it into `.env` as `SNIPEIT_API_KEY` (or use
  `docker compose -f compose.dev.yaml exec snipe-it php artisan snipeit:make-api-key --user_id=1 --name=dev-setup --key-only` after generating Laravel Passport keys and a personal client).
- Create at least one asset with status **Ready to Deploy** (the frontend only lists deployable assets), or import
  [`scripts/dev/snipeit-assets.csv`](../scripts/dev/snipeit-assets.csv) via `docker compose -f compose.dev.yaml exec -T snipe-it php artisan snipeit:import /tmp/airi-dev-assets.csv --item-type=Asset --user_id=1`.
- Restart the app containers so `SNIPEIT_API_KEY` is picked up.

## How to Test the Workflow
- With the dev setup, sign in at http://localhost:3000/equipment using any
  `@example.test` email (the local dev OIDC provider; see
  [authentication.md](./authentication.md)).
- Frontend Request: Open http://localhost:3000/equipment and submit a reservation request.
- Strapi Approval: Open the Strapi Admin Panel (http://localhost:1337/admin). Navigate to the Reservations collection. You will see the new request with a pending status. Change the status to checked_out.
- Snipe-IT Verification: Go back to the Snipe-IT dashboard (http://localhost:8000). Find the asset and verify that its status has automatically synchronized and changed to Checked Out.
- Return Workflow: In the Strapi Admin Panel, change the reservation status to returned. Verify in Snipe-IT that the asset's status successfully reverted to Ready to Deploy.
- Email notifications are caught by Mailpit at http://localhost:8025.

For day-to-day inventory and reservation handling, see the
[Snipe-IT user manual](./snipeit-user-manual.md).
