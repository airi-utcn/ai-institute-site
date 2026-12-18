import { pageMetadata } from "@/lib/metadata";
import NewsClient from "./NewsClient";
import { getNewsArticles, transformNewsData, getSingleType } from "@/lib/strapi";
import { getLocale } from "@/lib/locale";

export async function generateMetadata() {
  const locale = await getLocale();
  const newsPage = await getSingleType("news-page", locale);

  return pageMetadata({
    title: newsPage?.title || "News",
    description: newsPage?.subtitle || "Latest news and announcements from AIRi at the Technical University of Cluj-Napoca.",
    path: '/news&events/news',
    locale,
  });
}

export default async function NewsPage() {
  const locale = await getLocale();

  const [news, pageData] = await Promise.all([
    getNewsArticles({ locale, filters: { category: { $ne: "award" } } }),
    getSingleType("news-page", locale),
  ]);

  const newsItems = transformNewsData(news);
  return <NewsClient newsItems={newsItems} pageData={pageData} />;
}
