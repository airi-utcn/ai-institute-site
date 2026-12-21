import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_PUBLICATION_SORT,
  buildPublicationHref,
  countPublicationFilters,
  getPaginationItems,
  getPublicationPageRange,
  hasPublicationFilters,
  normalizePublicationFilters,
  resolvePublicationSourceLabel,
  serializePublicationQuery,
  PUBLICATION_SOURCE_LABELS,
} from "../src/lib/publicationQuery.js";

test("defaults and invalid values normalize to a safe query", () => {
  assert.deepEqual(normalizePublicationFilters(), {
    q: "",
    year: "",
    author: "",
    domain: "",
    kind: "",
    source: "",
    project: "",
    theme: "",
    sort: DEFAULT_PUBLICATION_SORT,
    page: 1,
  });

  assert.deepEqual(
    normalizePublicationFilters({
      q: "  liver tumor  ",
      year: "20245",
      author: "Sergiu-Nedevschi",
      domain: "bad slug!",
      kind: "Journal article",
      source: "openAlexAutomated",
      project: "hedge-iot",
      theme: "research-theme-health",
      sort: "cited-desc",
      page: "3",
    }),
    {
      q: "liver tumor",
      year: "",
      author: "Sergiu-Nedevschi",
      domain: "",
      kind: "Journal article",
      source: "openAlexAutomated",
      project: "hedge-iot",
      theme: "research-theme-health",
      sort: "cited-desc",
      page: 3,
    }
  );
});

test("query string is canonical and omits defaults", () => {
  assert.equal(serializePublicationQuery({}), "");
  assert.equal(
    serializePublicationQuery({
      theme: "research-theme-health",
      q: "liver",
      year: "2024",
      page: 2,
      sort: "title-asc",
    }),
    "q=liver&year=2024&theme=research-theme-health&sort=title-asc&page=2"
  );
});

test("changing a filter resets the page but changing the page does not", () => {
  const filters = { year: "2024", page: 3, sort: "title-asc" };

  assert.equal(
    buildPublicationHref(filters, { page: 4 }),
    "/research/publications?year=2024&sort=title-asc&page=4"
  );
  assert.equal(
    buildPublicationHref(filters, { domain: "software-and-hardware-for-ai" }),
    "/research/publications?year=2024&domain=software-and-hardware-for-ai&sort=title-asc"
  );
});

test("active filter detection ignores sort and page", () => {
  assert.equal(hasPublicationFilters({ sort: "title-asc", page: 4 }), false);
  assert.equal(hasPublicationFilters({ year: "2024", sort: "title-asc", page: 4 }), true);
  assert.equal(
    countPublicationFilters({ q: "ai", year: "2024", page: 3 }),
    2
  );
});

test("theme names are preserved so old name-based links keep filtering", () => {
  assert.equal(
    normalizePublicationFilters({ theme: "Health & LIfe sciences" }).theme,
    "Health & LIfe sciences"
  );
  assert.equal(
    normalizePublicationFilters({ theme: "<script>" }).theme,
    "script"
  );
  assert.equal(
    serializePublicationQuery({ theme: "Health & LIfe sciences" }),
    "theme=Health+%26+LIfe+sciences"
  );
});

test("pagination produces first/last pages with a window and ellipses", () => {
  assert.deepEqual(getPaginationItems(1, 1), []);
  assert.deepEqual(getPaginationItems(1, 5), [1, 2, "ellipsis", 5]);
  assert.deepEqual(getPaginationItems(5, 10), [1, "ellipsis", 4, 5, 6, "ellipsis", 10]);
  assert.deepEqual(getPaginationItems(6, 53), [1, "ellipsis", 5, 6, 7, "ellipsis", 53]);
});

test("page ranges clamp to the available results", () => {
  assert.deepEqual(getPublicationPageRange(1, 25, 1322), { start: 1, end: 25 });
  assert.deepEqual(getPublicationPageRange(2, 25, 1322), { start: 26, end: 50 });
  assert.deepEqual(getPublicationPageRange(53, 25, 1322), { start: 1301, end: 1322 });
  assert.deepEqual(getPublicationPageRange(1, 25, 0), { start: 0, end: 0 });
});

test("publication source labels use client-friendly wording and ignore legacy values", () => {
  assert.equal(PUBLICATION_SOURCE_LABELS.manual.fallback, "Curated by AIRi");
  assert.equal(PUBLICATION_SOURCE_LABELS.openAlexAutomated.fallback, "Auto-imported");

  assert.equal(
    resolvePublicationSourceLabel("manual", {
      publicationsSourceManual: "Manual",
      publicationsSourceOpenAlex: "OpenAlex automated",
    }),
    "Curated by AIRi"
  );
  assert.equal(
    resolvePublicationSourceLabel("openAlexAutomated", {
      publicationsSourceManual: "Manual",
      publicationsSourceOpenAlex: "OpenAlex automated",
    }),
    "Auto-imported"
  );
  assert.equal(
    resolvePublicationSourceLabel("manual", { publicationsSourceManual: "Selected by AIRi" }),
    "Selected by AIRi"
  );
  assert.equal(resolvePublicationSourceLabel("", {}), "");
});
