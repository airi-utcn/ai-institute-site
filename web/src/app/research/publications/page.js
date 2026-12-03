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
          <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <h1 className="page-header-title">{title}</h1>
              <p className="page-header-subtitle">{subtitle}</p>
            </div>
            <Link
              href="/research/paper-graph"
              className="inline-flex w-fit items-center gap-2 rounded-full border border-primary-200 bg-primary-50 px-4 py-2 text-sm font-semibold text-primary-700 transition-colors hover:bg-primary-100 dark:border-primary-800 dark:bg-primary-950/40 dark:text-primary-300 dark:hover:bg-primary-900/50"
            >
              {pageData?.publicationsGraphButton || "Explore Output Graph"}
              <span aria-hidden="true">→</span>
            </Link>
          </div>
        </header>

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
