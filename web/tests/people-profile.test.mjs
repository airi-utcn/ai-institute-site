import test from "node:test";
import assert from "node:assert/strict";

import {
  clampPage,
  getPageBounds,
  getPaginationItems,
  getTotalPages,
  paginateItems,
} from "../src/lib/pagination.js";
import {
  classifyProfileLink,
  getProfileLinkLabel,
  getPersonProfileLinks,
  groupProfileLinks,
  normalizeProfileUrl,
} from "../src/lib/profileLinks.js";
import { getStaffProfileUi } from "../src/lib/staffProfileUi.js";
import { getPeopleUi } from "../src/lib/peopleUi.js";
import { getTeamUi, normalizeTeamMarkdown } from "../src/lib/teamUi.js";
import { getPublicationSourceLabel } from "../src/lib/publication.js";

test("pagination bounds handle empty and out-of-range pages", () => {
  assert.equal(getTotalPages(0, 24), 1);
  assert.equal(getTotalPages(226, 24), 10);
  assert.equal(clampPage(0, 10), 1);
  assert.equal(clampPage(99, 10), 10);
  assert.equal(clampPage("nope", 10), 1);

  const bounds = getPageBounds(226, 3, 24);
  assert.deepEqual(bounds, {
    page: 3,
    totalPages: 10,
    startIndex: 48,
    endIndex: 72,
    start: 49,
    end: 72,
  });

  const page = paginateItems(Array.from({ length: 30 }, (_, i) => i), 2, 12);
  assert.equal(page.page, 2);
  assert.deepEqual(page.items, [12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23]);
});

test("pagination items stay compact with ellipsis markers", () => {
  assert.deepEqual(getPaginationItems(1, 5), [1, 2, 3, 4, 5]);
  assert.deepEqual(getPaginationItems(1, 10), [1, 2, 3, 4, 5, "ellipsis", 10]);
  assert.deepEqual(getPaginationItems(5, 10), [1, "ellipsis", 4, 5, 6, "ellipsis", 10]);
  assert.deepEqual(getPaginationItems(10, 10), [1, "ellipsis", 6, 7, 8, 9, 10]);
});

test("profile URLs repair misconfigured mailto/http data and normalize types", () => {
  assert.equal(
    normalizeProfileUrl({ label: "Room L201", url: "mailto:https://didatec.sharepoint.com/room", icon: "mail" }),
    "https://didatec.sharepoint.com/room"
  );
  assert.equal(normalizeProfileUrl({ url: "someone@example.com", icon: "mail" }), "mailto:someone@example.com");
  assert.equal(normalizeProfileUrl({ url: "+40 123 456", icon: "phone" }), "tel:+40 123 456");
  assert.equal(normalizeProfileUrl({ url: "www.example.com/profile", icon: "link" }), "https://www.example.com/profile");
  assert.equal(normalizeProfileUrl({ url: "", icon: "link" }), "");
});

test("profile links are grouped into contact, academic and other", () => {
  assert.equal(classifyProfileLink({ label: "Room L201", url: "https://example.com/room", icon: "location" }), "contact");
  assert.equal(classifyProfileLink({ label: "Web of Science", url: "https://www.webofscience.com/wos/author/record/1", icon: "link" }), "academic");
  assert.equal(classifyProfileLink({ label: "Google Scholar", url: "https://scholar.google.com/citations?user=abc", icon: "link" }), "academic");
  assert.equal(classifyProfileLink({ label: "LinkedIn", url: "https://www.linkedin.com/in/ana", icon: "link" }), "other");

  const groups = groupProfileLinks([
    { label: "Email", url: "ana@example.com", icon: "mail" },
    { label: "Room L201", url: "mailto:https://didatec.sharepoint.com/room", icon: "mail" },
    { label: "Scopus", url: "https://www.scopus.com/authid/detail.uri?authorId=1", icon: "link" },
    { label: "LinkedIn", url: "https://www.linkedin.com/in/ana", icon: "link" },
    { label: "LinkedIn", url: "https://www.linkedin.com/in/ana", icon: "link" },
  ]);

  assert.deepEqual(groups.contact.map((link) => link.label), ["Email", "Room L201"]);
  assert.equal(groups.contact[1].href, "https://didatec.sharepoint.com/room");
  assert.equal(groups.contact[1].external, true);
  assert.deepEqual(groups.academic.map((link) => link.label), ["Scopus"]);
  assert.deepEqual(groups.other.map((link) => link.label), ["LinkedIn"]);
  assert.equal(getProfileLinkLabel({ url: "https://www.example.com/cv" }), "example.com");
});

