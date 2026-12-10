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
 * The cache is refreshed when it is older than CACHE_TTL_MS (default: 1 hour).
 * During a Next.js build the cache is written once and re-used for all pages.
 *
 * All functions are defensive and return 0 on failure so the UI never breaks.
 */

import fs from "fs";
import path from "path";

// ---------------------------------------------------------------------------
// Cache configuration
// ---------------------------------------------------------------------------

const CACHE_DIR = path.join(process.cwd(), ".next", "cache");
const CACHE_FILE = path.join(CACHE_DIR, "scholar-citations.json");
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

/** @returns {{ updatedAt: number, data: Record<string, number> }} */
function readCache() {
  try {
    if (!fs.existsSync(CACHE_FILE)) return { updatedAt: 0, data: {} };
    const raw = fs.readFileSync(CACHE_FILE, "utf-8");
    return JSON.parse(raw);
  } catch {
    return { updatedAt: 0, data: {} };
  }
}

/** @param {Record<string, number>} data */
function writeCache(data) {
  try {
    if (!fs.existsSync(CACHE_DIR)) fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.writeFileSync(CACHE_FILE, JSON.stringify({ updatedAt: Date.now(), data }, null, 2), "utf-8");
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
 * Returns 0 if parsing fails.
 */
export function extractCitationCountFromHtml(html) {
  if (!html || typeof html !== "string") return 0;

  // Scholar uses class="gsc_rsb_std" on <td> elements.
  // The first match is always the total citation count.
  const valueMatches = [
    ...html.matchAll(/class=["']gsc_rsb_std["'][^>]*>\s*([0-9,\.\s]+)\s*<\/td>/g),
  ];
  if (valueMatches.length > 0) {
    const value = Number(valueMatches[0][1].replace(/[^\d]/g, ""));
    if (!Number.isNaN(value)) return value;
  }

  return 0;
}

// ---------------------------------------------------------------------------
// Network fetch
// ---------------------------------------------------------------------------

const FETCH_TIMEOUT_MS = 8000;

/**
 * Fetches a Scholar profile page and returns the total citation count.
 * Returns 0 on any failure (network error, timeout, blocked, etc.).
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
      // next: { revalidate: 3600 } works in Next.js App Router fetch
      next: { revalidate: 3600 },
      signal: controller.signal,
    });

    clearTimeout(timer);

    if (!response.ok) return 0;

    const html = await response.text();
    return extractCitationCountFromHtml(html);
  } catch {
    return 0;
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Enriches an array of people objects with:
 *   - googleScholarUrl      {string}
 *   - scholarCitationCount  {number}
 *
 * Uses a file-based cache (CACHE_TTL_MS) to avoid hammering Scholar on every
 * request. All fetches for uncached profiles are run in parallel.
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

  // Load cache.
  const cache = readCache();
  const now = Date.now();
  const cacheIsValid = now - cache.updatedAt < CACHE_TTL_MS;

  // Key counts by profile URL so a corrected profile can bypass an old count.
  const freshData = cacheIsValid ? { ...cache.data } : {};
  const toFetch = uniqueUrls.filter((url) => freshData[url] === undefined);

  // Fetch missing profiles in parallel (with a concurrency cap of 5).
  const CONCURRENCY = 5;

  for (let i = 0; i < toFetch.length; i += CONCURRENCY) {
    const batch = toFetch.slice(i, i + CONCURRENCY);
    await Promise.all(batch.map(async (url) => {
      freshData[url] = await fetchCitationCount(url);
    }));
  }

  // Persist updated cache (only if we fetched anything new).
  if (toFetch.length > 0) {
    writeCache(freshData);
  }

  // Attach results to each person.
  return list.map((person, index) => ({
    ...person,
    googleScholarUrl: profileUrls[index],
    scholarCitationCount: freshData[profileUrls[index]] ?? 0,
  }));
}
