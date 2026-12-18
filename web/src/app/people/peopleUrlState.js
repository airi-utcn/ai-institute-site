/**
 * Pure parsing/serialization for the People directory URL state.
 *
 * The UI keeps its filter state in the query string so a filtered directory can
 * be refreshed, bookmarked or shared. Defaults are omitted to keep URLs short.
 */

import { PERSON_SUBTYPE_GROUPS } from "../../lib/people.js";
import {
  TAB_IDS,
  UNSET_SUBTYPE,
  getDefaultSort,
  getSortValues,
} from "./peopleFilters.js";
import { normalizeTeamSort } from "./teamFilters.js";

export const DEFAULT_PEOPLE_STATE = {
  section: "people",
  tab: "all",
  subtype: "",
  query: "",
  view: "cards",
  sort: "",
  team: "",
  teamDept: "",
  teamSort: "",
};

const SECTION_IDS = ["people", "teams"];
const VIEW_IDS = ["cards", "graph"];

function toSearchParams(input) {
  if (!input) return new URLSearchParams();
  if (typeof input === "string") return new URLSearchParams(input);
  if (typeof input.get === "function") return input;

  const params = new URLSearchParams();
  Object.entries(input).forEach(([key, value]) => {
    if (Array.isArray(value)) {
      if (value.length) params.set(key, String(value[0]));
    } else if (value != null) {
      params.set(key, String(value));
    }
  });
  return params;
}

function isValidSubtype(tab, subtype) {
  if (!subtype) return false;
  if (tab === "all" || tab === "staff") return false;
  if (subtype === UNSET_SUBTYPE) return true;

  return (PERSON_SUBTYPE_GROUPS[tab] || []).some(
    (option) => option.value === subtype
  );
}

export function normalizePeopleState(state = {}) {
  const merged = { ...DEFAULT_PEOPLE_STATE, ...state };
  const tab = TAB_IDS.includes(merged.tab) ? merged.tab : "all";
  const section = SECTION_IDS.includes(merged.section) ? merged.section : "people";
  const isTeams = section === "teams";

  return {
    section,
    tab,
    subtype: isValidSubtype(tab, merged.subtype) ? merged.subtype : "",
    query: typeof merged.query === "string" ? merged.query : "",
    view: VIEW_IDS.includes(merged.view) ? merged.view : "cards",
    sort: getSortValues(tab).includes(merged.sort) ? merged.sort : "",
    team: isTeams && typeof merged.team === "string" ? merged.team : "",
    teamDept:
      isTeams && typeof merged.teamDept === "string" ? merged.teamDept : "",
    teamSort: isTeams ? normalizeTeamSort(merged.teamSort) : "",
  };
}

export function parsePeopleState(input) {
  const params = toSearchParams(input);

  return normalizePeopleState({
    section: params.get("section"),
    tab: params.get("tab"),
    subtype: params.get("category") || "",
    query: params.get("q") || "",
    view: params.get("view"),
    sort: params.get("sort"),
    team: params.get("team") || "",
    teamDept: params.get("dept") || "",
    teamSort: params.get("teamSort") || "",
  });
}

export function serializePeopleState(state = {}) {
  const merged = normalizePeopleState(state);
  const params = new URLSearchParams();

  if (merged.section === "teams") {
    params.set("section", "teams");
  }

  if (merged.tab && merged.tab !== "all") {
    params.set("tab", merged.tab);
  }

  if (merged.subtype) {
    params.set("category", merged.subtype);
  }

  if (merged.query) {
    params.set("q", merged.query);
  }

  if (merged.view === "graph") {
    params.set("view", "graph");
  }

  if (merged.sort && merged.sort !== getDefaultSort(merged.tab)) {
    params.set("sort", merged.sort);
  }

  if (merged.team) {
    params.set("team", merged.team);
  }

  if (merged.teamDept) {
    params.set("dept", merged.teamDept);
  }

  if (merged.teamSort) {
    params.set("teamSort", merged.teamSort);
  }

  return params;
}
