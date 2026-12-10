import assert from "node:assert/strict";
import test from "node:test";
import { resolveThemesCopy } from "../src/app/research/themes/themesCopy.js";

test("provides complete translated copy for each language in the site switcher", () => {
  const english = resolveThemesCopy("en");
  assert.equal(english.themesTitle, "Research Themes");
  assert.equal(Object.keys(english).length, 8);

  for (const locale of ["ro", "fr", "de", "es", "it", "el", "tr", "bg", "lv", "zh"]) {
    const copy = resolveThemesCopy(locale);
    assert.deepEqual(Object.keys(copy), Object.keys(english), locale);
    for (const [field, text] of Object.entries(copy)) {
      assert.ok(text.trim(), `${locale} is missing ${field}`);
      assert.notEqual(text, english[field], `${locale} uses English for ${field}`);
    }
  }
});

test("uses localized defaults when Strapi falls back to its English single type", () => {
  const fallback = {
    _isFallback: true,
    themesTitle: "Editorial English title",
    themesAppliedResearchTitle: "Editorial English section",
  };
  assert.deepEqual(resolveThemesCopy("fr", fallback), resolveThemesCopy("fr"));
  assert.equal(resolveThemesCopy("xx", fallback).themesTitle, "Editorial English title");
  assert.deepEqual(resolveThemesCopy("constructor"), resolveThemesCopy("en"));
});

test("applies localized Strapi overrides and replaces legacy or blank fields", () => {
  const copy = resolveThemesCopy("ro", {
    themesTitle: "Research Themes",
    themesSubtitle: "  Descoperă cercetarea AIRi.  ",
    themesBasicResearchTitle: "   ",
    themesViewProjectsLabel: "Proiectele institutului",
  });

  assert.equal(copy.themesTitle, "Teme de cercetare");
  assert.equal(copy.themesSubtitle, "Descoperă cercetarea AIRi.");
  assert.equal(copy.themesBasicResearchTitle, "Cercetare fundamentală");
  assert.equal(copy.themesViewProjectsLabel, "Proiectele institutului");
  assert.equal(resolveThemesCopy("ro", { themesTitle: "Cercetare la AIRi" }).themesTitle, "Cercetare la AIRi");
});
