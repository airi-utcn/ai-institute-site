"use client";

import CatalogNotice from "@/components/CatalogNotice";
import { useMemo } from "react";
import { motion } from "framer-motion";
import Link from "next/link";
import { FaFlask, FaBook, FaArrowRight } from "react-icons/fa";
import { containerVariants, itemVariants } from "@/lib/animations";

const THEME_CATEGORIES = [
  { id: "basicResearch", titleField: "themesBasicResearchTitle" },
  { id: "appliedResearch", titleField: "themesAppliedResearchTitle" },
];

// Default colors for themes without a specified color
const DEFAULT_COLORS = [
  "#3B82F6", // blue
  "#10B981", // emerald
  "#8B5CF6", // violet
  "#F59E0B", // amber
  "#EF4444", // red
  "#06B6D4", // cyan
  "#EC4899", // pink
  "#6366F1", // indigo
];

function ThemeCard({ name, slug, summary, color, projectsLabel, publicationsLabel }) {
  return (
    <motion.article
      variants={itemVariants}
      className="card card-hover overflow-hidden group"
      style={{ borderLeft: `4px solid ${color}` }}
    >
      <div className="p-6">
        <div className="flex items-start gap-4 mb-4">
          <div
            className="w-12 h-12 rounded-xl flex items-center justify-center flex-shrink-0"
            style={{ backgroundColor: `${color}20` }}
          >
            <FaFlask aria-hidden="true" style={{ color }} className="text-xl" />
          </div>
          <div className="flex-1 min-w-0">
            <h3 className="text-xl font-bold text-gray-900 dark:text-white group-hover:text-primary-600 dark:group-hover:text-accent-400 transition-colors">
              {name}
            </h3>
          </div>
        </div>

        {summary && <p className="text-muted text-sm mb-6 line-clamp-3">{summary}</p>}

        <div className="flex flex-wrap gap-3">
          <Link
            href={`/research/projects?theme=${encodeURIComponent(name)}`}
            className="inline-flex items-center gap-2 text-sm font-medium px-4 py-2 rounded-lg bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-primary-100 hover:text-primary-700 dark:hover:bg-gray-700 dark:hover:text-accent-400 transition-all"
          >
            <FaFlask aria-hidden="true" className="text-xs" />
            {projectsLabel}
            <FaArrowRight aria-hidden="true" className="text-xs opacity-0 group-hover:opacity-100 transition-opacity" />
          </Link>
          <Link
            href={`/research/publications?theme=${encodeURIComponent(slug || name)}`}
            className="inline-flex items-center gap-2 text-sm font-medium px-4 py-2 rounded-lg bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-primary-100 hover:text-primary-700 dark:hover:bg-gray-700 dark:hover:text-accent-400 transition-all"
          >
            <FaBook aria-hidden="true" className="text-xs" />
            {publicationsLabel}
            <FaArrowRight aria-hidden="true" className="text-xs opacity-0 group-hover:opacity-100 transition-opacity" />
          </Link>
        </div>
      </div>

      <div
        className="h-1 w-full scale-x-0 group-hover:scale-x-100 group-focus-within:scale-x-100 transition-transform duration-200"
        style={{ backgroundColor: color }}
      />
    </motion.article>
  );
}

function ThemeSection({ id, title, themes, copy }) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="heading-2 mb-4">{title}</h2>
      {themes.length ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {themes.map(({ name, slug, summary, color }) => (
            <ThemeCard
              key={slug || name}
              name={name}
              slug={slug}
              summary={summary}
              color={color}
              projectsLabel={copy.themesViewProjectsLabel}
              publicationsLabel={copy.themesViewPublicationsLabel}
            />
          ))}
        </div>
      ) : (
        <p className="text-muted text-sm">{copy.themesEmptyCategoryMessage}</p>
      )}
    </section>
  );
}

export default function ThemesClient({ themes = [], copy }) {
  const normalizedThemes = useMemo(() => {
    const map = new Map();
    const list = Array.isArray(themes) ? themes : [];

    list.forEach((theme, index) => {
      const name = String(theme?.name || "").trim();
      if (!name) return;

      const slug = String(theme?.slug || "").trim();
      const summary = typeof theme?.summary === "string" ? theme.summary.trim() : "";
      const color = typeof theme?.color === "string" && theme.color.trim()
        ? theme.color.trim()
        : DEFAULT_COLORS[index % DEFAULT_COLORS.length];
      const key = slug || name.toLowerCase();

      if (!map.has(key)) {
        map.set(key, { name, slug, summary, color, category: theme.category });
      }
    });

    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [themes]);

  const uncategorizedThemes = normalizedThemes.filter(
    (theme) => !THEME_CATEGORIES.some(({ id }) => id === theme.category),
  );

  return (
    <div className="page-container">
      <div className="content-wrapper content-padding">
        <motion.div variants={containerVariants} initial="hidden" animate="visible">
          <motion.div variants={itemVariants} className="page-header">
            <h1 className="page-header-title">{copy.themesTitle}</h1>
            <p className="page-header-subtitle">
              {copy.themesSubtitle}
            </p>
          </motion.div>

          <CatalogNotice className="mb-8" dismissKey="themes-catalog-notice-dismissed" />

          {normalizedThemes.length ? (
            <div className="space-y-10">
              {THEME_CATEGORIES.map(({ id, titleField }) => (
                <ThemeSection
                  key={id}
                  id={id}
                  title={copy[titleField]}
                  themes={normalizedThemes.filter((theme) => theme.category === id)}
                  copy={copy}
                />
              ))}
              {uncategorizedThemes.length > 0 && (
                <ThemeSection
                  id="uncategorized-themes"
                  title={copy.themesUncategorizedTitle}
                  themes={uncategorizedThemes}
                  copy={copy}
                />
              )}
            </div>
          ) : (
            <CatalogNotice isEmpty={true} />
          )}
        </motion.div>
      </div>
    </div>
  );
}
