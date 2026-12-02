import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  attachScholarCitationCounts,
  resolveScholarUrl,
} from "../src/lib/googleScholar.js";

const profileUrl = "https://scholar.google.com/citations?user=Abc_123-X&hl=en";
const pastedUrl = "https://scholar.google.ro/citations?hl=ro&user=Abc_123-X";

test("resolves a bare ID and a pasted profile URL to the same Scholar profile", () => {
  assert.equal(resolveScholarUrl({ scholarId: " Abc_123-X " }), profileUrl);
  assert.equal(resolveScholarUrl({ scholarId: profileUrl }), profileUrl);
  assert.equal(resolveScholarUrl({ scholarId: ` ${pastedUrl} ` }), profileUrl);
});

test("falls back to a Scholar social link when the dedicated field is unusable", () => {
  const socialLinks = [
    { label: "Google Scholar", url: "https://example.com/citations?user=Other" },
    { label: "Publications", url: pastedUrl },
  ];

  for (const scholarId of ["", "  ", "https://scholar.google.com/citations?hl=en"]) {
    assert.equal(resolveScholarUrl({ scholarId, socialLinks }), profileUrl);
  }
  assert.equal(resolveScholarUrl({ socialLinks: socialLinks.slice(0, 1) }), "");
});

test("fetches the corrected profile despite a cached zero for the old lookup", async (t) => {
  let cache = JSON.stringify({ updatedAt: Date.now(), data: { researcher: 0 } });
  t.mock.method(fs, "existsSync", () => true);
  t.mock.method(fs, "readFileSync", () => cache);
  t.mock.method(fs, "writeFileSync", (_path, data) => {
    cache = data;
  });
  const fetchProfile = t.mock.method(globalThis, "fetch", async () =>
    new Response('<td class="gsc_rsb_std">1,234</td>')
  );
  const person = { slug: "researcher", scholarId: pastedUrl };

  assert.deepEqual(await attachScholarCitationCounts([person]), [{
    ...person,
    googleScholarUrl: profileUrl,
    scholarCitationCount: 1234,
  }]);

  const [cached] = await attachScholarCitationCounts([
    { ...person, scholarId: "Abc_123-X" },
  ]);
  assert.equal(cached.scholarCitationCount, 1234);
  assert.equal(fetchProfile.mock.callCount(), 1);
  assert.equal(fetchProfile.mock.calls[0].arguments[0], profileUrl);
});
