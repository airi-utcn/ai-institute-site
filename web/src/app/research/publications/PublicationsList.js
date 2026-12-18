import Link from "next/link";
import { FaExternalLinkAlt, FaFilePdf } from "react-icons/fa";
import { StretchedLink } from "@/components/shared/StretchedLink";
import {
  PUBLICATION_SOURCE_LABELS,
  buildPublicationHref,
  formatPublicationTemplate,
  getPublicationPageRange,
} from "@/lib/publicationQuery";

function sourceLabel(item, pageData) {
  const source = PUBLICATION_SOURCE_LABELS[item.sourceKind];
  if (!source) return "";
  return pageData?.[source.labelKey] || source.fallback;
}

function doiHref(doi) {
  if (!doi) return "";
  return `https://doi.org/${encodeURIComponent(doi).replace(/%2F/gi, "/")}`;
}

export default function PublicationsList({
  items,
  total,
  page,
  pageSize,
  filters,
  pageData,
}) {
  const { start, end } = getPublicationPageRange(page, pageSize, total);
  const showing = formatPublicationTemplate(
    pageData?.publicationsShowing || "Showing {start}–{end} of {total} publications",
    { start, end, total }
  );

  return (
    <section aria-label={pageData?.publicationsTitle || "Publications"}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted" aria-live="polite">
          {showing}
        </p>
      </div>

      <div className="space-y-4">
        {items.map((item, index) => {
          const authors = (item.authors || []).map((author) => author.name).filter(Boolean);
          const doi = doiHref(item.doi);
          const pdfUrl = item.pdfFile?.url;

          return (
            <article
              key={item.slug || item.id || index}
              className="card card-hover relative p-5 focus-within:ring-2 focus-within:ring-primary-500 focus-within:ring-offset-2 dark:focus-within:ring-offset-gray-950"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <h2 className="min-w-0 flex-1 text-lg font-semibold leading-snug text-gray-900 dark:text-gray-100">
                  {item.slug ? (
                    <StretchedLink
                      href={`/research/publications/${encodeURIComponent(item.slug)}`}
                      className="rounded-sm transition-colors hover:text-primary-600 dark:hover:text-accent-400"
                    >
                      {item.title}
                    </StretchedLink>
                  ) : (
                    item.title
                  )}
                </h2>
                {item.cited_by > 0 && (
                  <span className="badge-gray shrink-0">
                    {formatPublicationTemplate(
                      pageData?.publicationsCitations || "{count} citations",
                      { count: item.cited_by }
                    )}
                  </span>
                )}
              </div>

              <div className="mt-2 flex flex-wrap gap-2">
                {item.year && <span className="badge-primary">{item.year}</span>}
                {item.kind && <span className="badge-gray">{item.kind}</span>}
                {item.sourceKind && (
                  <span className="badge-gray">{sourceLabel(item, pageData)}</span>
                )}
                {item.domain && <span className="badge-gray">{item.domain}</span>}
              </div>

              {authors.length > 0 && (
                <p className="mt-3 text-sm text-muted">
                  <span className="font-medium">
                    {pageData?.publicationsAuthorsLabel || "Authors:"}
                  </span>{" "}
                  {authors.join(", ")}
                </p>
              )}

              {item.projects?.length > 0 && (
                <p className="mt-1 text-sm text-muted">
                  <span className="font-medium">
                    {pageData?.publicationsProjectsLabel || "Projects:"}
                  </span>{" "}
                  {item.projects.map((project, projectIndex) => (
                    <span key={project.slug || project.title}>
                      {projectIndex > 0 && ", "}
                      <Link
                        href={buildPublicationHref(filters, { project: project.slug })}
                        className="text-primary-600 underline underline-offset-2 dark:text-accent-400"
                      >
                        {project.title}
                      </Link>
                    </span>
                  ))}
                </p>
              )}

              {item.description && (
                <p className="mt-2 line-clamp-3 text-sm text-muted">
                  {item.description}
                </p>
              )}

              {(pdfUrl || doi) && (
                <div className="relative z-20 mt-4 flex flex-wrap gap-2">
                  {pdfUrl && (
                    <a
                      href={pdfUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`${pageData?.publicationsOpenPdf || "Open PDF"}: ${item.title}`}
                      className="btn btn-outline btn-sm inline-flex items-center gap-2"
                    >
                      <FaFilePdf className="text-xs" aria-hidden="true" />
                      {pageData?.publicationsOpenPdf || "Open PDF"}
                    </a>
                  )}
                  {doi && (
                    <a
                      href={doi}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`DOI: ${item.title}`}
                      className="btn btn-outline btn-sm inline-flex items-center gap-2"
                    >
                      DOI
                      <FaExternalLinkAlt className="text-xs" aria-hidden="true" />
                    </a>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
