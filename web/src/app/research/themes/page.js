import { cookies } from "next/headers";
import { cache } from "react";
import { canonical } from "@/lib/metadata";
import { getResearchThemes, getSingleType } from "@/lib/strapi";
import ThemesClient from "./themesClient";

const DEFAULT_THEMES_COPY = {
  themesTitle: "Research Themes",
  themesSubtitle: "Explore the core research themes and focus areas of the AI Research Institute at UTCN.",
  themesBasicResearchTitle: "Basic Research",
  themesAppliedResearchTitle: "Applied Research",
  themesUncategorizedTitle: "Themes awaiting categorization",
  themesEmptyCategoryMessage: "No themes have been published in this category yet.",
  themesViewProjectsLabel: "View Projects",
  themesViewPublicationsLabel: "View Publications",
};

const getThemesCopy = cache(async (locale) => {
  const pageData = await getSingleType("research-page", locale);
  const defaultFields = Object.entries(DEFAULT_THEMES_COPY);
  const needsEnglish = locale !== "en" && !pageData?._isFallback
    && defaultFields.some(([field]) => !pageData?.[field]?.trim());
  const englishPage = needsEnglish ? await getSingleType("research-page", "en") : null;

  return Object.fromEntries(defaultFields.map(([field, fallback]) => [
    field,
    pageData?.[field]?.trim() || englishPage?.[field]?.trim() || fallback,
  ]));
});

export async function generateMetadata() {
  const locale = (await cookies()).get("NEXT_LOCALE")?.value || "en";
  const copy = await getThemesCopy(locale);

  return {
    title: copy.themesTitle,
    description: copy.themesSubtitle,
    alternates: canonical("/research/themes"),
  };
}

export default async function ThemesPage() {
  const cookieStore = await cookies();
  const locale = cookieStore.get("NEXT_LOCALE")?.value || "en";

  const [themes, copy] = await Promise.all([
    getResearchThemes({ locale }),
    getThemesCopy(locale),
  ]);

  const normalizedThemes = Array.isArray(themes)
    ? themes.map((entry) => {
        const attributes = entry?.attributes ?? entry ?? {};
        return {
          name: attributes.name || "",
          slug: attributes.slug || "",
          summary: attributes.summary || "",
          color: attributes.color || "",
          category: attributes.category || "",
        };
      })
    : [];

  return <ThemesClient themes={normalizedThemes} copy={copy} />;
}
