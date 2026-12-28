"use client";

import {
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import { motion } from "framer-motion";
import {
  FaBuilding,
  FaExclamationTriangle,
  FaSearch,
  FaTimes,
  FaSortAmountDown,
  FaUserTie,
  FaUsers,
  FaProjectDiagram,
} from "react-icons/fa";
import TeamDirectory from "@/components/TeamDirectory";
import { EmptyState } from "@/components/shared/States";
import Pagination from "@/components/shared/Pagination";
import { StretchedLink } from "@/components/shared/StretchedLink";
import VisitPeriod from "@/components/shared/VisitPeriod";
import PersonAvatar from "@/components/shared/PersonAvatar";
import PersonRoleBadge from "@/components/PersonRoleBadge";
import { getPersonRoleConfig } from "@/lib/peopleRoles";
import { TabButton, TabList } from "@/components/shared/Tabs";
import { useLocale } from "@/context/LocaleContext";
import { getPersonSubtypeLabel } from "@/lib/people";
import { getPeopleUi, formatUi } from "@/lib/peopleUi";
import PeopleGraphClient from "./PeopleGraphClient";
import { usePageState } from "@/lib/usePageState";
import { paginateItems } from "@/lib/pagination";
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
  getWosCoverage,
  isSortAvailable,
  isSortValid,
  isWosSort,
  resolveSort,
  sortPeople,
} from "./peopleFilters";
import {
  DEFAULT_TEAM_SORT,
  filterTeams,
  getTeamDepartmentFacets,
  getTeamKey,
} from "./teamFilters";
import { usePeopleUrlState } from "./usePeopleUrlState";

const PEOPLE_PAGE_SIZE = 24;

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

