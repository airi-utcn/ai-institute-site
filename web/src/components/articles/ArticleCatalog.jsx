"use client";

import { useMemo } from "react";
import { motion } from "framer-motion";
import Link from "next/link";
import { FaSearch, FaTimes, FaNewspaper } from "react-icons/fa";
import CatalogNotice from "@/components/CatalogNotice";
import SmartMediaImage from "@/components/shared/SmartMediaImage";
import HighlightText from "@/components/shared/HighlightText";
import { CardOverlayLink, StretchedLink } from "@/components/shared/StretchedLink";
import ArticleAuthor from "@/components/articles/ArticleAuthor";
import {
  articleKey,
  getArticleCategoryLabel,
  getArticleSearchText,
  hasNewsLink,
} from "@/lib/articles";
import { gridSizes, heroSizes, resolveMediaUrl } from "@/lib/media";
import { parseSearchTerms } from "@/lib/searchText";
import { usePageState } from "@/lib/usePageState";
import { formatShortDate } from "@/lib/formatDate";
import { useLocale } from "@/context/LocaleContext";

const containerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.07, delayChildren: 0.05 },
  },
};

const itemVariants = {
  hidden: { opacity: 0, y: 20 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.4 } },
};

const ACCENTS = {
  blue: {
    headerGradient:
      "from-blue-50/50 via-white to-white dark:from-gray-900/40 dark:via-[#0a0a0a] dark:to-[#0a0a0a]",
    inputFocus: "focus:ring-blue-500",
    heroFocus: "focus-visible:ring-blue-500",
    cardHover:
      "hover:border-blue-500/50 dark:hover:border-blue-400/50",
    cardLink: "link-accent",
    cardTitleHover:
      "group-hover:text-blue-600 dark:group-hover:text-blue-400",
    heroTitleHover: "group-hover:text-blue-200",
    fallback:
      "bg-gray-100 dark:bg-gray-800 text-gray-400",
    fallbackIcon: "opacity-40",
    cardDate: "text-gray-500 dark:text-gray-400",
    heroDate: "text-white/80",
  },
  amber: {
    headerGradient:
      "from-amber-50/60 via-white to-white dark:from-gray-900/40 dark:via-[#0a0a0a] dark:to-[#0a0a0a]",
    inputFocus: "focus:ring-amber-500",
    heroFocus: "focus-visible:ring-amber-400",
    cardHover:
      "hover:border-amber-500/50 dark:hover:border-amber-400/50",
    cardLink: "link-accent !text-amber-600 dark:!text-amber-500",
    cardTitleHover:
      "group-hover:text-amber-600 dark:group-hover:text-amber-400",
    heroTitleHover: "group-hover:text-amber-200",
    fallback:
      "bg-gradient-to-br from-amber-50 to-yellow-100 dark:from-amber-950/30 dark:to-yellow-900/20 text-amber-400",
    fallbackIcon: "opacity-50",
    cardDate: "text-amber-600 dark:text-amber-500 font-bold",
    heroDate: "text-amber-400 font-bold",
  },
};

/**
 * Shared catalog (header, search, spotlight, cards) for news and awards.
 */
