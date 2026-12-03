import { canonical } from "@/lib/metadata";
import CatalogNotice from "@/components/CatalogNotice";
import { cookies } from "next/headers";
import Link from "next/link";
import { getPublicationFacets, getPublicationPage, getSingleType } from "@/lib/strapi";
import {
  buildPublicationHref,
  hasPublicationFilters,
  parsePublicationQuery,
} from "@/lib/publicationQuery";
import PublicationsList from "./PublicationsList";
import PublicationsPagination from "./PublicationsPagination";
import PublicationsToolbar from "./PublicationsToolbar";

const FALLBACK_SUBTITLE =
  "Explore our research publications across top venues and journals.";

export async function generateMetadata({ searchParams }) {
  const params = await searchParams;
  const filters = parsePublicationQuery(params);
  const cookieStore = await cookies();
  const locale = cookieStore.get("NEXT_LOCALE")?.value || "en";
  const pageData = await getSingleType("research-page", locale);

  return {
    title: pageData?.publicationsTitle || "Publications",
    description: pageData?.publicationsSubtitle || FALLBACK_SUBTITLE,
    alternates: canonical("/research/publications"),
    robots:
      hasPublicationFilters(filters) || filters.page > 1
        ? { index: false, follow: true }
        : undefined,
  };
}

export default async function PublicationPage({ searchParams }) {
  const params = await searchParams;
  const filters = parsePublicationQuery(params);
  const cookieStore = await cookies();
  const locale = cookieStore.get("NEXT_LOCALE")?.value || "en";

  const [result, facets, pageData] = await Promise.all([
    getPublicationPage({
      locale,
      page: filters.page,
      sort: filters.sort,
      filters,
    }),
    getPublicationFacets(locale),
    getSingleType("research-page", locale),
  ]);

  const title = pageData?.publicationsTitle || "Publications";
  const subtitle = pageData?.publicationsSubtitle || FALLBACK_SUBTITLE;
  const hasFilters = hasPublicationFilters(filters);
  const isEmpty = !result.errorStatus && result.total === 0;

  return (
    <div className="page-container">
      <div className="content-wrapper content-padding">
        <header className="page-header">
          <h1 className="page-header-title">{title}</h1>
          <p className="page-header-subtitle">{subtitle}</p>
        </header>

        <div className="mb-8 flex justify-center">
          <Link
            href="/research/paper-graph"
            className="inline-flex items-center gap-3 rounded-full px-6 py-3 text-sm font-medium text-white shadow-lg shadow-primary-900/20 transition-all hover:-translate-y-0.5 hover:shadow-primary-900/40"
            style={{
              background: "linear-gradient(135deg, #1e3a8a 0%, #312e81 100%)",
              border: "1px solid rgba(255,255,255,0.1)",
            }}
          >
            <svg
              className="h-5 w-5 text-indigo-300"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M14 10l-2 1m0 0l-2-1m2 1v2.5M20 7l-2 1m2-1l-2-1m2 1v2.5M14 4l-2-1-2 1M4 7l2-1M4 7l2 1M4 7v2.5M12 21l-2-1m2 1l2-1m-2 1v-2.5M6 18l-2-1v-2.5M18 18l2-1v-2.5"
              />
            </svg>
            <span>{pageData?.publicationsGraphButton || "Explore Output Graph"}</span>
          </Link>
        </div>

        <CatalogNotice className="mb-6" />

        <PublicationsToolbar
          filters={filters}
          facets={facets}
          pageData={pageData}
          total={result.total}
        />

        {result.errorStatus ? (
          <section className="card p-8 text-center" role="alert">
            <h2 className="heading-3">
              {pageData?.publicationsTitle || "Publications"}
            </h2>
            <p className="text-muted mt-2">
              {pageData?.publicationsLoadError ||
                "Could not load publications right now. Please try again."}
            </p>
            <Link
              href={buildPublicationHref(filters)}
              className="btn btn-primary mt-5 inline-flex"
            >
              {pageData?.publicationsRetry || "Try again"}
            </Link>
          </section>
        ) : isEmpty ? (
          <section className="card p-10 text-center">
            <h2 className="heading-3">
              {pageData?.publicationsNoResultsTitle || "No publications found"}
            </h2>
            <p className="text-muted mx-auto mt-2 max-w-xl">
              {pageData?.publicationsEmptyState ||
                "No publications found matching your criteria."}
            </p>
            {hasFilters && (
              <Link
                href="/research/publications"
                className="btn btn-primary mt-5 inline-flex"
              >
                {pageData?.publicationsClearFilters || "Clear filters"}
              </Link>
            )}
          </section>
        ) : (
          <>
            <PublicationsList
              items={result.items}
              total={result.total}
              page={result.page}
              pageSize={result.pageSize}
              filters={filters}
              pageData={pageData}
            />
            <PublicationsPagination
              filters={filters}
              page={result.page}
              pageCount={result.pageCount}
              pageData={pageData}
            />
          </>
        )}
      </div>
    </div>
  );
}
