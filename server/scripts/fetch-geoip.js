'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

/**
 * Download the free DB-IP Lite country database used for coarse traffic
 * geography. The URL is pinned so builds are reproducible; bump the month
 * periodically. Override with DBIP_COUNTRY_URL if needed.
 *
 * Source: https://db-ip.com/db/download/ip-to-country-lite
 * License: CC BY 4.0 (attribution required)
 */
const DEFAULT_URL = 'https://download.db-ip.com/free/dbip-country-lite-2026-12.mmdb.gz';
const url = process.env.DBIP_COUNTRY_URL || DEFAULT_URL;
const target = process.env.ANALYTICS_GEOIP_DB
  || path.join(__dirname, '..', 'data', 'geoip', 'dbip-country-lite.mmdb');

async function main() {
  if (fs.existsSync(target) && process.env.GEOIP_FORCE !== 'true' && !process.argv.includes('--force')) {
    console.log(`[geoip] Using existing database at ${target}`);
    return;
  }

  fs.mkdirSync(path.dirname(target), { recursive: true });
  console.log(`[geoip] Downloading ${url}`);

  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok) {
    throw new Error(`DB-IP download failed with HTTP ${response.status}`);
  }

  const compressed = Buffer.from(await response.arrayBuffer());
  const database = zlib.gunzipSync(compressed);
  const temporary = `${target}.tmp`;
  fs.writeFileSync(temporary, database);
  fs.renameSync(temporary, target);
  console.log(`[geoip] Wrote ${(database.length / 1024 / 1024).toFixed(1)} MB to ${target}`);
}

main().catch((error) => {
  console.error(`[geoip] ${error.message}`);
  process.exitCode = 1;
});
