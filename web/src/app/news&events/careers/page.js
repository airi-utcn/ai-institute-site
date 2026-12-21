import { pageMetadata } from "@/lib/metadata";
import CareerClient from "./careerClient";
import { getNewsArticles, getSingleType, transformNewsData } from "@/lib/strapi";
import { getLocale } from "@/lib/locale";

export async function generateMetadata() {
  const locale = await getLocale();
  const careersPage = await getSingleType("careers-page", locale);

  return pageMetadata({
    title: careersPage?.careersTitle || "Careers & Job Opportunities",
    description: careersPage?.careersSubtitle || "Open positions and career opportunities at the Artificial Intelligence Research Institute.",
    path: '/news&events/careers',
    locale,
  });
}

export default async function CareerPage() {
  const locale = await getLocale();
  const [pageData, articles] = await Promise.all([
    getSingleType("careers-page", locale),
    getNewsArticles({ locale, filters: { category: { $eq: "career" } }, includeApplicationDetails: true }),
  ]);
  const careerNews = transformNewsData(articles).filter((article) => article.slug);

  return <CareerClient pageData={pageData} careerNews={careerNews} locale={locale} />;
}
