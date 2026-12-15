"use client";

import CatalogNotice from "@/components/CatalogNotice";
import { useMemo, useEffect } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { usePageState } from "@/lib/usePageState";
import { motion, AnimatePresence } from "framer-motion";
import { FaSearch, FaTimes, FaFilter, FaChevronDown } from "react-icons/fa";
import { slugify } from "@/lib/slug";
import BackLink from "@/components/BackLink";
import { containerVariants, itemVariants } from "@/lib/animations";

const DEFAULT_CARD_COLORS = "bg-slate-50 before:bg-slate-400 dark:bg-slate-900";
const CARD_COLORS_BY_REGION = new Map([
  ["local", "bg-emerald-50 before:bg-emerald-500 dark:bg-emerald-950/60"],
  ["regional", "bg-amber-50 before:bg-amber-500 dark:bg-amber-950/60"],
  ["national", "bg-sky-50 before:bg-sky-500 dark:bg-sky-950/60"],
  ["international", "bg-violet-50 before:bg-violet-500 dark:bg-violet-950/60"],
]);

const normalizeTeamMembers = (proj) =>
  Array.isArray(proj?.teams)
    ? proj.teams.flatMap((team) =>
        Array.isArray(team?.members)
          ? team.members.map((member) => member?.person).filter(Boolean)
          : []
      )
    : [];

const sortStrings = (values) =>
  Array.from(values)
    .map((v) => (typeof v === "string" ? v : v?.name || v?.title || String(v || "")))
    .map((v) => v.trim())
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));

const normalizeSearchText = (value) =>
  (value || "")
    .toString()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

const parseSearchTerms = (query) =>
  normalizeSearchText(query)
    .split(/\s+/)
    .filter(Boolean);

const toDomainEntries = (proj) => {
  if (Array.isArray(proj?.domains)) {
    return proj.domains
      .map((d) => {
        const name = typeof d === "string" ? d : d?.name || "";
        const slug = d?.slug || slugify(name);
        return name ? { name, slug } : null;
      })
      .filter(Boolean);
  }

  if (Array.isArray(proj?.domain)) {
    return proj.domain
      .map((name) => {
        const safeName = typeof name === "string" ? name.trim() : "";
        return safeName ? { name: safeName, slug: slugify(safeName) } : null;
      })
      .filter(Boolean);
  }

  return [];
};

const normalizeProject = (p) => {
  const domainEntries = toDomainEntries(p);
  const domainNames = domainEntries.map((d) => d.name).filter(Boolean);

  const memberObjs = Array.isArray(p?.members) ? p.members : [];
  const memberNames = memberObjs.map((m) => m?.name || m).filter(Boolean);
  const memberSlugs = memberObjs.map((m) => m?.slug).filter(Boolean);

  const contributorObjs = Array.isArray(p?.contributors) ? p.contributors : [];
  const contributorNames = contributorObjs.map((c) => c?.name || c).filter(Boolean);
  const contributorSlugs = contributorObjs.map((c) => c?.slug).filter(Boolean);

  const themeObjs = Array.isArray(p?.themes) ? p.themes : [];
  const themeNames = themeObjs
    .map((t) => (typeof t === "string" ? t : t?.name || ""))
    .map((t) => t.trim())
    .filter(Boolean);

  const themeSlugs = themeObjs
    .map((t) => (typeof t === "string" ? slugify(t) : t?.slug || slugify(t?.name || "")))
    .filter(Boolean);

  // Merge team members + contributors for filter purposes (de-duplicated by name)
  const teamMemberObjs = normalizeTeamMembers(p);
  const teamMemberNames = teamMemberObjs.map((m) => m?.name || m).filter(Boolean);
  const teamMemberSlugs = teamMemberObjs.map((m) => m?.slug).filter(Boolean);
  const allMemberNames = [...new Set([...memberNames, ...teamMemberNames, ...contributorNames])];
  const allMemberSlugs = [...new Set([...memberSlugs, ...teamMemberSlugs, ...contributorSlugs])];

  const leadName = p?.leadName || p?.lead || "";
  const leadSlug = p?.leadSlug || p?.leadDetails?.slug || "";

  return {
    title: p?.title || "",
    slug: p?.slug || "",
    lead: leadName,
    leadSlug,
    regions: p?.region ? [String(p.region)] : [],
    domains: domainEntries,
    domainNames,
    members: allMemberNames,
    memberSlugs: allMemberSlugs,
    contributors: contributorObjs,
    themes: themeNames,
    themeSlugs,
    isIndustryEngagement: Boolean(p?.isIndustryEngagement),
  };
};

