/**
 * Pure filtering/sorting helpers for the People directory.
 *
 * Keeping these outside React makes the tab, category and search rules easy to
 * test and keeps PeopleClient focused on rendering.
 */

import {
  PERSON_SUBTYPE_GROUPS,
  getPersonSubtypeLabel,
  getPersonSubtypeShortLabel,
  resolvePersonSubtype,
} from "../../lib/people.js";

export const UNSET_SUBTYPE = "__unspecified__";

export const TAB_IDS = [
  "all",
  "researcher",
  "former",
  "staff",
  "student",
  "visiting",
  "external",
  "alumni",
];

export const SORT_IDS = [
  "name-asc",
  "name-desc",
  "most-citations",
  "least-citations",
];

export const DEFAULT_SORT_BY_TAB = {
  all: "most-citations",
  researcher: "most-citations",
  former: "most-citations",
  staff: "name-asc",
  student: "name-asc",
  visiting: "name-asc",
  external: "name-asc",
  alumni: "name-asc",
};

const citationSortTabs = new Set(["all", "researcher", "former"]);

export const normalizeSearchText = (value) =>
  (value || "")
    .toString()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

export const parseSearchTerms = (query) =>
  normalizeSearchText(query)
    .split(/\s+/)
    .filter(Boolean);

const normalizeSortName = (name) =>
  (name || "")
    .toString()
    .replace(/\s+/g, " ")
    .trim();

export function getPersonTab(person) {
  if (!person) return "all";
  if (person.isFormerResearcher) return "former";
  return person.type || "all";
}

export function matchesTab(person, tab = "all") {
  if (!person) return false;
  if (tab === "all" || !tab) return true;
  if (tab === "former") return Boolean(person.isFormerResearcher);
  if (tab === "researcher") {
    return person.type === "researcher" && !person.isFormerResearcher;
  }
  return person.type === tab;
}

export function matchesSubtype(person, subtype = "") {
  if (!subtype) return true;
  const actual = resolvePersonSubtype(person);
  if (subtype === UNSET_SUBTYPE) return !actual;
  return actual === subtype;
}

export function buildSearchText(person) {
  if (!person) return "";

  const department =
    typeof person.department === "string"
      ? person.department
      : person.department?.name;

  return normalizeSearchText(
    [
      person.name,
      person.title,
      person.email,
      department,
      person.type,
      getPersonSubtypeLabel(person, "en"),
      getPersonSubtypeLabel(person, "ro"),
      getPersonSubtypeShortLabel(person, "en"),
      getPersonSubtypeShortLabel(person, "ro"),
    ]
      .filter(Boolean)
      .join(" ")
  );
}

export function matchesQuery(person, terms = []) {
  if (!terms.length) return true;
  const searchable = buildSearchText(person);
  return terms.every((term) => searchable.includes(term));
}

export function filterPeople(people = [], { tab = "all", subtype = "", query = "" } = {}) {
  const terms = parseSearchTerms(query);

  return people.filter(
    (person) =>
      matchesTab(person, tab) &&
      matchesSubtype(person, subtype) &&
      matchesQuery(person, terms)
  );
}

export function countByTab(people = []) {
  const counts = Object.fromEntries(TAB_IDS.map((id) => [id, 0]));

  for (const person of people) {
    counts.all += 1;
    const tab = getPersonTab(person);
    if (Object.prototype.hasOwnProperty.call(counts, tab)) {
      counts[tab] += 1;
    }
  }

  return counts;
}

export function countBySubtype(people = [], tab = "all") {
  const counts = {};

  for (const person of people) {
    if (!matchesTab(person, tab)) continue;
    const subtype = resolvePersonSubtype(person) || UNSET_SUBTYPE;
    counts[subtype] = (counts[subtype] || 0) + 1;
  }

  return counts;
}

/**
 * Build the category chips for a tab. Zero-count categories are hidden so the
 * row stays short, and an "unspecified" bucket is added only when legacy
 * records without a subtype exist.
 */
