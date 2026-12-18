/**
 * lib/googleScholar.js
 *
 * Google Scholar citation helpers.
 *
 * Strategy
 * --------
 * Google Scholar has no public API, so we scrape the public profile HTML.
 * To avoid being rate-limited and to keep page loads fast, results are cached
 * in .next/cache/scholar-citations.json (server-side file cache).
 *
 * The cache is refreshed when it is older than CACHE_TTL_MS (default: 24 hours).
 * A stale cache is still used while the refresh runs, and a failed refresh keeps
 * the last known count instead of overwriting it with 0. This matters in
 * production, where the web container may not have outbound internet access:
 * a temporary network problem must not make every researcher look uncited.
 * A 429 pauses all refreshes for several hours (or Retry-After), so one bad
 * request cannot turn into a retry storm against a shared university IP.
 *
 * All functions are defensive so the UI never breaks.
 */

import fs from "fs";
import path from "path";

// ---------------------------------------------------------------------------
// Cache configuration
// ---------------------------------------------------------------------------

const CACHE_DIR = path.join(process.cwd(), ".next", "cache");
const CACHE_FILE = path.join(CACHE_DIR, "scholar-citations.json");
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
// A normal network/parse failure should not turn into a tight retry loop.
const FAILURE_RETRY_MS = 60 * 60 * 1000; // 1 hour
// A 429 means Scholar (or the shared university IP) is rate-limited. Pause for
// much longer than a normal failure and honour Retry-After when it is present.
const MIN_RATE_LIMIT_BACKOFF_MS = 60 * 60 * 1000; // 1 hour
const DEFAULT_RATE_LIMIT_BACKOFF_MS = 6 * 60 * 60 * 1000; // 6 hours
const MAX_RATE_LIMIT_BACKOFF_MS = 24 * 60 * 60 * 1000; // 24 hours

/**
 * @returns {{
 *   updatedAt: number,
 *   nextAttemptAt: number,
 *   lastErrorStatus: number | null,
 *   data: Record<string, number>
 * }}
 */
function readCache() {
  try {
    if (!fs.existsSync(CACHE_FILE)) {
      return {
        updatedAt: 0,
        nextAttemptAt: 0,
        lastErrorStatus: null,
        data: {},
      };
    }
    const parsed = JSON.parse(fs.readFileSync(CACHE_FILE, "utf-8"));
    const rawErrorStatus = parsed?.lastErrorStatus;
    return {
      updatedAt: Number(parsed?.updatedAt) || 0,
      nextAttemptAt: Number(parsed?.nextAttemptAt) || 0,
      lastErrorStatus:
        typeof rawErrorStatus === "number" && Number.isFinite(rawErrorStatus)
          ? rawErrorStatus
          : null,
      data:
        parsed?.data && typeof parsed.data === "object" && !Array.isArray(parsed.data)
          ? parsed.data
          : {},
    };
  } catch {
    return {
      updatedAt: 0,
      nextAttemptAt: 0,
      lastErrorStatus: null,
      data: {},
    };
  }
}

/** @param {{ updatedAt?: number, nextAttemptAt?: number, lastErrorStatus?: number | null, data: Record<string, number> }} cache */
function writeCache({
  updatedAt = Date.now(),
  nextAttemptAt = 0,
  lastErrorStatus = null,
  data = {},
} = {}) {
  try {
    if (!fs.existsSync(CACHE_DIR)) fs.mkdirSync(CACHE_DIR, { recursive: true });
    const normalizedErrorStatus =
      lastErrorStatus === null || lastErrorStatus === undefined
        ? null
        : Number(lastErrorStatus);
    fs.writeFileSync(
      CACHE_FILE,
      JSON.stringify(
        {
          updatedAt: Number.isFinite(Number(updatedAt)) ? Number(updatedAt) : Date.now(),
          nextAttemptAt: Number(nextAttemptAt) || 0,
          lastErrorStatus: Number.isFinite(normalizedErrorStatus)
            ? normalizedErrorStatus
            : null,
          data,
        },
        null,
        2
      ),
      "utf-8"
    );
  } catch {
    // Non-fatal — we just won't cache this time.
  }
}

// ---------------------------------------------------------------------------
// URL helpers
// ---------------------------------------------------------------------------

