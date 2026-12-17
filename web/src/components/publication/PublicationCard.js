import { motion } from "framer-motion";
import {
  FaBookOpen,
  FaCalendarAlt,
  FaExternalLinkAlt,
  FaFilePdf,
  FaGlobe,
} from "react-icons/fa";
import { toPublicationSlug } from "@/lib/slug";
import {
  getPublicationSourceLabel,
  publicationExternalUrl,
} from "@/lib/publication";
import { itemVariants } from "@/lib/animations";
import { StretchedLink } from "@/components/shared/StretchedLink";

function getAuthorNames(authors) {
  if (!authors) return [];
  if (typeof authors === "string") return authors.split(",").map((value) => value.trim()).filter(Boolean);
  if (!Array.isArray(authors)) return [];
  return authors
    .map((author) => (typeof author === "string" ? author : author?.name))
    .filter(Boolean);
}

function resolveText(t, labels, key, fallback) {
  if (labels && labels[key] !== undefined) return labels[key];
  if (typeof t === "function") {
    const value = t(key);
    if (value && value !== key) return value;
  }
  return fallback;
}

/**
 * Shared publication card with `detailed` and `compact` variants.
 *
 * Uses a single stretched title link so the whole card is clickable while
 * secondary actions (PDF, DOI, external link) stay layered above it.
 */
