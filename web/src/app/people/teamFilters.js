/**
 * Pure filtering, sorting and faceting helpers for the teams directory.
 * Keeping them outside React makes the team search/filter rules easy to test.
 */

import { normalizeSearchText, parseSearchTerms } from "../../lib/searchText.js";

export const DEFAULT_TEAM_SORT = "name-asc";

export const TEAM_SORT_IDS = [
  "name-asc",
  "name-desc",
  "members-desc",
  "projects-desc",
];

export function normalizeTeamSort(value) {
  return TEAM_SORT_IDS.includes(value) && value !== DEFAULT_TEAM_SORT ? value : "";
}

export function getTeamKey(team) {
  if (!team) return "";
  if (team.slug) return String(team.slug);
  if (team.id !== undefined && team.id !== null) return String(team.id);
  return team.name ? String(team.name) : "";
}

export function getTeamDepartmentKey(team) {
  return team?.department?.slug || team?.department?.name || "";
}

export function getTeamDepartmentLabel(team) {
  return team?.department?.name || team?.department?.slug || "";
}

export function getOrderedTeamMembers(team) {
  const members = Array.isArray(team?.members) ? team.members : [];
  return [
    ...members.filter((member) => member?.isLead),
    ...members.filter((member) => !member?.isLead),
  ];
}

export function getTeamLeads(team) {
  return (team?.members || []).filter((member) => member?.isLead);
}

function buildTeamSearchText(team) {
  const memberText = (team?.members || [])
    .map((member) =>
      [
        member?.person?.name,
        member?.person?.title,
        member?.role,
      ]
        .filter(Boolean)
        .join(" ")
    )
    .join(" ");
  const projectText = (team?.projects || [])
    .map((project) => project?.title || "")
    .join(" ");

  return normalizeSearchText(
    [
      team?.name,
      team?.subtitle,
      team?.description,
      team?.category,
      getTeamDepartmentLabel(team),
      memberText,
      projectText,
    ]
      .filter(Boolean)
      .join(" ")
  );
}

export function getTeamDepartmentFacets(teams = [], locale = "en") {
  const map = new Map();

  teams.forEach((team) => {
    const value = getTeamDepartmentKey(team);
    if (!value) return;
    if (!map.has(value)) {
      map.set(value, {
        value,
        label: getTeamDepartmentLabel(team) || value,
        count: 0,
      });
    }
    map.get(value).count += 1;
  });

  return Array.from(map.values()).sort((a, b) =>
    a.label.localeCompare(b.label, locale === "ro" ? "ro" : "en", {
      sensitivity: "base",
    })
  );
}

export function sortTeams(teams = [], sort = DEFAULT_TEAM_SORT, locale = "en") {
  const sortId = sort || DEFAULT_TEAM_SORT;
  const compareName = (a, b) =>
    String(a?.name || "").localeCompare(String(b?.name || ""), locale === "ro" ? "ro" : "en", {
      sensitivity: "base",
    });

  return [...teams].sort((a, b) => {
    const nameOrder = compareName(a, b);
    if (sortId === "name-desc") return -nameOrder;
    if (sortId === "members-desc") {
      return (b?.members?.length || 0) - (a?.members?.length || 0) || nameOrder;
    }
    if (sortId === "projects-desc") {
      return (b?.projects?.length || 0) - (a?.projects?.length || 0) || nameOrder;
    }
    return nameOrder;
  });
}

export function filterTeams(
  teams = [],
  { query = "", department = "", sort = "", locale = "en" } = {}
) {
  const terms = parseSearchTerms(query);

  const filtered = (teams || []).filter((team) => {
    if (department && getTeamDepartmentKey(team) !== department) return false;
    if (!terms.length) return true;
    const searchable = buildTeamSearchText(team);
    return terms.every((term) => searchable.includes(term));
  });

  return sortTeams(filtered, sort, locale);
}
