import { canonical } from "@/lib/metadata";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import FallbackDisclaimer from "@/components/FallbackDisclaimer";
import {
  getLaboratories,
  getLaboratoryBySlug,
  getLaboratoryResults,
  getLaboratoryTeams,
  getPublications,
  transformLaboratoryData,
  transformPublicationData,
  transformResultData,
  transformTeamData,
  getSingleType,
} from "@/lib/strapi";
import LaboratoryDetailClient from "./LaboratoryDetailClient";
import { JsonLd, laboratoryJsonLd } from "@/lib/jsonld";

export async function generateStaticParams() {
  try {
    const labs = await getLaboratories();
    return (labs || [])
      .filter((l) => l?.slug)
      .map((l) => ({ slug: l.slug }));
  } catch {
    return [];
  }
}

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const cookieStore = await cookies();
  const locale = cookieStore.get("NEXT_LOCALE")?.value || "en";
  try {
    const labData = await getLaboratoryBySlug(slug, locale);
    if (!labData) return { title: "Laboratory Details" };
    const lab = transformLaboratoryData([labData])[0];
    return {
      title: lab?.title || "Laboratory Details",
      description: lab?.summary?.slice(0, 160) || "Laboratory details and facilities at AIRI.",
      alternates: canonical(`/research/laboratories/${encodeURIComponent(slug)}`),
    };
  } catch {
    return { title: "Laboratory Details", alternates: canonical(`/research/laboratories/${encodeURIComponent(slug)}`) };
  }
}

export default async function LaboratoryPage({ params, searchParams }) {
  const [{ slug }, { tab }] = await Promise.all([params, searchParams]);
  const cookieStore = await cookies();
  const locale = cookieStore.get("NEXT_LOCALE")?.value || "en";

  const [labData, teamsData, publicationsData, resultsData, pageData, searchData] = await Promise.all([
    getLaboratoryBySlug(slug, locale),
    getLaboratoryTeams(slug),
    getPublications({ laboratorySlug: slug, locale }),
    getLaboratoryResults(slug, locale),
    getSingleType("laboratories-page", locale),
    getSingleType("search-page", locale),
  ]);

  if (!labData) {
    notFound();
  }

  const lab = transformLaboratoryData([labData])[0];
  const teams = transformTeamData(teamsData).filter((team) => !team.isArchived);
  const publications = transformPublicationData(publicationsData);
  const results = transformResultData(resultsData).filter((result) => result.slug);

  const graphHelp = {
    label: searchData?.graphHelpLabel,
    title: searchData?.graphHelpTitle,
    body: searchData?.graphHelpBody,
  };

  return (
    <>
      <FallbackDisclaimer isFallback={lab._isFallback || pageData?._isFallback || searchData?._isFallback} />
      {typeof laboratoryJsonLd === "function" && (
        <JsonLd data={laboratoryJsonLd(lab)} />
      )}
      <LaboratoryDetailClient
        lab={lab}
        pageData={pageData}
        teams={teams}
        publications={publications}
        results={results}
        graphHelp={graphHelp}
        initialTab={tab === "results" ? "results" : "overview"}
      />
    </>
  );
}
