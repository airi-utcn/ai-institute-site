'use strict';

const fs = require('node:fs');
const { Reader } = require('maxmind');

/**
 * Country-only lookup. The MMDB is optional: a missing or unreadable file
 * degrades to an empty country instead of breaking ingestion.
 */
module.exports = ({ strapi }) => {
  let reader = null;
  let attempted = false;

  function load() {
    if (attempted) return reader;
    attempted = true;

    const config = strapi.config.get('plugin::analytics');
    if (!config.geoipEnabled || !config.geoipDbPath) return null;

    try {
      if (!fs.existsSync(config.geoipDbPath)) {
        console.warn(`[analytics] GeoIP database not found at ${config.geoipDbPath}; country will be empty.`);
        return null;
      }
      reader = new Reader(fs.readFileSync(config.geoipDbPath));
      if (config.debug) {
        console.log(`[analytics] Loaded GeoIP database from ${config.geoipDbPath}`);
      }
      return reader;
    } catch (error) {
      console.warn(`[analytics] Could not load GeoIP database: ${error.message}`);
      return null;
    }
  }

  return {
    country(ip) {
      if (!ip) return '';
      const lookup = load();
      if (!lookup) return '';
      try {
        const result = lookup.get(ip);
        return result?.country?.iso_code || result?.registered_country?.iso_code || '';
      } catch {
        return '';
      }
    },
  };
};
