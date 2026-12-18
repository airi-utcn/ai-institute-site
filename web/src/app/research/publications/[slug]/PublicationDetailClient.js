"use client";

import Link from "next/link";
import { usePageState } from "@/lib/usePageState";
import { handleTabListKeyDown } from "@/lib/tabKeyboard";
import BackLink from "@/components/BackLink";
import PublicationCitation from "@/components/publication/PublicationCitation";
import VideoShowcase from "@/components/laboratory/VideoShowcase";
import { FaCode } from "react-icons/fa";
const PUBLICATION_DETAIL_DEFAULTS = {
  notFound: "Publication not found.",
  backToPublications: "← Back to publications",
  openPdf: "Open PDF",
  openPublisher: "Open publisher page",
  downloadBibtex: "Download BibTeX",
  authors: "Authors",
  noAuthors: "No authors listed.",
  relatedProjects: "Related projects",
  noProjects: "No projects linked.",
  themes: "Themes",
  noThemes: "No themes linked.",
  resources: "Resources",
  noResources: "No resources linked.",
  viewResource: "View resource",
  attachments: "Attachments",
  noAttachments: "No attachments yet.",
  images: "Images",
  files: "Files",
  download: "Download",
};

export default function PublicationDetailClient({ publication }) {
  const t = (key) => PUBLICATION_DETAIL_DEFAULTS[key] || key;
  const [activeTab, setActiveTab] = usePageState(
    "tab",
    publication?.pdfFile?.url ? "pdf" : (publication?.bibFile?.url || publication?.bibtex) ? "bib" : ""
  );

  if (!publication) return <div className="p-6">{t("notFound")}</div>;

  const {
    title,
    year,
    kind,
    domain,
    description,
    authors = [],
    projects = [],
    themes = [],
    resources = [],
    attachments = [],
    pdfFile,
    bibFile,
    bibtex,
    codeUrl,
    videoFile,
    videoUrl,
    slug,
    doi,
    openAlexId,
  } = publication;

  const publisherUrl = doi
    ? `https://doi.org/${encodeURIComponent(doi).replace(/%2F/gi, "/")}`
    : openAlexId || null;

  return (
    <div className="min-h-screen bg-gradient-to-b from-gray-50 via-white to-slate-50 dark:from-gray-950 dark:via-gray-950 dark:to-slate-950">
      <div className="max-w-5xl mx-auto px-6 py-10">
        <div className="mb-6">
          <BackLink
            href="/research/publications"
            className="text-sm font-medium text-blue-600 dark:text-blue-400 underline underline-offset-2"
          >
            {t("backToPublications")}
          </BackLink>
        </div>

        <div className="rounded-3xl border border-gray-200 dark:border-gray-800 bg-white/90 dark:bg-gray-950/80 shadow-xl p-8 md:p-10">
          <div className="flex flex-wrap items-center gap-3 text-xs uppercase tracking-wide font-semibold text-gray-500 dark:text-gray-400">
            {year ? <span className="px-2 py-1 rounded-full bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-200">{year}</span> : null}
            {kind ? <span className="px-2 py-1 rounded-full bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300">{kind}</span> : null}
            {domain ? <span className="px-2 py-1 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">{domain}</span> : null}
            {slug ? <span className="px-2 py-1 rounded-full bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300">/{slug}</span> : null}
          </div>

          <h1 className="mt-4 text-3xl md:text-4xl font-extrabold text-gray-900 dark:text-white leading-tight">
            {title}
          </h1>

          {description ? (
            <p className="mt-4 text-lg text-gray-600 dark:text-gray-300 leading-relaxed">
              {description}
            </p>
          ) : null}

          {publisherUrl ? (
            <div className="mt-5">
              <a
                href={publisherUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-full border border-gray-200 dark:border-gray-800 px-4 py-2 text-xs font-semibold text-gray-600 dark:text-gray-300 hover:text-blue-600 dark:hover:text-blue-400"
              >
                {t("openPublisher")} ↗
              </a>
            </div>
          ) : null}

          {(pdfFile?.url || bibFile?.url || bibtex) ? (
            <div className="mt-5">
              <div className="flex flex-wrap items-center gap-3">
                <div
                  className="inline-flex rounded-full border border-gray-200 dark:border-gray-800 p-1 bg-gray-50 dark:bg-gray-900"
                  role="tablist"
                  aria-label="Publication files"
                >
                  {pdfFile?.url ? (
                    <button
                      type="button"
                      role="tab"
                      id="publication-file-tab-pdf"
                      data-tab-id="pdf"
                      aria-selected={activeTab === "pdf"}
                      aria-controls="publication-file-panel"
                      tabIndex={activeTab === "pdf" ? 0 : -1}
                      onKeyDown={(event) => handleTabListKeyDown(event, setActiveTab)}
                      onClick={() => setActiveTab("pdf")}
                      className={`px-4 py-1.5 text-xs font-semibold rounded-full transition ${
                        activeTab === "pdf"
                          ? "bg-blue-600 text-white"
                          : "text-gray-600 dark:text-gray-300 hover:text-blue-600"
                      }`}
                    >
                      PDF
                    </button>
                  ) : null}
                  {(bibFile?.url || bibtex) ? (
                    <button
                      type="button"
                      role="tab"
                      id="publication-file-tab-bib"
                      data-tab-id="bib"
                      aria-selected={activeTab === "bib"}
                      aria-controls="publication-file-panel"
                      tabIndex={activeTab === "bib" ? 0 : -1}
                      onKeyDown={(event) => handleTabListKeyDown(event, setActiveTab)}
                      onClick={() => setActiveTab("bib")}
                      className={`px-4 py-1.5 text-xs font-semibold rounded-full transition ${
                        activeTab === "bib"
                          ? "bg-purple-600 text-white"
                          : "text-gray-600 dark:text-gray-300 hover:text-purple-600"
                      }`}
                    >
                      BibTeX
                    </button>
                  ) : null}
                </div>
                {codeUrl && (
                  <a href={codeUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-full border border-gray-200 dark:border-gray-800 px-3 py-2 text-xs font-semibold text-gray-600 dark:text-gray-300 hover:text-blue-600 dark:hover:text-blue-400">
                    <FaCode aria-hidden="true" /> Source code
                  </a>
                )}
              </div>

              <div
                role="tabpanel"
                id="publication-file-panel"
                aria-labelledby={`publication-file-tab-${activeTab}`}
              >
                {activeTab === "pdf" && pdfFile?.url ? (
                  <div className="mt-3">
                    <a
                      href={pdfFile.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 transition"
                    >
                      {t("openPdf")}
                    </a>
                  </div>
                ) : null}

                {activeTab === "bib" && (bibFile?.url || bibtex) ? (
                  <PublicationCitation key={`${slug}-${bibtex}-${bibFile?.url}`} bibtex={bibtex} bibFile={bibFile} />
                ) : null}
              </div>
            </div>
          ) : codeUrl ? (
            <a href={codeUrl} target="_blank" rel="noopener noreferrer" className="mt-5 inline-flex items-center gap-2 text-sm font-medium text-blue-600 dark:text-blue-400 underline underline-offset-2">
              <FaCode aria-hidden="true" /> Source code
            </a>
          ) : null}
        </div>

        <div className="grid gap-6 mt-8 lg:grid-cols-3">
          <section className="lg:col-span-2 space-y-6">
            <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-950 p-6">
              <h2 className="text-lg font-bold text-gray-900 dark:text-white">{t("authors")}</h2>
              {authors.length ? (
                <div className="mt-4 flex flex-wrap gap-2">
                  {authors.map((author, idx) => {
                    const label = author?.name || author?.slug || "Author";
                    const content = (
                      <>
                        {!author.isExternal && author.image && (
                          <img src={author.image} srcSet={author.imageSrcSet || undefined} sizes="36px" alt="" width={36} height={36} loading="lazy" decoding="async" className="h-9 w-9 shrink-0 rounded-full object-cover" />
                        )}
                        <span className="min-w-0">
                          <span className="block font-medium">{label}</span>
                          {author.affiliation?.name && <span className="mt-0.5 block text-xs leading-relaxed text-gray-500 dark:text-gray-400">{author.affiliation.name}</span>}
                        </span>
                      </>
                    );
                    const className = "inline-flex items-center gap-2.5 rounded-xl border border-gray-200 dark:border-gray-800 px-3 py-2 text-sm";
                    return author?.slug ? (
                      <Link key={`${author.slug}-${idx}`} href={`/people/${encodeURIComponent(author.slug)}`} className={`${className} hover:border-blue-300 dark:hover:border-blue-700 hover:text-blue-600 dark:hover:text-blue-400`}>
                        {content}
                      </Link>
                    ) : (
                      <span key={`${label}-${idx}`} className={className}>{content}</span>
                    );
                  })}
                </div>
              ) : (
                <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">{t("noAuthors")}</p>
              )}
            </div>

            <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-950 p-6">
              <h2 className="text-lg font-bold text-gray-900 dark:text-white">{t("relatedProjects")}</h2>
              {projects.length ? (
                <div className="mt-4 flex flex-wrap gap-2">
                  {projects.map((project, idx) => {
                    const label = project?.title || project?.slug || "Project";
                    return project?.slug ? (
                      <Link
                        key={`${project.slug}-${idx}`}
                        href={`/research/projects/${encodeURIComponent(project.slug)}`}
                        className="px-3 py-1.5 rounded-full border border-gray-200 dark:border-gray-800 text-sm hover:underline"
                      >
                        {label}
                      </Link>
                    ) : (
                      <span
                        key={`${label}-${idx}`}
                        className="px-3 py-1.5 rounded-full border border-gray-200 dark:border-gray-800 text-sm"
                      >
                        {label}
                      </span>
                    );
                  })}
                </div>
              ) : (
                <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">{t("noProjects")}</p>
              )}
            </div>

          </section>

          <aside className="space-y-6">
            <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-950 p-6">
              <h3 className="text-base font-bold text-gray-900 dark:text-white">{t("themes")}</h3>
              {themes.length ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  {themes.map((theme, idx) => (
                    <span
                      key={`${theme.slug || theme.name}-${idx}`}
                      className="px-2.5 py-1 rounded-md bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300 text-xs font-semibold"
                    >
                      {theme.name || theme.slug}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">{t("noThemes")}</p>
              )}
            </div>

            <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-950 p-6">
              <h3 className="text-base font-bold text-gray-900 dark:text-white">{t("resources")}</h3>
              {resources.length ? (
                <div className="mt-3 space-y-3">
                  {resources.map((resource, idx) => (
                    <div key={`${resource.slug || resource.title}-${idx}`} className="rounded-lg border border-gray-200 dark:border-gray-800 p-3">
                      <div className="font-medium text-gray-900 dark:text-white text-sm">
                        {resource.title || "Resource"}
                      </div>
                      {resource.platform ? (
                        <div className="text-xs text-gray-500 dark:text-gray-400 mt-1">{resource.platform}</div>
                      ) : null}
                      {resource.url ? (
                        <a
                          href={resource.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-2 inline-flex text-xs text-blue-600 dark:text-blue-400 underline underline-offset-2"
                        >
                          {t("viewResource")}
                        </a>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">{t("noResources")}</p>
              )}
            </div>
          </aside>
        </div>

        {(videoFile?.url || videoUrl) && (
          <section className="mt-8 rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-950 p-6">
            <h2 className="text-lg font-bold text-gray-900 dark:text-white">Video presentation</h2>
            <VideoShowcase key={`${videoFile?.url || ''}-${videoUrl}`} videoFile={videoFile} videoUrl={videoUrl} title={title} badge="Publication video" />
            {videoUrl && (
              <a href={videoUrl} target="_blank" rel="noopener noreferrer" className="inline-flex text-sm font-medium text-blue-600 dark:text-blue-400 underline underline-offset-2">Watch external video ↗</a>
            )}
          </section>
        )}

        <section className="mt-8 rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-950 p-6">
          <h2 className="text-lg font-bold text-gray-900 dark:text-white">{t("attachments")}</h2>
          {attachments.length ? (
            (() => {
              const isImage = (file) => {
                const mime = String(file.mime || "").toLowerCase();
                const ext = String(file.ext || "").toLowerCase();
                return mime.startsWith("image/") || [".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"].includes(ext);
              };

              const imageFiles = attachments.filter(isImage);
              const otherFiles = attachments.filter((file) => !isImage(file));

              return (
                <div className="mt-4 space-y-6">
                  {imageFiles.length ? (
                    <div>
                      <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3">{t("images")}</h3>
                      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {imageFiles.map((file, idx) => (
                          <a
                            key={`${file.id || file.url || file.name}-${idx}`}
                            href={file.url || "#"}
                            target={file.url ? "_blank" : undefined}
                            rel={file.url ? "noopener noreferrer" : undefined}
                            className="group block rounded-xl border border-gray-200 dark:border-gray-800 overflow-hidden bg-gray-50 dark:bg-gray-900"
                          >
                            <div className="aspect-video bg-gray-100 dark:bg-gray-800 overflow-hidden">
                              {file.url ? (
                                <img
                                  src={file.url}
                                  alt={file.name || "Publication attachment"}
                                  className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                                  loading="lazy"
                                  decoding="async"
                                />
                              ) : null}
                            </div>
                            <div className="p-3">
                              <div className="text-sm font-medium text-gray-900 dark:text-white line-clamp-1">
                                {file.name || "Image"}
                              </div>
                              <div className="text-xs text-gray-500 dark:text-gray-400">
                                {file.ext || file.mime || "image"}
                              </div>
                            </div>
                          </a>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {otherFiles.length ? (
                    <div>
                      <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3">{t("files")}</h3>
                      <div className="grid gap-3 sm:grid-cols-2">
                        {otherFiles.map((file, idx) => (
                          <a
                            key={`${file.id || file.url || file.name}-${idx}`}
                            href={file.url || "#"}
                            target={file.url ? "_blank" : undefined}
                            rel={file.url ? "noopener noreferrer" : undefined}
                            className="flex items-center justify-between gap-3 rounded-lg border border-gray-200 dark:border-gray-800 p-3 hover:bg-gray-50 dark:hover:bg-gray-900 transition"
                          >
                            <div>
                              <div className="text-sm font-medium text-gray-900 dark:text-white">
                                {file.name || "Attachment"}
                              </div>
                              <div className="text-xs text-gray-500 dark:text-gray-400">
                                {file.ext || file.mime || "file"}
                                {typeof file.size === "number"
                                  ? ` • ${(file.size / 1024).toFixed(2)} MB`
                                  : ""}
                              </div>
                            </div>
                            <span className="text-xs font-semibold text-blue-600 dark:text-blue-400">{t("download")}</span>
                          </a>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })()
          ) : (
            <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">{t("noAttachments")}</p>
          )}
        </section>
      </div>
    </div>
  );
}