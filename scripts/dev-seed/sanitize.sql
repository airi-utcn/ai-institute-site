-- Remove production-only credentials, sessions, activity logs and user data
-- before exporting a development seed. Runs against a scratch copy of the
-- database; never run this against production or your working database.
BEGIN;

-- Admin accounts, sessions and tokens.
DELETE FROM admin_permissions_api_token_lnk;
DELETE FROM strapi_api_tokens_admin_user_owner_lnk;
DELETE FROM strapi_api_token_permissions_token_lnk;
DELETE FROM strapi_api_token_permissions;
DELETE FROM strapi_api_tokens;
DELETE FROM strapi_transfer_token_permissions_token_lnk;
DELETE FROM strapi_transfer_token_permissions;
DELETE FROM strapi_transfer_tokens;
DELETE FROM strapi_audit_logs_user_lnk;
DELETE FROM strapi_audit_logs;
DELETE FROM strapi_sessions;
DELETE FROM strapi_webhooks;
DELETE FROM admin_users_roles_lnk;
DELETE FROM reservations;
DELETE FROM admin_users;

-- Public users and analytics events.
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'up_users_role_lnk',
    'up_users',
    'analytics_events',
    'strapi_history_versions',
    'strapi_ai_localization_jobs',
    'strapi_ai_metadata_jobs',
    'strapi_release_actions_release_lnk',
    'strapi_release_actions',
    'strapi_releases'
  ]
  LOOP
    IF to_regclass('public.' || tbl) IS NOT NULL THEN
      EXECUTE format('DELETE FROM %I', tbl);
    END IF;
  END LOOP;
END $$;

COMMIT;