export function getSubtypeOptionsForTab(tab, counts = {}, locale = "en") {
  if (tab === "all" || tab === "staff") return [];

  const group = PERSON_SUBTYPE_GROUPS[tab] || [];
  const options = group
    .map((option) => ({
      value: option.value,
      label:
        locale === "ro"
          ? option.shortLabelRo || option.labelRo || option.label
          : option.shortLabel || option.label,
      fullLabel:
        locale === "ro" ? option.labelRo || option.label : option.label,
      count: counts[option.value] || 0,
    }))
    .filter((option) => option.count > 0);

  if (counts[UNSET_SUBTYPE] > 0) {
    options.push({
      value: UNSET_SUBTYPE,
      label: locale === "ro" ? "Nespecificat" : "Unspecified",
      fullLabel: locale === "ro" ? "Nespecificat" : "Unspecified",
      count: counts[UNSET_SUBTYPE],
      isUnspecified: true,
    });
  }

  return options;
}

export function getMatchesByTab(people = [], query = "") {
  const terms = parseSearchTerms(query);
  const counts = Object.fromEntries(TAB_IDS.map((id) => [id, 0]));
  if (!terms.length) return counts;

  let total = 0;
  for (const person of people) {
    if (!matchesQuery(person, terms)) continue;
    total += 1;
    const tab = getPersonTab(person);
    if (Object.prototype.hasOwnProperty.call(counts, tab)) {
      counts[tab] += 1;
    }
  }

  counts.all = total;
  return counts;
}

const getEndpointId = (value) =>
  value && typeof value === "object" ? value.id : value;

/**
 * Apply the directory filters to graph nodes/links. Links whose endpoints are
 * filtered out are removed so the graph never points at invisible nodes.
 */
export function filterGraphData(
  nodes = [],
  links = [],
  { tab = "all", subtype = "", query = "", formerIds } = {}
) {
  const formerSet = formerIds instanceof Set ? formerIds : new Set(formerIds || []);
  const terms = parseSearchTerms(query);

  const visibleNodes = nodes.filter((node) => {
    if (tab === "former") {
      if (!formerSet.has(node.id)) return false;
    } else if (tab === "researcher") {
      if (node.type !== "researcher" || formerSet.has(node.id)) return false;
    } else if (tab !== "all") {
      if (node.type !== tab) return false;
    }

    if (subtype === UNSET_SUBTYPE) {
      if (node.subtype) return false;
    } else if (subtype && node.subtype !== subtype) {
      return false;
    }

    if (terms.length) {
      const haystack = normalizeSearchText(
        [
          node.name,
          node.title,
          node.departmentName,
          node.subtypeLabel,
          node.subtypeLabelRo,
        ]
          .filter(Boolean)
          .join(" ")
      );
      if (!terms.every((term) => haystack.includes(term))) return false;
    }

    return true;
  });

  const visibleIds = new Set(visibleNodes.map((node) => node.id));
  const visibleLinks = links.filter(
    (link) =>
      visibleIds.has(getEndpointId(link.source)) &&
      visibleIds.has(getEndpointId(link.target))
  );

  return { nodes: visibleNodes, links: visibleLinks };
}

const compareNames = (a, b) =>
  normalizeSortName(a.name).localeCompare(normalizeSortName(b.name), undefined, {
    sensitivity: "base",
  });

const getCitationCount = (person) => {
  const value = person?.scholarCitationCount;
  if (typeof value === "number" && !Number.isNaN(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && !Number.isNaN(Number(value))) {
    return Number(value);
  }
  return 0;
};

export function sortPeople(people = [], sort = "name-asc") {
  const list = [...people];

  if (sort === "most-citations" || sort === "least-citations") {
    const direction = sort === "most-citations" ? -1 : 1;
    return list.sort((a, b) => {
      const diff = getCitationCount(a) - getCitationCount(b);
      if (diff !== 0) return diff * direction;
      return compareNames(a, b);
    });
  }

  if (sort === "name-desc") {
    return list.sort((a, b) => compareNames(b, a));
  }

  return list.sort(compareNames);
}

export function getSortValues(tab) {
  if (citationSortTabs.has(tab)) return SORT_IDS;
  return ["name-asc", "name-desc"];
}

export function getDefaultSort(tab) {
  return DEFAULT_SORT_BY_TAB[tab] || "name-asc";
}

export function isSortValid(tab, sort) {
  return getSortValues(tab).includes(sort);
}

export { getCitationCount };