test("profile UI strings are localized", () => {
  assert.equal(getStaffProfileUi("en").profilesAndLinks, "Profiles & links");
  assert.equal(getStaffProfileUi("ro").profilesAndLinks, "Profiluri și linkuri");
  assert.equal(getStaffProfileUi("ro").pdf, "PDF");
  assert.equal(getStaffProfileUi("en").wosExcludingSelf, "Excluding self-citations");
  assert.equal(getStaffProfileUi("ro").wosExcludingSelf, "Fără autocitări");
  assert.equal(getStaffProfileUi("ro").wosReportDate, "Data raportului");
});

test("profile publication source labels are friendly and localized", () => {
  assert.equal(getPublicationSourceLabel("manual", null, "en"), "Curated by AIRi");
  assert.equal(getPublicationSourceLabel("openAlexAutomated", "W123", "en"), "Auto-imported");
  assert.equal(getPublicationSourceLabel("manual", null, "ro"), "Selectate de AIRi");
  assert.equal(getPublicationSourceLabel("openAlexAutomated", "W123", "ro"), "Importate automat");
});

test("people UI shows the Scholar rate-limit warning and disabled citation labels", () => {
  const en = getPeopleUi("en");
  const ro = getPeopleUi("ro");

  for (const ui of [en, ro]) {
    assert.match(ui.citationsDescUnavailable, /Google Scholar ↓/);
    assert.match(ui.citationsAscUnavailable, /Google Scholar ↑/);
    assert.match(ui.citationsUnavailable, /Google Scholar/);
    assert.match(ui.citationsSortFallback, /Google Scholar/);
    assert.match(ui.wosUnavailable, /Web of Science/);
  }
  assert.match(en.wosDesc, /with self-citations/);
  assert.match(en.wosWithoutSelfDesc, /without self-citations/);
  assert.match(ro.wosAsc, /cu autocitări/);
  assert.match(ro.wosWithoutSelfAsc, /fără autocitări/);
});

test("profile IDs provide academic links without duplicating editor-supplied profiles", () => {
  const person = { orcid: "000000012345678X", scholarId: "Test_Scholar" };
  const links = getPersonProfileLinks(person);
  assert.deepEqual(groupProfileLinks(links).academic.map(({ href }) => href), [
    "https://orcid.org/0000-0001-2345-678X",
    "https://scholar.google.com/citations?user=Test_Scholar&hl=en",
  ]);
  const socialLinks = [
    { label: "My ORCID", url: "https://orcid.org/0000-0001-2345-678X/" },
    { label: "Scholar", url: "https://scholar.google.ro/citations?hl=ro&user=Test_Scholar" },
  ];
  assert.deepEqual(getPersonProfileLinks({ ...person, socialLinks }), socialLinks);
  assert.deepEqual(getPersonProfileLinks({ orcid: "invalid", scholarId: "not an ID" }), []);
});

test("team card labels fall back to localized strings", () => {
  assert.equal(getTeamUi("en").showMore, "Show more");
  assert.equal(getTeamUi("ro").showMore, "Arată mai mult");
  assert.equal(getTeamUi("ro").showLess, "Arată mai puțin");
  assert.equal(getTeamUi("ro")["members.projects"], "Proiecte");
});

test("team markdown normalization fixes mispaced emphasis closers", () => {
  assert.equal(
    normalizeTeamMarkdown("**The Scientific Problem, in Brief: **Open models run."),
    "**The Scientific Problem, in Brief:** Open models run."
  );
  assert.equal(
    normalizeTeamMarkdown(
      "**The Research Question:** Is it valid?\n\n**The Lasting Contribution: **Value."
    ),
    "**The Research Question:** Is it valid?\n\n**The Lasting Contribution:** Value."
  );
  assert.equal(
    normalizeTeamMarkdown("**Already valid** text"),
    "**Already valid** text"
  );
});
