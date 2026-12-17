import { pageMetadata } from "@/lib/metadata";
import FallbackDisclaimer from "@/components/FallbackDisclaimer";
import { cookies } from "next/headers";
import { getSingleType } from "@/lib/strapi";
import KnowledgeGraphView from "@/components/knowledge-graph/KnowledgeGraphView";
import { getGraphUi } from "@/lib/knowledge-graph/ui";
import { parseGraphQuery } from "@/lib/knowledge-graph/query";

export async function generateMetadata() {
  const cookieStore = await cookies();
  const locale = cookieStore.get("NEXT_LOCALE")?.value || "en";
  const search = await getSingleType("search-page", locale);
  const ui = getGraphUi(locale);

  return pageMetadata({
    title: search?.graphTitle || ui.title,
    description: ui.subtitle,
    path: "/search/knowledge-graph",
    locale,
  });
}

function toSearchParams(params = {}) {
  const searchParams = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (Array.isArray(value)) {
      value.forEach((entry) => {
        if (entry !== undefined && entry !== null) searchParams.append(key, entry);
      });
      return;
    }
    if (value !== undefined && value !== null) searchParams.set(key, value);
  });
  return searchParams;
}

export default async function KnowledgeGraphPage({ searchParams }) {
  const cookieStore = await cookies();
  const locale = cookieStore.get("NEXT_LOCALE")?.value || "en";
  const params = await searchParams;
  const options = parseGraphQuery(toSearchParams(params));

  const searchData = await getSingleType("search-page", locale);
  const ui = getGraphUi(locale);

  const help = {
    label: searchData?.graphHelpLabel,
    title: searchData?.graphHelpTitle,
    body: searchData?.graphHelpBody,
  };

  return (
    <>
      <FallbackDisclaimer isFallback={searchData?._isFallback} />
      <div className="page-container">
        <div className="content-wrapper content-padding">
          <KnowledgeGraphView
            initialQuery={options}
            title={searchData?.graphTitle || ui.title}
            subtitle={ui.subtitle}
            help={help}
          />
        </div>
      </div>
    </>
  );
}