export default function ProjectsClient({ projects: rawProjects = [], pageData, isArchive = false }) {
  const searchParams = useSearchParams();

  const t = (key, params) => {
    switch (key) {
      case "title": return isArchive ? (pageData?.archiveTitle || "Archived Projects") : (pageData?.title || "Projects");
      case "subtitle": return isArchive ? (pageData?.archiveSubtitle || "Explore past research projects.") : (pageData?.subtitle || "Explore our research projects across various domains");
      case "searchPlaceholder": return pageData?.searchPlaceholder || "Search projects by title, lead, department...";
      case "filters": return "Filters";
      case "region": return "Region";
      case "allRegions": return pageData?.allRegions || "All regions";
      case "department": return "Department";
      case "allDepartments": return pageData?.allDepartments || "All departments";
      case "lead": return "Lead";
      case "allLeads": return pageData?.allLeads || "All leads";
      case "member": return "Member";
      case "allMembers": return pageData?.allMembers || "All members";
      case "theme": return "Theme";
      case "filterByTheme": return "Filter by theme...";
      case "projectsFound": return (pageData?.resultsSingular || "Found {count} project").replace("{count}", params?.count ?? 0);
      case "projectsFoundPlural": return (pageData?.resultsPlural || "Found {count} projects").replace("{count}", params?.count ?? 0);
      case "clearAllFilters": return "Clear all filters";
      case "leadLabel": return "Lead:";
      case "dept": return "Dept:";
      case "noProjects": return pageData?.emptyState || "No projects match your search criteria.";
      case "clearFilters": return "Clear filters";
      default: return key;
    }
  };
  
  // ---- State filters ----
  // Persisted per history entry so browser Back/Forward restores the view,
  // while a fresh visit to the page starts from the defaults.
  const [q, setQ] = usePageState("q", "");
  const [regionFilter, setRegionFilter] = usePageState("region", "");
  const [domainFilter, setDomainFilter] = usePageState("domain", "");
  const [leadFilter, setLeadFilter] = usePageState("lead", "");
  const [memberFilter, setMemberFilter] = usePageState("member", "");
  const [themeFilter, setThemeFilter] = usePageState("theme", "");
  const [showFilters, setShowFilters] = usePageState("filtersOpen", false);

  // Read theme from URL params (from themes page)
  useEffect(() => {
    const themeParam = searchParams.get("theme");
    if (themeParam) {
      setThemeFilter(themeParam);
      setShowFilters(true);
    }
  }, [searchParams, setThemeFilter, setShowFilters]);

  const projects = useMemo(() => {
    const src = Array.isArray(rawProjects) ? rawProjects : [];
    return src
      .map((p) => normalizeProject(p))
      .filter((p) => p.title && !p.isIndustryEngagement);
  }, [rawProjects]);

  const { allRegions, allDomains, allLeads, allMembers } = useMemo(() => {
    const regions = new Set();
    const domains = new Set();
    const leads = new Set();
    const members = new Set();

    projects.forEach((p) => {
      (p.regions || []).forEach((r) => r && regions.add(r));
      (p.domainNames || []).forEach((d) => d && domains.add(d));
      if (p.lead) leads.add(p.lead);
      (p.members || []).forEach((m) => m && members.add(m));
    });

    return {
      allRegions: sortStrings(regions),
      allDomains: sortStrings(domains),
      allLeads: sortStrings(leads),
      allMembers: sortStrings(members),
    };
  }, [projects]);

  const filtered = useMemo(() => {
    const terms = parseSearchTerms(q);
    const normalizedTheme = normalizeSearchText(themeFilter);

    return projects.filter((p) => {
      const haystack = normalizeSearchText(
        [
          p.title,
          p.lead,
          ...p.regions,
          ...p.domainNames,
          ...p.members,
          ...p.themes,
        ].join(" ")
      );

      const matchesSearch =
        terms.length === 0 || terms.every((term) => haystack.includes(term));

      const matchesRegion = !regionFilter || (p.regions || []).includes(regionFilter);
      const matchesDomain = !domainFilter || (p.domainNames || []).includes(domainFilter);
      const matchesLead = !leadFilter || p.lead === leadFilter;
      const matchesMember = !memberFilter || (p.members || []).includes(memberFilter);
      const matchesTheme =
        !themeFilter ||
        p.themes.some((t) => normalizeSearchText(t).includes(normalizedTheme)) ||
        p.themeSlugs.some((t) => normalizeSearchText(t).includes(normalizedTheme));

      return (
        matchesSearch &&
        matchesRegion &&
        matchesDomain &&
        matchesLead &&
        matchesMember &&
        matchesTheme
      );
    });
  }, [projects, q, regionFilter, domainFilter, leadFilter, memberFilter, themeFilter]);

  const hasActiveFilters = q || regionFilter || domainFilter || leadFilter || memberFilter || themeFilter;

  const clearFilters = () => {
    setQ("");
    setRegionFilter("");
    setDomainFilter("");
    setLeadFilter("");
    setMemberFilter("");
    setThemeFilter("");
  };

  return (
    <div className="page-container">
      <div className="content-wrapper content-padding">
        <motion.div variants={containerVariants} initial="hidden" animate="visible">
                              <motion.div variants={itemVariants} className="page-header">
            {isArchive && (
              <div className="mb-4">
                <BackLink
                  href="/research/projects"
                  className="inline-flex items-center gap-2 text-sm text-gray-500 hover:text-gray-900 dark:hover:text-gray-100 transition-colors font-medium"
                >
                  <svg viewBox="0 0 24 24" className="w-4 h-4 rotate-180" aria-hidden="true">
                    <path fill="currentColor" d="M12 4l-1.41 1.41L16.17 11H4v2h12.17l-5.58 5.59L12 20l8-8z" />
                  </svg>
                  {pageData?.backToProjects || "Back to Projects"}
                </BackLink>
              </div>
            )}
            <h1 className="page-header-title">{t("title")}</h1>
            <p className="page-header-subtitle">
              {t("subtitle")}
            </p>
          </motion.div>

          {/* Search bar - prominently placed at top */}
          <motion.div variants={itemVariants} className="mb-6">
            <div className="max-w-2xl mx-auto">
              <div className="relative">
                <FaSearch className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  aria-label={t("searchPlaceholder")}
                  placeholder={t("searchPlaceholder")}
                  className="input pl-11 pr-10 text-base"
                />
                {q && (
                  <button
                    type="button"
                    onClick={() => setQ("")}
                    aria-label={t("clearAllFilters") || "Clear search"}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                  >
                    <FaTimes aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </motion.div>

          {/* Filter toggle button */}
          <motion.div variants={itemVariants} className="flex justify-center mb-6">
            <button
              type="button"
              onClick={() => setShowFilters(!showFilters)}
              aria-expanded={showFilters}
              aria-controls="project-filters-panel"
              className={`
                inline-flex items-center gap-2 px-4 py-2 rounded-lg font-medium text-sm transition-all
                ${showFilters || hasActiveFilters
                  ? "bg-primary-100 text-primary-700 dark:bg-primary-900/30 dark:text-primary-300"
                  : "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700"
                }
              `}
            >
              <FaFilter className="text-xs" />
              {t("filters")}
              {hasActiveFilters && (
                <span className="w-2 h-2 rounded-full bg-primary-600 dark:bg-accent-400" />
              )}
              <FaChevronDown
                className={`text-xs transition-transform duration-200 ${
                  showFilters ? "rotate-180" : ""
                }`}
              />
            </button>
          </motion.div>

          {/* Collapsible filters panel */}
          <AnimatePresence>
            {showFilters && (
              <motion.div
                id="project-filters-panel"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.2 }}
                className="overflow-hidden mb-8"
              >
                <div className="card p-6 border border-gray-200 dark:border-gray-700">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {/* Region */}
                    <div>
                      <label className="label" htmlFor="project-region-filter">{t("region")}</label>
                      <select
                        id="project-region-filter"
                        value={regionFilter}
                        onChange={(e) => setRegionFilter(e.target.value)}
                        className="select"
                      >
                        <option value="">{t("allRegions")}</option>
                        {allRegions.map((r) => (
                          <option key={r} value={r}>{r}</option>
                        ))}
                      </select>
                    </div>

                    {/* Department */}
                    <div>
                      <label className="label" htmlFor="project-domain-filter">{t("department")}</label>
                      <select
                        id="project-domain-filter"
                        value={domainFilter}
                        onChange={(e) => setDomainFilter(e.target.value)}
                        className="select"
                      >
                        <option value="">{t("allDepartments")}</option>
                        {allDomains.map((d) => (
                          <option key={d} value={d}>{d}</option>
                        ))}
                      </select>
                    </div>

                    {/* Lead */}
                    <div>
                      <label className="label" htmlFor="project-lead-filter">{t("lead")}</label>
                      <select
                        id="project-lead-filter"
                        value={leadFilter}
                        onChange={(e) => setLeadFilter(e.target.value)}
                        className="select"
                      >
                        <option value="">{t("allLeads")}</option>
                        {allLeads.map((l) => (
                          <option key={l} value={l}>{l}</option>
                        ))}
                      </select>
                    </div>

                    {/* Member */}
                    <div>
                      <label className="label" htmlFor="project-member-filter">{t("member")}</label>
                      <select
                        id="project-member-filter"
                        value={memberFilter}
                        onChange={(e) => setMemberFilter(e.target.value)}
                        className="select"
                      >
                        <option value="">{t("allMembers")}</option>
                        {allMembers.map((m) => (
                          <option key={m} value={m}>{m}</option>
                        ))}
                      </select>
                    </div>

                    {/* Theme */}
                    <div>
                      <label className="label" htmlFor="project-theme-filter">{t("theme")}</label>
                      <input
                        id="project-theme-filter"
                        value={themeFilter}
                        onChange={(e) => setThemeFilter(e.target.value)}
                        placeholder={t("filterByTheme")}
                        className="input"
                      />
                    </div>
                  </div>

                  {hasActiveFilters && (
                    <div className="mt-4 pt-4 border-t border-gray-200 dark:border-gray-700 flex justify-between items-center">
                      <span className="text-sm text-muted">
                        {filtered.length === 1 
                          ? t("projectsFound", { count: filtered.length }) 
                          : t("projectsFoundPlural", { count: filtered.length })
                        }
                      </span>
                      <button
                        type="button"
                        onClick={clearFilters}
                        className="text-sm text-primary-600 dark:text-accent-400 hover:underline"
                      >
                        {t("clearAllFilters")}
                      </button>
                    </div>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <CatalogNotice className="mb-6" />

          {/* Project list */}
          <div>
            {filtered.length ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filtered.map((p, i) => {
                  const projectSlug = p.slug;
                  const cardColors = CARD_COLORS_BY_REGION.get(p.regions[0]) ?? DEFAULT_CARD_COLORS;
                  const content = (
                    <div>
                      <div className="text-lg font-semibold text-gray-900 dark:text-gray-100 group-hover:text-primary-600 dark:group-hover:text-accent-400 transition-colors">
                        {p.title}
                      </div>
                      <div className="mt-3 text-sm text-muted space-y-1.5">
                        {p.lead && (
                          <div className="flex items-center gap-2">
                            <span>{t("leadLabel")}</span>
                            <span className="font-medium text-gray-700 dark:text-gray-300">{p.lead}</span>
                          </div>
                        )}
                        {p.domains.length > 0 && (
                          <div className="flex items-start gap-2">
                            <span>{t("dept")}</span>
                            <div className="flex flex-wrap gap-1">
                              {p.domains.map((d, idx) => (
                                <span
                                  key={`${d.slug}-${idx}`}
                                  className="badge-gray"
                                >
                                  {d.name}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                        {p.regions.length > 0 && (
                          <div className="flex items-center gap-2">
                            <span className="text-gray-500">{t("region")}:</span>
                            <span>{p.regions[0]}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  );

                  return (
                    <motion.div
                      key={`${p.title}-${i}`}
                      variants={itemVariants}
                      className={`card card-hover relative overflow-hidden p-5 before:pointer-events-none before:absolute before:inset-y-0 before:left-0 before:w-1 ${cardColors}`}
                    >
                      {projectSlug ? (
                        <Link
                          href={`/research/projects/${encodeURIComponent(projectSlug)}`}
                          className="block group"
                          aria-label={`Open project ${p.title || `#${i + 1}`}`}
                        >
                          {content}
                        </Link>
                      ) : (
                        <div className="block group">{content}</div>
                      )}
                    </motion.div>
                  );
                })}
              </div>
            ) : (
              <CatalogNotice
                isEmpty={true}
                emptyMessage={t("noProjects")}
                hasActiveFilters={hasActiveFilters}
                onClearFilters={clearFilters}
              />
            )}
          </div>
          {/* Bottom navigation link */}
          <div className="mt-12 text-center">
            <Link
              href={isArchive ? "/research/projects" : "/research/projects/archive"}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-gray-50 border border-gray-200 hover:bg-gray-100 dark:bg-gray-900 dark:border-gray-800 dark:hover:bg-gray-800 text-gray-700 dark:text-gray-300 font-medium transition-colors shadow-sm"
            >
              {isArchive ? (
                <>
                  <svg viewBox="0 0 24 24" className="w-4 h-4 rotate-180" aria-hidden="true">
                    <path fill="currentColor" d="M12 4l-1.41 1.41L16.17 11H4v2h12.17l-5.58 5.59L12 20l8-8z" />
                  </svg>
                  {pageData?.viewActiveProjects || "View Active Projects"}
                </>
              ) : (
                <>
                  {pageData?.viewArchivedProjects || "View Archived Projects"}
                  <svg viewBox="0 0 24 24" className="w-4 h-4" aria-hidden="true">
                    <path fill="currentColor" d="M12 4l-1.41 1.41L16.17 11H4v2h12.17l-5.58 5.59L12 20l8-8z" />
                  </svg>
                </>
              )}
            </Link>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
