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