export default function PublicationCard({
  publication,
  variant = "detailed",
  t,
  labels = {},
  headingLevel = "h3",
  showAuthors = true,
  showDescription = true,
  showActions = true,
  showSource = true,
  showDoi = true,
  showExternalLink = true,
  className = "",
  headingClassName = "",
}) {
  if (!publication) return null;

  const Heading = headingLevel;
  const slug = publication.slug || toPublicationSlug(publication);
  const href = slug ? `/research/publications/${encodeURIComponent(slug)}` : "";
  const authorNames = showAuthors ? getAuthorNames(publication.authors) : [];
  const kind = publication.kind || publication.type || "";
  const sourceLabel =
    showSource && publication.sourceKind
      ? getPublicationSourceLabel(publication.sourceKind, publication.openAlexId)
      : "";
  const pdfUrl = publication.pdfFile?.url || "";
  const doiHref = publication.doi
    ? `https://doi.org/${encodeURIComponent(publication.doi).replace(/%2F/gi, "/")}`
    : "";
  const externalUrl =
    showExternalLink && publication.url && !publication.doi
      ? publicationExternalUrl(publication.url)
      : "";

  const viewDetailsLabel = resolveText(t, labels, "viewDetails", "View details");
  const pdfLabel = resolveText(t, labels, "pdf", "PDF");
  const authorsLabel = resolveText(t, labels, "authors", "Authors:");

  const isCompact = variant === "compact";

  return (
    <motion.div
      variants={itemVariants}
      className={`relative flex flex-col rounded-xl border border-gray-200 bg-white p-5 shadow-sm transition-all duration-300 hover:shadow-lg focus-within:ring-2 focus-within:ring-primary-500 focus-within:ring-offset-2 dark:border-gray-800 dark:bg-gray-900 dark:focus-within:ring-offset-gray-950 ${
        isCompact ? "gap-1" : ""
      } ${className}`.trim()}
    >
      <div className="flex items-start gap-4">
        {!isCompact && (
          <div className="mt-0.5 flex-shrink-0 rounded-lg bg-purple-100 p-2.5 dark:bg-purple-900/30">
            <FaBookOpen
              className="h-5 w-5 text-purple-600 dark:text-purple-400"
              aria-hidden="true"
            />
          </div>
        )}

        <div className="min-w-0 flex-1">
          <Heading
            className={`font-semibold leading-snug text-gray-900 dark:text-white ${
              isCompact ? "mb-1 text-sm" : ""
            } ${headingClassName}`.trim()}
          >
            {href ? (
              <StretchedLink
                href={href}
                className="rounded transition-colors hover:text-primary-600 dark:hover:text-accent-400"
              >
                {publication.title}
              </StretchedLink>
            ) : (
              publication.title
            )}
          </Heading>

          <div
            className={`flex flex-wrap items-center gap-2 ${
              isCompact ? "text-xs text-gray-500 dark:text-gray-400" : "mt-2"
            }`}
          >
            {!isCompact && publication.year && (
              <span className="inline-flex items-center gap-1 rounded-full bg-purple-100 px-2.5 py-0.5 text-xs font-semibold text-purple-700 dark:bg-purple-900/40 dark:text-purple-300">
                <FaCalendarAlt className="h-3 w-3" aria-hidden="true" />
                {publication.year}
              </span>
            )}
            {!isCompact && kind && (
              <span className="inline-flex items-center rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-600 dark:bg-gray-700 dark:text-gray-300">
                {kind}
              </span>
            )}
            {!isCompact && publication.domain && (
              <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-blue-600 dark:bg-blue-900/30 dark:text-blue-400">
                <FaGlobe className="h-3 w-3" aria-hidden="true" />
                {publication.domain}
              </span>
            )}
            {!isCompact && sourceLabel && (
              <span className="inline-flex items-center rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-medium text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300">
                {sourceLabel}
              </span>
            )}

            {isCompact && (
              <>
                {authorNames.length > 0 && (
                  <span>{authorNames.join(", ")}</span>
                )}
                {publication.year && <span>• {publication.year}</span>}
                {kind && (
                  <span className="rounded bg-gray-100 px-2 py-0.5 dark:bg-gray-800">
                    {kind}
                  </span>
                )}
              </>
            )}
          </div>

          {!isCompact && authorNames.length > 0 && (
            <p className="mt-2.5 text-sm leading-relaxed text-gray-500 dark:text-gray-400">
              <span className="font-medium text-gray-600 dark:text-gray-300">
                {authorsLabel}
              </span>{" "}
              {authorNames.join(", ")}
            </p>
          )}

          {showDescription && publication.description && (
            <p
              className={`mt-2 text-sm leading-relaxed text-gray-500 dark:text-gray-400 ${
                isCompact ? "line-clamp-2" : "line-clamp-2"
              }`}
            >
              {publication.description}
            </p>
          )}

          {!isCompact && showActions && (href || pdfUrl || doiHref || externalUrl) && (
            <div className="relative z-20 mt-3 flex flex-wrap items-center gap-2">
              {href && (
                <span
                  aria-hidden="true"
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-primary-600 transition-colors dark:text-accent-400"
                >
                  {viewDetailsLabel}
                  <FaExternalLinkAlt className="h-3 w-3" aria-hidden="true" />
                </span>
              )}
              {pdfUrl && (
                <a
                  href={pdfUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-red-600 transition-colors hover:text-red-700 dark:text-red-400 dark:hover:text-red-300"
                >
                  <FaFilePdf className="h-3.5 w-3.5" aria-hidden="true" />
                  {pdfLabel}
                </a>
              )}
              {doiHref && (
                <a
                  href={doiHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-600 transition-colors hover:text-gray-900 dark:text-gray-300 dark:hover:text-white"
                >
                  DOI
                  <FaExternalLinkAlt className="h-3 w-3" aria-hidden="true" />
                </a>
              )}
              {externalUrl && (
                <a
                  href={externalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-600 transition-colors hover:text-gray-900 dark:text-gray-300 dark:hover:text-white"
                >
                  Link
                  <FaExternalLinkAlt className="h-3 w-3" aria-hidden="true" />
                </a>
              )}
            </div>
          )}

          {isCompact && pdfUrl && (
            <div className="relative z-20 mt-1">
              <a
                href={pdfUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 hover:underline dark:text-red-400"
              >
                <FaFilePdf className="h-3 w-3" aria-hidden="true" />
                <span>{pdfLabel}</span>
              </a>
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}

export { getAuthorNames };
