import { pageMetadata } from "@/lib/metadata";
import { getSingleType, getLeadershipTeams } from "@/lib/strapi";
import FallbackDisclaimer from "@/components/FallbackDisclaimer";
import Client from "./Client";
import { getLocale } from "@/lib/locale";

export async function generateMetadata() {
  const locale = await getLocale();
  const about = await getSingleType("about-page", locale);

  return pageMetadata({
    title: about?.leadershipTitle || "Leadership & Governance",
    description:
      about?.leadershipDescription ||
      "Leadership board, executive committee, and governance structure of the Artificial Intelligence Research Institute at UTCN.",
    path: '/about/leadership',
    locale,
  });
}

export default async function LeadershipPage() {
  const locale = await getLocale();
  const [about, teams] = await Promise.all([
    getSingleType("about-page", locale),
    getLeadershipTeams(),
  ]);

  return (
    <>
      <FallbackDisclaimer isFallback={about?._isFallback} />
      <Client aboutData={about} teams={teams} />
    </>
  );
}
