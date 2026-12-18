import { pageMetadata } from "@/lib/metadata";
import { getSingleType } from "@/lib/strapi";
import Client from "./Client";
import { getLocale } from "@/lib/locale";

export async function generateMetadata() {
  const locale = await getLocale();
  const about = await getSingleType("about-page", locale);

  return pageMetadata({
    title: about?.sitemapTitle || "Sitemap",
    description: "Overview of all pages and sections of the AIRi website.",
    path: '/about/sitemap',
    locale,
  });
}

export default async function Page() {
  const locale = await getLocale();
  const about = await getSingleType("about-page", locale);

  return <Client aboutData={about} locale={locale} />;
}
