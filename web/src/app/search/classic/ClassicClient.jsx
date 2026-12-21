"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  matchesAllTerms,
  parseSearchTerms as parseTerms,
  scoreItem as scoreSearchItem,
} from "@/lib/searchText";
import HighlightText from "@/components/shared/HighlightText";
import { localized } from "@/lib/i18n";

const container = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.12 } },
};
const item = {
  hidden: { y: 16, opacity: 0 },
  visible: { y: 0, opacity: 1, transition: { duration: 0.45, ease: "easeOut" } },
};

function getBasePath() {
  if (typeof window === "undefined") return "";
  const fromNext = window.__NEXT_DATA__?.assetPrefix;
  if (fromNext) return fromNext;
  const seg = window.location.pathname.split("/")[1] || "";
  if (/staging/i.test(seg)) return `/${seg}`;
  return "";
}

function isExternalRoute(route) {
  return /^https?:\/\//i.test(route || "");
}

export default function ClassicClient({ searchData, locale = "en" }) {
  const searchParams = useSearchParams();
  const initialQuery = searchParams.get("q") || "";

  const titleText = searchData?.classicTitle || "Classic Search";
  const placeholderText = searchData?.classicPlaceholder || "Search...";
  const singularTemplate = searchData?.classicResultsSingular || "Found {count} result for";
  const pluralTemplate = searchData?.classicResultsPlural || "Found {count} results for";
  const noMatchesText = searchData?.classicNoMatches || "No results found matching your search.";

  const [idx, setIdx] = useState([]);
  const [q, setQ] = useState(initialQuery);
  const [ready, setReady] = useState(false);

  // Update query when URL params change
  useEffect(() => {
    const urlQuery = searchParams.get("q") || "";
    if (urlQuery && urlQuery !== q) {
      setQ(urlQuery);
    }
  }, [searchParams]);

  useEffect(() => {
    const base = getBasePath();
    const url = `${base}/api/search-index`;
    const fallbackUrl = `${base}/search-index.json`;

    const loadIndex = async (targetUrl, { silent = false } = {}) => {
      const response = await fetch(targetUrl);
      if (!response.ok) {
        if (!silent) {
          console.error("[search] failed to load index:", targetUrl, response.status, response.statusText);
        }
        return null;
      }
      return response.json();
    };

    loadIndex(url)
      .then(async (data) => {
        if (data !== null) return data;
        return loadIndex(fallbackUrl, { silent: true });
      })
      .then((data) => {
        if (!Array.isArray(data)) {
          console.warn("[search] index is not array:", data);
          setIdx([]);
        } else {
          setIdx(data);
        }
      })
      .catch((err) => {
        console.error("[search] error loading index:", err);
        setIdx([]);
      })
      .finally(() => setReady(true));
  }, []);

  const { results, terms } = useMemo(() => {
    const terms = parseTerms(q);
    if (!terms.length) return { results: [], terms };

    const raw = idx
      .filter((item) => matchesAllTerms(item, terms))
      .map((item) => ({ ...item, _score: scoreSearchItem(item, terms) }))
      .sort((a, b) => b._score - a._score || a.title.localeCompare(b.title));

    const seen = new Set();
    const deduped = raw.filter((r) => {
      const key = `${r.route}::${r.title}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    return { results: deduped, terms };
  }, [q, idx]);

  const countText = results.length === 1
    ? singularTemplate.replace("{count}", results.length)
    : pluralTemplate.replace("{count}", results.length);

  return (
    <motion.div variants={container} initial={false} animate="visible">
      <motion.h1
        className="text-2xl md:text-3xl font-extrabold mb-6 text-blue-600 dark:text-yellow-400 tracking-tight text-center"
        variants={item}
      >
        {titleText}
      </motion.h1>

      <div className="card p-4 md:p-5">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label={placeholderText || "Search"}
          placeholder={placeholderText}
          className="w-full rounded-xl border px-4 py-3 bg-white dark:bg-slate-900 outline-none focus:ring-2 ring-blue-500"
        />
      </div>

      {ready && q.trim() && (
        <>
          <motion.div className="text-sm text-slate-500 mb-3" variants={item}>
            {countText} <strong>“{q.trim()}”</strong>
          </motion.div>

          <ul className="space-y-3">
            {results.map((r) => (
              <li
                key={`${r.route}::${r.title}`}
                className="card p-4 md:p-5 transition-shadow hover:shadow-md"
              >
                {isExternalRoute(r.route) ? (
                  <a
                    href={r.route}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="link font-medium"
                  >
                    <HighlightText text={r.title} terms={terms} />
                  </a>
                ) : (
                  <Link href={r.route} className="link font-medium">
                    <HighlightText text={r.title} terms={terms} />
                  </Link>
                )}
                <div className="text-xs text-gray-500 dark:text-gray-400 mt-1 break-all">{r.route}</div>
                {r.snippet && (
                  <p className="text-gray-700 dark:text-gray-300 mt-2">
                    <HighlightText text={r.snippet} terms={terms} />
                  </p>
                )}
                {Array.isArray(r.tags) && r.tags.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {r.tags.slice(0, 6).map((tag, i) => (
                      <span
                        key={`${r.route}::${r.title}::tag-${i}-${tag}`}
                        className="badge badge-gray"
                      >
                        #<HighlightText text={String(tag)} terms={terms} />
                      </span>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>

          {results.length === 0 && (
            <motion.div className="text-slate-600 dark:text-slate-300" variants={item}>
              {noMatchesText}
            </motion.div>
          )}
        </>
      )}
      {ready && !q.trim() && (
        <motion.div className="empty-state py-6" variants={item}>
          {localized(locale, { en: "Start typing to search the site.", ro: "Începe să tastezi pentru a căuta pe site." })}
        </motion.div>
      )}
    </motion.div>
  );
}
