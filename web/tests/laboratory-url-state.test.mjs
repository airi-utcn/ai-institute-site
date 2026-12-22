import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_LABORATORY_TAB,
  LABORATORY_TAB_IDS,
  normalizeLaboratoryTab,
  parseLaboratoryTab,
  serializeLaboratoryTab,
} from "../src/app/research/laboratories/[slug]/laboratoryUrlState.js";

test("parses valid laboratory tabs and falls back to overview", () => {
  assert.equal(parseLaboratoryTab(""), DEFAULT_LABORATORY_TAB);
  assert.equal(parseLaboratoryTab("?tab=publications"), "publications");
  assert.equal(parseLaboratoryTab("?tab=schedule"), "schedule");
  assert.equal(parseLaboratoryTab("?tab=desk-reservations"), "desk-reservations");
  assert.equal(parseLaboratoryTab("?tab=nope"), DEFAULT_LABORATORY_TAB);
  assert.equal(parseLaboratoryTab({ tab: "results" }), "results");
  assert.equal(parseLaboratoryTab({ tab: ["news", "results"] }), "news");
  assert.equal(
    parseLaboratoryTab(new URLSearchParams("tab=equipment")),
    "equipment"
  );

  for (const tab of LABORATORY_TAB_IDS) {
    assert.equal(normalizeLaboratoryTab(tab), tab);
  }
});

test("omits the default tab and serializes non-default tabs", () => {
  assert.equal(serializeLaboratoryTab(DEFAULT_LABORATORY_TAB).toString(), "");
  assert.equal(serializeLaboratoryTab("bogus").toString(), "");
  assert.equal(serializeLaboratoryTab("people").toString(), "tab=people");

  for (const tab of LABORATORY_TAB_IDS) {
    assert.equal(parseLaboratoryTab(serializeLaboratoryTab(tab).toString()), tab);
  }
});
