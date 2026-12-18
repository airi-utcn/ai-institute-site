"use client";

import { FaTrophy } from "react-icons/fa";
import ArticleCatalog from "@/components/articles/ArticleCatalog";

export default function AwardsClient({ awardsItems = [], pageData }) {
  const labels = {
    title: pageData?.awardsTitle || "Awards",
    subtitle:
      pageData?.awardsSubtitle ||
      "Recognizing excellence, impactful contributions, and research achievements across the Artificial Intelligence Research Institute.",
    searchLabel: pageData?.awardsSearchLabel || "Search awards",
    searchPlaceholder:
      pageData?.awardsSearchPlaceholder ||
      "Search by keyword, recipient, or tag...",
    items: pageData?.awardsStories || "awards",
    viewArticle: pageData?.awardsViewArticle || "Read full article",
    readStory: pageData?.awardsReadStory || "Read full story",
    emptyState:
      pageData?.awardsEmptyState || "No awards found matching your criteria.",
    noImage: pageData?.awardsNoImage || "No image available",
    clearSearch: "Clear search",
  };

  return (
    <ArticleCatalog
      items={awardsItems}
      pageData={pageData}
      config={{
        basePath: "/news&events/awards",
        accent: "amber",
        icon: FaTrophy,
        labels,
        headerBadge: pageData?.newsLatest || "Latest from AIRi",
        showCount: true,
        heroShowCategory: false,
        showCategoryBadge: false,
      }}
    />
  );
}
