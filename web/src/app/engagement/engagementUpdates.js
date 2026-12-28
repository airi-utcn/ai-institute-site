import { awardPath, newsPath } from "../../lib/articles.js";

const ENGAGEMENT_FIELDS = {
  public: "isPublicEngagement",
  academic: "isAcademicEngagement",
  industry: "isIndustryEngagement",
  "high-school": "isHighSchoolEngagement",
};

function first(value) {
  return Array.isArray(value) ? value[0] : value;
}

export function engagementView(query = {}) {
  const tab = first(query.tab);
  const activeTab = tab === "partners" || Object.hasOwn(ENGAGEMENT_FIELDS, tab) ? tab : "public";
  const subTab = activeTab === "industry" && first(query.sub) === "projects" ? "projects" : "info";
  const field = ENGAGEMENT_FIELDS[activeTab];
  const filters = field && subTab === "info" ? { [field]: { $eq: true } } : null;
  return { activeTab, subTab, filters };
}

function cardFields(item) {
  const { id, title, date, image, imageAlt, imageSrcSet, focalPoint } = item;
  return { id, title, date, image, imageAlt, imageSrcSet, focalPoint };
}

export function engagementUpdates(news, events) {
  const articles = news.map((article) => {
    const path = article.category === "award" ? awardPath : newsPath;
    return {
      ...cardFields(article),
      kind: "news",
      description: article.summary,
      href: article.slug ? path(article.slug) : article.linkUrl,
    };
  });
  const listings = events.map((event) => ({
    ...cardFields(event),
    kind: "event",
    description: event.description,
    href: event.slug ? `/news&events/events/${encodeURIComponent(event.slug)}` : null,
  }));
  return [...articles, ...listings].sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));
}
