import { pageMetadata } from "@/lib/metadata";
import AwardsClient from "./awardsClient";
import { getSingleType, getNewsArticles, transformNewsData } from "@/lib/strapi";
import { getLocale } from "@/lib/locale";

export async function generateMetadata() {
  const locale = await getLocale();
  const awardsPage = await getSingleType("awards-page", locale);

  return pageMetadata({
    title: awardsPage?.awardsTitle || "Awards",
    description: awardsPage?.awardsSubtitle || "Awards and recognitions received by AIRi researchers and teams at UTCN.",
    path: '/news&events/awards',
    locale,
  });
}

export default async function AwardsPage() {
  const locale = await getLocale();

  const [awards, pageData] = await Promise.all([
    getNewsArticles({ locale, filters: { category: { $eq: "award" } } }),
    getSingleType("awards-page", locale),
  ]);

  const awardsItems = transformNewsData(awards);
  
  return <AwardsClient awardsItems={awardsItems} pageData={pageData} />;
}
