"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import {
  FaSearch,
  FaTimes,
  FaSortAmountDown,
  FaFlask,
  FaUserTie,
  FaGraduationCap,
  FaGlobe,
  FaHandshake,
  FaTrophy,
  FaUsers,
  FaUserClock,
} from "react-icons/fa";
import TeamCard from "@/components/TeamCard";
import VisitPeriod from "@/components/shared/VisitPeriod";
import { useLocale } from "@/context/LocaleContext";
import { getResearcherCategory, RESEARCHER_CATEGORIES } from "@/lib/people";
import PeopleGraphClient from "./PeopleGraphClient";
import { usePageState } from "@/lib/usePageState";

// This page can render 180+ cards. A fixed 0.04s stagger would take over 7
// seconds to finish, so cap the whole cascade at roughly a quarter second.
const containerVariants = {
  hidden: { opacity: 0 },
  show: (count = 0) => ({
    opacity: 1,
    transition: {
      staggerChildren: count > 0 ? Math.min(0.04, 0.25 / count) : 0.04,
      delayChildren: 0.02,
    },
  }),
};

const itemVariants = {
  hidden: { opacity: 0, y: 8 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.16, ease: "easeOut" },
  },
};

// Avoid React's SSR warning for useLayoutEffect.
const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

function findScrollAnchor(key) {
  const cards = document.querySelectorAll("[data-scroll-anchor]");
  for (const card of cards) {
    if (card.getAttribute("data-scroll-anchor") === key) return card;
  }
  return null;
}

function getVisibleScrollAnchor() {
  if (typeof window === "undefined") return null;

  const cards = document.querySelectorAll("[data-scroll-anchor]");
  let best = null;
  let bestDistance = Infinity;

  for (const card of cards) {
    const rect = card.getBoundingClientRect();
    if (rect.bottom <= 0 || rect.top >= window.innerHeight) continue;

    const distance = Math.abs(rect.top);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = {
        key: card.getAttribute("data-scroll-anchor"),
        top: Math.round(rect.top),
      };
    }
  }

  return best;
}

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

const normalizeSortName = (name) =>
  (name || "")
    .toString()
    .replace(/\s+/g, " ")
    .trim();

const getPersonKey = (person) => {
  if (!person) return "";
  if (person.id !== undefined && person.id !== null) return `id:${person.id}`;
  if (person.slug) return `slug:${person.slug}`;
  if (person.email) return `email:${normalizeSearchText(person.email)}`;
  if (person.name) return `name:${normalizeSearchText(person.name)}:${person.type || "unknown"}`;
  return "";
};