const SCHOLAR_USER_ID = /^[A-Za-z0-9_-]+$/;
const SCHOLAR_HOST = /^scholar\.google\.(?:com|[a-z]{2}|(?:co|com)\.[a-z]{2})$/;

/**
 * Extracts the Scholar user ID from a full profile URL.
 * e.g. https://scholar.google.com/citations?user=abcd1234&hl=en → "abcd1234"
 */
export function extractGoogleScholarUserId(url) {
  if (!url || typeof url !== "string") return "";
  try {
    const profile = new URL(url);
    if (
      !/^https?:$/.test(profile.protocol) ||
      !SCHOLAR_HOST.test(profile.hostname) ||
      !/^\/citations\/?$/.test(profile.pathname)
    ) return "";

    const userId = profile.searchParams.get("user") || "";
    return SCHOLAR_USER_ID.test(userId) ? userId : "";
  } catch {
    return "";
  }
}

/**
 * Builds a canonical Scholar profile URL from a user ID.
 */
export function buildGoogleScholarProfileUrl(userId) {
  if (!userId) return "";
  return `https://scholar.google.com/citations?user=${encodeURIComponent(userId)}&hl=en`;
}

/**
 * Resolves a Scholar profile URL from:
 *   1. person.scholarId (bare ID or full profile URL)
 *   2. socialLinks array (preferring valid profiles labeled "Google Scholar")
 *
 * Returns an empty string if nothing is found.
 */
export function resolveScholarUrl(person) {
  const scholarId = typeof person?.scholarId === "string" ? person.scholarId.trim() : "";
  const userId = SCHOLAR_USER_ID.test(scholarId)
    ? scholarId
    : extractGoogleScholarUserId(scholarId);
  if (userId) return buildGoogleScholarProfileUrl(userId);

  const links = Array.isArray(person?.socialLinks) ? person.socialLinks : [];
  let fallbackId = "";
  for (const link of links) {
    const linkId = extractGoogleScholarUserId(link?.url);
    if (!linkId) continue;
    if (typeof link.label === "string" && link.label.toLowerCase().includes("google scholar")) {
      return buildGoogleScholarProfileUrl(linkId);
    }
    fallbackId ||= linkId;
  }
  return buildGoogleScholarProfileUrl(fallbackId);
}

// ---------------------------------------------------------------------------
// HTML parsing
// ---------------------------------------------------------------------------

/**
 * Extracts the total citation count from a Scholar profile HTML page.
 * Returns null when the page does not contain a parseable citation total
 * (blocked, captcha, unexpected markup), so callers can distinguish a real
 * zero-citation profile from a failed request.
 */
