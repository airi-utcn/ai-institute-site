import assert from "node:assert/strict";
import test from "node:test";
import { resolveFooterLinks } from "../src/lib/footer.js";

test("keeps the existing footer links for older Global entries and empty lists", () => {
  const footer = resolveFooterLinks({ roomsLabel: "Calendarul", quickLinks: [], socialLinks: [] });
  assert.deepEqual(footer.quickLinks.map(({ label }) => label), [
    "Projects", "Sitemap", "Calendarul", "Dissemination Materials", "Contact Us",
  ]);
  assert.deepEqual(footer.socialLinks.map(({ label }) => label), [
    "LinkedIn", "Flickr", "YouTube", "GitHub", "Hugging Face", "Teams",
  ]);
  assert.equal(footer.contactEmailHref, "mailto:AIRI@campus.utcluj.ro");
  assert.equal(footer.eertisUrl, "https://eertis.eu/errf-2600-000l-5098");
});

test("uses the saved order, labels, and destinations", () => {
  const footer = resolveFooterLinks({
    quickLinks: [
      { id: 2, label: "Resources", url: "/resources?type=dataset#catalog" },
      { id: 1, label: "Partner", url: "https://example.org/partner" },
    ],
    socialLinks: [
      { id: 4, platform: "Other", label: "Community", url: "https://community.example.org/" },
      { id: 3, platform: "GitHub", url: "https://github.com/example" },
    ],
    contactEmail: " new-team@example.org ",
    mapUrl: "https://example.org/map",
    eertisUrl: "https://example.org/eertis",
    eutUrl: "https://example.org/eut",
  });
  assert.deepEqual(footer.quickLinks, [
    { id: 2, label: "Resources", href: "/resources?type=dataset#catalog", external: false },
    { id: 1, label: "Partner", href: "https://example.org/partner", external: true },
  ]);
  assert.deepEqual(footer.socialLinks.map(({ platform, label }) => [platform, label]), [
    ["Other", "Community"], ["GitHub", "GitHub"],
  ]);
  assert.equal(footer.contactEmailHref, "mailto:new-team@example.org");
  assert.equal(footer.mapUrl, "https://example.org/map");
  assert.equal(footer.eertisUrl, "https://example.org/eertis");
  assert.equal(footer.eutUrl, "https://example.org/eut");
});

test("keeps newly supported platforms so the footer can pick their icon", () => {
  const footer = resolveFooterLinks({
    socialLinks: [
      { id: 1, platform: "WhatsApp", url: "https://wa.me/40700000000" },
      { id: 2, platform: "ResearchGate", url: "https://www.researchgate.net/lab/example" },
      { id: 3, platform: "Google Scholar", label: "Scholar profile", url: "https://scholar.google.com/citations?user=example" },
      { id: 4, platform: "X", url: "https://x.com/example" },
    ],
  });
  assert.deepEqual(footer.socialLinks.map(({ platform, label }) => [platform, label]), [
    ["WhatsApp", "WhatsApp"],
    ["ResearchGate", "ResearchGate"],
    ["Google Scholar", "Scholar profile"],
    ["X", "X"],
  ]);
});

test("hide switches suppress the lists and their defaults", () => {
  const footer = resolveFooterLinks({
    hideQuickLinks: true,
    quickLinks: [{ label: "Contact", url: "/contact" }],
    hideSocialLinks: true,
  });
  assert.deepEqual(footer.quickLinks, []);
  assert.deepEqual(footer.socialLinks, []);
});

test("ignores invalid link rows and gives unknown platforms an accessible label", () => {
  const footer = resolveFooterLinks({
    quickLinks: [
      { label: "Invalid protocol", url: "data:text/html,test" },
      { label: "Invalid destination", url: "//example.org" },
      { label: "   ", url: "/contact" },
      { label: "Contact", url: "/contact" },
    ],
    socialLinks: [
      { platform: "Other", url: "/about" },
      { platform: "constructor", url: "https://community.example.org/" },
    ],
    contactEmail: "team@example.org?subject=changed",
    mapUrl: "/about",
  });
  assert.deepEqual(footer.quickLinks.map(({ label }) => label), ["Contact"]);
  assert.deepEqual(footer.socialLinks.map(({ platform, label }) => [platform, label]), [
    ["Other", "community.example.org"],
  ]);
  assert.equal(footer.contactEmail, "AIRI@campus.utcluj.ro");
  assert.match(footer.mapUrl, /^https:\/\/www\.google\.com\/maps\//);
});
