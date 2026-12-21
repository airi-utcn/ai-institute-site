import { pageMetadata } from "@/lib/metadata";
import { getSingleType } from "@/lib/strapi";
import Client from "./Client";
import { getLocale } from "@/lib/locale";

export async function generateMetadata() {
  const locale = await getLocale();
  const about = await getSingleType("about-page", locale);

  return pageMetadata({
    title: about?.virtualTourTitle || "Virtual Tour",
    description:
      about?.virtualTourLead ||
      "Take a 3D virtual tour of AIRi's facilities at the Technical University of Cluj-Napoca.",
    path: '/about/virtual-tour',
    locale,
  });
}

export default async function Page() {
  const locale = await getLocale();
  const about = await getSingleType("about-page", locale);

  return <Client aboutData={about} />;
}
