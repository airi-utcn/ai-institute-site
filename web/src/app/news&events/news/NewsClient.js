"use client";

import { FaNewspaper } from "react-icons/fa";
import ArticleCatalog from "@/components/articles/ArticleCatalog";

export default function NewsClient({ newsItems = [], pageData }) {
  const labels = {
    title: pageData?.newsTitle || "News & Stories",
    subtitle:
      pageData?.newsSubtitle ||
      "Updates, breakthroughs, and community highlights from the Artificial Intelligence Research Institute.",
    searchLabel: pageData?.newsSearchLabel || "Search stories",
    searchPlaceholder:
      pageData?.newsSearchPlaceholder || "Search by keyword, author, or tag...",
    items: pageData?.newsStories || "stories",
    spotlight: pageData?.newsSpotlight || "Spotlight Story",
    noSummary: pageData?.newsNoSummary || "No summary provided.",
    viewArticle:
      pageData?.newsViewArticle ||
      pageData?.newsReadMore ||
      "Read full article",
    readStory: pageData?.newsReadStory || "Read full story",
    openArticle: pageData?.newsOpenArticle || "Open Article",
    emptyState:
      pageData?.newsEmptyState || "No news found matching your criteria.",
    noImage: pageData?.newsNoImage || "No image available",
    goToArchive: "View News Archive",
    clearSearch: "Clear search",
  };

  const categoryLabels = {
    announcement: pageData?.categoryAnnouncement || "Announcement",
    career: pageData?.categoryCareer || "Career Opportunities",
    award: pageData?.categoryAward || "Award",
  };

  return (
    <ArticleCatalog
      items={newsItems}
      pageData={pageData}
      config={{
        basePath: "/news&events/news",
        accent: "blue",
        icon: FaNewspaper,
        labels,
        categoryLabels,
        displayLimit: 16,
        heroShowCategory: true,
        showCategoryBadge: true,
        archiveHref: "/news&events/news/archive",
      }}
    />
  );
}
