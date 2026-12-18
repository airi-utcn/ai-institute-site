/**
 * Shared search text helpers.
 *
 * The same normalization rules (lowercase, accent folding, whitespace split)
 * are used by the navbar suggestions, classic search and all client-side
 * catalog filters so searching behaves consistently across the site.
 */

export function normalizeSearchText(value) {
  return (value || "")
    .toString()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function parseSearchTerms(query) {
  return normalizeSearchText(query).split(/\s+/).filter(Boolean);
}

export function escapeRegExp(value) {
  return String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Normalize an array of values into one searchable string.
 */
export function buildSearchText(values) {
  const list = Array.isArray(values) ? values : [values];
  return normalizeSearchText(list.filter(Boolean).join(" "));
}

/**
 * Return true when every term appears in the provided searchable text.
 */
export function matchesAllTermsInText(text, terms = []) {
  if (!terms.length) return true;
  const haystack = normalizeSearchText(text);
  return terms.every((term) => haystack.includes(term));
}

/**
 * Match a classic search-index entry ({ title, snippet, tags }) against terms.
 * With no terms this returns false, matching the previous navbar/classic
 * behaviour where an empty query shows no results.
 */
export function matchesAllTerms(item, terms = []) {
  if (!terms.length) return false;

  const title = normalizeSearchText(item?.title);
  const snippet = normalizeSearchText(item?.snippet);
  const tags = (item?.tags || []).map((tag) => normalizeSearchText(tag));

  return terms.every((term) => {
    if (!term) return true;
    if (title.includes(term)) return true;
    if (snippet.includes(term)) return true;
    return tags.some((tag) => tag.includes(term));
  });
}

/**
 * Relevance score for a search-index entry: title matches weigh most, then
 * tags, then snippets.
 */
export function scoreItem(item, terms = []) {
  let score = 0;
  const title = normalizeSearchText(item?.title);
  const snippet = normalizeSearchText(item?.snippet);
  const tags = (item?.tags || []).map((tag) => normalizeSearchText(tag));

  for (const term of terms) {
    if (!term) continue;
    if (title.includes(term)) score += 3;
    else if (tags.some((tag) => tag.includes(term))) score += 2;
    else if (snippet.includes(term)) score += 1;
  }

  return score;
}

export function sortByRelevance(items, terms = []) {
  return items
    .map((item) => ({ ...item, _score: scoreItem(item, terms) }))
    .sort((a, b) => b._score - a._score || String(a.title || "").localeCompare(String(b.title || "")));
}
