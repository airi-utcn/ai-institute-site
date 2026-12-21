import { pageMetadata } from "@/lib/metadata";
export const metadata = pageMetadata({
  title: "News Archive",
  description: "Browse older news and announcements from AIRi.",
  path: '/news&events/news/archive',
});

import ArchiveClient from "./ArchiveClient";
import { getNewsArticles, transformNewsData, getSingleType } from "@/lib/strapi";

import { getLocale } from "@/lib/locale";

export default async function ArchivePage() {
  const locale = await getLocale();
  const pageData = await getSingleType("news-page", locale);
  const news = await getNewsArticles({ filters: { category: { $ne: "award" } } });
  const newsItems = transformNewsData(news);

  // As per the requirement, we want the older news here.
  // The first 15 (DISPLAY_LIMIT) are shown on the main page.
  // We can pass the whole array, or split it.
  const archiveItems = newsItems.slice(16);
  // To be perfectly aligned with main page, we used allGridItems.slice(0, 14) + 1 hero = 15. So we skip 15.

  return <ArchiveClient newsItems={archiveItems} pageData={pageData} />;
}
