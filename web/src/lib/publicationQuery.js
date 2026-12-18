export const PUBLICATION_PAGE_SIZE = 25;
export const DEFAULT_PUBLICATION_SORT = "year-desc";

export const PUBLICATION_SORT_OPTIONS = [
  {
    value: "year-desc",
    strapi: "year:desc",
    labelKey: "publicationsSortYearDesc",
    fallback: "Newest first",
  },
  {
    value: "year-asc",
    strapi: "year:asc",
    labelKey: "publicationsSortYearAsc",
    fallback: "Oldest first",
  },
  {
    value: "title-asc",
    strapi: "title:asc",
    labelKey: "publicationsSortTitleAsc",
    fallback: "Title A–Z",
  },
  {
    value: "cited-desc",
    strapi: "cited_by:desc",
    labelKey: "publicationsSortCitedDesc",
    fallback: "Most cited",
  },
];

export const PUBLICATION_SOURCE_VALUES = ["manual", "openAlexAutomated"];

export const PUBLICATION_SOURCE_LABELS = {
  manual: {
    labelKey: "publicationsSourceManual",
    fallback: "Curated by AIRi",
  },
  openAlexAutomated: {
    labelKey: "publicationsSourceOpenAlex",
    fallback: "Auto-imported",
  },
};

const LEGACY_SOURCE_LABELS = new Set(["manual", "openalex automated"]);

/**
 * Resolve a source label from localized page data, falling back to friendly
 * defaults when the CMS still stores the old technical "Manual" / "OpenAlex
 * automated" wording.
 */
export function resolvePublicationSourceLabel(source, pageData) {
  const entry =
    typeof source === "string"
      ? PUBLICATION_SOURCE_LABELS[source]
      : source;
  if (!entry) return "";

  const configured = pageData?.[entry.labelKey];
  if (
    typeof configured === "string" &&
    configured.trim() &&
    !LEGACY_SOURCE_LABELS.has(configured.trim().toLowerCase())
  ) {
    return configured;
  }

  return entry.fallback;
}

const SORT_VALUES = new Set(PUBLICATION_SORT_OPTIONS.map((option) => option.value));
const SOURCE_VALUES = new Set(PUBLICATION_SOURCE_VALUES);
const SLUG_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

const firstValue = (value) => (Array.isArray(value) ? value[0] : value);

const readText = (value, maxLength) =>
  String(firstValue(value) ?? "")
    .trim()
    .slice(0, maxLength);

const readSlug = (value) => {
  const slug = readText(value, 200);
  return SLUG_PATTERN.test(slug) ? slug : "";
};

// Themes are linked by slug, but old bookmarks use the display name (spaces,
// dashes, punctuation). Keep those values instead of dropping the filter and
// silently returning the unfiltered catalog.
const readTheme = (value) => readText(value, 200).replace(/[<>]/g, "");

const readPage = (value) => {
  const page = Number.parseInt(String(firstValue(value) ?? ""), 10);
  if (!Number.isFinite(page) || page < 1) return 1;
  return Math.min(page, 10000);
};

/**
 * Validate the URL query into the only filter shape the server and client
 * agree on. Keeping this in one place makes the URL canonical and prevents
 * arbitrary Strapi filter values from reaching the API.
 */
export function normalizePublicationFilters(input = {}) {
  const year = readText(input.year, 10);
  const sort = readText(input.sort, 40);
  const source = readText(input.source, 40);

  return {
    q: readText(input.q, 200),
    year: /^\d{4}$/.test(year) ? year : "",
    author: readSlug(input.author),
    domain: readSlug(input.domain),
    kind: readText(input.kind, 100),
    source: SOURCE_VALUES.has(source) ? source : "",
    project: readSlug(input.project),
    theme: readTheme(input.theme),
    sort: SORT_VALUES.has(sort) ? sort : DEFAULT_PUBLICATION_SORT,
    page: readPage(input.page),
  };
}

export const parsePublicationQuery = normalizePublicationFilters;

export function serializePublicationQuery(input = {}) {
  const filters = normalizePublicationFilters(input);
  const params = new URLSearchParams();

  if (filters.q) params.set("q", filters.q);
  if (filters.year) params.set("year", filters.year);
  if (filters.author) params.set("author", filters.author);
  if (filters.domain) params.set("domain", filters.domain);
  if (filters.kind) params.set("kind", filters.kind);
  if (filters.source) params.set("source", filters.source);
  if (filters.project) params.set("project", filters.project);
  if (filters.theme) params.set("theme", filters.theme);
  if (filters.sort !== DEFAULT_PUBLICATION_SORT) params.set("sort", filters.sort);
  if (filters.page > 1) params.set("page", String(filters.page));

  return params.toString();
}

export function buildPublicationHref(filters = {}, overrides = {}) {
  const base = normalizePublicationFilters(filters);
  const overrideKeys = Object.keys(overrides);
  const changesFilters = overrideKeys.some((key) => key !== "page");
  const next = normalizePublicationFilters({
    ...base,
    ...overrides,
    page: overrides.page ?? (changesFilters ? 1 : base.page),
  });
  const query = serializePublicationQuery(next);
  return `/research/publications${query ? `?${query}` : ""}`;
}

export function hasPublicationFilters(input = {}) {
  const filters = normalizePublicationFilters(input);
  return Boolean(
    filters.q ||
      filters.year ||
      filters.author ||
      filters.domain ||
      filters.kind ||
      filters.source ||
      filters.project ||
      filters.theme
  );
}

export function countPublicationFilters(input = {}) {
  const filters = normalizePublicationFilters(input);
  return [filters.q, filters.year, filters.author, filters.domain, filters.kind, filters.source, filters.project, filters.theme]
    .filter(Boolean).length;
}

export function getPublicationSortOption(value) {
  return (
    PUBLICATION_SORT_OPTIONS.find((option) => option.value === value) ||
    PUBLICATION_SORT_OPTIONS[0]
  );
}

export function getPublicationSourceLabel(source) {
  return PUBLICATION_SOURCE_LABELS[source] || PUBLICATION_SOURCE_LABELS.manual;
}

export function getPublicationPageRange(page, pageSize, total) {
  if (total <= 0) return { start: 0, end: 0 };
  const safePageSize = Math.max(1, pageSize);
  const start = Math.min((page - 1) * safePageSize + 1, total);
  const end = Math.min(page * safePageSize, total);
  return { start, end };
}

export function getPaginationItems(currentPage, pageCount) {
  if (pageCount <= 1) return [];

  const pages = new Set([1, pageCount]);
  for (let page = currentPage - 1; page <= currentPage + 1; page += 1) {
    if (page >= 1 && page <= pageCount) pages.add(page);
  }

  const sorted = Array.from(pages).sort((a, b) => a - b);
  const items = [];
  let previous = 0;

  for (const page of sorted) {
    if (previous && page - previous > 1) items.push("ellipsis");
    items.push(page);
    previous = page;
  }

  return items;
}

export function formatPublicationTemplate(template, values = {}) {
  return String(template ?? "").replace(/\{(\w+)\}/g, (_, key) =>
    values[key] === undefined || values[key] === null ? "" : String(values[key])
  );
}
