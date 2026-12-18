"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { forceCollide } from "d3-force";
import {
  FaExpand,
  FaMinus,
  FaPlus,
  FaSearch,
  FaTimes,
} from "react-icons/fa";
import PersonDetailPanel from "./PersonDetailPanel";
import { usePageState } from "@/lib/usePageState";
import { SCHOLAR_CITATIONS_ENABLED } from "@/lib/people";
import { formatUi } from "@/lib/peopleUi";
import {
  GRAPH_LINK_TYPES,
  filterGraphData,
  filterGraphLinksByType,
  getGraphLinkTypeCounts,
} from "./peopleFilters";

// Canvas renderer touches `window`, so it must not be server-rendered.
const ForceGraph2D = dynamic(() => import("react-force-graph-2d"), {
  ssr: false,
});

const BG_COLOR = "#0b0f17";
const PANEL_BG = "#0e1320";

// Velocity deadzone threshold. Nodes moving slower than this get braked toward
// rest (see forceDeadzone); above it they move freely. Raise to suppress drift,
// lower for more responsiveness.
const MIN_VELOCITY = 1;

// How hard to brake a node that's barely moving. This is the velocity
// multiplier applied (per tick) as speed approaches zero; the braking ramps
// smoothly from this value up to 1 at MIN_VELOCITY, so there's no abrupt
// "snap". Lower = decays to rest faster/harder (more rigid); closer to 1 =
// gentler, longer glide. 1 disables braking entirely.
const DEADZONE_DAMP = 0.5;

// Custom d3 force that bleeds off small velocities toward zero. Registered last
// so it runs at the end of the force phase — AFTER every other force has
// accumulated into vx/vy but BEFORE d3 integrates velocity into position.
// (Doing this in onEngineTick is too late: positions have already been moved by
// then, so touching the velocity there does nothing.)
//
// Instead of hard-stopping below the threshold (which looks rigid), we scale
// velocity down — more the slower a node is already going — so residual
// jitter eases to a standstill over a few frames while real forces above the
// threshold pass through untouched.
function forceDeadzone(minVelocity, damp) {
  let nodes = [];
  function force() {
    for (const node of nodes) {
      if (node.fx != null || node.fy != null) continue; // skip pinned/dragged
      const speed = Math.hypot(node.vx || 0, node.vy || 0);
      if (speed > 0 && speed < minVelocity) {
        // factor: `damp` at speed≈0, ramping linearly to 1 at the threshold.
        const factor = damp + (1 - damp) * (speed / minVelocity);
        node.vx *= factor;
        node.vy *= factor;
      }
    }
  }
  force.initialize = (_) => {
    nodes = _;
  };
  return force;
}

const getId = (v) => (v && typeof v === "object" ? v.id : v);
const uniq = (arr) => Array.from(new Set(arr));

function hexToRgba(hex, alpha = 1) {
  let h = String(hex || "#ffffff").replace("#", "");
  if (h.length === 3)
    h = h
      .split("")
      .map((c) => c + c)
      .join("");
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const escapeHtml = (s) =>
  String(s).replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );

function normalizeLinkTypes(value) {
  if (!Array.isArray(value)) return GRAPH_LINK_TYPES;
  const picked = GRAPH_LINK_TYPES.filter((type) => value.includes(type));
  if (picked.length === GRAPH_LINK_TYPES.length) return GRAPH_LINK_TYPES;
  if (picked.length === 0 && value.length > 0) return GRAPH_LINK_TYPES;
  return picked;
}

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const query = window.matchMedia("(max-width: 767px)");
    const update = () => setIsMobile(query.matches);
    update();
    if (typeof query.addEventListener === "function") {
      query.addEventListener("change", update);
      return () => query.removeEventListener("change", update);
    }
    query.addListener(update);
    return () => query.removeListener(update);
  }, []);

  return isMobile;
}

