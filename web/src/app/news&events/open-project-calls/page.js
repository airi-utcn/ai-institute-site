import { pageMetadata } from "@/lib/metadata";
import OpenProjectsCallsClient from "./openProjectsCallsClient";
import { getSingleType } from "@/lib/strapi";
import { getLocale } from "@/lib/locale";

export async function generateMetadata() {
  const locale = await getLocale();
  const openCallsPage = await getSingleType("open-calls-page", locale);

  return pageMetadata({
    title: openCallsPage?.openCallsTitle || "Open Project Calls",
    description: openCallsPage?.openCallsSubtitle || "Open calls for research projects and funding opportunities at AIRi.",
    path: '/news&events/open-project-calls',
    locale,
  });
}

export default async function OpenProjectsCallsPage() {
  const locale = await getLocale();
  const pageData = await getSingleType("open-calls-page", locale);

  return <OpenProjectsCallsClient pageData={pageData} />;
}
