import { canonical } from "@/lib/metadata";
export const metadata = {
  title: "Publications",
  description: "Scientific publications, journal articles, and conference papers from AIRi researchers.",
  alternates: canonical('/research/publications'),
};

import { cookies } from "next/headers";
import { getPublications, getStaff, getSingleType, transformPublicationListData, transformStaffData } from "@/lib/strapi";
import PublicationsClient from "./publicationsClient";

export default async function PublicationPage() {
  const cookieStore = await cookies();
  const locale = cookieStore.get("NEXT_LOCALE")?.value || "en";

  const [pubsData, staffData, pageData] = await Promise.all([
    getPublications({ locale }),
    getStaff(),
    getSingleType("research-page", locale),
  ]);

  const publications = transformPublicationListData(pubsData);
  // The listing only needs slug→display-name lookups for its author filter.
  const staff = transformStaffData(staffData).map(({ slug, name }) => ({ slug, name }));

  return <PublicationsClient publications={publications} staff={staff} pageData={pageData} />;
}
