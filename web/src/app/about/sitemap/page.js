import { pageMetadata } from "@/lib/metadata";
import { cookies } from "next/headers";
import { getSingleType } from "@/lib/strapi";
import Client from "./Client";

export async function generateMetadata() {
  const cookieStore = await cookies();
  const locale = cookieStore.get("NEXT_LOCALE")?.value || "en";
  const about = await getSingleType("about-page", locale);

  return pageMetadata({
    title: about?.sitemapTitle || "Sitemap",
    description: "Overview of all pages and sections of the AIRi website.",
    path: '/about/sitemap',
    locale,
  });
}

export default async function Page() {
  const cookieStore = await cookies();
  const locale = cookieStore.get("NEXT_LOCALE")?.value || "en";
  const about = await getSingleType("about-page", locale);

  return <Client aboutData={about} />;
}
