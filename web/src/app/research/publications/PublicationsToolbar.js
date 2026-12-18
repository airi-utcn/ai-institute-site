"use client";

import { memo, useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FaChevronDown, FaFilter, FaSearch, FaTimes } from "react-icons/fa";
import {
  PUBLICATION_SORT_OPTIONS,
  PUBLICATION_SOURCE_LABELS,
  buildPublicationHref,
  countPublicationFilters,
  formatPublicationTemplate,
  resolvePublicationSourceLabel,
} from "@/lib/publicationQuery";

const EMPTY_FILTERS = {
  q: "",
  year: "",
  author: "",
  domain: "",
  kind: "",
  source: "",
  project: "",
  theme: "",
};

const SEARCH_DEBOUNCE_MS = 600;

const normalizeSearch = (value) => String(value ?? "").trim().slice(0, 200);

/**
 * Isolated so typing only re-renders the input. Keeping the draft state in the
 * toolbar would re-render every filter <select> (including hundreds of author
 * options) on each keystroke, which made typing lag and drop characters.
 */
const PublicationsSearch = memo(function PublicationsSearch({
  value,
  onCommit,
  clearSignal,
  placeholder,
  label,
  clearLabel,
}) {
  const [draft, setDraft] = useState(value);
  const committedRef = useRef(normalizeSearch(value));
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;

  // Adopt URL changes that did not come from this input (back/forward, chips).
  useEffect(() => {
    const normalized = normalizeSearch(value);
    if (normalized === committedRef.current) return;
    committedRef.current = normalized;
    setDraft(value);
  }, [value]);

  // Wait for a typing pause before navigating; any newer keystroke cancels it.
  useEffect(() => {
    const normalized = normalizeSearch(draft);
    if (normalized === committedRef.current) return undefined;
    const timer = window.setTimeout(() => {
      committedRef.current = normalized;
      onCommitRef.current(draft);
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [draft]);

  useEffect(() => {
    if (!clearSignal) return;
    committedRef.current = "";
    setDraft("");
  }, [clearSignal]);

  const commitNow = () => {
    committedRef.current = normalizeSearch(draft);
    onCommit(draft);
  };

  return (
    <form
      role="search"
      className="relative min-w-0 flex-1"
      onSubmit={(event) => {
        event.preventDefault();
        commitNow();
      }}
    >
      <FaSearch className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
      <input
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        placeholder={placeholder}
        className="input w-full pl-11 pr-10"
        aria-label={label}
      />
      {draft && (
        <button
          type="button"
          onClick={() => {
            committedRef.current = "";
            setDraft("");
            onCommit("");
          }}
          className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-1 text-gray-400 transition-colors hover:text-gray-700 dark:hover:text-gray-200"
          aria-label={clearLabel}
        >
          <FaTimes />
        </button>
      )}
    </form>
  );
});

export default function PublicationsToolbar({ filters, facets, pageData }) {
  const router = useRouter();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [searchClearSignal, setSearchClearSignal] = useState(0);
  const [isPending, startTransition] = useTransition();

  const text = useCallback(
    (key, fallback, values) =>
      formatPublicationTemplate(pageData?.[key] || fallback, values),
    [pageData]
  );

  const applyFilters = useCallback(
    (patch) => {
      const nextHref = buildPublicationHref(filters, patch);
      const currentHref = buildPublicationHref(filters);
      if (nextHref === currentHref) return;
      startTransition(() => router.replace(nextHref, { scroll: false }));
    },
    [filters, router]
  );

  const clearSearchDraft = useCallback(() => {
    setSearchClearSignal((signal) => signal + 1);
  }, []);

  const commitSearch = useCallback((q) => applyFilters({ q }), [applyFilters]);

  const activeCount = countPublicationFilters(filters);

  const chips = [];
  if (filters.q) {
    chips.push({
      key: "q",
      label: `${text("publicationsSearch", "Search")}: “${filters.q}”`,
    });
  }
  if (filters.year) {
    chips.push({ key: "year", label: `${text("publicationsYear", "Year")}: ${filters.year}` });
  }
  if (filters.author) {
    const author = facets.authors.find((entry) => entry.slug === filters.author);
    chips.push({
      key: "author",
      label: `${text("publicationsAuthor", "Author")}: ${author?.name || filters.author}`,
    });
  }
  if (filters.domain) {
    const domain = facets.domains.find((entry) => entry.slug === filters.domain);
    chips.push({
      key: "domain",
      label: `${text("publicationsDepartment", "Department")}: ${domain?.name || filters.domain}`,
    });
  }
  if (filters.kind) {
    chips.push({ key: "kind", label: `${text("publicationsType", "Type")}: ${filters.kind}` });
  }
  if (filters.source) {
    const source = PUBLICATION_SOURCE_LABELS[filters.source];
    chips.push({
      key: "source",
      label: `${text("publicationsSource", "Source")}: ${
        source ? resolvePublicationSourceLabel(source, pageData) : filters.source
      }`,
    });
  }
  if (filters.project) {
    const project = facets.projects.find((entry) => entry.slug === filters.project);
    chips.push({
      key: "project",
      label: `${text("publicationsProject", "Project")}: ${project?.title || filters.project}`,
    });
  }
  if (filters.theme) {
    const theme = facets.themes.find((entry) => entry.slug === filters.theme);
    chips.push({
      key: "theme",
      label: `${text("publicationsTheme", "Theme")}: ${theme?.name || filters.theme}`,
    });
  }

  const clearAll = () => {
    clearSearchDraft();
    applyFilters(EMPTY_FILTERS);
  };

  const fieldClass = "select w-full";
  const labelClass = "label";

  return (
    <section className="mb-8" aria-busy={isPending}>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <PublicationsSearch
          value={filters.q}
          onCommit={commitSearch}
          clearSignal={searchClearSignal}
          placeholder={text(
            "publicationsSearchPlaceholder",
            "Search publications by title, author, type..."
          )}
          label={text("publicationsSearch", "Search")}
          clearLabel={text("publicationsClearSearch", "Clear search")}
        />

        <div className="flex items-center gap-2">
          <label className="sr-only" htmlFor="publication-sort">
            {text("publicationsSort", "Sort by")}
          </label>
          <select
            id="publication-sort"
            value={filters.sort}
            onChange={(event) => applyFilters({ sort: event.target.value })}
            className="select min-w-[10rem]"
          >
            {PUBLICATION_SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {text(option.labelKey, option.fallback)}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setFiltersOpen((open) => !open)}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors lg:hidden ${
              filtersOpen || activeCount
                ? "bg-primary-100 text-primary-700 dark:bg-primary-900/30 dark:text-primary-300"
                : "bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700"
            }`}
            aria-expanded={filtersOpen}
            aria-controls="publication-filters"
          >
            <FaFilter />
            {text("publicationsFilters", "Filters")}
            {activeCount > 0 && (
              <span className="rounded-full bg-primary-600 px-1.5 py-0.5 text-xs text-white">
                {activeCount}
              </span>
            )}
            <FaChevronDown
              className={`text-xs transition-transform ${filtersOpen ? "rotate-180" : ""}`}
            />
          </button>
        </div>
      </div>

      {chips.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-muted">
            {text("publicationsActiveFilters", "Active filters")}
          </span>
          {chips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={() => {
                if (chip.key === "q") clearSearchDraft();
                applyFilters({ [chip.key]: "" });
              }}
              className="inline-flex items-center gap-2 rounded-full border border-primary-200 bg-primary-50 px-3 py-1 text-xs font-medium text-primary-700 transition-colors hover:bg-primary-100 dark:border-primary-800 dark:bg-primary-950/40 dark:text-primary-300 dark:hover:bg-primary-900/50"
            >
              <span>{chip.label}</span>
              <FaTimes aria-hidden="true" />
              <span className="sr-only">{text("publicationsClearFilters", "Remove filter")}</span>
            </button>
          ))}
          <button
            type="button"
            onClick={clearAll}
            className="text-xs font-semibold text-primary-600 underline underline-offset-2 dark:text-accent-400"
          >
            {text("publicationsClearAllFilters", "Clear all filters")}
          </button>
        </div>
      )}

      <div
        id="publication-filters"
        className={`${filtersOpen ? "grid" : "hidden"} mt-4 grid-cols-1 gap-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-gray-900 sm:grid-cols-2 lg:grid lg:grid-cols-4`}
      >
        <div>
          <label className={labelClass} htmlFor="publication-year">
            {text("publicationsYear", "Year")}
          </label>
          <select
            id="publication-year"
            value={filters.year}
            onChange={(event) => applyFilters({ year: event.target.value })}
            className={fieldClass}
          >
            <option value="">
              {text("publicationsAllYears", "All years")}
            </option>
            {facets.years.map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className={labelClass} htmlFor="publication-author">
            {text("publicationsAuthor", "Author")}
          </label>
          <select
            id="publication-author"
            value={filters.author}
            onChange={(event) => applyFilters({ author: event.target.value })}
            className={fieldClass}
          >
            <option value="">
              {text("publicationsAllAuthors", "All authors")}
            </option>
            {facets.authors.map((author) => (
              <option key={author.slug} value={author.slug}>
                {author.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className={labelClass} htmlFor="publication-domain">
            {text("publicationsDepartment", "Department")}
          </label>
          <select
            id="publication-domain"
            value={filters.domain}
            onChange={(event) => applyFilters({ domain: event.target.value })}
            className={fieldClass}
          >
            <option value="">
              {text("publicationsAllDepartments", "All departments")}
            </option>
            {facets.domains.map((domain) => (
              <option key={domain.slug} value={domain.slug}>
                {domain.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className={labelClass} htmlFor="publication-kind">
            {text("publicationsType", "Type")}
          </label>
          <select
            id="publication-kind"
            value={filters.kind}
            onChange={(event) => applyFilters({ kind: event.target.value })}
            className={fieldClass}
          >
            <option value="">
              {text("publicationsAllTypes", "All types")}
            </option>
            {facets.kinds.map((kind) => (
              <option key={kind} value={kind}>
                {kind}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className={labelClass} htmlFor="publication-theme">
            {text("publicationsTheme", "Theme")}
          </label>
          <select
            id="publication-theme"
            value={filters.theme}
            onChange={(event) => applyFilters({ theme: event.target.value })}
            className={fieldClass}
          >
            <option value="">
              {text("publicationsAllThemes", "All themes")}
            </option>
            {facets.themes.map((theme) => (
              <option key={theme.slug} value={theme.slug}>
                {theme.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className={labelClass} htmlFor="publication-project">
            {text("publicationsProject", "Project")}
          </label>
          <select
            id="publication-project"
            value={filters.project}
            onChange={(event) => applyFilters({ project: event.target.value })}
            className={fieldClass}
          >
            <option value="">
              {text("publicationsAllProjects", "All projects")}
            </option>
            {facets.projects.map((project) => (
              <option key={project.slug} value={project.slug}>
                {project.title}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className={labelClass} htmlFor="publication-source">
            {text("publicationsSource", "Source")}
          </label>
          <select
            id="publication-source"
            value={filters.source}
            onChange={(event) => applyFilters({ source: event.target.value })}
            className={fieldClass}
          >
            <option value="">
              {text("publicationsAllSources", "All sources")}
            </option>
            {Object.entries(PUBLICATION_SOURCE_LABELS).map(([value, source]) => (
              <option key={value} value={value}>
                {resolvePublicationSourceLabel(source, pageData)}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-end">
          <button
            type="button"
            onClick={clearAll}
            className="btn btn-secondary w-full"
          >
            {text("publicationsClearAllFilters", "Clear all filters")}
          </button>
        </div>
      </div>
    </section>
  );
}
