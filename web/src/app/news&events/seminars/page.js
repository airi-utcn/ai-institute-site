import { pageMetadata } from "@/lib/metadata";
import SeminarsClient from "./seminarsClient";
import { getSeminars, transformSeminarData, getSingleType } from "@/lib/strapi";
import { getLocale } from "@/lib/locale";

export async function generateMetadata() {
  const locale = await getLocale();
  const seminarsPage = await getSingleType("seminars-page", locale);

  return pageMetadata({
    title: seminarsPage?.seminarsTitle || "Seminars",
    description: seminarsPage?.seminarsSubtitle || "Research seminars and talks hosted by AIRi at the Technical University of Cluj-Napoca.",
    path: '/news&events/seminars',
    locale,
  });
}

export default async function SeminarsPage() {
  const locale = await getLocale();

  const [seminarsData, pageData] = await Promise.all([
    getSeminars({ locale }),
    getSingleType("seminars-page", locale),
  ]);

  const seminars = transformSeminarData(seminarsData);
  return <SeminarsClient seminars={seminars} pageData={pageData} />;
}
