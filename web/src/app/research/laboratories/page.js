import { pageMetadata } from "@/lib/metadata";
import { getLaboratories, getSingleType, transformLaboratoryData } from "@/lib/strapi";
import LaboratoriesClient from "./LaboratoriesClient";
import { getLocale } from "@/lib/locale";

export async function generateMetadata() {
  const locale = await getLocale();
  try {
    const pageData = await getSingleType("laboratories-page", locale);
    return pageMetadata({
      title: pageData?.title || "Laboratories & Spaces",
      description: pageData?.subtitle || "State-of-the-art research laboratories and sponsored spaces at the Artificial Intelligence Research Institute.",
      path: '/research/laboratories',
      locale,
    });
  } catch {
    return pageMetadata({
      title: "Laboratories & Spaces",
      description: "State-of-the-art research laboratories and sponsored spaces at AIRI.",
      path: '/research/laboratories',
      locale,
    });
  }
}

export default async function LaboratoriesPage() {
  const locale = await getLocale();

  const [strapiLabs, pageData] = await Promise.all([
    getLaboratories({ locale }),
    getSingleType("laboratories-page", locale),
  ]);

  const laboratories = transformLaboratoryData(strapiLabs);

  return (
    <LaboratoriesClient laboratories={laboratories} pageData={pageData} />
  );
}