function SearchField({
  value,
  onChange,
  placeholder,
  ariaLabel,
  clearLabel,
}) {
  return (
    <div className="relative">
      <FaSearch
        className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/65"
        aria-hidden="true"
      />
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className="w-full rounded-lg border border-white/10 bg-white/[0.06] py-2.5 pl-9 pr-9 text-left text-sm text-white placeholder:text-white/55 transition-colors focus:border-amber-300/60 focus:outline-none focus:ring-2 focus:ring-amber-300/20 [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          className="absolute right-2.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-white/65 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/70"
          aria-label={clearLabel}
        >
          <FaTimes className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

function SectionHeading({ children, aside }) {
  return (
    <h3 className="mb-2 flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wide text-white/65">
      <span>{children}</span>
      {aside && <span className="font-medium normal-case tracking-normal">{aside}</span>}
    </h3>
  );
}

function GraphSidebarContent({
  ui,
  query,
  onQueryChange,
  searchPlaceholder,
  searchAriaLabel,
  tabOptions = [],
  activeTab,
  onTabChange,
  subtypeOptions = [],
  activeSubtype,
  onSubtypeChange,
  showSubtypeFilters,
  departments = [],
  selection,
  onSelectDepartment,
  activeLinkTypeSet,
  linkTypeCounts,
  onToggleLinkType,
  peopleNodes = [],
  totalPeopleCount = 0,
  selectedId,
  onSelectNode,
  showPeopleList = true,
  hasMorePeople = false,
  onShowMorePeople,
  statsText,
  hasFilters,
  onClearFilters,
  hideSearch = false,
  hideHeader = false,
  mobileList = false,
}) {
  const linkLabels = {
    projects: ui?.sharedProjects || "Shared projects",
    publications: ui?.sharedPublications || "Shared publications",
    teams: ui?.sharedTeams || "Shared teams",
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 [scrollbar-width:thin] [scrollbar-color:rgba(255,255,255,0.18)_transparent] [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-[rgba(255,255,255,0.18)] lg:p-5">
        {!hideHeader && (
          <header>
            <h2 className="text-base font-semibold tracking-tight text-white">
              {ui?.graphTitle || "AIRI People Graph"}
            </h2>
            <p className="mt-1 text-[11px] leading-relaxed text-white/65">
              {SCHOLAR_CITATIONS_ENABLED
                ? ui?.graphLegendHint ||
                  "size = connections, glow = citations, ring = publications"
                : ui?.graphLegendHintNoCitations ||
                  "size = connections, ring = publications"}
            </p>
            <p className="mt-2 text-[11px] text-white/60" aria-live="polite">
              {statsText}
            </p>
          </header>
        )}

        {!hideSearch && (
          <SearchField
            value={query}
            onChange={onQueryChange}
            placeholder={searchPlaceholder}
            ariaLabel={searchAriaLabel}
            clearLabel={ui?.clearSearch || "Clear search"}
          />
        )}

        <section>
          <SectionHeading>{ui?.roleFilter || "Role"}</SectionHeading>
          <div className="flex flex-wrap gap-1.5">
            {tabOptions.map((option) => {
              const isActive = activeTab === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => onTabChange(option.id)}
                  aria-pressed={isActive}
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/70 ${
                    isActive
                      ? "bg-amber-300 text-[#0b0f17]"
                      : "bg-white/[0.06] text-white/70 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  <span>{option.label}</span>
                  <span
                    className={`tabular-nums ${
                      isActive ? "text-[#0b0f17]/70" : "text-white/65"
                    }`}
                  >
                    {option.count}
                  </span>
                </button>
              );
            })}
          </div>

          {showSubtypeFilters && subtypeOptions.length > 0 && (
            <div className="mt-3">
              <SectionHeading>{ui?.category || "Category"}</SectionHeading>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => onSubtypeChange("")}
                  aria-pressed={!activeSubtype}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/70 ${
                    !activeSubtype
                      ? "bg-white/15 text-white ring-1 ring-white/20"
                      : "bg-white/[0.04] text-white/60 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  {ui?.allCategories || "All categories"}
                </button>
                {subtypeOptions.map((option) => {
                  const isActive = activeSubtype === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      title={option.fullLabel || option.label}
                      onClick={() => onSubtypeChange(option.value)}
                      aria-pressed={isActive}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/70 ${
                        isActive
                          ? "bg-white/15 text-white ring-1 ring-white/20"
                          : "bg-white/[0.04] text-white/60 hover:bg-white/10 hover:text-white"
                      }`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        <section>
          <SectionHeading>{ui?.departmentsLegend || "Departments"}</SectionHeading>
          {departments.length > 0 ? (
            <ul className="space-y-0.5">
              {departments.map((department) => {
                const isActive =
                  selection?.type === "department" &&
                  selection.label === department.label;
                return (
                  <li key={department.key || "unassigned"}>
                    <button
                      type="button"
                      onClick={() => onSelectDepartment(department)}
                      aria-pressed={isActive}
                      className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/70 ${
                        isActive
                          ? "bg-white/10 text-white ring-1 ring-white/15"
                          : "text-white/70 hover:bg-white/5 hover:text-white"
                      }`}
                    >
                      <span
                        className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: department.color }}
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1 truncate">
                        {department.label}
                      </span>
                      <span className="shrink-0 text-[11px] tabular-nums text-white/65">
                        {department.memberIds.size}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-xs text-white/65">
              {ui?.noGraphMatches || "No people match the current filters."}
            </p>
          )}
        </section>

        <section>
          <SectionHeading>{ui?.relationships || "Relationships"}</SectionHeading>
          <div className="space-y-0.5">
            {GRAPH_LINK_TYPES.map((type) => (
              <label
                key={type}
                className="flex cursor-pointer items-center justify-between gap-2 rounded-md px-1.5 py-1.5 text-xs text-white/70 transition-colors hover:bg-white/5 hover:text-white"
              >
                <span className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={activeLinkTypeSet.has(type)}
                    onChange={() => onToggleLinkType(type)}
                    className="h-3.5 w-3.5 rounded border-white/20 bg-white/10 accent-amber-300"
                  />
                  <span>{linkLabels[type]}</span>
                </span>
                <span className="text-[11px] tabular-nums text-white/65">
                  {linkTypeCounts[type] || 0}
                </span>
              </label>
            ))}
          </div>
        </section>

        {showPeopleList && (
          <section>
            <SectionHeading
              aside={`${peopleNodes.length}${hasMorePeople ? ` / ${totalPeopleCount}` : ""}`}
            >
              {ui?.peopleSection || "People"}
            </SectionHeading>
            {peopleNodes.length > 0 ? (
              <ul
                className={`space-y-0.5 ${
                  mobileList
                    ? ""
                    : "max-h-56 overflow-y-auto pr-1 [scrollbar-width:thin] [scrollbar-color:rgba(255,255,255,0.18)_transparent] [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-[rgba(255,255,255,0.18)]"
                }`}
                aria-label={ui?.peopleSection || "People"}
              >
                {peopleNodes.map((node) => (
                  <li key={node.id}>
                    <button
                      type="button"
                      onClick={() => onSelectNode(node)}
                      aria-pressed={selectedId === node.id}
                      className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/70 ${
                        selectedId === node.id
                          ? "bg-white/10 ring-1 ring-white/15"
                          : "hover:bg-white/5"
                      }`}
                    >
                      <span
                        className="inline-block h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: node.color }}
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-medium text-white/85">
                          {node.name}
                        </span>
                        {(node.title || node.departmentName) && (
                          <span className="block truncate text-[11px] text-white/65">
                            {node.title || node.departmentName}
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 text-[10px] tabular-nums text-white/65">
                        {node.degree || 0}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-white/65">
                {ui?.noGraphMatches || "No people match the current filters."}
              </p>
            )}
            {hasMorePeople && (
              <button
                type="button"
                onClick={onShowMorePeople}
                className="mt-2 w-full rounded-md border border-white/10 px-3 py-1.5 text-xs font-medium text-white/70 transition-colors hover:bg-white/5 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/70"
              >
                {formatUi(ui?.showMorePeople || "Show more people ({count})", {
                  count: totalPeopleCount - peopleNodes.length,
                })}
              </button>
            )}
          </section>
        )}
      </div>

      {hasFilters && (
        <div className="border-t border-white/10 px-4 py-3">
          <button
            type="button"
            onClick={onClearFilters}
            className="text-xs font-medium text-amber-300 underline underline-offset-2 transition-colors hover:text-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/70"
          >
            {ui?.clearAllFilters || "Clear all filters"}
          </button>
        </div>
      )}
    </div>
  );
}

export default function PeopleGraphClient({
  nodes: allNodes = [],
  links: allLinks = [],
  activeTab = "all",
  activeSubtype = "",
  filterQuery = "",
  query = "",
  formerIds,
  ui,
  locale = "en",
  tabOptions = [],
  subtypeOptions = [],
  showSubtypeFilters = false,
  searchPlaceholder = "",
  searchAriaLabel = "",
  onTabChange,
  onSubtypeChange,
  onQueryChange,
  onClearFilters,
}) {
  const fgRef = useRef(null);
  const containerRef = useRef(null);
  const didFitRef = useRef(false);
  const labelBoxesRef = useRef([]);
  const isMobile = useIsMobile();

  const [size, setSize] = useState({ width: 0, height: 0 });
  const [hoverId, setHoverId] = useState(null);
  const [hoverLink, setHoverLink] = useState(null);
  const [mobileListLimit, setMobileListLimit] = useState(40);
  // Persist the parts of the graph view the user intentionally selected.
  const [selectedId, setSelectedId] = usePageState("graphSelectedId", null);
  const [selection, setSelection] = usePageState("graphSelection", null); // {type:'department'|'project'|'team', label, memberIds:Set}
  const [mobileView, setMobileView] = usePageState("graphMobileView", "list");
  const [storedLinkTypes, setStoredLinkTypes] = usePageState(
    "graphLinkTypes",
    GRAPH_LINK_TYPES
  );

  const activeLinkTypes = useMemo(
    () => normalizeLinkTypes(storedLinkTypes),
    [storedLinkTypes]
  );
  const activeLinkTypeSet = useMemo(
    () => new Set(activeLinkTypes),
    [activeLinkTypes]
  );

  const formerIdSet = useMemo(() => {
    if (formerIds instanceof Set) return formerIds;
    return new Set(formerIds || []);
  }, [formerIds]);

  const { nodes, links: baseLinks } = useMemo(
    () =>
      filterGraphData(allNodes, allLinks, {
        tab: activeTab,
        subtype: activeSubtype,
        query: filterQuery,
        formerIds: formerIdSet,
      }),
    [allNodes, allLinks, activeTab, activeSubtype, filterQuery, formerIdSet]
  );

  const links = useMemo(
    () => filterGraphLinksByType(baseLinks, activeLinkTypes),
    [baseLinks, activeLinkTypes]
  );

  const linkTypeCounts = useMemo(
    () => getGraphLinkTypeCounts(baseLinks),
    [baseLinks]
  );

  // Re-fit the view when the filtered subset changes.
  useEffect(() => {
    didFitRef.current = false;
  }, [nodes, links]);

  // Reset mobile paging whenever the filters change.
  useEffect(() => {
    setMobileListLimit(40);
  }, [activeTab, activeSubtype, filterQuery]);

  const graphData = useMemo(() => ({ nodes, links }), [nodes, links]);

  const nodeById = useMemo(() => {
    const m = new Map();
    nodes.forEach((n) => m.set(n.id, n));
    return m;
  }, [nodes]);

  // Drop a selected person who is no longer visible after filtering.
  useEffect(() => {
    if (selectedId != null && !nodeById.has(selectedId)) {
      setSelectedId(null);
    }
  }, [nodeById, selectedId, setSelectedId]);

  const neighborIds = useMemo(() => {
    const m = new Map();
    const add = (a, b) => {
      if (!m.has(a)) m.set(a, new Set());
      m.get(a).add(b);
    };
    links.forEach((l) => {
      const s = getId(l.source);
      const t = getId(l.target);
      add(s, t);
      add(t, s);
    });
    return m;
  }, [links]);

  const maxPub = useMemo(
    () => nodes.reduce((mx, n) => Math.max(mx, n.publicationCount || 0), 0),
    [nodes]
  );
  const maxCitations = useMemo(
    () =>
      SCHOLAR_CITATIONS_ENABLED
        ? nodes.reduce((mx, n) => Math.max(mx, n.citationCount || 0), 0)
        : 0,
    [nodes]
  );

  // Scale node radius down as the graph grows so nodes don't overlap.
  const nodeRadius = useMemo(() => {
    const count = nodes.length;
    const scale = count > 80 ? Math.max(0.65, 80 / count) : 1;
    return (node) => (3 + Math.sqrt(node.degree || 0) * 1.6) * scale;
  }, [nodes.length]);

  const departments = useMemo(() => {
    const m = new Map();
    nodes.forEach((node) => {
      const key = node.departmentName || "";
      if (!m.has(key)) {
        m.set(key, {
          key,
          label: node.departmentName || ui?.noDepartment || "No department",
          color: node.color,
          memberIds: new Set(),
        });
      }
      m.get(key).memberIds.add(node.id);
    });
    return Array.from(m.values()).sort((a, b) =>
      a.label.localeCompare(b.label, locale === "ro" ? "ro" : "en", {
        sensitivity: "base",
      })
    );
  }, [nodes, locale, ui?.noDepartment]);

  const sortedNodes = useMemo(
    () =>
      [...nodes].sort((a, b) =>
        String(a.name || "").localeCompare(String(b.name || ""), locale === "ro" ? "ro" : "en", {
          sensitivity: "base",
        })
      ),
    [nodes, locale]
  );

  const hubIds = useMemo(() => {
    const sorted = [...nodes].sort((a, b) => {
      const degreeDiff = (b.degree || 0) - (a.degree || 0);
      if (degreeDiff) return degreeDiff;
      if (SCHOLAR_CITATIONS_ENABLED) {
        const citationDiff = (b.citationCount || 0) - (a.citationCount || 0);
        if (citationDiff) return citationDiff;
      }
      return String(a.name || "").localeCompare(
        String(b.name || ""),
        locale === "ro" ? "ro" : "en",
        { sensitivity: "base" }
      );
    });
    const maxHubs = isMobile ? 8 : 14;
    const minHubs = isMobile ? 4 : 6;
    const limit = Math.min(
      maxHubs,
      Math.max(minHubs, Math.round(nodes.length * 0.05))
    );
    return new Set(sorted.slice(0, limit).map((node) => node.id));
  }, [nodes, isMobile, locale]);

  const borderAlpha = (node) => {
    const pub = node.publicationCount || 0;
    if (pub <= 0 || maxPub <= 0) return 0;
    return 0.25 + 0.75 * (pub / maxPub);
  };

  // What is currently emphasized. Precedence: link hover > node hover >
  // department selection > clicked person.
  const highlight = useMemo(() => {
    if (hoverLink) {
      const s = getId(hoverLink.source);
      const t = getId(hoverLink.target);
      return { nodes: new Set([s, t]), isLink: (l) => l === hoverLink };
    }
    if (hoverId == null && selection) {
      const set = selection.memberIds;
      return {
        nodes: set,
        isLink: (l) =>
          set.has(getId(l.source)) && set.has(getId(l.target)),
      };
    }
    const focusId = hoverId ?? selectedId;
    if (focusId != null) {
      const set = new Set([focusId]);
      (neighborIds.get(focusId) || []).forEach((n) => set.add(n));
      return {
        nodes: set,
        isLink: (l) =>
          getId(l.source) === focusId || getId(l.target) === focusId,
      };
    }
    return null;
  }, [hoverLink, hoverId, selection, selectedId, neighborIds]);

  const showCanvas = !isMobile || mobileView === "graph";
  const mobileList = isMobile && mobileView === "list";

  // Size tracking for the canvas container (it mounts/unmounts on mobile view switches).
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0].contentRect;
      setSize({ width: rect.width, height: rect.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [showCanvas]);

  // Localize inter-node forces. The default charge (many-body) force has
  // infinite range, so reheating the sim during a drag pushes every node
  // outward forever. Capping distanceMax keeps repulsion to a local
  // neighborhood, and a collision force only pushes nodes apart when they
  // actually overlap — including unconnected nodes dragged over each other.
  useEffect(() => {
    let raf;
    const configure = () => {
      const fg = fgRef.current;
      if (!fg) {
        raf = requestAnimationFrame(configure);
        return;
      }
      // Charge keeps medium-range spacing; distanceMin stops it from spiking
      // (1/r²) at very close range, so it doesn't fight collide and cause
      // jitter. Collide handles short-range overlap with a gentle strength so
      // it eases nodes apart instead of snapping them.
      fg.d3Force("charge")?.distanceMax(150).distanceMin(12);
      fg.d3Force(
        "collide",
        forceCollide((n) => nodeRadius(n) + 2)
          .strength(0.6)
          .iterations(2)
      );
      // Drop the global centering force. It re-translates every node each tick
      // to keep the centroid centered, so dragging one node drifts the whole
      // graph. Removing it leaves only local forces, so untouched nodes stay
      // put. Initial framing is handled by zoomToFit in onEngineStop.
      fg.d3Force("center", null);
      // Deadzone runs last in the force phase, so it clamps tiny velocities
      // right before d3 integrates them into position — actually stopping the
      // jitter (unlike onEngineTick, which fires after positions move).
      fg.d3Force("deadzone", forceDeadzone(MIN_VELOCITY, DEADZONE_DAMP));
      fg.d3ReheatSimulation();
    };
    configure();
    return () => cancelAnimationFrame(raf);
  }, [graphData, nodeRadius, showCanvas]);

  const fitView = useCallback(
    (duration = 500) => {
      if (!nodes.length) return;
      fgRef.current?.zoomToFit(duration, 50);
      didFitRef.current = true;
    },
    [nodes.length]
  );

  const focusNode = (node) => {
    if (!node) return;
    setSelection(null);
    setSelectedId(node.id);
    const fg = fgRef.current;
    if (fg && typeof node.x === "number" && typeof node.y === "number") {
      fg.centerAt(node.x, node.y, 800);
      fg.zoom(3.2, 800);
    }
  };

  const applyGroupSelection = (sel) => {
    setSelectedId(null);
    setSelection(sel);
    const fg = fgRef.current;
    if (fg && sel.memberIds.size) {
      fg.zoomToFit(700, 70, (n) => sel.memberIds.has(n.id));
    }
  };

  const handleSelectDepartment = (department) => {
    const isActive =
      selection?.type === "department" &&
      selection.label === department.label;
    if (isActive) {
      setSelection(null);
      return;
    }
    applyGroupSelection({
      type: "department",
      label: department.label,
      memberIds: department.memberIds,
    });
  };

  const toggleLinkType = (type) => {
    const current = new Set(activeLinkTypes);
    if (current.has(type)) current.delete(type);
    else current.add(type);
    setStoredLinkTypes(
      GRAPH_LINK_TYPES.filter((candidate) => current.has(candidate))
    );
  };

  const zoomBy = (factor) => {
    const fg = fgRef.current;
    if (!fg) return;
    const current = typeof fg.zoom === "function" ? fg.zoom() : 1;
    fg.zoom((typeof current === "number" && current > 0 ? current : 1) * factor, 300);
  };

  const clearFiltersAndSelection = () => {
    setSelectedId(null);
    setSelection(null);
    onClearFilters?.();
  };

  const selectedNode = selectedId != null ? nodeById.get(selectedId) : null;
  const selectedNeighbors = useMemo(() => {
    if (selectedId == null) return [];
    return Array.from(neighborIds.get(selectedId) || [])
      .map((id) => nodeById.get(id))
      .filter(Boolean)
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [selectedId, neighborIds, nodeById]);

  const drawNode = (node, ctx, globalScale) => {
    // Before the first simulation tick, nodes have no x/y yet. createRadialGradient
    // throws on non-finite args, so bail until positions exist.
    if (!Number.isFinite(node.x) || !Number.isFinite(node.y)) return;
    const r = nodeRadius(node);
    const dim = highlight != null && !highlight.nodes.has(node.id);
    const isSelected = node.id === selectedId;
    const isHovered = node.id === hoverId;

    // Citation glow (impact halo) — independent of connectivity.
    const cit = node.citationCount || 0;
    if (SCHOLAR_CITATIONS_ENABLED && !dim && cit > 0 && maxCitations > 0) {
      const glowR = r + 2 + (Math.sqrt(cit) / Math.sqrt(maxCitations)) * 16;
      const grad = ctx.createRadialGradient(
        node.x,
        node.y,
        r * 0.6,
        node.x,
        node.y,
        glowR
      );
      grad.addColorStop(0, hexToRgba(node.color, 0.4));
      grad.addColorStop(1, hexToRgba(node.color, 0));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(node.x, node.y, glowR, 0, 2 * Math.PI);
      ctx.fill();
    }

    ctx.beginPath();
    ctx.arc(node.x, node.y, r, 0, 2 * Math.PI);
    ctx.fillStyle = hexToRgba(node.color, dim ? 0.1 : 1);
    ctx.fill();

    const ba = borderAlpha(node) * (dim ? 0.1 : 1);
    if (ba > 0) {
      ctx.lineWidth = 2 / globalScale;
      ctx.strokeStyle = hexToRgba("#ffffff", ba);
      ctx.stroke();
    }

    if (isHovered && !isSelected) {
      ctx.beginPath();
      ctx.arc(node.x, node.y, r + 1.5 / globalScale, 0, 2 * Math.PI);
      ctx.lineWidth = 1.5 / globalScale;
      ctx.strokeStyle = hexToRgba("#ffffff", 0.55);
      ctx.stroke();
    }

    if (isSelected) {
      ctx.beginPath();
      ctx.arc(node.x, node.y, r + 3 / globalScale, 0, 2 * Math.PI);
      ctx.lineWidth = 2.5 / globalScale;
      ctx.strokeStyle = hexToRgba("#ffffff", 0.9);
      ctx.stroke();
    }

    const labelAll = nodes.length <= 16;
    const highlightLabels =
      highlight != null &&
      highlight.nodes.has(node.id) &&
      highlight.nodes.size <= 20;
    const shouldLabel =
      !dim &&
      (labelAll ||
        globalScale >= 1.6 ||
        isSelected ||
        isHovered ||
        hubIds.has(node.id) ||
        highlightLabels);

    if (shouldLabel) {
      const emphasize = isSelected || isHovered;
      const primarySize = emphasize ? 12 : 10.5;
      const labelOffset = 2 / globalScale;
      const y = node.y + r + labelOffset;
      const primaryFont = `${emphasize ? 600 : 500} ${primarySize / globalScale}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
      ctx.font = primaryFont;
      const textWidth = ctx.measureText(node.name).width;
      const hasSecondLine = Boolean(
        (globalScale >= 3 || emphasize) && (node.title || node.departmentName)
      );
      const box = {
        left: node.x - textWidth / 2 - 3 / globalScale,
        right: node.x + textWidth / 2 + 3 / globalScale,
        top: y - 2 / globalScale,
        bottom: y + (primarySize + (hasSecondLine ? 11 : 0)) / globalScale,
      };
      const overlaps = labelBoxesRef.current.some(
        (other) =>
          box.left < other.right &&
          box.right > other.left &&
          box.top < other.bottom &&
          box.bottom > other.top
      );

      if (emphasize || !overlaps) {
        labelBoxesRef.current.push(box);
        const drawText = (text, atY, size, weight, alpha) => {
          const fontPx = size / globalScale;
          ctx.font = `${weight} ${fontPx}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "top";
          ctx.lineJoin = "round";
          ctx.lineWidth = 3 / globalScale;
          ctx.strokeStyle = hexToRgba(BG_COLOR, 0.85);
          ctx.strokeText(text, node.x, atY);
          ctx.fillStyle = hexToRgba("#ffffff", alpha);
          ctx.fillText(text, node.x, atY);
        };

        drawText(
          node.name,
          y,
          primarySize,
          emphasize ? 600 : 500,
          emphasize ? 0.98 : 0.88
        );

        if (hasSecondLine) {
          drawText(
            node.title || node.departmentName,
            y + (primarySize + 2) / globalScale,
            9,
            400,
            0.58
          );
        }
      }
    }
  };

  const paintPointerArea = (node, color, ctx) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(node.x, node.y, nodeRadius(node) + 2, 0, 2 * Math.PI);
    ctx.fill();
  };

  const linkColor = (link) => {
    if (!highlight) return hexToRgba("#9db4d6", 0.28);
    return highlight.isLink(link)
      ? hexToRgba("#ffd43b", 0.9)
      : hexToRgba("#9db4d6", 0.07);
  };

  const linkWidth = (link) => {
    const base = Math.min(0.8 + (link.weight || 1) * 0.4, 4);
    if (!highlight) return base;
    return highlight.isLink(link) ? base + 0.6 : base * 0.4;
  };

  const linkLabel = (link) => {
    const a = nodeById.get(getId(link.source))?.name || "?";
    const b = nodeById.get(getId(link.target))?.name || "?";
    const parts = [];
    if (link.sharedProjects > 0) {
      const titles = uniq(link.sharedProjectTitles).filter(Boolean);
      parts.push(
        `${formatUi(
          link.sharedProjects === 1
            ? ui?.sharedProjectOne || "1 shared project"
            : ui?.sharedProjects || "{count} shared projects",
          { count: link.sharedProjects }
        )}${titles.length ? `: ${titles.join(", ")}` : ""}`
      );
    }
    if (link.sharedPublications > 0) {
      const titles = uniq(link.sharedPublicationTitles).filter(Boolean);
      const shown = titles.slice(0, 3);
      const more = titles.length - shown.length;
      parts.push(
        `${formatUi(
          link.sharedPublications === 1
            ? ui?.sharedPublicationOne || "1 shared publication"
            : ui?.sharedPublications || "{count} shared publications",
          { count: link.sharedPublications }
        )}${
          shown.length
            ? `: ${shown.join(", ")}${
                more > 0
                  ? ` ${formatUi(ui?.moreItems || "+{count} more", { count: more })}`
                  : ""
              }`
            : ""
        }`
      );
    }
    if (link.sharedTeams > 0) {
      const titles = uniq(link.sharedTeamNames).filter(Boolean);
      parts.push(
        `${formatUi(
          link.sharedTeams === 1
            ? ui?.sharedTeamOne || "1 shared team"
            : ui?.sharedTeams || "{count} shared teams",
          { count: link.sharedTeams }
        )}${titles.length ? `: ${titles.join(", ")}` : ""}`
      );
    }
    return `<div style="max-width:280px;padding:6px 8px;border-radius:6px;background:${PANEL_BG};color:#fff;font-size:12px;line-height:1.4;border:1px solid rgba(255,255,255,0.15)">
      <div style="font-weight:600;margin-bottom:2px">${escapeHtml(a)} &harr; ${escapeHtml(b)}</div>
      <div style="color:rgba(255,255,255,0.7)">${escapeHtml(parts.join(" · "))}</div>
    </div>`;
  };

  const nodeLabel = (node) => {
    const title = node.title
      ? `<div style="color:rgba(255,255,255,0.72)">${escapeHtml(node.title)}</div>`
      : "";
    const dept = node.departmentName
      ? `<div style="color:rgba(255,255,255,0.55)">${escapeHtml(node.departmentName)}</div>`
      : "";
    return `<div style="max-width:240px;padding:6px 8px;border-radius:6px;background:${PANEL_BG};color:#fff;font-size:12px;line-height:1.35;border:1px solid rgba(255,255,255,0.15)">
      <div style="font-weight:600">${escapeHtml(node.name)}</div>${title}${dept}
    </div>`;
  };

  const statsText =
    nodes.length === allNodes.length
      ? formatUi(ui?.graphStatsAll || "{people} people · {links} collaborations", {
          people: nodes.length,
          links: links.length,
        })
      : formatUi(
          ui?.graphStats || "{shown} of {total} people · {links} collaborations",
          { shown: nodes.length, total: allNodes.length, links: links.length }
        );

  const hasFilters =
    activeTab !== "all" ||
    Boolean(activeSubtype) ||
    filterQuery.trim().length > 0;

  const visiblePeopleNodes = mobileList
    ? sortedNodes.slice(0, mobileListLimit)
    : sortedNodes;
  const hasMorePeople = mobileList && sortedNodes.length > mobileListLimit;

  const selectionTypeLabel =
    selection?.type === "project"
      ? ui?.projectLabel || "Project"
      : selection?.type === "team"
        ? ui?.teamLabel || "Team"
        : ui?.departmentLabel || "Department";

  const sidebarProps = {
    ui,
    query,
    onQueryChange,
    searchPlaceholder,
    searchAriaLabel,
    tabOptions,
    activeTab,
    onTabChange,
    subtypeOptions,
    activeSubtype,
    onSubtypeChange,
    showSubtypeFilters,
    departments,
    selection,
    onSelectDepartment: handleSelectDepartment,
    activeLinkTypeSet,
    linkTypeCounts,
    onToggleLinkType: toggleLinkType,
    totalPeopleCount: sortedNodes.length,
    selectedId,
    onSelectNode: focusNode,
    statsText,
    hasFilters,
    onClearFilters: clearFiltersAndSelection,
  };

  const renderGraphStage = () => (
    <>
      <div ref={containerRef} className="absolute inset-0">
        {showCanvas && size.width > 0 && size.height > 0 && (
          <ForceGraph2D
            width={size.width}
            height={size.height}
            graphData={graphData}
            backgroundColor={BG_COLOR}
            nodeLabel={nodeLabel}
            onRenderFramePre={() => {
              labelBoxesRef.current = [];
            }}
            nodeCanvasObject={drawNode}
            nodePointerAreaPaint={paintPointerArea}
            linkColor={linkColor}
            linkWidth={linkWidth}
            linkLabel={linkLabel}
            onNodeHover={(n) => setHoverId(n ? n.id : null)}
            onLinkHover={(l) => setHoverLink(l || null)}
            onNodeClick={(n) => focusNode(n)}
            onBackgroundClick={() => {
              setSelectedId(null);
              setSelection(null);
            }}
            cooldownTicks={120}
            d3VelocityDecay={0.55}
            onEngineStop={() => {
              if (!didFitRef.current) {
                didFitRef.current = true;
                fitView(500);
              }
            }}
          />
        )}
      </div>

      {selection && (
        <div className="absolute left-3 top-3 z-10 flex max-w-[calc(100%-4.5rem)] items-center gap-1.5 rounded-full border border-white/15 bg-[#0e1320]/90 px-3 py-1.5 text-xs text-white/80 shadow-lg backdrop-blur">
          <span className="shrink-0 text-white/65">{selectionTypeLabel}:</span>
          <span className="truncate font-medium">{selection.label}</span>
          <span className="shrink-0 text-white/65">
            ({selection.memberIds.size})
          </span>
          <button
            type="button"
            onClick={() => setSelection(null)}
            className="ml-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-white/60 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/70"
            aria-label={ui?.clearSelection || "Clear selection"}
            title={ui?.clearSelection || "Clear selection"}
          >
            <FaTimes className="h-2.5 w-2.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {nodes.length > 0 && (
        <div
          role="group"
          aria-label={ui?.graphZoomControls || "Graph zoom controls"}
          className="absolute right-3 top-3 z-10 flex flex-col overflow-hidden rounded-lg border border-white/15 bg-[#0e1320]/90 shadow-lg backdrop-blur"
        >
          <button
            type="button"
            onClick={() => zoomBy(1.35)}
            className="flex h-8 w-8 items-center justify-center border-b border-white/10 text-white/70 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-300/70"
            aria-label={ui?.zoomIn || "Zoom in"}
            title={ui?.zoomIn || "Zoom in"}
          >
            <FaPlus className="h-3 w-3" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => zoomBy(1 / 1.35)}
            className="flex h-8 w-8 items-center justify-center border-b border-white/10 text-white/70 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-300/70"
            aria-label={ui?.zoomOut || "Zoom out"}
            title={ui?.zoomOut || "Zoom out"}
          >
            <FaMinus className="h-3 w-3" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => fitView(500)}
            className="flex h-8 w-8 items-center justify-center text-white/70 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-300/70"
            aria-label={ui?.fitView || "Fit graph to view"}
            title={ui?.fitView || "Fit graph to view"}
          >
            <FaExpand className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
      )}

      {nodes.length === 0 && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6">
          <div
            className="pointer-events-auto max-w-sm rounded-lg border border-white/10 bg-[#0e1320]/90 px-4 py-3 text-center text-sm text-white/70"
            role="status"
          >
            <p>{ui?.noGraphMatches || "No people match the current filters."}</p>
            {onClearFilters && (
              <button
                type="button"
                onClick={clearFiltersAndSelection}
                className="mt-3 rounded-md border border-white/15 px-3 py-1.5 text-xs font-medium text-white/80 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/70"
              >
                {ui?.clearAllFilters || "Clear all filters"}
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );

  const detailPanel = selectedNode ? (
    <PersonDetailPanel
      node={selectedNode}
      neighbors={selectedNeighbors}
      onClose={() => setSelectedId(null)}
      onSelectNeighbor={(neighbor) => focusNode(neighbor)}
      ui={ui}
      locale={locale}
    />
  ) : null;

  return (
    <section
      aria-label={ui?.graphTitle || "AIRI People Graph"}
      className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#0b0f17] text-white shadow-xl"
    >
      {isMobile ? (
        <div className="flex flex-col">
          <div className="flex items-center justify-between gap-3 border-b border-white/10 bg-[#0e1320]/50 px-4 py-3">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-white">
                {ui?.graphTitle || "AIRI People Graph"}
              </h2>
              <p className="mt-0.5 text-[11px] text-white/65" aria-live="polite">
                {statsText}
              </p>
            </div>
            <div
              role="group"
              aria-label={ui?.explorerView || "Explorer view"}
              className="inline-flex shrink-0 rounded-lg border border-white/10 bg-white/5 p-0.5"
            >
              <button
                type="button"
                onClick={() => setMobileView("list")}
                aria-pressed={mobileView !== "graph"}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/70 ${
                  mobileView !== "graph"
                    ? "bg-white/15 text-white"
                    : "text-white/65 hover:text-white"
                }`}
              >
                {ui?.listView || "List"}
              </button>
              <button
                type="button"
                onClick={() => setMobileView("graph")}
                aria-pressed={mobileView === "graph"}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/70 ${
                  mobileView === "graph"
                    ? "bg-white/15 text-white"
                    : "text-white/65 hover:text-white"
                }`}
              >
                {ui?.graphMode || "Graph"}
              </button>
            </div>
          </div>

          {mobileView === "graph" ? (
            <>
              <div className="border-b border-white/10 p-3">
                <SearchField
                  value={query}
                  onChange={onQueryChange}
                  placeholder={searchPlaceholder}
                  ariaLabel={searchAriaLabel}
                  clearLabel={ui?.clearSearch || "Clear search"}
                />
              </div>
              <details className="border-b border-white/10 bg-[#0e1320]/50">
                <summary className="cursor-pointer px-4 py-2.5 text-xs font-medium text-white/70 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-300/70">
                  {ui?.filtersAndDepartments || "Filters & departments"}
                </summary>
                <div className="max-h-[45vh] overflow-y-auto border-t border-white/10 [scrollbar-width:thin] [scrollbar-color:rgba(255,255,255,0.18)_transparent] [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-[rgba(255,255,255,0.18)]">
                  <GraphSidebarContent
                    {...sidebarProps}
                    hideSearch
                    hideHeader
                    showPeopleList={false}
                    mobileList
                  />
                </div>
              </details>
              <div className="relative h-[62vh] min-h-[420px]">
                {renderGraphStage()}
              </div>
            </>
          ) : (
            <div className="min-h-0">
              <GraphSidebarContent
                {...sidebarProps}
                hideHeader
                showPeopleList
                mobileList
                peopleNodes={visiblePeopleNodes}
                hasMorePeople={hasMorePeople}
                onShowMorePeople={() =>
                  setMobileListLimit((limit) => limit + 40)
                }
              />
            </div>
          )}
        </div>
      ) : (
        <div className="grid h-[calc(100dvh-16rem)] min-h-[620px] max-h-[900px] grid-cols-[280px_minmax(0,1fr)] xl:grid-cols-[300px_minmax(0,1fr)]">
          <aside className="flex min-h-0 flex-col border-r border-white/10 bg-[#0e1320]/60">
            <GraphSidebarContent
              {...sidebarProps}
              showPeopleList
              peopleNodes={visiblePeopleNodes}
              mobileList={false}
            />
          </aside>
          <div className="relative min-h-0 min-w-0 overflow-hidden bg-[#0b0f17]">
            {renderGraphStage()}
          </div>
        </div>
      )}

      {detailPanel}
    </section>
  );
}