export default function ArticleCatalog({
  items: rawItems = [],
  pageData,
  config = {},
}) {
  const items = Array.isArray(rawItems) ? rawItems : [];
  const [query, setQuery] = usePageState("query", "");
  const locale = useLocale();

  const accent = ACCENTS[config.accent] || ACCENTS.blue;
  const Icon = config.icon || FaNewspaper;
  const authorLabel = config.authorLabel || "By";
  const labels = config.labels || {};
  const label = (key, fallback) => labels[key] ?? fallback;

  const heroImageUrl = config.heroImageUrl || resolveMediaUrl(pageData?.heroImage);

  const getCategoryLabel = (value) =>
    getArticleCategoryLabel(value, config.categoryLabels || {});

  const filtered = useMemo(() => {
    const terms = parseSearchTerms(query);
    if (!terms.length) return items;

    return items.filter((item) => {
      const searchable = getArticleSearchText(item)
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
      return terms.every((term) => searchable.includes(term));
    });
  }, [items, query]);

  const hero = filtered[0] || null;
  const heroKey = hero ? articleKey(hero) : null;
  const allGridItems = heroKey
    ? filtered.filter((item) => articleKey(item) !== heroKey)
    : filtered;

  const displayLimit = config.displayLimit || 0;
  const hasQuery = Boolean(query.trim());
  const gridItems = displayLimit && !hasQuery
    ? allGridItems.slice(0, displayLimit - 1)
    : allGridItems;
  const hasMore = Boolean(displayLimit) && !hasQuery && allGridItems.length > displayLimit - 1;

  const formatDate = (value) => formatShortDate(value, { locale });
  const articleHref = (slug) => `${config.basePath || "/news&events/news"}/${encodeURIComponent(slug)}`;

  return (
    <div className="min-h-screen bg-white text-gray-900 dark:bg-[#0a0a0a] dark:text-gray-100">
      <section
        className={`relative overflow-hidden border-b border-gray-100 bg-gradient-to-b pt-12 pb-10 md:pt-16 md:pb-14 dark:border-gray-900 ${accent.headerGradient}`}
      >
        {heroImageUrl && (
          <>
            <img
              src={heroImageUrl}
              alt=""
              aria-hidden="true"
              loading="eager"
              fetchPriority="low"
              decoding="async"
              className="absolute inset-0 h-full w-full object-cover opacity-20 dark:opacity-25"
            />
            <div
              className="absolute inset-0 bg-gradient-to-b from-white/25 via-white/70 to-white dark:from-gray-950/30 dark:via-gray-950/75 dark:to-[#0a0a0a]"
              aria-hidden="true"
            />
          </>
        )}

        <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-3xl">
            {config.headerBadge && (
              <div className="mb-4 inline-flex items-center gap-2 rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                <Icon className="h-3 w-3" aria-hidden="true" />
                <span>{config.headerBadge}</span>
              </div>
            )}
            <h1 className="mb-4 text-3xl font-extrabold tracking-tight text-gray-900 sm:text-4xl md:text-5xl dark:text-white">
              {label("title", config.title || "")}
            </h1>
            <p className="text-base leading-relaxed text-gray-600 sm:text-lg dark:text-gray-300">
              {label("subtitle", config.subtitle || "")}
            </p>
          </div>

          <div
            className={`relative mt-8 flex max-w-md flex-col items-stretch gap-4 sm:flex-row sm:items-center ${
              config.headerBadge ? "" : "max-w-md"
            }`}
          >
            <div className="relative max-w-md flex-1">
              <FaSearch
                className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={label("searchPlaceholder", "Search…")}
                aria-label={label("searchLabel", "Search")}
                className={`w-full rounded-xl border border-gray-200 bg-white py-2.5 pl-10 pr-9 text-sm text-gray-900 shadow-sm transition-colors focus:outline-none focus:ring-2 dark:border-gray-800 dark:bg-gray-900 dark:text-white ${accent.inputFocus}`}
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label={label("clearSearch", "Clear search")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                >
                  <FaTimes className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            {config.showCount && (
              <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-amber-50 text-xs font-semibold text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">
                  {filtered.length}
                </span>
                <span>{label("items", "")}</span>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl space-y-10 px-4 py-10 sm:px-6 md:py-14 lg:px-8">
        <CatalogNotice />

        {hero ? (
          <motion.div
            initial={false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            className="group relative overflow-hidden rounded-2xl border border-gray-100 bg-gray-50 shadow-sm transition-shadow duration-300 hover:shadow-xl dark:border-gray-800 dark:bg-gray-900"
          >
            <SmartMediaImage
              src={hero.image}
              srcSet={hero.imageSrcSet}
              sizes={heroSizes(1152)}
              alt={hero.imageAlt || hero.title}
              focalPoint={hero.focalPoint}
              aspectRatio="aspect-[4/3] min-h-[340px] sm:aspect-[16/9] sm:min-h-0 lg:aspect-[21/9]"
              className="w-full sm:max-h-96"
              fallbackClassName={accent.fallback}
              fallback={
                <Icon
                  className={`h-8 w-8 ${accent.fallbackIcon}`}
                  aria-hidden="true"
                />
              }
              priority
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent" />
            {hero.slug && (
              <CardOverlayLink
                href={articleHref(hero.slug)}
                ariaLabel={`${label("viewArticle", "Read full article")}: ${hero.title}`}
                className={accent.heroFocus}
              />
            )}
            <div className="pointer-events-none absolute bottom-0 left-0 right-0 z-20 space-y-2 p-6 text-white">
              {(config.heroShowCategory || hero.date) && (
                <div className="inline-flex flex-wrap items-center gap-2 text-xs uppercase tracking-[0.2em]">
                  {config.heroShowCategory && (
                    <span className="rounded-full border border-white/30 bg-white/20 px-3 py-1 backdrop-blur">
                      {getCategoryLabel(hero.category)}
                    </span>
                  )}
                  {hero.date && (
                    <span className={accent.heroDate}>{formatDate(hero.date)}</span>
                  )}
                </div>
              )}
              {hero.author && (
                <div className="pointer-events-auto relative z-20 text-sm">
                  <ArticleAuthor
                    author={hero.author}
                    authorLabel={authorLabel}
                    textClassName="text-white/80"
                  />
                </div>
              )}
              <h2
                className={`line-clamp-4 text-2xl font-semibold leading-snug transition-colors ${accent.heroTitleHover}`}
              >
                <HighlightText text={hero.title} highlight={query} />
              </h2>
              {hero.summary && (
                <p className="line-clamp-2 max-w-2xl text-sm text-white/85">
                  <HighlightText text={hero.summary} highlight={query} />
                </p>
              )}
              {Array.isArray(hero.tags) && hero.tags.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {hero.tags.slice(0, 4).map((tag) => (
                    <span
                      key={tag}
                      className="rounded-full border border-white/20 bg-white/15 px-3 py-1 text-xs"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}
              {hasNewsLink(hero.linkUrl) && (
                <div className="pointer-events-auto relative z-20 pt-1">
                  <a
                    href={hero.linkUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 text-sm font-semibold text-white/80 transition-colors hover:text-white"
                  >
                    {label("readStory", "Read full story")}
                    <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
                      <path
                        fill="currentColor"
                        d="M13 5a1 1 0 1 0 0 2h3.586l-7.293 7.293a1 1 0 0 0 1.414 1.414L18 8.414V12a1 1 0 1 0 2 0V5h-7Z"
                      />
                    </svg>
                  </a>
                </div>
              )}
            </div>
          </motion.div>
        ) : (
          <CatalogNotice
            isEmpty={true}
            emptyMessage={label("emptyState", "No articles found matching your criteria.")}
            hasActiveFilters={Boolean(query)}
            onClearFilters={() => setQuery("")}
          />
        )}

        {gridItems.length > 0 && (
          <motion.div
            variants={containerVariants}
            initial={false}
            animate="visible"
            className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3"
          >
            {gridItems.map((item) => (
              <motion.article
                key={articleKey(item)}
                variants={itemVariants}
                className={`group relative flex flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-xl dark:border-gray-800 dark:bg-gray-900 ${accent.cardHover}`}
              >
                <SmartMediaImage
                  src={item.image}
                  srcSet={item.imageSrcSet}
                  sizes={gridSizes({ columns: 3, containerWidth: 1152 })}
                  alt={item.imageAlt || item.title}
                  focalPoint={item.focalPoint}
                  aspectRatio="aspect-video"
                  imageClassName="group-hover:scale-105"
                  fallbackClassName={accent.fallback}
                  fallback={
                    <Icon
                      className={`h-8 w-8 ${accent.fallbackIcon}`}
                      aria-hidden="true"
                    />
                  }
                  loading="lazy"
                />

                {config.showCategoryBadge && (
                  <div className="pointer-events-none absolute left-3 top-3 z-20">
                    <span className="badge border border-gray-200 bg-white/95 text-gray-800 shadow-sm">
                      {getCategoryLabel(item.category)}
                    </span>
                  </div>
                )}

                <div className="flex-1 space-y-2 p-5">
                  {item.date && (
                    <div
                      className={`text-xs uppercase tracking-[0.15em] ${accent.cardDate}`}
                    >
                      {formatDate(item.date)}
                    </div>
                  )}
                  {item.author && (
                    <div className="relative z-20 text-sm text-gray-500 dark:text-gray-400">
                      <ArticleAuthor
                        author={item.author}
                        authorLabel={authorLabel}
                        textClassName="text-gray-500 dark:text-gray-400"
                      />
                    </div>
                  )}
                  <h3
                    className={`line-clamp-2 text-lg font-semibold leading-snug text-gray-900 transition-colors dark:text-white ${accent.cardTitleHover}`}
                  >
                    <HighlightText text={item.title} highlight={query} />
                  </h3>
                  {item.summary && (
                    <p className="line-clamp-3 text-sm leading-relaxed text-gray-600 dark:text-gray-300">
                      <HighlightText text={item.summary} highlight={query} />
                    </p>
                  )}
                  {Array.isArray(item.tags) && item.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {item.tags.slice(0, 3).map((tag) => (
                        <span key={tag} className="badge-gray">
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-4 border-t border-gray-100 px-5 pb-5 pt-2 dark:border-gray-800">
                  {item.slug && (
                    <StretchedLink
                      href={articleHref(item.slug)}
                      ariaLabel={`${label("viewArticle", "Read full article")}: ${item.title}`}
                      className={`inline-flex items-center gap-1.5 text-sm font-semibold ${accent.cardLink}`}
                    >
                      {label("viewArticle", "Read full article")}
                      <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
                        <path
                          fill="currentColor"
                          d="M12 4l-1.41 1.41L16.17 11H4v2h12.17l-5.58 5.59L12 20l8-8z"
                        />
                      </svg>
                    </StretchedLink>
                  )}
                  {hasNewsLink(item.linkUrl) && (
                    <a
                      href={item.linkUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="link relative z-20 inline-flex items-center gap-1.5 text-sm font-semibold"
                    >
                      {label("readStory", "Read full story")}
                      <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
                        <path
                          fill="currentColor"
                          d="M13 5a1 1 0 1 0 0 2h3.586l-7.293 7.293a1 1 0 0 0 1.414 1.414L18 8.414V12a1 1 0 1 0 2 0V5h-7Z"
                        />
                      </svg>
                    </a>
                  )}
                </div>
              </motion.article>
            ))}
          </motion.div>
        )}

        {hasMore && (
          <div className="text-center">
            <Link
              href={config.archiveHref || "/news&events/news/archive"}
              className="inline-flex items-center gap-2 rounded-full border border-gray-200 bg-gray-50 px-6 py-3 font-medium text-gray-700 transition-colors hover:bg-gray-100 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800"
            >
              {label("goToArchive", "View News Archive")}
              <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M12 4l-1.41 1.41L16.17 11H4v2h12.17l-5.58 5.59L12 20l8-8z"
                />
              </svg>
            </Link>
          </div>
        )}
      </section>
    </div>
  );
}
