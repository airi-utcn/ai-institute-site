"use client";

import {
  useCallback,
  useDeferredValue,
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
import { getPersonSubtypeLabel } from "@/lib/people";
import { getPeopleUi, formatUi } from "@/lib/peopleUi";
import PeopleGraphClient from "./PeopleGraphClient";
import { usePageState } from "@/lib/usePageState";
import {
  UNSET_SUBTYPE,
  countBySubtype,
  countByTab,
  filterPeople,
  getCitationCount,
  getDefaultSort,
  getMatchesByTab,
  getSortValues,
  getSubtypeOptionsForTab,
  isSortValid,
  normalizeSearchText,
  sortPeople,
} from "./peopleFilters";
import { usePeopleUrlState } from "./usePeopleUrlState";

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

const getPersonKey = (person) => {
  if (!person) return "";
  if (person.id !== undefined && person.id !== null) return `id:${person.id}`;
  if (person.slug) return `slug:${person.slug}`;
  if (person.email) return `email:${normalizeSearchText(person.email)}`;
  if (person.name) return `name:${normalizeSearchText(person.name)}:${person.type || "unknown"}`;
  return "";
};

const getRoleConfig = (type) => {
  const configs = {
    all: {
      label: "All",
      singularLabel: "People",
      singularLabelRo: "Oameni",
      icon: null,
      color: "bg-primary-100 text-primary-800 dark:bg-primary-900/40 dark:text-primary-300 border-primary-200 dark:border-primary-800",
      chipColor: "bg-primary-600 hover:bg-primary-700",
    },
    researcher: {
      label: "Researchers",
      singularLabel: "Researcher",
      singularLabelRo: "Cercetător",
      icon: FaFlask,
      color: "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300 border-blue-200 dark:border-blue-800",
      chipColor: "bg-blue-600 hover:bg-blue-700",
    },
    staff: {
      label: "Staff",
      singularLabel: "Staff",
      singularLabelRo: "Personal",
      icon: FaUserTie,
      color: "bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-300 border-purple-200 dark:border-purple-800",
      chipColor: "bg-purple-600 hover:bg-purple-700",
    },
    student: {
      label: "Students",
      singularLabel: "Student",
      singularLabelRo: "Student",
      icon: FaGraduationCap,
      color: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 border-amber-200 dark:border-amber-800",
      chipColor: "bg-amber-600 hover:bg-amber-700",
    },
    visiting: {
      label: "Visitors",
      singularLabel: "Visitor",
      singularLabelRo: "Vizitator",
      icon: FaGlobe,
      color: "bg-teal-100 text-teal-800 dark:bg-teal-900/40 dark:text-teal-300 border-teal-200 dark:border-teal-800",
      chipColor: "bg-teal-600 hover:bg-teal-700",
    },
    external: {
      label: "External",
      singularLabel: "External collaborator",
      singularLabelRo: "Colaborator extern",
      icon: FaHandshake,
      color: "bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300 border-rose-200 dark:border-rose-800",
      chipColor: "bg-rose-600 hover:bg-rose-700",
    },
    alumni: {
      label: "Alumni",
      singularLabel: "Alumnus",
      singularLabelRo: "Absolvent",
      icon: FaTrophy,
      color: "bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800",
      chipColor: "bg-indigo-600 hover:bg-indigo-700",
    },
    former: {
      label: "Former Researchers",
      singularLabel: "Former Researcher",
      singularLabelRo: "Cercetător fost",
      icon: FaUserClock,
      color: "bg-slate-100 text-slate-700 dark:bg-slate-800/60 dark:text-slate-300 border-slate-200 dark:border-slate-700",
      chipColor: "bg-slate-600 hover:bg-slate-700",
    },
    team: {
      label: "Teams",
      singularLabel: "Team",
      singularLabelRo: "Echipă",
      icon: FaUsers,
      color: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800",
      chipColor: "bg-emerald-600 hover:bg-emerald-700",
    },
  };
  return configs[type] || configs.staff;
};

function PersonCard({ person, basePath = "/people", showRoleBadge = true, locale, ui }) {
  const roleConfig = getRoleConfig(person.isFormerResearcher ? "former" : person.type);
  const scrollKey = getPersonKey(person);

  const roleFallback =
    locale === "ro"
      ? roleConfig.singularLabelRo || roleConfig.singularLabel
      : roleConfig.singularLabel;

  const displayRole = person.isFormerResearcher
    ? ui.formerResearcher
    : getPersonSubtypeLabel(person, locale) ||
      roleFallback ||
      roleConfig.label;

  const initials = (person.name || "?")
    .split(" ")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ")
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2);

  const citationCount = getCitationCount(person);
  const showCitationBadge = person.type === "researcher";
  const departmentName =
    person.departmentInfo?.name ||
    (typeof person.department === "string" ? person.department : person.department?.name);

  return (
    <motion.div
      variants={itemVariants}
      className="card card-hover flex flex-col items-center text-center p-4 relative group"
      data-scroll-anchor={scrollKey}
    >
      {(showRoleBadge || showCitationBadge) && (
        <div className="mb-2 flex w-full flex-wrap items-start gap-1">
          {showRoleBadge && (
            <span className={`max-w-full truncate rounded-full border px-2 py-0.5 text-left text-[10px] font-semibold ${roleConfig.color}`} title={displayRole}>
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
              alt=""
              loading="lazy"
              decoding="async"
              className="w-full h-full rounded-full object-cover"
            />
          ) : (
            <span>{initials}</span>
          )}
        </div>

        <h2 className="heading-3 text-sm font-semibold text-gray-900 dark:text-white line-clamp-1 group-hover:text-primary-600 dark:group-hover:text-accent-400 transition-colors">
          {person.name}
        </h2>

        {person.title && (
          <p className="text-xs text-muted line-clamp-1 mt-0.5">
            {person.title}
          </p>
        )}

        {departmentName && (
          <p className="text-[11px] text-gray-500 dark:text-gray-400 line-clamp-1 mt-0.5">
            {departmentName}
          </p>
        )}
      </Link>
      <VisitPeriod
        startDate={person.visitStartDate}
        endDate={person.visitEndDate}
        locale={locale}
        label={ui.visitPeriod}
        className="mt-2 text-xs text-muted"
      />
    </motion.div>
  );
}

export default function PeopleClient({
  staff = [],
  researchers = [],
  formerResearchers = [],
  visiting = [],
  students = [],
  external = [],
  alumni = [],
  teams = [],
  pageData,
  graphNodes = [],
  graphLinks = [],
  initialFilters = {},
}) {
  const locale = useLocale();
  const ui = useMemo(() => getPeopleUi(locale), [locale]);
  // Persisted per history entry so browser Back/Forward restores the view.
  const [filters, setFilters] = usePeopleUrlState(initialFilters);
  const { section, tab, subtype, query, view, sort } = filters;
  const deferredQuery = useDeferredValue(query);

  // The raw scroll offset is unreliable when the list, filters, or images
  // change size. Remember the card that was at the top of the viewport instead
  // and put that card back at the same spot when this history entry returns.
  const [scrollAnchor, , writeScrollAnchor] = usePageState("scrollAnchor", null);
  const initialScrollAnchor = useRef(scrollAnchor);
  const visibleAnchorRef = useRef(null);
  const activeTabRef = useRef(null);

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

  // Keep the selected tab visible without scrolling the page vertically.
  useEffect(() => {
    const tabElement = activeTabRef.current;
    const container = tabElement?.parentElement;
    if (!tabElement || !container) return;

    const containerRect = container.getBoundingClientRect();
    const tabRect = tabElement.getBoundingClientRect();
    const padding = 8;

    if (tabRect.left < containerRect.left) {
      container.scrollBy({
        left: tabRect.left - containerRect.left - padding,
        behavior: "smooth",
      });
    } else if (tabRect.right > containerRect.right) {
      container.scrollBy({
        left: tabRect.right - containerRect.right + padding,
        behavior: "smooth",
      });
    }
  }, [tab, section]);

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
  const tabResearchers = pageData?.tabResearchers || ui.researchers;
  const tabFormerResearchers = pageData?.tabFormerResearchers || ui.formerResearchers;
  const tabStaff = pageData?.tabStaff || ui.staff;
  const tabStudents = pageData?.tabStudents || ui.students;
  const tabVisiting = pageData?.tabVisiting || ui.visiting;
  const tabExternal = pageData?.tabExternal || ui.external;
  const tabAlumni = pageData?.tabAlumni || ui.alumni;
  const tabTeams = pageData?.tabTeams || pageData?.detailsTeams || ui.teams;
  const cardsViewLabel = pageData?.cardsView || ui.cardsView;
  const graphViewLabel = pageData?.graphView || ui.graphView;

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

  const formerResearchIds = useMemo(
    () => new Set(formerResearchers.map((person) => person.id).filter((id) => id != null)),
    [formerResearchers]
  );

  const tabCounts = useMemo(() => countByTab(allPeopleFlat), [allPeopleFlat]);

  const tabOptions = useMemo(() => {
    const items = [
      { id: "all", label: pageData?.tabAll || ui.all, config: getRoleConfig("all") },
      { id: "researcher", label: tabResearchers, config: getRoleConfig("researcher") },
      { id: "former", label: tabFormerResearchers, config: getRoleConfig("former") },
      { id: "staff", label: tabStaff, config: getRoleConfig("staff") },
      { id: "student", label: tabStudents, config: getRoleConfig("student") },
      { id: "visiting", label: tabVisiting, config: getRoleConfig("visiting") },
      { id: "external", label: tabExternal, config: getRoleConfig("external") },
      { id: "alumni", label: tabAlumni, config: getRoleConfig("alumni") },
    ];

    return items
      .map((item) => ({ ...item, count: tabCounts[item.id] || 0 }))
      .filter((item) => item.count > 0 || item.id === "all" || item.id === tab);
  }, [
    pageData?.tabAll,
    tabResearchers,
    tabFormerResearchers,
    tabStaff,
    tabStudents,
    tabVisiting,
    tabExternal,
    tabAlumni,
    tabCounts,
    tab,
    ui.all,
  ]);

  const activeTabOption = tabOptions.find((option) => option.id === tab) || tabOptions[0];
  const activeTabLabel = activeTabOption?.label || ui.all;

  const peopleInActiveTab = useMemo(
    () => filterPeople(allPeopleFlat, { tab, query: deferredQuery }),
    [allPeopleFlat, tab, deferredQuery]
  );

  const subtypeCounts = useMemo(
    () => countBySubtype(peopleInActiveTab, tab),
    [peopleInActiveTab, tab]
  );

  const subtypeOptions = useMemo(() => {
    const options = getSubtypeOptionsForTab(tab, subtypeCounts, locale);
    if (subtype && !options.some((option) => option.value === subtype)) {
      return [
        ...options,
        {
          value: subtype,
          label: subtype === UNSET_SUBTYPE ? ui.unspecified : subtype,
          count: 0,
        },
      ];
    }
    return options;
  }, [tab, subtypeCounts, locale, subtype, ui.unspecified]);

  const showSubtypeRow = subtypeOptions.length > 1 || Boolean(subtype);
  const subtypeTotal = peopleInActiveTab.length;
  const subtypeChips = [
    { value: "", label: ui.allCategories, count: subtypeTotal },
    ...subtypeOptions,
  ];
  const selectedSubtypeLabel =
    subtypeOptions.find((option) => option.value === subtype)?.label || "";

  const sortValues = getSortValues(tab);
  const effectiveSort = isSortValid(tab, sort) ? sort : getDefaultSort(tab);
  const sortLabels = {
    "name-asc": ui.nameAsc,
    "name-desc": ui.nameDesc,
    "most-citations": ui.citationsDesc,
    "least-citations": ui.citationsAsc,
  };

  const displayedPeople = useMemo(
    () =>
      sortPeople(
        filterPeople(allPeopleFlat, {
          tab,
          subtype,
          query: deferredQuery,
        }),
        effectiveSort
      ),
    [allPeopleFlat, tab, subtype, deferredQuery, effectiveSort]
  );

  const matchesByTab = useMemo(
    () => getMatchesByTab(allPeopleFlat, deferredQuery),
    [allPeopleFlat, deferredQuery]
  );

  const otherTabMatches = useMemo(
    () =>
      tabOptions.filter(
        (option) =>
          option.id !== tab &&
          option.id !== "all" &&
          (matchesByTab[option.id] || 0) > 0
      ),
    [tabOptions, tab, matchesByTab]
  );

  const displayedTeams = useMemo(() => {
    if (section !== "teams") return [];
    const terms = deferredQuery
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .split(/\s+/)
      .filter(Boolean);
    if (!terms.length) return teams;

    return teams.filter((t) => {
      const memberNames = (t.members || []).map((m) => m.person?.name || m.name || "").join(" ");
      const projectTitles = (t.projects || []).map((p) => p.title || "").join(" ");
      const deptName = t.department?.name || "";
      const haystack = normalizeSearchText([t.name, t.description, deptName, memberNames, projectTitles].join(" "));
      return terms.every((term) => haystack.includes(term));
    });
  }, [teams, section, deferredQuery]);

  const isSearching = deferredQuery.trim().length > 0;
  const activeTabPlural = tab === "all" ? ui.people : activeTabLabel.toLowerCase();

  const resultSummary = isSearching
    ? formatUi(displayedPeople.length === 1 ? ui.resultsForOne : ui.resultsFor, {
        count: displayedPeople.length,
        query: deferredQuery,
        tab: activeTabLabel,
      })
    : subtype
      ? formatUi(ui.showingCategory, {
          count: displayedPeople.length,
          category: selectedSubtypeLabel,
          label: activeTabPlural,
        })
      : formatUi(ui.showing, {
          count: displayedPeople.length,
          label: activeTabPlural,
        });

  const emptyPeopleMessage = isSearching
    ? formatUi(ui.noResultsInTab, { tab: activeTabLabel })
    : subtype
      ? formatUi(ui.noPeopleInCategory, {
          category: selectedSubtypeLabel,
          tab: activeTabLabel,
        })
      : formatUi(ui.noPeopleInTab, { label: activeTabPlural });

  const hasPeopleFilters =
    tab !== "all" || Boolean(subtype) || query.trim().length > 0;

  const searchPlaceholder =
    section === "teams"
      ? ui.searchTeams
      : tab === "all"
        ? pageData?.searchPlaceholder || ui.searchAll
        : formatUi(ui.searchIn, { tab: activeTabLabel.toLowerCase() });

  const searchAriaLabel =
    section === "teams"
      ? ui.searchTeams
      : tab === "all"
        ? ui.searchAll
        : formatUi(ui.searchIn, { tab: activeTabLabel });

  const handleSectionChange = (nextSection) => {
    if (nextSection === section) return;
    setFilters({ section: nextSection, query: "" }, { push: true });
  };

  const handleViewMode = (nextView) => {
    if (nextView === view) return;
    setFilters({ view: nextView }, { push: true });
  };

  const handleTabChange = (nextTab) => {
    if (nextTab === tab) return;
    setFilters(
      { tab: nextTab, subtype: "", sort: getDefaultSort(nextTab) },
      { push: true }
    );
  };

  const handleSubtypeChange = (nextSubtype) => {
    if (nextSubtype === subtype) return;
    setFilters({ subtype: nextSubtype }, { push: true });
  };

  const handleQueryChange = (event) => {
    setFilters({ query: event.target.value }, { push: false, debounce: 250 });
  };

  const handleSortChange = (event) => {
    setFilters({ sort: event.target.value }, { push: false });
  };

  const clearFilters = () => {
    setFilters(
      { tab: "all", subtype: "", query: "", sort: getDefaultSort("all") },
      { push: true }
    );
  };

  const handleTabKeyDown = (event, index) => {
    const keys = ["ArrowRight", "ArrowLeft", "Home", "End"];
    if (!keys.includes(event.key)) return;

    const tabs = event.currentTarget.parentElement?.querySelectorAll('[role="tab"]');
    if (!tabs?.length) return;

    let nextIndex = index;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % tabs.length;
    if (event.key === "ArrowLeft") nextIndex = (index - 1 + tabs.length) % tabs.length;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = tabs.length - 1;

    event.preventDefault();
    tabs[nextIndex]?.focus();
    tabs[nextIndex]?.click();
  };

  return (
    <div className="page-container py-12">
      <div className="content-wrapper content-padding">
        <motion.div
          className="page-header text-center mb-8"
          initial={false}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
        >
          <h1 className="page-header-title">{title}</h1>
          <p className="page-header-subtitle">{subtitle}</p>
          <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
            {/* Sub-option switcher: People vs Teams */}
            <div
              className="inline-flex rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-100/80 dark:bg-gray-900/60 p-1 shadow-inner"
              role="group"
              aria-label={ui.sectionSwitcher}
            >
              <button
                onClick={() => handleSectionChange("people")}
                aria-pressed={section === "people"}
                className={`flex items-center gap-2 px-5 py-2 text-sm font-semibold rounded-lg transition-all duration-200 ${
                  section === "people"
                    ? "bg-white dark:bg-gray-800 text-primary-600 dark:text-primary-400 shadow-sm"
                    : "text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"
                }`}
              >
                <FaUserTie className="w-3.5 h-3.5" />
                <span>{pageData?.detailsPeople || ui.peopleSection}</span>
                <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                  section === "people"
                    ? "bg-primary-50 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300"
                    : "bg-gray-200/70 dark:bg-gray-800 text-gray-700 dark:text-gray-300"
                }`}>
                  {allPeopleFlat.length}
                </span>
              </button>
              <button
                onClick={() => handleSectionChange("teams")}
                aria-pressed={section === "teams"}
                className={`flex items-center gap-2 px-5 py-2 text-sm font-semibold rounded-lg transition-all duration-200 ${
                  section === "teams"
                    ? "bg-white dark:bg-gray-800 text-primary-600 dark:text-primary-400 shadow-sm"
                    : "text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"
                }`}
              >
                <FaUsers className="w-3.5 h-3.5" />
                <span>{tabTeams}</span>
                <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                  section === "teams"
                    ? "bg-primary-50 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300"
                    : "bg-gray-200/70 dark:bg-gray-800 text-gray-700 dark:text-gray-300"
                }`}>
                  {teams.length}
                </span>
              </button>
            </div>

            {/* View Mode switcher: Cards vs Graph (applicable to People section) */}
            {section === "people" && (
              <div
                className="inline-flex rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-900/50 p-1"
                role="group"
                aria-label={ui.viewSwitcher}
              >
                <button
                  onClick={() => handleViewMode("cards")}
                  aria-pressed={view === "cards"}
                  className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
                    view === "cards"
                      ? "bg-white dark:bg-gray-800 text-gray-900 dark:text-white shadow-sm"
                      : "text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
                  }`}
                >
                  {cardsViewLabel}
                </button>
                <button
                  onClick={() => handleViewMode("graph")}
                  aria-pressed={view === "graph"}
                  className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
                    view === "graph"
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

        {/* Primary role tabs: one filter axis, counts always match the list. */}
        {section === "people" && (
          <motion.div
            className="mb-5"
            initial={false}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.2 }}
          >
            <div
              className="flex w-full items-center gap-1 overflow-x-auto rounded-xl border border-gray-200 bg-gray-100/80 p-1 shadow-inner dark:border-gray-800 dark:bg-gray-900/60"
              role="tablist"
              aria-label={ui.peopleTabs}
            >
              {tabOptions.map((option, index) => {
                const isActive = tab === option.id;
                const Icon = option.config.icon;
                const badgeCount = isSearching
                  ? option.id === tab
                    ? displayedPeople.length
                    : matchesByTab[option.id] || 0
                  : option.count;

                return (
                  <button
                    key={option.id}
                    type="button"
                    role="tab"
                    id={`people-tab-${option.id}`}
                    ref={isActive ? activeTabRef : undefined}
                    aria-selected={isActive}
                    aria-controls="people-tabpanel"
                    tabIndex={isActive ? 0 : -1}
                    onClick={() => handleTabChange(option.id)}
                    onKeyDown={(event) => handleTabKeyDown(event, index)}
                    className={`flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-gray-900 ${
                      isActive
                        ? "bg-white text-gray-900 shadow-sm dark:bg-gray-800 dark:text-white"
                        : "text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white"
                    }`}
                  >
                    {Icon && (
                      <Icon
                        className={`h-3.5 w-3.5 ${
                          isActive ? "text-primary-600 dark:text-primary-400" : ""
                        }`}
                      />
                    )}
                    <span>{option.label}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-xs font-semibold ${
                        isActive
                          ? "bg-primary-50 text-primary-700 dark:bg-primary-900/30 dark:text-primary-300"
                          : "bg-gray-200/70 text-gray-700 dark:bg-gray-800 dark:text-gray-300"
                      }`}
                    >
                      {badgeCount}
                    </span>
                  </button>
                );
              })}
            </div>
          </motion.div>
        )}

        {/* Search bar */}
        <motion.div
          className="max-w-2xl mx-auto mb-6"
          initial={false}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
        >
          <div className="relative">
            <FaSearch className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
            <input
              type="search"
              placeholder={searchPlaceholder}
              value={query}
              onChange={handleQueryChange}
              onBlur={(event) =>
                setFilters({ query: event.target.value }, { push: false })
              }
              className="input pl-11 pr-10 text-center md:text-left [&::-webkit-search-cancel-button]:hidden"
              aria-label={searchAriaLabel}
            />
            {query && (
              <button
                onClick={() => setFilters({ query: "" }, { push: false })}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors"
                aria-label={ui.clearSearch}
              >
                <FaTimes className="w-4 h-4" />
              </button>
            )}
          </div>
        </motion.div>

        <div
          role="tabpanel"
          id="people-tabpanel"
          aria-labelledby={section === "people" ? `people-tab-${tab}` : undefined}
        >
        {/* ─── TEAMS SECTION ─── */}
        {section === "teams" && (
          <>
            {deferredQuery && (
              <motion.p className="text-center text-muted text-sm mb-6" initial={false} animate={{ opacity: 1 }}>
                Found {displayedTeams.length} team{displayedTeams.length !== 1 ? "s" : ""} for &quot;{deferredQuery}&quot;
              </motion.p>
            )}

            <AnimatePresence mode="wait">
              {displayedTeams.length === 0 ? (
                <motion.div
                  key="empty-teams"
                  initial={false}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                >
                  <div className="text-center py-16">
                    <p className="text-gray-600 dark:text-gray-400 mb-4">
                      {deferredQuery
                        ? `No teams found matching "${deferredQuery}"`
                        : "No teams available."}
                    </p>
                    {deferredQuery && (
                      <button
                        onClick={() => setFilters({ query: "" }, { push: false })}
                        className="text-sm font-medium text-primary-600 hover:text-primary-700 dark:text-primary-400 underline"
                      >
                        {ui.clearSearch}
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
                  initial={false}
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
        {section === "people" && (
          <>
            {showSubtypeRow && (
              <motion.div
                className="mb-6 flex flex-nowrap items-center gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:justify-center"
                role="group"
                aria-label={ui.category}
                initial={false}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2 }}
              >
                {subtypeChips.map((chip) => {
                  const isActive = subtype === chip.value;
                  return (
                    <button
                      key={chip.value || "all-categories"}
                      type="button"
                      aria-pressed={isActive}
                      title={chip.fullLabel || chip.label}
                      onClick={() => handleSubtypeChange(chip.value)}
                      className={`flex shrink-0 items-center gap-2 rounded-full px-3.5 py-1.5 text-sm font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-gray-900 ${
                        isActive
                          ? "bg-primary-600 text-white shadow"
                          : "border border-gray-200 bg-white text-gray-700 hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700"
                      }`}
                    >
                      <span>{chip.label}</span>
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-xs font-semibold ${
                          isActive
                            ? "bg-white/25 text-white"
                            : "bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-400"
                        }`}
                      >
                        {chip.count}
                      </span>
                    </button>
                  );
                })}
              </motion.div>
            )}

            {view === "cards" && displayedPeople.length > 0 && (
              <motion.div
                className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
                initial={false}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.3 }}
              >
                <p className="text-sm text-muted" aria-live="polite">
                  {resultSummary}
                </p>

                <div className="flex flex-wrap items-center gap-3">
                  {hasPeopleFilters && (
                    <button
                      type="button"
                      onClick={clearFilters}
                      className="text-xs font-medium text-primary-600 underline hover:text-primary-700 dark:text-primary-400 dark:hover:text-primary-300"
                    >
                      {ui.clearAllFilters}
                    </button>
                  )}

                  {sortValues.length > 1 && (
                    <div className="flex items-center gap-2">
                      <label htmlFor="people-sort" className="text-sm font-medium text-muted">
                        {ui.sortBy}
                      </label>
                      <div className="relative">
                        <FaSortAmountDown className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-primary-600 dark:text-accent-400" />
                        <select
                          id="people-sort"
                          value={effectiveSort}
                          onChange={handleSortChange}
                          className="input w-auto cursor-pointer bg-white py-2 pl-9 pr-8 text-sm dark:bg-gray-800"
                        >
                          {sortValues.map((value) => (
                            <option key={value} value={value}>
                              {sortLabels[value]}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}
                </div>
              </motion.div>
            )}

            {view === "cards" && (
              <AnimatePresence mode="wait">
                {displayedPeople.length === 0 ? (
                  <motion.div
                    key="empty"
                    initial={false}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                  >
                    <div className="text-center py-16">
                      <p
                        className="text-gray-600 dark:text-gray-400 mb-4"
                        role="status"
                        aria-live="polite"
                      >
                        {emptyPeopleMessage}
                      </p>

                      {isSearching && otherTabMatches.length > 0 && (
                        <div className="mb-4">
                          <p className="mb-2 text-sm text-muted">{ui.matchesInOtherTabs}</p>
                          <div className="flex flex-wrap justify-center gap-2">
                            {otherTabMatches.map((option) => (
                              <button
                                key={option.id}
                                type="button"
                                onClick={() => handleTabChange(option.id)}
                                className="rounded-full border border-gray-200 bg-white px-3 py-1.5 text-sm font-medium text-primary-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-primary-300 dark:hover:bg-gray-700"
                              >
                                {formatUi(ui.matchesIn, {
                                  count: matchesByTab[option.id],
                                  tab: option.label,
                                })}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {hasPeopleFilters && (
                        <button
                          onClick={clearFilters}
                          className="text-sm font-medium text-primary-600 hover:text-primary-700 dark:text-primary-400 underline"
                        >
                          {ui.clearAllFilters}
                        </button>
                      )}
                    </div>
                  </motion.div>
                ) : (
                  <motion.div
                    key={`${tab}-${subtype}-${effectiveSort}`}
                    className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4"
                    variants={containerVariants}
                    custom={displayedPeople.length}
                    initial={false}
                    animate="show"
                    exit={{ opacity: 0 }}
                  >
                    {displayedPeople.map((person) => (
                      <PersonCard
                        key={getPersonKey(person)}
                        person={person}
                        basePath="/people"
                        showRoleBadge={true}
                        locale={locale}
                        ui={ui}
                      />
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            )}
          </>
        )}

        {section === "people" && view === "graph" && (
          <motion.div
            initial={false}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="w-full h-[75vh] min-h-[600px] rounded-2xl overflow-hidden shadow-xl border border-gray-200 dark:border-gray-800 relative bg-[#0b0f17]"
          >
            <PeopleGraphClient
              nodes={graphNodes}
              links={graphLinks}
              activeTab={tab}
              activeSubtype={subtype}
              filterQuery={deferredQuery}
              formerIds={formerResearchIds}
              ui={ui}
              locale={locale}
              onClearFilters={clearFilters}
            />
          </motion.div>
        )}
        </div>
      </div>
    </div>
  );
}
