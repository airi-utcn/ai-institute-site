import Link from "next/link";
import {
  buildPublicationHref,
  formatPublicationTemplate,
  getPaginationItems,
} from "@/lib/publicationQuery";

export default function PublicationsPagination({ filters, page, pageCount, pageData }) {
  if (pageCount <= 1) return null;

  const items = getPaginationItems(page, pageCount);
  const previousLabel = pageData?.publicationsPrevious || "Previous";
  const nextLabel = pageData?.publicationsNext || "Next";
  const pageLabel = formatPublicationTemplate(
    pageData?.publicationsPageOf || "Page {page} of {pageCount}",
    { page, pageCount }
  );

  const linkClass =
    "inline-flex min-h-[2.5rem] min-w-[2.5rem] items-center justify-center rounded-lg border border-gray-200 bg-white px-3 text-sm font-medium text-gray-700 transition-colors hover:border-primary-300 hover:text-primary-700 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200 dark:hover:border-primary-700 dark:hover:text-primary-300";
  const disabledClass =
    "inline-flex min-h-[2.5rem] min-w-[2.5rem] cursor-not-allowed items-center justify-center rounded-lg border border-gray-200 bg-gray-50 px-3 text-sm font-medium text-gray-400 dark:border-gray-800 dark:bg-gray-900/50 dark:text-gray-600";

  return (
    <nav
      className="mt-8 flex flex-wrap items-center justify-center gap-2"
      aria-label={pageData?.publicationsPage || "Pagination"}
    >
      {page > 1 ? (
        <Link
          href={buildPublicationHref(filters, { page: page - 1 })}
          className={linkClass}
          rel="prev"
        >
          {previousLabel}
        </Link>
      ) : (
        <span className={disabledClass} aria-disabled="true">
          {previousLabel}
        </span>
      )}

      {items.map((item, index) =>
        item === "ellipsis" ? (
          <span
            key={`ellipsis-${index}`}
            className="inline-flex min-h-[2.5rem] min-w-[2rem] items-center justify-center text-sm text-gray-400"
            aria-hidden="true"
          >
            …
          </span>
        ) : (
          <Link
            key={item}
            href={buildPublicationHref(filters, { page: item })}
            className={
              item === page
                ? "inline-flex min-h-[2.5rem] min-w-[2.5rem] items-center justify-center rounded-lg border border-primary-600 bg-primary-600 px-3 text-sm font-semibold text-white"
                : linkClass
            }
            aria-current={item === page ? "page" : undefined}
          >
            {item}
          </Link>
        )
      )}

      {page < pageCount ? (
        <Link
          href={buildPublicationHref(filters, { page: page + 1 })}
          className={linkClass}
          rel="next"
        >
          {nextLabel}
        </Link>
      ) : (
        <span className={disabledClass} aria-disabled="true">
          {nextLabel}
        </span>
      )}

      <span className="sr-only">{pageLabel}</span>
    </nav>
  );
}
