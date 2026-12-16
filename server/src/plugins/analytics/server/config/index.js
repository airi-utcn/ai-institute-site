'use strict';

const path = require('node:path');

module.exports = {
  default: ({ env }) => ({
    ingestSecret: env('ANALYTICS_INGEST_SECRET', ''),
    hashSecret: env('ANALYTICS_HASH_SECRET', ''),
    retentionDays: env.int('ANALYTICS_RAW_RETENTION_DAYS', 365),
    timezone: env('ANALYTICS_TIMEZONE', 'Europe/Bucharest'),
    geoipEnabled: env.bool('ANALYTICS_GEOIP_ENABLED', true),
    geoipDbPath: env(
      'ANALYTICS_GEOIP_DB',
      path.join(process.cwd(), 'data', 'geoip', 'dbip-country-lite.mmdb')
    ),
    siteUrl: env('ANALYTICS_SITE_URL', env('CLIENT_URL', 'https://airi.utcluj.ro')),
    debug: env.bool('ANALYTICS_DEBUG', false),
  }),

  validator(config) {
    if (!Number.isFinite(config.retentionDays) || config.retentionDays < 0) {
      throw new Error('ANALYTICS_RAW_RETENTION_DAYS must be a non-negative integer');
    }
    if (typeof config.geoipEnabled !== 'boolean') {
      throw new Error('ANALYTICS_GEOIP_ENABLED must be a boolean');
    }
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: config.timezone }).format(new Date());
    } catch {
      throw new Error(`ANALYTICS_TIMEZONE is not a valid IANA time zone: ${config.timezone}`);
    }
  },
};
