import { unstable_cache } from "next/cache";
import { getCollectionSlugs } from "@/lib/strapi";
import { SITE_ORIGIN } from "@/lib/site";

const SITE_URL = SITE_ORIGIN;

// Strapi is often unavailable while the web image is built (CI builds the
// frontend before the CMS is up). Generating the sitemap at build time would
// bake in a static-only sitemap for up to an hour. Render it on demand instead,
// and cache only successful collection reads via unstable_cache below.
export const dynamic = "force-dynamic";

const getSitemapCollections = unstable_cache(
  async () => {
    const [
      staffSlugs,
      projectSlugs,
      publicationSlugs,
      departmentSlugs,
      newsSlugs,
      awardSlugs,
      eventSlugs,
      laboratorySlugs,
      partnerSlugs,
      resultSlugs,
    ] = await Promise.all([
      getCollectionSlugs("/people", { strict: true }),
      getCollectionSlugs("/projects", { strict: true }),
      getCollectionSlugs("/publications", { strict: true }),
      getCollectionSlugs("/departments", { strict: true }),
      getCollectionSlugs("/news-articles", {
        filters: { category: { $ne: "award" } },
        strict: true,
      }),
      getCollectionSlugs("/news-articles", {
        filters: { category: { $eq: "award" } },
        strict: true,
      }),
      getCollectionSlugs("/events", { strict: true }),
      getCollectionSlugs("/laboratories", { strict: true }),
      getCollectionSlugs("/partners", { strict: true }),
      getCollectionSlugs("/results", { strict: true }),
    ]);

    return {
      staffSlugs,
      projectSlugs,
      publicationSlugs,
      departmentSlugs,
      newsSlugs,
      awardSlugs,
      eventSlugs,
      laboratorySlugs,
      partnerSlugs,
      resultSlugs,
    };
  },
  ["sitemap-collections"],
  { revalidate: 3600 },
);

const escapeXml = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

/**
 * Dynamic sitemap generated from Strapi content.
 * @see https://nextjs.org/docs/app/api-reference/file-conventions/metadata/sitemap
 */
export default async function sitemap() {
  // ── Static pages ──────────────────────────────────────────────────────────
  const staticPages = [
    { url: `${SITE_URL}`, changeFrequency: "weekly", priority: 1.0 },
    { url: `${SITE_URL}/about`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/about/reports`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${SITE_URL}/about/procedures-regulations`, changeFrequency: "monthly", priority: 0.4 },
    { url: `${SITE_URL}/about/calendar`, changeFrequency: "monthly", priority: 0.4 },
    { url: `${SITE_URL}/about/leadership`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${SITE_URL}/about/virtual-tour`, changeFrequency: "yearly", priority: 0.4 },
    { url: `${SITE_URL}/about/guidelines`, changeFrequency: "monthly", priority: 0.4 },
    { url: `${SITE_URL}/about/sitemap`, changeFrequency: "monthly", priority: 0.3 },
    { url: `${SITE_URL}/people`, changeFrequency: "weekly", priority: 0.8 },
    { url: `${SITE_URL}/research/departments`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${SITE_URL}/research/projects`, changeFrequency: "weekly", priority: 0.7 },
    { url: `${SITE_URL}/research/laboratories`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${SITE_URL}/research/results`, changeFrequency: "weekly", priority: 0.7 },
    { url: `${SITE_URL}/research/publications`, changeFrequency: "weekly", priority: 0.7 },
    { url: `${SITE_URL}/research/themes`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${SITE_URL}/news&events/news`, changeFrequency: "weekly", priority: 0.7 },
    { url: `${SITE_URL}/news&events/events`, changeFrequency: "weekly", priority: 0.7 },
    { url: `${SITE_URL}/news&events/airi-talks`, changeFrequency: "weekly", priority: 0.6 },
    { url: `${SITE_URL}/news&events/seminars`, changeFrequency: "weekly", priority: 0.6 },
    { url: `${SITE_URL}/news&events/careers`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${SITE_URL}/news&events/awards`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${SITE_URL}/news&events/open-project-calls`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${SITE_URL}/engagement`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${SITE_URL}/resources`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${SITE_URL}/media`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${SITE_URL}/contact`, changeFrequency: "yearly", priority: 0.5 },
    { url: `${SITE_URL}/timeline`, changeFrequency: "monthly", priority: 0.4 },
  ];

  // ── Dynamic pages from Strapi ─────────────────────────────────────────────
  let dynamicPages = [];

  try {
    const {
      staffSlugs,
      projectSlugs,
      publicationSlugs,
      departmentSlugs,
      newsSlugs,
      awardSlugs,
      eventSlugs,
      laboratorySlugs,
      partnerSlugs,
      resultSlugs,
    } = await getSitemapCollections();

    const toPages = (slugs, path, changeFrequency, priority) =>
      slugs.map((slug) => ({
        url: `${SITE_URL}${path}/${slug}`,
        changeFrequency,
        priority,
      }));

    // People profiles
    dynamicPages.push(...toPages(staffSlugs, "/people", "monthly", 0.6));

    // Departments
    dynamicPages.push(...toPages(departmentSlugs, "/research/departments", "monthly", 0.7));

    // Projects
    dynamicPages.push(...toPages(projectSlugs, "/research/projects", "monthly", 0.6));

    // Publications
    dynamicPages.push(...toPages(publicationSlugs, "/research/publications", "yearly", 0.5));

    // Laboratories
    dynamicPages.push(...toPages(laboratorySlugs, "/research/laboratories", "monthly", 0.7));

    // News articles
    dynamicPages.push(...toPages(newsSlugs, "/news&events/news", "monthly", 0.6));

    // Awards
    dynamicPages.push(...toPages(awardSlugs, "/news&events/awards", "monthly", 0.6));

    // Events
    dynamicPages.push(...toPages(eventSlugs, "/news&events/events", "monthly", 0.6));

    // Partners
    dynamicPages.push(...toPages(partnerSlugs, "/engagement/partners", "monthly", 0.6));

    // Research results
    dynamicPages.push(...toPages(resultSlugs, "/research/results", "monthly", 0.6));
  } catch (error) {
    console.error("Sitemap: failed to fetch dynamic content from Strapi", error);
  }

  return [...staticPages, ...dynamicPages].map((page) => ({
    ...page,
    url: escapeXml(page.url),
  }));
}
