import { pageMetadata } from "@/lib/metadata";
import { getSingleType } from "@/lib/strapi";
import Client from "./Client";
import { getLocale } from "@/lib/locale";

export async function generateMetadata() {
  const locale = await getLocale();
  const about = await getSingleType("about-page", locale);

  return pageMetadata({
    title: about?.guidelinesTitle || "Guidelines – Onboarding",
    description: "Onboarding guidelines and resources for new members of AIRi at UTCN.",
    path: '/about/guidelines',
    locale,
  });
}

export default async function GuidelinesPage() {
  const locale = await getLocale();
  const about = await getSingleType("about-page", locale);

  return <Client aboutData={about} />;
}
