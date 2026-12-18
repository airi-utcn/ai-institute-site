"use client";

import { useMemo } from "react";
import { useLocale } from "@/context/LocaleContext";
import { FaUser } from "react-icons/fa";
import { usePageState } from "@/lib/usePageState";
import BackLink from "@/components/BackLink";
import { formatShortDate } from "@/lib/formatDate";

import { normalizeSearchText, parseSearchTerms } from "@/lib/searchText";
import { hasNewsLink } from "@/lib/articles";
import HighlightText from "@/components/shared/HighlightText";
import { StretchedLink } from "@/components/shared/StretchedLink";

export default function ArchiveClient({ newsItems = [], pageData }) {
  const locale = useLocale();
  const [query, setQuery] = usePageState("query", "");

  const t = (key) => {
    const map = {
      "article.backToNews": pageData?.articleBackToNews || "Back to News",
      archiveTitle: pageData?.newsTitle ? `${pageData.newsTitle} Archive` : "News Archive",
      searchPlaceholder: pageData?.newsSearchPlaceholder || "Search archive stories...",
      searchLabel: pageData?.newsSearchLabel || "Search news archive",
      emptyState: pageData?.newsEmptyState || "No archived news found matching your criteria.",
    };
    return map[key] || key;
  };

  const formatDate = (value) => formatShortDate(value, { locale });

  const filtered = useMemo(() => {
    const terms = parseSearchTerms(query);
    return newsItems.filter((it) => {
      const text = normalizeSearchText(`${it.title} ${it.summary}`);
      return !terms.length || terms.every((term) => text.includes(term));
    });
  }, [newsItems, query]);

  return (
    <div className="page-container max-w-5xl mx-auto py-12">
      <div className="mb-8">
        <BackLink href="/news&events/news" className="inline-flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-100 transition-colors mb-6 font-medium">
          <svg viewBox="0 0 24 24" className="w-4 h-4 rotate-180" aria-hidden="true">
             <path fill="currentColor" d="M12 4l-1.41 1.41L16.17 11H4v2h12.17l-5.58 5.59L12 20l8-8z" />
          </svg>
          {t("article.backToNews")}
        </BackLink>
        <h1 className="text-3xl sm:text-4xl font-bold mb-6 text-gray-900 dark:text-white">{t("archiveTitle")}</h1>
        <div className="relative max-w-md">
          <label htmlFor="archive-search" className="sr-only">{t("searchLabel")}</label>
          <input
            id="archive-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("searchPlaceholder")}
            aria-label={t("searchLabel")}
            className="w-full rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 px-4 py-3 pl-11 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none shadow-sm"
          />
          <svg className="absolute left-3 top-3.5 h-5 w-5 text-gray-400" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="currentColor" d="M10 4a6 6 0 1 1 0 12 6 6 0 0 1 0-12Zm0-2a8 8 0 0 0-6.32 12.906l-2.387 2.4a1 1 0 1 0 1.414 1.415l2.39-2.392A8 8 0 1 0 10 2Z" />
          </svg>
        </div>
      </div>

      <div className="bg-white dark:bg-gray-950 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-800 divide-y divide-gray-100 dark:divide-gray-800">
        {filtered.length > 0 ? filtered.map((item) => {
          const href = item.slug
            ? `/news&events/news/${encodeURIComponent(item.slug)}`
            : hasNewsLink(item.linkUrl)
              ? item.linkUrl
              : "";
          return (
          <article
            key={item.id ?? item.slug ?? item.title}
            className="relative p-5 sm:p-6 hover:bg-gray-50/50 dark:hover:bg-gray-900/50 transition-colors focus-within:ring-2 focus-within:ring-inset focus-within:ring-primary-500"
          >
             <div className="space-y-2">
                <div className="text-sm font-medium text-gray-500 dark:text-gray-400 uppercase tracking-widest">{formatDate(item.date)}</div>
                <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100 leading-snug transition-colors hover:text-primary-600 dark:hover:text-accent-400">
                  {href ? (
                    <StretchedLink href={href} className="rounded-sm">
                      <HighlightText text={item.title} highlight={query} />
                    </StretchedLink>
                  ) : (
                    <HighlightText text={item.title} highlight={query} />
                  )}
                </h2>
                {item.summary && <p className="text-sm text-gray-600 dark:text-gray-400 leading-relaxed line-clamp-2"><HighlightText text={item.summary} highlight={query} /></p>}
             </div>
          </article>
          );
        }) : (
          <div className="p-8 text-center text-gray-500">{t("emptyState")}</div>
        )}
      </div>
    </div>
  );
}
