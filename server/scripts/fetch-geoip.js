'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

/**
 * Download the free DB-IP Lite country database used for coarse traffic
 * geography. By default the current month's file is used, with the previous
 * month as a fallback while a new monthly file is not yet published.
 * Override with DBIP_COUNTRY_URL if needed.
 *
 * Source: https://db-ip.com/db/download/ip-to-country-lite
 * License: CC BY 4.0 (attribution required)
 */
function monthUrl(date) {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `https://download.db-ip.com/free/dbip-country-lite-${year}-${month}.mmdb.gz`;
}

function candidateUrls(now = new Date()) {
  if (process.env.DBIP_COUNTRY_URL) return [process.env.DBIP_COUNTRY_URL];

  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  return [
    monthUrl(new Date(Date.UTC(year, month, 1))),
    monthUrl(new Date(Date.UTC(year, month - 1, 1))),
  ];
}

async function downloadDatabase(url) {
  console.log(`[geoip] Downloading ${url}`);
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok) {
    throw new Error(`DB-IP download failed with HTTP ${response.status}`);
  }
  return zlib.gunzipSync(Buffer.from(await response.arrayBuffer()));
}

async function main() {
  const target = process.env.ANALYTICS_GEOIP_DB
    || path.join(__dirname, '..', 'data', 'geoip', 'dbip-country-lite.mmdb');

  if (fs.existsSync(target) && process.env.GEOIP_FORCE !== 'true' && !process.argv.includes('--force')) {
    console.log(`[geoip] Using existing database at ${target}`);
    return;
  }

  let database = null;
  let lastError = null;

  for (const url of candidateUrls()) {
    try {
      database = await downloadDatabase(url);
      break;
    } catch (error) {
      lastError = error;
      console.warn(`[geoip] ${error.message}`);
    }
  }

  if (!database) {
    throw lastError || new Error('No DB-IP database URL candidates were available');
  }

  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temporary = `${target}.tmp`;
  fs.writeFileSync(temporary, database);
  fs.renameSync(temporary, target);
  console.log(`[geoip] Wrote ${(database.length / 1024 / 1024).toFixed(1)} MB to ${target}`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`[geoip] ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = {
  candidateUrls,
  monthUrl,
};