function PersonCard({ person, sort, basePath = "/people", showRoleBadge = true, locale, ui }) {
  const roleConfig = getPersonRoleConfig(person.isFormerResearcher ? "former" : person.type);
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

  const citationCount = getCitationCount(person, sort);
  const wos = isWosSort(sort);
  const showCitationBadge = person.type === "researcher" &&
    (wos ? citationCount !== null : citationCount > 0);
  const citationLabel = showCitationBadge && formatUi(
    citationCount === 1 ? ui.citationOne : ui.citationMany,
    { count: citationCount.toLocaleString(locale === "ro" ? "ro-RO" : "en-US") }
  );
  const departmentName =
    person.departmentInfo?.name ||
    (typeof person.department === "string" ? person.department : person.department?.name);

  return (
    <motion.article
      variants={itemVariants}
      className="card card-hover group relative flex h-full flex-col items-center rounded-2xl p-5 text-center focus-within:ring-2 focus-within:ring-primary-500 focus-within:ring-offset-2 dark:focus-within:ring-offset-gray-950 sm:p-6"
      data-scroll-anchor={scrollKey}
    >
      <PersonAvatar
        person={person}
        size={96}
        sizes="96px"
        className="mx-auto mb-4 rounded-full shadow-md ring-2 ring-white transition-transform duration-200 group-hover:scale-105 dark:ring-gray-800"
        initialsClassName="text-2xl"
      />

      <h2 className="w-full text-base font-semibold leading-snug text-gray-900 transition-colors group-hover:text-primary-600 dark:text-white dark:group-hover:text-accent-400 sm:text-lg">
        <StretchedLink
          href={`${basePath}/${encodeURIComponent(person.slug)}`}
          className="line-clamp-2 rounded-sm"
        >
          {person.name}
        </StretchedLink>
      </h2>

      {person.title && (
        <p className="mt-1 line-clamp-2 text-sm leading-snug text-gray-600 dark:text-gray-300">
          {person.title}
        </p>
      )}

      {departmentName && (
        <p className="mt-1 line-clamp-2 text-xs text-gray-500 dark:text-gray-400">
          {departmentName}
        </p>
      )}

      {(showRoleBadge || showCitationBadge) && (
        <div className="mt-auto flex w-full flex-wrap items-center justify-center gap-x-3 gap-y-2 pt-4">
          {showRoleBadge && (
            <PersonRoleBadge
              type={person.isFormerResearcher ? "former" : person.type}
              label={displayRole}
              showIcon={false}
              size="sm"
              className="max-w-full justify-center px-2.5 py-0.5"
            />
          )}
          {showCitationBadge && (
            <span
              className="inline-flex shrink-0 items-center rounded-full border border-amber-200/80 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
            >
              {wos && "WoS · "}{citationLabel}
            </span>
          )}
        </div>
      )}

      <VisitPeriod
        startDate={person.visitStartDate}
        endDate={person.visitEndDate}
        locale={locale}
        label={ui.visitPeriod}
        className="mt-2 text-xs text-gray-500 dark:text-gray-400"
      />
    </motion.article>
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
  scholarCitationStatus = { unavailable: false, lastErrorStatus: null, retryAt: null },
  initialFilters = {},
}) {
  const locale = useLocale();
  const ui = useMemo(() => getPeopleUi(locale), [locale]);
  // Persisted per history entry so browser Back/Forward restores the view.
  const [filters, setFilters] = usePeopleUrlState(initialFilters);
  const { section, tab, subtype, query, view, sort, team, teamDept, teamSort } =
    filters;
  const deferredQuery = useDeferredValue(query);

  // The raw scroll offset is unreliable when the list, filters, or images
  // change size. Remember the card that was at the top of the viewport instead
  // and put that card back at the same spot when this history entry returns.
  const [scrollAnchor, , writeScrollAnchor] = usePageState("scrollAnchor", null);
  const [page, setPage] = usePageState("peoplePage", 1);
  const initialScrollAnchor = useRef(scrollAnchor);
  const visibleAnchorRef = useRef(null);
  const activeTabRef = useRef(null);
  const resultsRef = useRef(null);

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
  const mode =
    section === "teams" ? "teams" : view === "graph" ? "graph" : "people";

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

  const departmentCount = useMemo(() => {
    const names = new Set();
    const addName = (name) => {
      if (typeof name === "string" && name.trim()) names.add(name.trim());
    };
    allPeopleFlat.forEach((person) => {
      addName(person.departmentInfo?.name);
      if (typeof person.department === "string") {
        addName(person.department);
      } else {
        addName(person.department?.name);
      }
    });
    teams.forEach((team) => addName(team.department?.name));
    graphNodes.forEach((node) => addName(node.departmentName));
    return names.size;
  }, [allPeopleFlat, teams, graphNodes]);

  const tabOptions = useMemo(() => {
    const items = [
      { id: "all", label: pageData?.tabAll || ui.all, config: getPersonRoleConfig("all") },
      { id: "researcher", label: tabResearchers, config: getPersonRoleConfig("researcher") },
      { id: "former", label: tabFormerResearchers, config: getPersonRoleConfig("former") },
      { id: "staff", label: tabStaff, config: getPersonRoleConfig("staff") },
      { id: "student", label: tabStudents, config: getPersonRoleConfig("student") },
      { id: "visiting", label: tabVisiting, config: getPersonRoleConfig("visiting") },
      { id: "external", label: tabExternal, config: getPersonRoleConfig("external") },
      { id: "alumni", label: tabAlumni, config: getPersonRoleConfig("alumni") },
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
  const citationsAvailable = !scholarCitationStatus?.unavailable;
  const effectiveSort = resolveSort(tab, sort, { citationsAvailable });
  const sortLabels = {
    "name-asc": ui.nameAsc,
    "name-desc": ui.nameDesc,
    "most-citations": isSortAvailable("most-citations", citationsAvailable)
      ? ui.citationsDesc
      : ui.citationsDescUnavailable,
    "least-citations": isSortAvailable("least-citations", citationsAvailable)
      ? ui.citationsAsc
      : ui.citationsAscUnavailable,
    "most-wos-citations": ui.wosDesc,
    "least-wos-citations": ui.wosAsc,
    "most-wos-citations-without-self": ui.wosWithoutSelfDesc,
    "least-wos-citations-without-self": ui.wosWithoutSelfAsc,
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

  const wosCoverage = useMemo(
    () => getWosCoverage(displayedPeople, effectiveSort),
    [displayedPeople, effectiveSort]
  );

  const filterKey = `${section}|${tab}|${subtype}|${deferredQuery}|${effectiveSort}`;
  const lastFilterKeyRef = useRef(filterKey);
  useEffect(() => {
    if (lastFilterKeyRef.current === filterKey) return;
    lastFilterKeyRef.current = filterKey;
    setPage(1);
  }, [filterKey, setPage]);

  const peoplePage = useMemo(
    () => paginateItems(displayedPeople, page, PEOPLE_PAGE_SIZE),
    [displayedPeople, page]
  );
  const pagedPeople = peoplePage.items;

  useEffect(() => {
    if (Number(page) !== peoplePage.page) {
      setPage(peoplePage.page);
    }
  }, [page, peoplePage.page, setPage]);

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
    return filterTeams(teams, {
      query: deferredQuery,
      department: teamDept,
      sort: teamSort,
      locale,
    });
  }, [teams, section, deferredQuery, teamDept, teamSort, locale]);

  const teamDepartments = useMemo(
    () => getTeamDepartmentFacets(teams, locale),
    [teams, locale]
  );
  const effectiveTeamSort = teamSort || DEFAULT_TEAM_SORT;

  const isSearching = deferredQuery.trim().length > 0;
  const visibleTabOptions = tabOptions.filter((option) => {
    if (option.id === "all" || option.id === tab) return true;
    const count = isSearching ? matchesByTab[option.id] || 0 : option.count;
    return count > 0;
  });
  const activeTabPlural = tab === "all" ? ui.people : activeTabLabel.toLowerCase();

  const resultSummary = isSearching
    ? formatUi(displayedPeople.length === 1 ? ui.resultsForOne : ui.resultsFor, {
        count: displayedPeople.length,
        query: deferredQuery,
        tab: activeTabLabel,
      })
    : subtype
      ? formatUi(ui.showingCategoryRange, {
          start: peoplePage.start,
          end: peoplePage.end,
          total: displayedPeople.length,
          category: selectedSubtypeLabel,
          label: activeTabPlural,
        })
      : formatUi(ui.showingRange, {
          start: peoplePage.start,
          end: peoplePage.end,
          total: displayedPeople.length,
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
  const hasTeamFilters =
    query.trim().length > 0 || Boolean(teamDept) || Boolean(teamSort);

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

  const handleModeChange = (nextMode) => {
    if (nextMode === mode) return;
    if (nextMode === "teams") {
      setFilters(
        { section: "teams", view: "cards", query: "" },
        { push: true }
      );
      return;
    }
    const nextView = nextMode === "graph" ? "graph" : "cards";
    if (section === "teams") {
      setFilters(
        { section: "people", view: nextView, query: "" },
        { push: true }
      );
      return;
    }
    setFilters({ view: nextView }, { push: true });
  };

  const handleTabChange = (nextTab) => {
    if (nextTab === tab) return;
    setFilters(
      {
        tab: nextTab,
        subtype: "",
        sort: isWosSort(sort) && isSortValid(nextTab, sort) ? sort : getDefaultSort(nextTab),
      },
      { push: true }
    );
  };

  const handleSubtypeChange = (nextSubtype) => {
    if (nextSubtype === subtype) return;
    setFilters({ subtype: nextSubtype }, { push: true });
  };

  const handleSearchValueChange = (value) => {
    setFilters({ query: value }, { push: false, debounce: 250 });
  };

  const handleQueryChange = (event) => {
    handleSearchValueChange(event.target.value);
  };

  const handleSortChange = (event) => {
    setFilters({ sort: event.target.value }, { push: false });
  };

  const handleTeamDepartmentChange = (event) => {
    setFilters({ teamDept: event.target.value, team: "" }, { push: true });
  };

  const handleTeamSortChange = (event) => {
    setFilters({ teamSort: event.target.value }, { push: false });
  };

  const handleToggleTeam = (teamKey) => {
    setFilters({ team: team === teamKey ? "" : teamKey }, { push: false });
  };

  useEffect(() => {
    if (section !== "teams" || !team) return;
    if (displayedTeams.some((item) => getTeamKey(item) === team)) return;
    setFilters({ team: "" }, { push: false });
  }, [section, team, displayedTeams, setFilters]);

  const clearFilters = () => {
    if (section === "teams") {
      setFilters({ query: "", teamDept: "", teamSort: "" }, { push: true });
      return;
    }
    setFilters(
      { tab: "all", subtype: "", query: "", sort: getDefaultSort("all") },
      { push: true }
    );
  };

  const handlePageChange = (nextPage) => {
    setPage(nextPage);
    requestAnimationFrame(() => {
      const target = resultsRef.current;
      if (!target) return;
      const reduceMotion =
        typeof window !== "undefined" &&
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      target.scrollIntoView({
        behavior: reduceMotion ? "auto" : "smooth",
        block: "start",
      });
    });
  };

  const isGraphMode = mode === "graph";

  return (
    <div
      className={
        isGraphMode
          ? "mx-auto w-full max-w-[1600px] px-4 py-6 sm:px-6 sm:py-8 lg:px-8"
          : "page-container py-6 sm:py-8"
      }
    >
      <div
        className={
          isGraphMode
            ? "content-wrapper p-4 sm:p-6 lg:p-8"
            : "content-wrapper content-padding"
        }
      >
        <motion.header
          className="mb-5 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between"
          initial={false}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
        >
          <div className="min-w-0">
            <h1 className="text-3xl font-bold tracking-tight text-primary-600 dark:text-accent-400 sm:text-4xl">
              {title}
            </h1>
            <p className="mt-2 max-w-3xl text-sm leading-relaxed text-gray-600 dark:text-gray-300 sm:text-base">
              {subtitle}
            </p>
            <ul
              className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-500 dark:text-gray-400"
              aria-label={ui.statsLabel}
            >
              <li>
                <span className="font-semibold text-gray-800 dark:text-gray-100">
                  {allPeopleFlat.length}
                </span>{" "}
                {ui.statPeople}
              </li>
              <li>
                <span className="font-semibold text-gray-800 dark:text-gray-100">
                  {teams.length}
                </span>{" "}
                {ui.statTeams}
              </li>
              {departmentCount > 0 && (
                <li>
                  <span className="font-semibold text-gray-800 dark:text-gray-100">
                    {departmentCount}
                  </span>{" "}
                  {ui.statDepartments}
                </li>
              )}
            </ul>
          </div>

          <div
            className="inline-flex w-full shrink-0 rounded-xl border border-gray-200 bg-gray-100/80 p-1 shadow-inner dark:border-gray-800 dark:bg-gray-900/60 sm:w-auto"
            role="group"
            aria-label={ui.workspaceModes}
          >
            {[
              {
                id: "people",
                label: pageData?.detailsPeople || ui.peopleSection,
                icon: FaUserTie,
                count: allPeopleFlat.length,
              },
              { id: "teams", label: tabTeams, icon: FaUsers, count: teams.length },
              { id: "graph", label: ui.graphMode, icon: FaProjectDiagram },
            ].map((item) => {
              const Icon = item.icon;
              const isActive = mode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleModeChange(item.id)}
                  aria-pressed={isActive}
                  className={`flex min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-2 text-xs font-semibold transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-gray-900 sm:flex-none sm:gap-2 sm:px-4 sm:text-sm ${
                    isActive
                      ? "bg-white text-primary-600 shadow-sm dark:bg-gray-800 dark:text-primary-400"
                      : "text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white"
                  }`}
                >
                  <Icon className="hidden h-3.5 w-3.5 shrink-0 sm:block" aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                  {item.count !== undefined && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[11px] font-medium sm:px-2 sm:text-xs ${
                        isActive
                          ? "bg-primary-50 text-primary-700 dark:bg-primary-900/30 dark:text-primary-300"
                          : "bg-gray-200/70 text-gray-700 dark:bg-gray-800 dark:text-gray-300"
                      }`}
                    >
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </motion.header>

        {section === "people" && !citationsAvailable && (isGraphMode || !isWosSort(effectiveSort)) && (
          <div
            role="status"
            className="mb-5 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-200"
          >
            <FaExclamationTriangle
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <p>
              {ui.citationsUnavailable}
              {view === "cards" && !isSortAvailable(sort || getDefaultSort(tab), citationsAvailable)
                ? ` ${ui.citationsSortFallback}`
                : ""}
            </p>
          </div>
        )}

        {/* Sticky workspace toolbar: primary filters stay reachable on long lists. */}
        {!isGraphMode && (
          <div className="sticky top-16 z-30 -mx-6 mb-5 border-b border-gray-100 bg-white/95 px-6 py-3 backdrop-blur-sm dark:border-gray-800 dark:bg-gray-900/95 sm:-mx-8 sm:px-8 lg:-mx-10 lg:px-10">
            {section === "people" && (
              <TabList
                label={ui.peopleTabs}
                className="flex w-full flex-nowrap items-center justify-start gap-1 overflow-x-auto rounded-xl border border-gray-200 bg-gray-100/80 p-1 shadow-inner [scrollbar-width:none] dark:border-gray-800 dark:bg-gray-900/60 sm:flex-wrap sm:overflow-visible [&::-webkit-scrollbar]:hidden"
              >
                {visibleTabOptions.map((option) => {
                  const isActive = tab === option.id;
                  const badgeCount = isSearching
                    ? option.id === tab
                      ? displayedPeople.length
                      : matchesByTab[option.id] || 0
                    : option.count;

                  return (
                    <TabButton
                      key={option.id}
                      ref={isActive ? activeTabRef : undefined}
                      variant="segmented"
                      active={isActive}
                      onSelect={handleTabChange}
                      value={option.id}
                      idPrefix="people"
                      panelId="people-tabpanel"
                      label={option.label}
                      count={badgeCount}
                      showCountWhenZero={true}
                    />
                  );
                })}
              </TabList>
            )}

            <div
              className={`flex flex-col gap-2 sm:flex-row sm:items-center ${
                section === "people" ? "mt-2.5" : ""
              }`}
            >
              <div className="relative min-w-0 flex-1">
                <FaSearch
                  className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-gray-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  placeholder={searchPlaceholder}
                  value={query}
                  onChange={handleQueryChange}
                  onBlur={(event) =>
                    setFilters({ query: event.target.value }, { push: false })
                  }
                  className="input py-2.5 pl-11 pr-10 text-left [&::-webkit-search-cancel-button]:hidden"
                  aria-label={searchAriaLabel}
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setFilters({ query: "" }, { push: false })}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 transition-colors hover:text-gray-600 dark:hover:text-gray-300"
                    aria-label={ui.clearSearch}
                  >
                    <FaTimes className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>

              <div className="flex w-full items-center gap-2 sm:w-auto sm:shrink-0">
                {section === "teams" && (
                  <>
                    <div className="relative min-w-0 flex-1 sm:w-52 sm:flex-none">
                      <label htmlFor="team-department" className="sr-only">
                        {ui.departmentFilter}
                      </label>
                      <FaBuilding
                        className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-primary-600 dark:text-accent-400"
                        aria-hidden="true"
                      />
                      <select
                        id="team-department"
                        value={teamDept}
                        onChange={handleTeamDepartmentChange}
                        className="input w-full cursor-pointer bg-white py-2.5 pl-9 pr-3 text-sm dark:bg-gray-800 sm:w-52"
                      >
                        <option value="">
                          {ui.allDepartments} ({teams.length})
                        </option>
                        {teamDepartments.map((department) => (
                          <option key={department.value} value={department.value}>
                            {department.label} ({department.count})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="relative min-w-0 flex-1 sm:w-52 sm:flex-none">
                      <label htmlFor="team-sort" className="sr-only">
                        {ui.sortBy}
                      </label>
                      <FaSortAmountDown
                        className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-primary-600 dark:text-accent-400"
                        aria-hidden="true"
                      />
                      <select
                        id="team-sort"
                        value={effectiveTeamSort}
                        onChange={handleTeamSortChange}
                        className="input w-full cursor-pointer bg-white py-2.5 pl-9 pr-3 text-sm dark:bg-gray-800 sm:w-52"
                      >
                        <option value="name-asc">{ui.nameAsc}</option>
                        <option value="name-desc">{ui.nameDesc}</option>
                        <option value="members-desc">
                          {ui.teamSortMembersDesc}
                        </option>
                        <option value="projects-desc">
                          {ui.teamSortProjectsDesc}
                        </option>
                      </select>
                    </div>
                  </>
                )}

                {section === "people" && view === "cards" && sortValues.length > 1 && (
                  <div className="relative min-w-0 flex-1 sm:flex-none">
                    <label htmlFor="people-sort" className="sr-only">
                      {ui.sortBy}
                    </label>
                    <FaSortAmountDown
                      className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-primary-600 dark:text-accent-400"
                      aria-hidden="true"
                    />
                    <select
                      id="people-sort"
                      value={effectiveSort}
                      onChange={handleSortChange}
                      className="input w-full cursor-pointer bg-white py-2.5 pl-9 pr-8 text-sm dark:bg-gray-800 sm:w-auto"
                    >
                      {sortValues.map((value) => (
                        <option
                          key={value}
                          value={value}
                          disabled={!isSortAvailable(value, citationsAvailable)}
                        >
                          {sortLabels[value]}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        <div
          role="tabpanel"
          id="people-tabpanel"
          aria-labelledby={section === "people" ? `people-tab-${tab}` : undefined}
        >
        {/* ─── TEAMS SECTION ─── */}
        {section === "teams" && (
          <>
            <motion.div
              ref={resultsRef}
              className="mb-4 flex scroll-mt-44 flex-wrap items-center justify-between gap-2"
              initial={false}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.2 }}
            >
              <p className="text-sm text-muted" aria-live="polite">
                {displayedTeams.length === teams.length
                  ? formatUi(ui.teamsSummaryAll, { count: teams.length })
                  : formatUi(ui.teamsSummary, {
                      shown: displayedTeams.length,
                      total: teams.length,
                    })}
              </p>
              {hasTeamFilters && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="text-xs font-medium text-primary-600 underline hover:text-primary-700 dark:text-primary-400 dark:hover:text-primary-300"
                >
                  {ui.clearAllFilters}
                </button>
              )}
            </motion.div>

            {displayedTeams.length === 0 ? (
              <EmptyState className="py-16">
                <p className="mb-4 text-gray-600 dark:text-gray-400">
                  {deferredQuery
                    ? formatUi(ui.noTeamsMatch, { query: deferredQuery })
                    : hasTeamFilters
                      ? ui.noTeamsMatchFilters
                      : ui.noTeamsAvailable}
                </p>
                {hasTeamFilters && (
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="text-sm font-medium text-primary-600 underline hover:text-primary-700 dark:text-primary-400"
                  >
                    {ui.clearAllFilters}
                  </button>
                )}
              </EmptyState>
            ) : (
              <TeamDirectory
                teams={displayedTeams}
                expandedTeamKey={team}
                onToggleTeam={handleToggleTeam}
                staffLookup={staffLookup}
                ui={ui}
              />
            )}
          </>
        )}

        {/* ─── PEOPLE SECTION ─── */}
        {section === "people" && (
          <>
            {view === "cards" && showSubtypeRow && (
              <motion.div
                className="mb-4 flex flex-wrap items-center justify-start gap-2 pb-1"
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
                ref={resultsRef}
                className="mb-5 flex scroll-mt-44 flex-wrap items-center justify-between gap-2"
                initial={false}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.3 }}
              >
                <p className="text-sm text-muted" aria-live="polite">
                  {resultSummary}
                  {wosCoverage && (
                    <span className="mt-1 block">
                      {wosCoverage.ranked
                        ? formatUi(ui.wosRanking, wosCoverage)
                        : ui.wosUnavailable}
                      {wosCoverage.ranked > 0 && wosCoverage.ranked < displayedPeople.length && ` ${ui.wosMissingLast}`}
                    </span>
                  )}
                </p>
                {hasPeopleFilters && (
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="text-xs font-medium text-primary-600 underline hover:text-primary-700 dark:text-primary-400 dark:hover:text-primary-300"
                  >
                    {ui.clearAllFilters}
                  </button>
                )}
              </motion.div>
            )}

            {view === "cards" && (
              displayedPeople.length === 0 ? (
                <EmptyState className="py-16" role="status">
                  <p className="mb-4 text-gray-600 dark:text-gray-400" aria-live="polite">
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
                      className="text-sm font-medium text-primary-600 underline hover:text-primary-700 dark:text-primary-400"
                    >
                      {ui.clearAllFilters}
                    </button>
                  )}
                </EmptyState>
              ) : (
                <>
                  <motion.div
                    className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
                    variants={containerVariants}
                    custom={pagedPeople.length}
                    initial={false}
                    animate="show"
                  >
                    {pagedPeople.map((person) => (
                      <PersonCard
                        key={getPersonKey(person)}
                        person={person}
                        sort={effectiveSort}
                        basePath="/people"
                        showRoleBadge={true}
                        locale={locale}
                        ui={ui}
                      />
                    ))}
                  </motion.div>

                  <Pagination
                    page={peoplePage.page}
                    totalPages={peoplePage.totalPages}
                    onChange={handlePageChange}
                    labels={{
                      navigation: ui.pagination,
                      previous: ui.previous,
                      next: ui.next,
                      page: ui.page,
                      currentPage: ui.currentPage,
                    }}
                    className="mt-10"
                  />
                </>
              )
            )}
          </>
        )}

        {section === "people" && view === "graph" && (
          <PeopleGraphClient
            nodes={graphNodes}
            links={graphLinks}
            activeTab={tab}
            activeSubtype={subtype}
            filterQuery={deferredQuery}
            query={query}
            formerIds={formerResearchIds}
            ui={ui}
            locale={locale}
            tabOptions={tabOptions}
            subtypeOptions={subtypeOptions}
            showSubtypeFilters={showSubtypeRow}
            searchPlaceholder={searchPlaceholder}
            searchAriaLabel={searchAriaLabel}
            onTabChange={handleTabChange}
            onSubtypeChange={handleSubtypeChange}
            onQueryChange={handleSearchValueChange}
            onClearFilters={clearFilters}
          />
        )}
        </div>
      </div>
    </div>
  );
}
