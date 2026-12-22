/**
 * Pure parsing/serialization for the laboratory detail tab URL state.
 *
 * The selected tab lives in the `tab` query param so a specific section can be
 * linked to, refreshed or bookmarked. The default tab is omitted to keep URLs
 * short.
 */

export const LABORATORY_TAB_IDS = [
  "overview",
  "people",
  "projects",
  "publications",
  "graph",
  "results",
  "news",
  "schedule",
  "desk-reservations",
  "equipment",
];

export const DEFAULT_LABORATORY_TAB = "overview";

function readTabParam(input) {
  if (!input) return null;

  if (typeof input === "string") {
    return new URLSearchParams(input).get("tab");
  }

  if (typeof input.get === "function") {
    return input.get("tab");
  }

  const value = input.tab;
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

export function normalizeLaboratoryTab(value) {
  const tab = Array.isArray(value) ? value[0] : value;
  return typeof tab === "string" && LABORATORY_TAB_IDS.includes(tab)
    ? tab
    : DEFAULT_LABORATORY_TAB;
}

export function parseLaboratoryTab(input) {
  return normalizeLaboratoryTab(readTabParam(input));
}

export function serializeLaboratoryTab(tab) {
  const normalized = normalizeLaboratoryTab(tab);
  const params = new URLSearchParams();

  if (normalized !== DEFAULT_LABORATORY_TAB) {
    params.set("tab", normalized);
  }

  return params;
}
