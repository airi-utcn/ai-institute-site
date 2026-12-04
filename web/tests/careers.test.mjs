import assert from "node:assert/strict";
import test from "node:test";
import { groupCareerNews } from "../src/lib/careers.js";

test("groups dated opportunities in order and keeps undated announcements separate", () => {
  const { open, withoutDeadline, archive } = groupCareerNews([
    { slug: "later", applicationDeadline: "2026-12-10" },
    { slug: "recently-closed", applicationDeadline: "2026-12-01", applicationUrl: "https://example.org/form" },
    { slug: "today", applicationDeadline: "2026-12-03", applicationUrl: "https://ro.utcluj.ro/opportunities/123" },
    { slug: "no-date", applicationUrl: "https://example.org/form" },
    { slug: "older", applicationDeadline: "2026-11-02" },
    { slug: "invalid-date", applicationDeadline: "2026-02-30" },
  ], new Date("2026-12-03T19:00:00Z"));

  assert.deepEqual(open.map(({ slug }) => slug), ["today", "later"]);
  assert.deepEqual(withoutDeadline.map(({ slug }) => slug), ["no-date", "invalid-date"]);
  assert.deepEqual(archive.map(({ slug }) => slug), ["recently-closed", "older"]);
  assert.equal(open[0].applicationUrl, "https://ro.utcluj.ro/opportunities/123");
  assert.equal(withoutDeadline[0].applicationUrl, "https://example.org/form");
  assert.equal(archive[0].applicationUrl, "");
});

test("the archive changes at local midnight in Bucharest", () => {
  const article = { applicationDeadline: "2026-12-03" };
  assert.equal(groupCareerNews([article], new Date("2026-12-03T21:59:59Z")).open.length, 1);
  assert.equal(groupCareerNews([article], new Date("2026-12-03T22:00:00Z")).archive.length, 1);
});

test("invalid or non-web destinations leave the announcement with its article link", () => {
  const { withoutDeadline } = groupCareerNews([
    { applicationUrl: "https://user:password@example.org" },
    { applicationUrl: "javascript:alert(1)" },
    { applicationUrl: "//example.org" },
  ]);
  assert.deepEqual(withoutDeadline.map(({ applicationUrl }) => applicationUrl), ["", "", ""]);
});
