import { getCollectionSlugs } from "@/lib/strapi";

const SITE_URL = "https://airi.utcluj.ro";

// Crawlers request the sitemap frequently. Rebuild it hourly instead of on
// every request; the underlying collection fetches still use the data cache.
export const revalidate = 3600;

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
    const [staffSlugs, projectSlugs, publicationSlugs, departmentSlugs, newsSlugs, eventSlugs, laboratorySlugs] =
      await Promise.all([
        getCollectionSlugs("/people").catch(() => []),
        getCollectionSlugs("/projects").catch(() => []),
        getCollectionSlugs("/publications").catch(() => []),
        getCollectionSlugs("/departments").catch(() => []),
        getCollectionSlugs("/news-articles").catch(() => []),
        getCollectionSlugs("/events").catch(() => []),
        getCollectionSlugs("/laboratories").catch(() => []),
      ]);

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

    // Events
    dynamicPages.push(...toPages(eventSlugs, "/news&events/events", "monthly", 0.6));
  } catch (error) {
    console.error("Sitemap: failed to fetch dynamic content from Strapi", error);
  }

  return [...staticPages, ...dynamicPages].map((page) => ({
    ...page,
    url: escapeXml(page.url),
  }));
}