function getCitationCount(person) {
  const value = person?.scholarCitationCount;
  if (typeof value === "number" && !Number.isNaN(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && !Number.isNaN(Number(value))) {
    return Number(value);
  }
  return 0;
}

const getRoleConfig = (type) => {
  const configs = {
    researcher: {
      label: "Researchers",
      icon: FaFlask,
      color: "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300 border-blue-200 dark:border-blue-800",
      chipColor: "bg-blue-600 hover:bg-blue-700",
    },
    staff: {
      label: "Staff",
      icon: FaUserTie,
      color: "bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-300 border-purple-200 dark:border-purple-800",
      chipColor: "bg-purple-600 hover:bg-purple-700",
    },
    student: {
      label: "Students",
      icon: FaGraduationCap,
      color: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 border-amber-200 dark:border-amber-800",
      chipColor: "bg-amber-600 hover:bg-amber-700",
    },
    visiting: {
      label: "Visiting",
      icon: FaGlobe,
      color: "bg-teal-100 text-teal-800 dark:bg-teal-900/40 dark:text-teal-300 border-teal-200 dark:border-teal-800",
      chipColor: "bg-teal-600 hover:bg-teal-700",
    },
    external: {
      label: "External",
      icon: FaHandshake,
      color: "bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300 border-rose-200 dark:border-rose-800",
      chipColor: "bg-rose-600 hover:bg-rose-700",
    },
    alumni: {
      label: "Alumni",
      icon: FaTrophy,
      color: "bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800",
      chipColor: "bg-indigo-600 hover:bg-indigo-700",
    },
    former: {
      label: "Former Researchers",
      icon: FaUserClock,
      color: "bg-slate-100 text-slate-700 dark:bg-slate-800/60 dark:text-slate-300 border-slate-200 dark:border-slate-700",
      chipColor: "bg-slate-600 hover:bg-slate-700",
    },
    team: {
      label: "Teams",
      icon: FaUsers,
      color: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800",
      chipColor: "bg-emerald-600 hover:bg-emerald-700",
    },
  };
  return configs[type] || configs.staff;
};

const RESEARCHER_SORT_OPTIONS = [
  { value: "most-citations", label: "Citations: High to Low" },
  { value: "least-citations", label: "Citations: Low to High" },
  { value: "name-asc", label: "Name: A to Z" },
  { value: "name-desc", label: "Name: Z to A" },
];

function PersonCard({ person, basePath = "/people", showRoleBadge = true, activeFilter = "all", locale }) {
  const roleConfig = getRoleConfig(person.isFormerResearcher ? "former" : person.type);
  const scrollKey = getPersonKey(person);

  const formatSubtype = (typeStr) => {
    if (!typeStr) return null;
    return typeStr
      .split('_')
      .map(w => (w === 'UTCN' || w === 'AIRI') ? w : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(' ');
  };

  const displayRole = person.isFormerResearcher
    ? "Former Researcher"
    : getResearcherCategory(person)?.label || formatSubtype(person.subtype) || roleConfig.label;

  const initials = (person.name || "?")
    .split(" ")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ")
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2);

  const citationCount = getCitationCount(person);
  const showCitationBadge = person.type === "researcher" && activeFilter !== "staff" && activeFilter !== "student";

  return (
    <motion.div
      variants={itemVariants}
      className="card card-hover flex flex-col items-center text-center p-4 relative group"
      data-scroll-anchor={scrollKey}
    >
      {(showRoleBadge || showCitationBadge) && (
        <div className="mb-2 flex w-full flex-wrap items-start gap-1">
          {showRoleBadge && (
            <span className={`max-w-full rounded-full border px-2 py-0.5 text-left text-[10px] font-semibold ${roleConfig.color}`}>
              {displayRole}
            </span>
          )}
          {showCitationBadge && (
            <span
              className="ml-auto shrink-0 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
              title={`${citationCount} Google Scholar citation${citationCount !== 1 ? "s" : ""}`}
            >
              {citationCount.toLocaleString()} {citationCount === 1 ? "cit." : "cits."}
            </span>
          )}
        </div>
      )}

      <Link href={`${basePath}/${encodeURIComponent(person.slug)}`} className="block text-center">
        <div className="w-20 h-20 rounded-full mx-auto mb-3 bg-gradient-to-br from-primary-500 to-primary-700 dark:from-primary-600 dark:to-accent-500 flex items-center justify-center text-white text-xl font-bold shadow-md group-hover:scale-105 transition-transform">
          {person.image ? (
            <img
              src={person.image}
              srcSet={person.imageSrcSet || undefined}
              sizes="80px"
              alt={person.name}
              loading="lazy"
              decoding="async"
              className="w-full h-full rounded-full object-cover"
            />
          ) : (
            <span>{initials}</span>
          )}
        </div>

        <h3 className="heading-3 text-sm font-semibold text-gray-900 dark:text-white line-clamp-1 group-hover:text-primary-600 dark:group-hover:text-accent-400 transition-colors">
          {person.name}
        </h3>

        {person.title && (
          <p className="text-xs text-muted line-clamp-1 mt-0.5">
            {person.title}
          </p>
        )}

        {person.department && (
          <p className="text-[11px] text-gray-500 dark:text-gray-400 line-clamp-1 mt-0.5">
            {person.department.name}
          </p>
        )}
      </Link>
      <VisitPeriod
        startDate={person.visitStartDate}
        endDate={person.visitEndDate}
        locale={locale}
        className="mt-2 text-xs text-muted"
      />
    </motion.div>
  );
}

const SORT_OPTIONS = RESEARCHER_SORT_OPTIONS;

export default function PeopleClient({
  staff = [],
  researchers = [],
  formerResearchers = [],
  visiting = [],
  students = [],
  external = [],
  alumni = [],
  teams = [],
  archivedTeams = [],
  pageData,
  graphNodes = [],
  graphLinks = [],
  departmentColors = {},
}) {
  const locale = useLocale();
  // Persisted per history entry so browser Back/Forward restores the view.
  const [activeSection, setActiveSection] = usePageState("section", "people"); // "people" | "teams"
  const [activeFilter, setActiveFilter] = usePageState("filter", "all");
  const [researcherCategory, setResearcherCategory] = usePageState("researcherCategory", "");
  const [researcherView, setResearcherView] = usePageState("researcherView", "active");
  const [searchQuery, setSearchQuery] = usePageState("query", "");
  const [viewMode, setViewMode] = usePageState("viewMode", "cards");
  const [allSort, setAllSort] = usePageState("allSort", "most-citations");
  const [researcherSort, setResearcherSort] = usePageState("researcherSort", "most-citations");

  // The raw scroll offset is unreliable when the list, filters, or images
  // change size. Remember the card that was at the top of the viewport instead
  // and put that card back at the same spot when this history entry returns.
  const [scrollAnchor, , writeScrollAnchor] = usePageState("scrollAnchor", null);
  const initialScrollAnchor = useRef(scrollAnchor);
  const visibleAnchorRef = useRef(null);

  const captureVisibleAnchor = useCallback(() => {
    const anchor = getVisibleScrollAnchor();
    if (anchor) visibleAnchorRef.current = anchor;
  }, []);

  useEffect(() => {
    let frame = 0;

    const scheduleCapture = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        captureVisibleAnchor();
      });
    };

    captureVisibleAnchor();
    window.addEventListener("scroll", scheduleCapture, { passive: true });
    window.addEventListener("resize", scheduleCapture, { passive: true });

    return () => {
      window.removeEventListener("scroll", scheduleCapture);
      window.removeEventListener("resize", scheduleCapture);
      if (frame) cancelAnimationFrame(frame);

      // Save the last visible card for this history entry. Using an
      // imperative write here means it still lands even if React never
      // renders the value before unmounting.
      if (visibleAnchorRef.current?.key) {
        writeScrollAnchor(visibleAnchorRef.current);
      }
    };
  }, [captureVisibleAnchor, writeScrollAnchor]);

  useIsomorphicLayoutEffect(() => {
    const anchor = initialScrollAnchor.current;
    if (!anchor?.key) return;

    let cancelled = false;
    let frame = 0;
    const timers = [];

    const restore = () => {
      if (cancelled) return;

      const card = findScrollAnchor(anchor.key);
      if (!card) return;

      const desired =
        window.scrollY + card.getBoundingClientRect().top - anchor.top;

      if (Math.abs(window.scrollY - desired) <= 2) return;

      // Cancel any smooth scroll that the browser/Next started so the
      // position is applied immediately.
      const root = document.documentElement;
      const previousBehavior = root.style.scrollBehavior;
      root.style.scrollBehavior = "auto";
      window.scrollTo(0, desired);
      root.style.scrollBehavior = previousBehavior;
    };

    // Run immediately, then verify once the browser's native history
    // restoration and any late layout work have finished.
    restore();
    frame = requestAnimationFrame(restore);
    timers.push(setTimeout(restore, 120), setTimeout(restore, 450));

    const cancel = () => {
      cancelled = true;
      if (frame) cancelAnimationFrame(frame);
      timers.forEach(clearTimeout);
      removeListeners();
    };

    const events = ["wheel", "touchstart", "keydown", "pointerdown"];
    const removeListeners = () => {
      events.forEach((event) => window.removeEventListener(event, cancel));
    };

    events.forEach((event) =>
      window.addEventListener(event, cancel, { passive: true, once: true })
    );

    return () => {
      cancelled = true;
      if (frame) cancelAnimationFrame(frame);
      timers.forEach(clearTimeout);
      removeListeners();
    };
  }, []);

  const title = pageData?.title || "People";
  const subtitle = pageData?.subtitle || "Meet the researchers, faculty, and collaborative teams shaping AI innovation at AIRi.";
  const tabResearchers = pageData?.tabResearchers || "Researchers";
  const tabFormerResearchers = pageData?.tabFormerResearchers || "Former Researchers";
  const tabStaff = pageData?.tabStaff || "Staff";
  const tabStudents = pageData?.tabStudents || "Students";
  const tabVisiting = pageData?.tabVisiting || "Visiting Scholars";
  const tabExternal = pageData?.tabExternal || "External Collaborators";
  const tabAlumni = pageData?.tabAlumni || "Alumni";
  const tabTeams = pageData?.tabTeams || pageData?.detailsTeams || "Teams";
  const cardsViewLabel = pageData?.cardsView || "Cards View";
  const graphViewLabel = pageData?.graphView || "Graph View";

  const allPeopleFlat = useMemo(() => {
    const merged = [
      ...researchers.map((p) => ({ ...p, type: p.type || "researcher" })),
      ...formerResearchers.map((p) => ({ ...p, type: p.type || "researcher", isFormerResearcher: true })),
      ...staff.map((p) => ({ ...p, type: p.type || "staff" })),
      ...students.map((p) => ({ ...p, type: p.type || "student" })),
      ...visiting.map((p) => ({ ...p, type: p.type || "visiting" })),
      ...external.map((p) => ({ ...p, type: p.type || "external" })),
      ...alumni.map((p) => ({ ...p, type: p.type || "alumni" })),
    ];

    const seen = new Set();
    return merged.filter((person) => {
      const key = getPersonKey(person);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [staff, researchers, formerResearchers, visiting, students, external, alumni]);

  const staffLookup = useMemo(() => {
    const map = {};
    for (const p of allPeopleFlat) {
      if (p.slug) map[p.slug] = p;
    }
    return map;
  }, [allPeopleFlat]);

  const researcherCounts = useMemo(() => {
    let active = 0;
    let former = 0;
    allPeopleFlat.forEach((person) => {
      if (person.type !== "researcher") return;
      if (person.isFormerResearcher) former += 1;
      else active += 1;
    });
    return { active, former };
  }, [allPeopleFlat]);

  const filterOptions = useMemo(() => {
    const counts = {};
    allPeopleFlat.forEach((p) => {
      const countKey = p.isFormerResearcher ? "former" : p.type;
      counts[countKey] = (counts[countKey] || 0) + 1;
    });

    return [
      { id: "all", label: "All", icon: null, count: allPeopleFlat.length },
      { id: "researcher", label: tabResearchers, ...getRoleConfig("researcher"), count: researcherCounts.active + researcherCounts.former },
      { id: "staff", label: tabStaff, ...getRoleConfig("staff"), count: counts.staff || 0 },
      { id: "student", label: tabStudents, ...getRoleConfig("student"), count: counts.student || 0 },
      { id: "visiting", label: tabVisiting, ...getRoleConfig("visiting"), count: counts.visiting || 0 },
      { id: "external", label: tabExternal, ...getRoleConfig("external"), count: counts.external || 0 },
      { id: "alumni", label: tabAlumni, ...getRoleConfig("alumni"), count: counts.alumni || 0 },
    ].filter((option) => option.count > 0 || option.id === "all");
  }, [allPeopleFlat, researcherCounts, tabResearchers, tabStaff, tabStudents, tabVisiting, tabExternal, tabAlumni]);

  const displayedPeople = useMemo(() => {
    const terms = parseSearchTerms(searchQuery);
    const currentSort = activeFilter === "researcher" ? researcherSort : allSort;

    let searchResults = allPeopleFlat;
    if (terms.length > 0) {
      searchResults = allPeopleFlat.filter((p) => {
        const searchable = normalizeSearchText(
          [p.name, p.title, p.email, p.department?.name, p.type, getResearcherCategory(p)?.label]
            .filter(Boolean).join(" ")
        );
        return terms.every((term) => searchable.includes(term));
      });
    }

    const filtered = searchResults.filter((p) => {
      if (researcherCategory && getResearcherCategory(p)?.subtype !== researcherCategory) return false;
      if (activeFilter === "researcher") {
        const isResearcher = p.type === "researcher";
        return isResearcher && (researcherView === "former" ? p.isFormerResearcher === true : !p.isFormerResearcher);
      }
      return activeFilter === "all" || p.type === activeFilter;
    });

    return filtered.sort((a, b) => {
      if (currentSort === "most-citations") {
        const countA = getCitationCount(a);
        const countB = getCitationCount(b);
        if (countB !== countA) return countB - countA;
      }
      if (currentSort === "least-citations") {
        const countA = getCitationCount(a);
        const countB = getCitationCount(b);
        if (countA !== countB) return countA - countB;
      }
      if (currentSort === "name-asc") {
        return normalizeSortName(a.name).localeCompare(normalizeSortName(b.name));
      }
      if (currentSort === "name-desc") {
        return normalizeSortName(b.name).localeCompare(normalizeSortName(a.name));
      }
      return 0;
    });
  }, [allPeopleFlat, activeFilter, researcherCategory, researcherView, searchQuery, allSort, researcherSort]);

  const displayedTeams = useMemo(() => {
    if (activeSection !== "teams") return [];
    const terms = parseSearchTerms(searchQuery);
    if (!terms.length) return teams;

    return teams.filter((t) => {
      const memberNames = (t.members || []).map((m) => m.person?.name || m.name || "").join(" ");
      const projectTitles = (t.projects || []).map((p) => p.title || "").join(" ");
      const deptName = t.department?.name || "";
      const haystack = normalizeSearchText([t.name, t.description, deptName, memberNames, projectTitles].join(" "));
      return terms.every((term) => haystack.includes(term));
    });
  }, [teams, activeSection, searchQuery]);

  const handleFilterChange = (filterId) => {
    if (filterId === "researcher" && activeFilter !== "researcher") {
      setResearcherView("active");
    }
    if (researcherCategory && filterId !== "all") {
      const selectedCategory = RESEARCHER_CATEGORIES.find(({ subtype }) => subtype === researcherCategory);
      if (selectedCategory?.type !== filterId) setResearcherCategory("");
    }
    setActiveFilter(filterId);
  };

  const categoryOptions = RESEARCHER_CATEGORIES.filter(({ type }) => activeFilter === "all" || activeFilter === type);
  const hasPeopleFilters = searchQuery || activeFilter !== "all" || researcherCategory;
  const activeRoleLabel = filterOptions.find((filter) => filter.id === activeFilter)?.label.toLowerCase() || "people";
  const displayedRoleLabel = activeFilter === "researcher" && researcherView === "former" ? "former researchers" : activeRoleLabel;
  const resultSummary = researcherCategory
    ? `Showing ${displayedPeople.length} matching ${displayedPeople.length === 1 ? "person" : "people"}`
    : `Showing ${displayedPeople.length} ${displayedRoleLabel}`;
  const emptyPeopleMessage = researcherCategory
    ? "No people match this researcher category."
    : `No ${activeRoleLabel} available.`;
  const currentSort = activeFilter === "researcher" ? researcherSort : allSort;
  const setCurrentSort = activeFilter === "researcher" ? setResearcherSort : setAllSort;

  return (
    <div className="page-container py-12">
      <div className="content-wrapper content-padding">
        <motion.div
          className="page-header text-center mb-8"
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
        >
          <h1 className="page-header-title">{title}</h1>
          <p className="page-header-subtitle">{subtitle}</p>
          <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
            {/* Sub-option switcher: People vs Teams */}
            <div className="inline-flex rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-100/80 dark:bg-gray-900/60 p-1 shadow-inner">
              <button
                onClick={() => {
                  setActiveSection("people");
                  setSearchQuery("");
                }}
                className={`flex items-center gap-2 px-5 py-2 text-sm font-semibold rounded-lg transition-all duration-200 ${
                  activeSection === "people"
                    ? "bg-white dark:bg-gray-800 text-primary-600 dark:text-primary-400 shadow-sm"
                    : "text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"
                }`}
              >
                <FaUserTie className="w-3.5 h-3.5" />
                <span>{pageData?.detailsPeople || "People"}</span>
                <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                  activeSection === "people"
                    ? "bg-primary-50 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300"
                    : "bg-gray-200/70 dark:bg-gray-800 text-gray-500 dark:text-gray-400"
                }`}>
                  {allPeopleFlat.length}
                </span>
              </button>
              <button
                onClick={() => {
                  setActiveSection("teams");
                  setSearchQuery("");
                }}
                className={`flex items-center gap-2 px-5 py-2 text-sm font-semibold rounded-lg transition-all duration-200 ${
                  activeSection === "teams"
                    ? "bg-white dark:bg-gray-800 text-primary-600 dark:text-primary-400 shadow-sm"
                    : "text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"
                }`}
              >
                <FaUsers className="w-3.5 h-3.5" />
                <span>{tabTeams}</span>
                <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                  activeSection === "teams"
                    ? "bg-primary-50 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300"
                    : "bg-gray-200/70 dark:bg-gray-800 text-gray-500 dark:text-gray-400"
                }`}>
                  {teams.length}
                </span>
              </button>
            </div>

            {/* View Mode switcher: Cards vs Graph (applicable to People section) */}
            {activeSection === "people" && (
              <div className="inline-flex rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-900/50 p-1">
                <button
                  onClick={() => setViewMode("cards")}
                  className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
                    viewMode === "cards"
                      ? "bg-white dark:bg-gray-800 text-gray-900 dark:text-white shadow-sm"
                      : "text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
                  }`}
                >
                  {cardsViewLabel}
                </button>
                <button
                  onClick={() => setViewMode("graph")}
                  className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
                    viewMode === "graph"
                      ? "bg-white dark:bg-gray-800 text-gray-900 dark:text-white shadow-sm"
                      : "text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
                  }`}
                >
                  {graphViewLabel}
                </button>
              </div>
            )}
          </div>
        </motion.div>


        {/* Search bar */}
        {(activeSection === "teams" || viewMode === "cards") && (
          <motion.div
            className="max-w-2xl mx-auto mb-6"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
          >
            <div className="relative">
              <FaSearch className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
              <input
                type="text"
                placeholder={
                  activeSection === "teams"
                    ? "Search teams by name, department, member, or project..."
                    : (pageData?.searchPlaceholder || "Search all people by name, title, or department...")
                }
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="input pl-11 pr-10 text-center md:text-left"
                aria-label={activeSection === "teams" ? "Search teams" : "Search people"}
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors"
                  aria-label="Clear search"
                >
                  <FaTimes className="w-4 h-4" />
                </button>
              )}
            </div>
            {searchQuery && (
              <p className="text-center text-xs text-muted mt-2">
                {activeSection === "teams"
                  ? `Searching across all ${teams.length} teams...`
                  : `Searching across all ${allPeopleFlat.length} people...`}
              </p>
            )}
          </motion.div>
        )}

        {/* ─── TEAMS SECTION ─── */}
        {activeSection === "teams" && (
          <>
            {searchQuery && (
              <motion.p className="text-center text-muted text-sm mb-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                Found {displayedTeams.length} team{displayedTeams.length !== 1 ? "s" : ""} for &quot;{searchQuery}&quot;
              </motion.p>
            )}

            <AnimatePresence mode="wait">
              {displayedTeams.length === 0 ? (
                <motion.div
                  key="empty-teams"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                >
                  <div className="text-center py-16">
                    <p className="text-gray-600 dark:text-gray-400 mb-4">
                      {searchQuery
                        ? `No teams found matching "${searchQuery}"`
                        : "No teams available."}
                    </p>
                    {searchQuery && (
                      <button
                        onClick={() => setSearchQuery("")}
                        className="text-sm font-medium text-primary-600 hover:text-primary-700 dark:text-primary-400 underline"
                      >
                        Clear search
                      </button>
                    )}
                  </div>
                </motion.div>
              ) : (
                <motion.div
                  key="teams"
                  className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6"
                  variants={containerVariants}
                  custom={displayedTeams.length}
                  initial="hidden"
                  animate="show"
                  exit={{ opacity: 0 }}
                >
                  {displayedTeams.map((team, idx) => (
                    <TeamCard
                      key={team.slug || team.id || idx}
                      team={team}
                      scrollKey={team.slug || team.id}
                      staffLookup={staffLookup}
                      t={(k) => {
                        if (k === 'lead') return 'Team Lead';
                        if (k === 'members') return 'Members';
                        if (k === 'projects') return 'Projects';
                        return k;
                      }}
                    />
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </>
        )}

        {/* ─── PEOPLE SECTION ─── */}
        {activeSection === "people" && viewMode === "cards" && (
          <>
            <motion.div
              className="mb-8"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.3 }}
            >
              <div className="text-center mb-3">
                <span className="text-sm text-muted font-medium">Filter by role:</span>
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                {filterOptions.map((filter) => {
                  const isActive = activeFilter === filter.id;
                  const Icon = filter.icon;

                  return (
                    <button
                      key={filter.id}
                      onClick={() => handleFilterChange(filter.id)}
                      className={`
                        px-4 py-2 rounded-full font-medium text-sm transition-all duration-200
                        flex items-center gap-2
                        ${
                          isActive
                            ? `${filter.chipColor || "bg-primary-600"} text-white shadow-lg`
                            : "bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-700"
                        }
                      `}
                    >
                      {Icon && <Icon className="w-4 h-4" />}
                      <span>{filter.label}</span>
                      <span
                        className={`
                        text-xs px-1.5 py-0.5 rounded-full font-semibold
                        ${isActive ? "bg-white/25 text-white" : "bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-400"}
                      `}
                      >
                        {filter.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </motion.div>

            {activeFilter === "researcher" && (
              <motion.div
                className="flex justify-center mb-6 -mt-2"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2 }}
              >
                <div className="inline-flex rounded-full border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-1 shadow-sm">
                  <button
                    onClick={() => setResearcherView("active")}
                    className={`flex items-center gap-2 px-4 py-1.5 rounded-full text-sm font-medium transition-all ${
                      researcherView === "active"
                        ? "bg-blue-600 text-white shadow"
                        : "text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800"
                    }`}
                  >
                    <FaFlask className="w-3.5 h-3.5" />
                    <span>Active</span>
                    <span className={`text-xs px-1.5 py-0.5 rounded-full font-semibold ${
                      researcherView === "active" ? "bg-white/25 text-white" : "bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-400"
                    }`}>
                      {researcherCounts.active}
                    </span>
                  </button>
                  <button
                    onClick={() => setResearcherView("former")}
                    className={`flex items-center gap-2 px-4 py-1.5 rounded-full text-sm font-medium transition-all ${
                      researcherView === "former"
                        ? "bg-slate-600 text-white shadow"
                        : "text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800"
                    }`}
                  >
                    <FaUserClock className="w-3.5 h-3.5" />
                    <span>{tabFormerResearchers}</span>
                    <span className={`text-xs px-1.5 py-0.5 rounded-full font-semibold ${
                      researcherView === "former" ? "bg-white/25 text-white" : "bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-400"
                    }`}>
                      {researcherCounts.former}
                    </span>
                  </button>
                </div>
              </motion.div>
            )}

            {categoryOptions.length > 0 && (
              <div className="mb-6 flex flex-wrap items-center justify-center gap-2 text-sm font-medium text-muted">
                <label htmlFor="researcher-category">Researcher category</label>
                <select
                  id="researcher-category"
                  value={researcherCategory}
                  onChange={(event) => setResearcherCategory(event.target.value)}
                  className="max-w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-gray-800 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100"
                >
                  <option value="">All categories</option>
                  {categoryOptions.map(({ subtype, label }) => (
                    <option key={subtype} value={subtype}>{label}</option>
                  ))}
                </select>
              </div>
            )}

            <AnimatePresence>
              {(activeFilter === "all" || activeFilter === "researcher") && (
                <motion.div
                  key="sort-dropdown"
                  className="flex justify-center mb-6"
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.2 }}
                >
                  <div className="relative w-full max-w-sm">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                      <FaSortAmountDown className="w-4 h-4 text-primary-600 dark:text-accent-400" />
                    </div>
                    <select
                      value={currentSort}
                      onChange={(e) => setCurrentSort(e.target.value)}
                      className="input pl-10 pr-10 appearance-none cursor-pointer bg-white dark:bg-gray-800 w-full"
                      aria-label={activeFilter === "researcher" ? "Sort researchers by citations" : "Sort list"}
                    >
                      {SORT_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <div className="pointer-events-none absolute inset-y-0 right-3 flex items-center">
                      <svg className="w-4 h-4 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                      </svg>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {hasPeopleFilters && (
              <motion.p className="text-center text-muted text-sm mb-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                {searchQuery
                  ? `Found ${displayedPeople.length} result${displayedPeople.length !== 1 ? "s" : ""} for "${searchQuery}"`
                  : resultSummary}
              </motion.p>
            )}

            <AnimatePresence mode="wait">
              {displayedPeople.length === 0 ? (
            <motion.div
              key="empty"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              <div className="text-center py-16">
                <p className="text-gray-600 dark:text-gray-400 mb-4">
                  {searchQuery
                    ? `No people found matching "${searchQuery}"`
                    : emptyPeopleMessage}
                </p>
                {hasPeopleFilters && (
                  <button
                    onClick={() => { setSearchQuery(""); setActiveFilter("all"); setResearcherCategory(""); }}
                    className="text-sm font-medium text-primary-600 hover:text-primary-700 dark:text-primary-400 underline"
                  >
                    Clear filters
                  </button>
                )}
              </div>
            </motion.div>
          ) : (
            <motion.div
              key={`${activeFilter}-${researcherView}-${researcherSort}`}
              className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4"
              variants={containerVariants}
              custom={displayedPeople.length}
              initial="hidden"
              animate="show"
              exit={{ opacity: 0 }}
            >
              {displayedPeople.map((person) => (
                <PersonCard
                  key={getPersonKey(person)}
                  person={person}
                  basePath="/people"
                  showRoleBadge={true}
                  activeFilter={activeFilter}
                  locale={locale}
                />
              ))}
            </motion.div>
          )}
        </AnimatePresence>

          </>
        )}

        {activeSection === "people" && viewMode === "graph" && (
           <motion.div
             initial={{ opacity: 0, y: 10 }}
             animate={{ opacity: 1, y: 0 }}
             exit={{ opacity: 0 }}
             className="w-full h-[75vh] min-h-[600px] rounded-2xl overflow-hidden shadow-xl border border-gray-200 dark:border-gray-800 relative bg-[#0b0f17]"
           >
             <PeopleGraphClient nodes={graphNodes} links={graphLinks} departmentColors={departmentColors} />
           </motion.div>
        )}
      </div>
    </div>
  );
}
