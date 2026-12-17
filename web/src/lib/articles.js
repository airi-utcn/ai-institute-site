/** Shared helpers for news and awards article routes and fields. */
export function hasNewsLink(value) {
  return typeof value === "string" && value.trim().length > 0;
}

export function newsPath(slug) {
  return `/news&events/news/${encodeURIComponent(slug)}`;
}

export function awardPath(slug) {
  return `/news&events/awards/${encodeURIComponent(slug)}`;
}

export function articleKey(item) {
  if (!item) return "";
  return item.id ?? item.slug ?? item.title ?? "";
}

export function getArticleCategoryLabel(value, labels = {}) {
  if (!value) return labels.other || "Other";
  if (labels[value]) return labels[value];
  const text = String(value);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function getArticleSearchText(item) {
  if (!item) return "";
  return [
    item.title,
    item.summary,
    item.category,
    item.author?.name,
    item.author?.title,
    ...(Array.isArray(item.tags) ? item.tags : []),
  ]
    .filter(Boolean)
    .join(" ");
}
