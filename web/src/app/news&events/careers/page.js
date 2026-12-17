import { pageMetadata } from "@/lib/metadata";
import { cookies } from "next/headers";
import CareerClient from "./careerClient";
import { getNewsArticles, getSingleType, transformNewsData } from "@/lib/strapi";

export async function generateMetadata() {
  const cookieStore = await cookies();
  const locale = cookieStore.get("NEXT_LOCALE")?.value || "en";
  const careersPage = await getSingleType("careers-page", locale);

  return pageMetadata({
    title: careersPage?.careersTitle || "Careers & Job Opportunities",
    description: careersPage?.careersSubtitle || "Open positions and career opportunities at the Artificial Intelligence Research Institute.",
    path: '/news&events/careers',
    locale,
  });
}

export default async function CareerPage() {
  const cookieStore = await cookies();
  const locale = cookieStore.get("NEXT_LOCALE")?.value || "en";
  const [pageData, articles] = await Promise.all([
    getSingleType("careers-page", locale),
    getNewsArticles({ locale, filters: { category: { $eq: "career" } }, includeApplicationDetails: true }),
  ]);
  const careerNews = transformNewsData(articles).filter((article) => article.slug);

  return <CareerClient pageData={pageData} careerNews={careerNews} locale={locale} />;
}
