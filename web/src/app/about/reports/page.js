import { pageMetadata } from "@/lib/metadata";
import { getSingleType } from "@/lib/strapi";
import Client from "./Client";
import { getLocale } from "@/lib/locale";

export async function generateMetadata() {
  const locale = await getLocale();
  const about = await getSingleType("about-page", locale);

  return pageMetadata({
    title: about?.reportsTitle || "Reports",
    description: "Annual reports and research summaries from the Artificial Intelligence Research Institute at UTCN.",
    path: '/about/reports',
    locale,
  });
}

export default async function Page() {
  const locale = await getLocale();
  const about = await getSingleType("about-page", locale);

  return <Client aboutData={about} />;
}
