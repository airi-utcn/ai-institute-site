import { FaChevronLeft, FaChevronRight } from "react-icons/fa";
import { getPaginationItems } from "@/lib/pagination";

function formatLabel(template, values) {
  return String(template || "").replace(/\{(\w+)\}/g, (match, key) =>
    Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : match
  );
}

/**
 * Accessible pagination controls with compact page numbers.
 */
export default function Pagination({
  page = 1,
  totalPages = 1,
  onChange,
  labels = {},
  className = "",
}) {
  if (!totalPages || totalPages <= 1 || typeof onChange !== "function") return null;

  const items = getPaginationItems(page, totalPages);
  const navigationLabel = labels.navigation || "Pagination";
  const previousLabel = labels.previous || "Previous";
  const nextLabel = labels.next || "Next";
  const pageTemplate = labels.page || "Page {page}";
  const currentTemplate = labels.currentPage || "Page {page} of {total}";

  return (
    <nav aria-label={navigationLabel} className={`flex items-center justify-center ${className}`.trim()}>
      <div className="flex flex-wrap items-center justify-center gap-1.5">
        <button
          type="button"
          onClick={() => onChange(Math.max(1, page - 1))}
          disabled={page <= 1}
          aria-label={previousLabel}
          className="inline-flex min-h-[2.5rem] items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200 dark:hover:bg-gray-800 dark:focus-visible:ring-offset-gray-950"
        >
          <FaChevronLeft className="h-3 w-3" aria-hidden="true" />
          <span>{previousLabel}</span>
        </button>

        {items.map((item, index) =>
          item === "ellipsis" ? (
            <span
              key={`ellipsis-${index}`}
              aria-hidden="true"
              className="inline-flex min-h-[2.5rem] items-center px-1.5 text-sm text-gray-500 dark:text-gray-400"
            >
              …
            </span>
          ) : (
            <button
              key={item}
              type="button"
              onClick={() => onChange(item)}
              aria-label={item === page ? formatLabel(currentTemplate, { page: item, total: totalPages }) : formatLabel(pageTemplate, { page: item })}
              aria-current={item === page ? "page" : undefined}
              className={`inline-flex min-h-[2.5rem] min-w-[2.5rem] items-center justify-center rounded-lg border px-3 py-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-gray-950 ${
                item === page
                  ? "border-primary-600 bg-primary-600 text-white shadow-sm dark:border-primary-600 dark:bg-primary-600"
                  : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200 dark:hover:bg-gray-800"
              }`}
            >
              {item}
            </button>
          )
        )}

        <button
          type="button"
          onClick={() => onChange(Math.min(totalPages, page + 1))}
          disabled={page >= totalPages}
          aria-label={nextLabel}
          className="inline-flex min-h-[2.5rem] items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200 dark:hover:bg-gray-800 dark:focus-visible:ring-offset-gray-950"
        >
          <span>{nextLabel}</span>
          <FaChevronRight className="h-3 w-3" aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
}
