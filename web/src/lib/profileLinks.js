/**
 * Pure helpers for grouping and normalizing person profile links.
 */

const CONTACT_PATTERN = /\b(room|office|address|location|campus|map|find us|where)\b/i;

const ACADEMIC_PATTERNS = [
  /scholar\.google/i,
  /google scholar/i,
  /scopus/i,
  /webofscience/i,
  /web of science/i,
  /\bwos\b/i,
  /orcid/i,
  /researchgate/i,
  /publons/i,
  /researcherid/i,
  /dblp/i,
  /semanticscholar/i,
  /semantic scholar/i,
  /ieeexplore/i,
  /\bieee\b/i,
  /brainmap/i,
  /alphaxiv/i,
  /isg\.utcluj/i,
  /research\.gov\.ro/i,
  /ssrn/i,
  /pubmed/i,
  /openalex/i,
  /arxiv/i,
  /academia\.edu/i,
  /loop\.frontiersin/i,
  /inspirehep/i,
  /scilit/i,
  /mendeley/i,
  /erihplus/i,
  /kanalregister/i,
];

export function normalizeProfileUrl(link) {
  const raw = typeof link === "string" ? link : link?.url || "";
  let url = String(raw || "").trim();
  if (!url) return "";

  // Repair historical data where an https URL was prefixed with mailto:/tel:.
  url = url.replace(/^(?:mailto|tel):\s*(https?:\/\/|www\.)/i, "$1");

  if (/^(https?:\/\/|mailto:|tel:)/i.test(url) || url.startsWith("/")) {
    return url;
  }

  if (/^\/\//.test(url)) return `https:${url}`;

  const icon = String(link?.icon || "").toLowerCase();
  const looksLikeEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(url);
  if (icon === "mail" || looksLikeEmail) return `mailto:${url}`;

  if (icon === "phone" || /^\+?[0-9\s\-()]{3,}$/.test(url)) {
    return `tel:${url}`;
  }

  if (/^www\./i.test(url) || /\.[a-z]{2,}(\/|$)/i.test(url)) {
    return `https://${url}`;
  }

  return url;
}

export function getProfileLinkLabel(link) {
  const label = String(link?.label || "").trim();
  if (label) return label;

  const href = normalizeProfileUrl(link);
  if (!href) return "";
  if (/^mailto:/i.test(href)) return href.slice(7);
  if (/^tel:/i.test(href)) return href.slice(4);

  try {
    return new URL(href).hostname.replace(/^www\./i, "");
  } catch {
    return href;
  }
}

export function isExternalProfileUrl(href) {
  return /^https?:\/\//i.test(String(href || ""));
}

export function classifyProfileLink(link) {
  const href = normalizeProfileUrl(link);
  const label = getProfileLinkLabel(link);
  const icon = String(link?.icon || "").toLowerCase();
  const haystack = `${label} ${href}`.toLowerCase();

  if (
    icon === "mail" ||
    icon === "phone" ||
    icon === "location" ||
    /^(?:mailto:|tel:)/i.test(href) ||
    CONTACT_PATTERN.test(haystack)
  ) {
    return "contact";
  }

  if (ACADEMIC_PATTERNS.some((pattern) => pattern.test(haystack))) {
    return "academic";
  }

  return "other";
}

/**
 * Split social/contact links into contact, academic and other groups while
 * preserving their original order and removing exact duplicates.
 */
export function groupProfileLinks(links = []) {
  const groups = { contact: [], academic: [], other: [] };
  const seen = new Set();

  for (const link of Array.isArray(links) ? links : []) {
    if (!link) continue;
    const href = normalizeProfileUrl(link);
    const label = getProfileLinkLabel(link);
    if (!href || !label) continue;

    const dedupeKey = `${label.toLowerCase()}|${href}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const group = classifyProfileLink(link);
    groups[group].push({
      href,
      label,
      icon: link.icon || "link",
      external: isExternalProfileUrl(href),
      group,
    });
  }

  return groups;
}
