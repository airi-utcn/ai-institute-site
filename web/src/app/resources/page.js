import { pageMetadata } from "@/lib/metadata";
import ResourcesClient from "./resourcesClient";
import { getResources, transformResourceData, getSingleType } from "@/lib/strapi";
import { getLocale } from "@/lib/locale";

export async function generateMetadata() {
  const locale = await getLocale();
  const resPage = await getSingleType("resources-page", locale);

  return pageMetadata({
    title: resPage?.title || "Resources",
    description: resPage?.subtitle || "Explore tools, resources, APIs, and learning materials curated by the Artificial Intelligence Research Institute.",
    path: '/resources',
    locale,
  });
}

export default async function ResourcesPage() {
  const locale = await getLocale();

  const [strapiResources, pageData] = await Promise.all([
    getResources({ locale }),
    getSingleType("resources-page", locale),
  ]);

  const resources = transformResourceData(strapiResources);

  return <ResourcesClient resources={resources} pageData={pageData} />;
}
