import test from "node:test";
import assert from "node:assert/strict";

import {
  getPhaseColorClasses,
  getProjectPhase,
  isProjectArchived,
  isProjectEnded,
} from "../src/lib/projectPhase.js";

const END_DATE = "2026-12-15";
const ON_END_DAY = new Date("2026-12-15T23:59:59.000Z");
const AFTER_END_DAY = new Date("2026-12-16T00:00:00.000Z");

test("project end date is inclusive", () => {
  assert.equal(isProjectEnded(END_DATE, ON_END_DAY), false);
  assert.equal(isProjectArchived({ endDate: END_DATE }, ON_END_DAY), false);
  assert.equal(
    getProjectPhase("2026-01-01", END_DATE, ON_END_DAY).status,
    "ongoing",
  );

  assert.equal(isProjectEnded(END_DATE, AFTER_END_DAY), true);
  assert.equal(isProjectArchived({ endDate: END_DATE }, AFTER_END_DAY), true);
  assert.equal(
    getProjectPhase("2026-01-01", END_DATE, AFTER_END_DAY).status,
    "ended",
  );
});

test("projects without an end date never archive", () => {
  assert.equal(isProjectEnded(null), false);
  assert.equal(isProjectArchived({ startDate: "2020-01-01", endDate: null }), false);
  assert.equal(
    getProjectPhase("2020-01-01", null, new Date("2030-01-01T00:00:00Z")).status,
    "ongoing",
  );
});

test("projects without any valid dates are unknown", () => {
  assert.equal(isProjectEnded("not-a-date"), false);
  const phase = getProjectPhase(null, undefined, new Date("2026-01-01T00:00:00Z"));
  assert.equal(phase.status, "unknown");
  assert.equal(phase.start, null);
  assert.equal(phase.end, null);
});

test("future start dates are planned", () => {
  const phase = getProjectPhase(
    "2027-01-01",
    "2027-12-31",
    new Date("2026-12-15T00:00:00Z"),
  );
  assert.equal(phase.status, "planned");
  assert.equal(phase.start.toISOString(), "2027-01-01T00:00:00.000Z");
});

test("invalid calendar dates are ignored instead of rolling over", () => {
  assert.equal(isProjectEnded("2026-02-31", new Date("2026-03-05T00:00:00Z")), false);
  assert.equal(
    getProjectPhase("2026-02-31", "2026-03-31", new Date("2026-04-01T00:00:00Z")).status,
    "ended",
  );
});

test("an explicit isArchived flag wins over the end date", () => {
  assert.equal(isProjectArchived({ isArchived: true, endDate: null }), true);
  assert.equal(isProjectArchived({ isArchived: false, endDate: "2000-01-01" }), false);
  assert.equal(
    isProjectArchived({ attributes: { isArchived: true, endDate: null } }),
    true,
  );
});

test("date-only values are compared on the UTC calendar", () => {
  // Late on the end date in a negative-offset timezone is already the next
  // UTC day. UTC is used deliberately so SSR and hydration agree.
  assert.equal(
    isProjectEnded(END_DATE, new Date("2026-12-15T23:30:00-05:00")),
    true,
  );
});

test("phase colors accept both status strings and phase objects", () => {
  const endedClasses = getPhaseColorClasses("ended");
  assert.match(endedClasses, /bg-slate-200/);
  assert.equal(getPhaseColorClasses({ status: "ended" }), endedClasses);
  assert.equal(getPhaseColorClasses("not-a-status"), getPhaseColorClasses("unknown"));
  assert.equal(getPhaseColorClasses(undefined), getPhaseColorClasses("unknown"));
});
