"use client";

import Link from "next/link";
import {
  FaArrowLeft,
  FaCalendar,
  FaExternalLinkAlt,
  FaLinkedin,
  FaTag,
} from "react-icons/fa";
import { useLocale } from "@/context/LocaleContext";
import { formatMonthDayYear } from "@/lib/formatDate";
import { hasNewsLink } from "@/lib/articles";
import RichMarkdown from "@/components/shared/RichMarkdown";
import GallerySlideshow from "@/components/shared/GallerySlideshow";
import DynamicZone from "@/components/shared/DynamicZone";
import NewsShareBar from "@/components/news/NewsShareBar";
import HeroHeader from "@/components/shared/HeroHeader";
import PersonChip from "@/components/shared/PersonChip";
import BackLink from "@/components/BackLink";

function capitalizeCategory(value) {
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : "Other";
}

/**
 * Shared article detail layout for news and awards.
 */
export default function ArticleDetail({
  article,
  pageData,
  shareUrl,
  variant = "news",
}) {
  const locale = useLocale();
  const isNews = variant === "news";

  const tr = (key, fallback) => {
    const map = {
      back: isNews
        ? pageData?.articleBackToNews || "Back to News"
        : pageData?.awardsBackToAwards || "Back to Awards",
      readOnLinkedIn:
        pageData?.articleReadOnLinkedIn || "Read on LinkedIn",
      gallery: pageData?.articleGallery || "Gallery",
      tags: pageData?.articleTags || "Tags",
      relatedProjects:
        pageData?.articleRelatedProjects || "Related Projects",
      featuredPeople:
        pageData?.articleFeaturedPeople || "Featured People",
      relatedDepartments:
        pageData?.articleRelatedDepartments || "Related Departments",
    };
    return map[key] || fallback;
  };

  const getCategoryLabel = (value) => {
    if (isNews && value === "career") {
      return pageData?.categoryCareer || "Career Opportunities";
    }
    return capitalizeCategory(value);
  };

  const formatDate = (value) => formatMonthDayYear(value, { locale });
  const backHref = isNews ? "/news&events/news" : "/news&events/awards";

  const bodyBlocks = Array.isArray(article?.body) ? article.body : [];
  const gallery = Array.isArray(article?.gallery) ? article.gallery : [];
  const tags = Array.isArray(article?.tags) ? article.tags : [];
  const relatedProjects = Array.isArray(article?.relatedProjects)
    ? article.relatedProjects
    : [];
  const relatedDepartments = Array.isArray(article?.relatedDepartments)
    ? article.relatedDepartments
    : [];
  const featuredPeople = Array.isArray(article?.featuredPeople)
    ? article.featuredPeople
    : [];

  const markdownClassName =
    "prose prose-lg prose-blue dark:prose-invert max-w-none text-gray-700 dark:text-gray-300";

  return (
    <div className="min-h-screen bg-white dark:bg-[#0a0a0a]">
      <HeroHeader
        image={article.image}
        srcSet={article.imageSrcSet}
        focalPoint={article.focalPoint}
        width={article.imageWidth}
        height={article.imageHeight}
        priority
        className="pt-8 pb-10 md:pt-12 md:pb-14"
        contentClassName="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8"
      >
        <BackLink
          href={backHref}
          className="mb-6 inline-flex items-center gap-2 text-sm font-medium text-blue-600 hover:underline dark:text-blue-400 print:hidden"
        >
          <FaArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          {tr("back")}
        </BackLink>

        <header className="mb-8">
          <div className="mb-4 flex flex-wrap items-center gap-3">
            {article.category && (
              <span className="rounded-full bg-blue-100 px-3 py-1 text-xs font-semibold text-blue-800 dark:bg-blue-900/40 dark:text-blue-300">
                {getCategoryLabel(article.category)}
              </span>
            )}
            {article.date && (
              <span className="inline-flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
                <FaCalendar className="h-3 w-3" aria-hidden="true" />
                {formatDate(article.date)}
              </span>
            )}
          </div>

          <h1 className="mb-4 text-3xl font-extrabold leading-tight tracking-tight text-gray-900 sm:text-4xl lg:text-5xl dark:text-white">
            {article.title}
          </h1>

          {article.author?.name && (
            <div className="border-t border-gray-100 pt-2 dark:border-gray-800">
              <PersonChip person={article.author} namePrefix="By" />
            </div>
          )}

          {article.summary && (
            <p className="mt-6 text-xl font-light leading-relaxed text-gray-600 dark:text-gray-300">
              {article.summary}
            </p>
          )}

          <div className="mt-4 flex flex-wrap gap-3 print:hidden">
            {hasNewsLink(article.linkUrl) && (
              <a
                href={article.linkUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700"
              >
                <span>Read Original Article</span>
                <FaExternalLinkAlt className="h-3 w-3" aria-hidden="true" />
              </a>
            )}
            {hasNewsLink(article.linkedinPost) && (
              <a
                href={article.linkedinPost}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-lg bg-[#0077b5] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#006396]"
              >
                <FaLinkedin className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{tr("readOnLinkedIn")}</span>
                <FaExternalLinkAlt className="h-3 w-3" aria-hidden="true" />
              </a>
            )}
          </div>
        </header>
      </HeroHeader>

      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 md:py-12 lg:px-8">
        {isNews && <NewsShareBar article={article} shareUrl={shareUrl} />}

        {bodyBlocks.length > 0 ? (
          <div className="my-8">
            <DynamicZone blocks={bodyBlocks} />
          </div>
        ) : (
          article.content && (
            <div className="my-8">
              <RichMarkdown
                content={article.content}
                className={markdownClassName}
              />
            </div>
          )
        )}

        {gallery.length > 0 && (
          <section className="my-12 border-t border-gray-200 pt-8 dark:border-gray-800">
            <h2 className="mb-6 text-2xl font-bold text-gray-900 dark:text-white">
              {tr("gallery")}
            </h2>
            <GallerySlideshow images={gallery} />
          </section>
        )}

        {tags.length > 0 && (
          <div className="my-8 flex flex-wrap items-center gap-2 border-t border-gray-100 pt-6 dark:border-gray-800">
            <FaTag className="h-3.5 w-3.5 text-gray-400" aria-hidden="true" />
            <span className="text-sm font-medium text-gray-500 dark:text-gray-400">
              {tr("tags")}
            </span>
            {tags.map((tag) => (
              <span
                key={tag}
                className="rounded-full bg-gray-100 px-3 py-1 text-xs font-medium text-gray-700 dark:bg-gray-800 dark:text-gray-300"
              >
                {tag}
              </span>
            ))}
          </div>
        )}

        {relatedProjects.length > 0 && (
          <section className="my-8 border-t border-gray-100 pt-6 dark:border-gray-800">
            <h2 className="mb-4 text-lg font-bold text-gray-900 dark:text-white">
              {tr("relatedProjects")}
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {relatedProjects.map((project) => {
                const projectTitle =
                  typeof project === "string"
                    ? project
                    : project.title || project.name;
                const projectSlug =
                  typeof project === "object" ? project.slug : null;

                return projectSlug ? (
                  <Link
                    key={projectSlug}
                    href={`/research/projects/${encodeURIComponent(projectSlug)}`}
                    className="group block rounded-xl border border-gray-200 p-4 transition-colors hover:border-blue-500 dark:border-gray-800 dark:hover:border-blue-500"
                  >
                    <div className="font-semibold text-gray-900 transition-colors group-hover:text-blue-600 dark:text-white">
                      {projectTitle}
                    </div>
                  </Link>
                ) : (
                  <div
                    key={projectTitle}
                    className="rounded-xl border border-gray-200 p-4 dark:border-gray-800"
                  >
                    <div className="font-semibold text-gray-900 dark:text-white">
                      {projectTitle}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {featuredPeople.length > 0 && (
          <section className="my-8 border-t border-gray-100 pt-6 dark:border-gray-800">
            <h2 className="mb-4 text-lg font-bold text-gray-900 dark:text-white">
              {tr("featuredPeople")}
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {featuredPeople.map((person, index) => {
                const normalized =
                  typeof person === "string" ? { name: person } : person;

                return (
                  <div
                    key={normalized.slug || normalized.name || index}
                    className="rounded-xl border border-gray-200 transition-colors hover:border-blue-500 dark:border-gray-800 dark:hover:border-blue-500"
                  >
                    <PersonChip person={normalized} />
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {relatedDepartments.length > 0 && (
          <section className="my-8 border-t border-gray-100 pt-6 dark:border-gray-800">
            <h2 className="mb-4 text-lg font-bold text-gray-900 dark:text-white">
              {tr("relatedDepartments")}
            </h2>
            <div className="flex flex-wrap gap-2">
              {relatedDepartments.map((dept) => (
                <span
                  key={typeof dept === "string" ? dept : dept.name}
                  className="rounded-lg bg-gray-100 px-3 py-1.5 text-sm font-medium text-gray-700 dark:bg-gray-800 dark:text-gray-300"
                >
                  {typeof dept === "string" ? dept : dept.name}
                </span>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
