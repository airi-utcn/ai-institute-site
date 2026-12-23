import assert from "node:assert/strict";
import { test } from "node:test";
import { engagementUpdates, engagementView } from "../src/app/engagement/engagementUpdates.js";

test("Engagement requests only items selected for the current tab", () => {
  for (const [tab, field] of [
    ["public", "isPublicEngagement"],
    ["academic", "isAcademicEngagement"],
    ["industry", "isIndustryEngagement"],
    ["high-school", "isHighSchoolEngagement"],
  ]) {
    assert.deepEqual(engagementView({ tab }), {
      activeTab: tab, subTab: "info", filters: { [field]: { $eq: true } },
    });
  }
  assert.deepEqual(engagementView(), engagementView({ tab: "public" }));
  assert.deepEqual(engagementView({ tab: ["academic", "public"] }), engagementView({ tab: "academic" }));
  assert.equal(engagementView({ tab: "partners" }).filters, null);
  assert.equal(engagementView({ tab: "industry", sub: "projects" }).filters, null);
});

test("Engagement combines news and events by date and links to their original pages", () => {
  const updates = engagementUpdates([
    { id: 1, date: "2026-10-12", slug: "call", category: "career", summary: "Apply now" },
    { id: 2, date: "2026-10-14", slug: "prize", category: "award" },
  ], [
    { id: 1, date: "2026-10-13T10:00:00Z", slug: "open day", description: "Visit us" },
  ]);
  assert.deepEqual(updates.map(item => item.href), [
    "/news&events/awards/prize",
    "/news&events/events/open%20day",
    "/news&events/news/call",
  ]);
  assert.equal(updates[1].description, "Visit us");
  assert.equal(updates[2].description, "Apply now");
  assert.deepEqual(engagementUpdates([], []), []);
});
