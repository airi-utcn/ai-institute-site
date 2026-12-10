"use client";

import { FaArrowUp, FaChevronDown, FaFileAlt } from "react-icons/fa";
import DynamicZone from "@/components/shared/DynamicZone";

const TOC_COMPONENTS = new Set(["shared.separator"]);

function buildTableOfContents(blocks) {
  const items = [];
  const seen = new Set();

  blocks.forEach((block) => {
    if (!block || !TOC_COMPONENTS.has(block.__component)) return;
    if ((block.style || "heading") !== "heading") return;

    const anchorId = String(block.anchorId || "")
      .trim()
      .replace(/^#/, "");
    if (!anchorId || seen.has(anchorId) || !block.label) return;

    seen.add(anchorId);
    items.push({ anchorId, label: block.label });
  });

  return items;
}

function TableOfContentsLinks({ items }) {
  return (
    <ol className="space-y-1">
      {items.map((item, index) => (
        <li key={item.anchorId}>
          <a
            href={`#${item.anchorId}`}
            className="group flex items-start gap-3 rounded-lg px-2.5 py-2 text-sm text-stone-600 transition-colors hover:bg-stone-100 hover:text-stone-950 dark:text-stone-300 dark:hover:bg-stone-800/70 dark:hover:text-white"
          >
            <span className="mt-px w-6 shrink-0 font-mono text-[11px] font-semibold tracking-tight text-amber-700 dark:text-amber-400">
              {String(index + 1).padStart(2, "0")}
            </span>
            <span className="leading-snug group-hover:underline group-hover:decoration-stone-300 group-hover:underline-offset-4 dark:group-hover:decoration-stone-600">
              {item.label}
            </span>
          </a>
        </li>
      ))}
    </ol>
  );
}

export default function Client({ pageData, legacyData }) {
  const blocks = Array.isArray(pageData?.content)
    ? pageData.content.filter(Boolean)
    : [];

  const toc = buildTableOfContents(blocks);

  const eyebrow = pageData?.eyebrow || "Governance";
  const title =
    pageData?.title ||
    legacyData?.regulationsTitle ||
    "Procedures & Regulations";
  const subtitle = pageData?.subtitle || "";
  const tocTitle = pageData?.tocTitle || "On this page";
  const backToTop = pageData?.backToTop || "Back to top";
  const emptyState =
    pageData?.emptyState ||
    legacyData?.regulationsComingSoon ||
    "Content coming soon.";

  return (
    <main
      id="top"
      className="min-h-screen bg-stone-50 text-stone-900 dark:bg-stone-950 dark:text-stone-100"
    >
      <header className="relative isolate overflow-hidden border-b border-stone-200 bg-stone-100 dark:border-stone-800 dark:bg-stone-900">
        <div
          aria-hidden
          className="absolute inset-0 opacity-[0.05] [background-image:linear-gradient(to_right,#44403c_1px,transparent_1px),linear-gradient(to_bottom,#44403c_1px,transparent_1px)] [background-size:44px_44px] dark:opacity-[0.09]"
        />
        <div
          aria-hidden
          className="absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(245,158,11,0.18),transparent_48%)] dark:bg-[radial-gradient(circle_at_top_left,rgba(245,158,11,0.12),transparent_48%)]"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -right-4 top-1/2 hidden -translate-y-1/2 select-none font-serif text-[14rem] leading-none text-stone-900/[0.04] dark:text-stone-100/[0.05] lg:block"
        >
          §
        </div>

        <div className="relative mx-auto max-w-6xl px-4 py-14 sm:px-6 md:py-20 lg:px-8">
          <div className="animate-fade-in flex items-center gap-3 text-[11px] font-semibold uppercase tracking-[0.24em] text-amber-700 dark:text-amber-400">
            <span className="h-px w-8 bg-amber-500/70" />
            <span>{eyebrow}</span>
          </div>

          <h1 className="animate-slide-up mt-5 max-w-4xl text-balance font-serif text-4xl font-semibold tracking-tight text-stone-950 dark:text-stone-50 sm:text-5xl md:text-6xl">
            {title}
          </h1>

          {subtitle && (
            <p className="animate-slide-up animate-delay-1 mt-5 max-w-2xl text-base leading-relaxed text-stone-600 dark:text-stone-300 sm:text-lg">
              {subtitle}
            </p>
          )}
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
        <div
          className={
            toc.length > 0
              ? "grid gap-10 lg:grid-cols-[16rem_minmax(0,1fr)]"
              : "mx-auto max-w-4xl"
          }
        >
          {toc.length > 0 && (
            <aside className="hidden lg:block">
              <div className="sticky top-24">
                <div className="rounded-2xl border border-stone-200 bg-white/80 p-5 shadow-soft backdrop-blur dark:border-stone-800 dark:bg-stone-900/70">
                  <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-amber-700 dark:text-amber-400">
                    {tocTitle}
                  </p>
                  <nav aria-label={tocTitle} className="mt-4">
                    <TableOfContentsLinks items={toc} />
                  </nav>
                </div>

                <a
                  href="#top"
                  className="mt-4 inline-flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold uppercase tracking-wider text-stone-500 transition-colors hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100"
                >
                  <FaArrowUp className="h-3 w-3" />
                  <span>{backToTop}</span>
                </a>
              </div>
            </aside>
          )}

          <article className="min-w-0">
            {toc.length > 0 && (
              <details className="group mb-6 rounded-2xl border border-stone-200 bg-white shadow-soft dark:border-stone-800 dark:bg-stone-900/70 lg:hidden">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 text-sm font-semibold text-stone-800 dark:text-stone-100">
                  <span>{tocTitle}</span>
                  <FaChevronDown className="h-3.5 w-3.5 text-stone-500 transition-transform group-open:rotate-180 dark:text-stone-400" />
                </summary>
                <div className="border-t border-stone-200 px-3 py-3 dark:border-stone-800">
                  <TableOfContentsLinks items={toc} />
                </div>
              </details>
            )}

            <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-soft dark:border-stone-800 dark:bg-stone-900/60 sm:p-8 lg:p-10">
              {blocks.length > 0 ? (
                <DynamicZone
                  blocks={blocks}
                  cardTone="amber"
                  proseClassName="prose prose-lg max-w-none prose-stone dark:prose-invert prose-headings:font-semibold prose-headings:tracking-tight prose-a:text-amber-700 dark:prose-a:text-amber-400 prose-a:underline-offset-2 prose-strong:text-stone-900 dark:prose-strong:text-stone-100"
                  markdownLinkClassName="font-medium text-amber-700 hover:underline break-words dark:text-amber-400"
                />
              ) : (
                <div className="rounded-2xl border border-dashed border-stone-300 bg-stone-50 px-6 py-16 text-center dark:border-stone-700 dark:bg-stone-950/40">
                  <FaFileAlt className="mx-auto h-10 w-10 text-stone-300 dark:text-stone-600" />
                  <p className="mt-4 text-sm text-stone-600 dark:text-stone-300">
                    {emptyState}
                  </p>
                </div>
              )}
            </div>
          </article>
        </div>
      </div>
    </main>
  );
}