export function extractCitationCountFromHtml(html) {
  if (!html || typeof html !== "string") return null;

  // Scholar uses class="gsc_rsb_std" on <td> elements.
  // The first match is always the total citation count.
  const valueMatches = [
    ...html.matchAll(/class=["']gsc_rsb_std["'][^>]*>\s*([0-9,\.\s]+)\s*<\/td>/g),
  ];
  if (valueMatches.length > 0) {
    const digits = valueMatches[0][1].replace(/[^\d]/g, "");
    if (digits) {
      const value = Number(digits);
      if (Number.isFinite(value)) return value;
    }
  }

  return null;
}

// ---------------------------------------------------------------------------
// Network fetch
// ---------------------------------------------------------------------------

const FETCH_TIMEOUT_MS = 8000;

/**
 * Reads Retry-After (seconds or HTTP date) and clamps it to a sane range.
 * Scholar does not always send the header, so fall back to a long pause.
 */
function getRetryAfterMs(response) {
  const header = response.headers.get("retry-after");
  if (!header) return DEFAULT_RATE_LIMIT_BACKOFF_MS;

  const seconds = Number(header);
  let value = Number.isFinite(seconds)
    ? seconds * 1000
    : Date.parse(header) - Date.now();

  if (!Number.isFinite(value)) value = DEFAULT_RATE_LIMIT_BACKOFF_MS;
  return Math.min(
    Math.max(value, MIN_RATE_LIMIT_BACKOFF_MS),
    MAX_RATE_LIMIT_BACKOFF_MS
  );
}

/**
 * Fetches a Scholar profile page and returns
 * `{ count, status, retryAfterMs }`. `count` is null on any failure (network
 * error, timeout, blocked, etc.) so the caller can keep the last cached value
 * instead of zeroing it out.
 */
async function fetchCitationCount(profileUrl) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    const response = await fetch(profileUrl, {
      method: "GET",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) " +
          "AppleWebKit/537.36 (KHTML, like Gecko) " +
          "Chrome/124.0.0.0 Safari/537.36",
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
      },
      // The file cache above already rate-limits refreshes. Do not let Next's
      // Data Cache keep a blocked/captcha response for another day, otherwise
      // a recovered network still shows 0 until that second cache expires.
      cache: "no-store",
      signal: controller.signal,
    });

    clearTimeout(timer);

    if (!response.ok) {
      return {
        count: null,
        status: response.status,
        retryAfterMs:
          response.status === 429 ? getRetryAfterMs(response) : 0,
      };
    }

    const html = await response.text();
    return {
      count: extractCitationCountFromHtml(html),
      status: response.status,
      retryAfterMs: 0,
    };
  } catch {
    return { count: null, status: 0, retryAfterMs: 0 };
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * One refresh at a time, shared by every request in this process. Without this,
 * concurrent /people requests would each start their own 146-profile refresh
 * while the cache is stale.
 * @type {Promise<void>|null}
 */
let refreshInFlight = null;

/**
 * Fetch the requested profiles, keep old values on failure, and persist the
 * cache. Returns nothing; `ensureCitationCache` re-reads the cache afterwards.
 *
 * @param {string[]} toFetch
 * @param {{ updatedAt: number, nextAttemptAt: number, lastErrorStatus: number | null, data: Record<string, number> }} cache
 */
async function refreshScholarCounts(toFetch, cache) {
  const freshData = { ...cache.data };
  const CONCURRENCY = 5;
  let failures = 0;
  let successes = 0;
  let attempted = 0;
  let stoppedEarly = false;
  let nextAttemptAt = 0;
  let lastErrorStatus = null;
  let rateLimited = false;
  const startedAt = Date.now();

  for (let i = 0; i < toFetch.length; i += CONCURRENCY) {
    const batch = toFetch.slice(i, i + CONCURRENCY);
    attempted += batch.length;

    const results = await Promise.all(
      batch.map(async (url) => ({ url, result: await fetchCitationCount(url) }))
    );

    let batchSuccesses = 0;
    for (const { url, result } of results) {
      if (result.count === null) {
        failures += 1;

        // Keep the HTTP status of the failed attempt, including 200 for
        // blocked/captcha pages with unparseable markup and 0 for network
        // errors, so the UI can warn when no citation data is available.
        lastErrorStatus = result.status;

        if (result.status === 429) {
          rateLimited = true;
          nextAttemptAt = Math.max(
            nextAttemptAt,
            Date.now() + (result.retryAfterMs || DEFAULT_RATE_LIMIT_BACKOFF_MS)
          );
        } else if (nextAttemptAt === 0) {
          nextAttemptAt = Date.now() + FAILURE_RETRY_MS;
        }

        // Leave unknown URLs out of the data map so the next refresh retries
        // them; never replace a known good count with 0.
        continue;
      }

      batchSuccesses += 1;
      successes += 1;
      freshData[url] = result.count;
    }

    // A 429 applies to the whole IP, so stop the remaining batches immediately.
    if (rateLimited) {
      stoppedEarly = true;
      break;
    }

    // All requests in a batch failing usually means Scholar or the container's
    // network is unavailable; retrying every profile would only slow the page.
    if (batchSuccesses === 0) {
      stoppedEarly = true;
      break;
    }
  }

  writeCache({
    // Only move the freshness marker when at least one profile was refreshed.
    // If everything failed, keep the old timestamp so the cache stays stale and
    // becomes eligible again after `nextAttemptAt`.
    updatedAt: successes > 0 ? Date.now() : cache.updatedAt,
    nextAttemptAt,
    lastErrorStatus,
    data: freshData,
  });

  const seconds = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
  console.info(
    `[googleScholar] Refreshed ${successes}/${attempted} profile(s) in ${seconds}s` +
      `${stoppedEarly ? `; skipped ${toFetch.length - attempted}` : ""}.`
  );

  if (rateLimited) {
    console.warn(
      `[googleScholar] Scholar returned 429; pausing refreshes until ` +
        `${new Date(nextAttemptAt).toISOString()}. Keeping the last known counts.`
    );
  } else if (failures > 0) {
    console.warn(
      `[googleScholar] Could not refresh ${failures} citation profile(s). ` +
        `Retrying after ${new Date(nextAttemptAt).toISOString()}.`
    );
  }
}

/**
 * Return a cache that is fresh enough for `uniqueUrls`, starting at most one
 * network refresh even when several requests arrive together.
 *
 * @param {string[]} uniqueUrls
 */
async function ensureCitationCache(uniqueUrls) {
  // At most two passes: wait for an in-flight refresh, then either use its
  // result or start one refresh for any URLs this caller still needs.
  for (let pass = 0; pass < 2; pass += 1) {
    const cache = readCache();
    const now = Date.now();
    const cacheIsValid = now - cache.updatedAt < CACHE_TTL_MS;

    // Key counts by profile URL so a corrected profile can bypass an old count.
    const toFetch = cacheIsValid
      ? uniqueUrls.filter((url) => cache.data[url] === undefined)
      : uniqueUrls;

    if (toFetch.length === 0) return cache;

    // Respect a 429/network backoff even when the cache itself is stale.
    if (now < cache.nextAttemptAt) return cache;

    if (refreshInFlight) {
      await refreshInFlight.catch(() => {});
      continue;
    }

    refreshInFlight = refreshScholarCounts(toFetch, cache).finally(() => {
      refreshInFlight = null;
    });
    await refreshInFlight;
    return readCache();
  }

  return readCache();
}

/**
 * Reports whether citation data is unavailable to the UI: the cache must have
 * no previous results and the last Scholar attempt must have failed (HTTP
 * error, blocked/captcha page, or network failure) and still be in its retry
 * window. Reads the same file cache used by attachScholarCitationCounts so no
 * extra Scholar request is made. `lastErrorStatus` is the HTTP status of the
 * failure (0 for a network error, 200 for an unparseable/captcha page).
 *
 * @returns {{ unavailable: boolean, lastErrorStatus: number | null, retryAt: number | null }}
 */
export function getScholarCitationStatus() {
  const cache = readCache();
  const now = Date.now();
  const cacheIsEmpty = Object.keys(cache.data).length === 0;
  const hasErrorStatus = cache.lastErrorStatus !== null;
  const retryActive = cache.nextAttemptAt > now;
  const unavailable = cacheIsEmpty && hasErrorStatus && retryActive;

  return {
    unavailable,
    lastErrorStatus: cache.lastErrorStatus,
    retryAt: unavailable ? cache.nextAttemptAt : null,
  };
}

/**
 * Enriches an array of people objects with:
 *   - googleScholarUrl      {string}
 *   - scholarCitationCount  {number}
 *
 * Uses a file-based cache (CACHE_TTL_MS) to avoid hammering Scholar on every
 * request. All fetches for uncached profiles are run in parallel, but only one
 * refresh runs at a time.
 *
 * The cache is intentionally kept when it expires: stale counts are better than
 * showing 0 for every researcher while a refresh is failing. If an entire batch
 * of profiles fails (for example because the container has no outbound access),
 * the remaining batches are skipped so the page cannot hang for minutes.
 *
 * Call this server-side only (e.g. in app/people/page.js).
 *
 * @param {Array<object>} people
 * @returns {Promise<Array<object>>}
 */
export async function attachScholarCitationCounts(people = []) {
  const list = Array.isArray(people) ? people : [];
  if (list.length === 0) return [];

  const profileUrls = list.map(resolveScholarUrl);
  const uniqueUrls = [...new Set(profileUrls.filter(Boolean))];

  if (uniqueUrls.length === 0) {
    // Nobody has a Scholar profile — skip all network work.
    return list.map((p) => ({
      ...p,
      googleScholarUrl: "",
      scholarCitationCount: 0,
    }));
  }

  const cache = await ensureCitationCache(uniqueUrls);

  // Attach results to each person.
  return list.map((person, index) => ({
    ...person,
    googleScholarUrl: profileUrls[index],
    scholarCitationCount: cache.data[profileUrls[index]] ?? 0,
  }));
}
