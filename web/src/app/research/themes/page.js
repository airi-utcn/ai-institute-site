import { cookies } from "next/headers";
import { cache } from "react";
import { pageMetadata } from "@/lib/metadata";
import { getResearchThemes, getSingleType } from "@/lib/strapi";
import ThemesClient from "./themesClient";
import { resolveThemesCopy } from "./themesCopy";

const getThemesCopy = cache(async (locale) => {
  const pageData = await getSingleType("research-page", locale);
  return resolveThemesCopy(locale, pageData);
});

export async function generateMetadata() {
  const locale = (await cookies()).get("NEXT_LOCALE")?.value || "en";
  const copy = await getThemesCopy(locale);

  return pageMetadata({
    title: copy.themesTitle,
    description: copy.themesSubtitle,
    path: "/research/themes",
    locale,
  });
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
