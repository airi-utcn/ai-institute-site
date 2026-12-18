import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  attachScholarCitationCounts,
  extractCitationCountFromHtml,
  getScholarCitationStatus,
  resolveScholarUrl,
} from "../src/lib/googleScholar.js";

const profileUrl = "https://scholar.google.com/citations?user=Abc_123-X&hl=en";
const pastedUrl = "https://scholar.google.ro/citations?hl=ro&user=Abc_123-X";

test("distinguishes a real zero from an unparseable Scholar page", () => {
  assert.equal(extractCitationCountFromHtml('<td class="gsc_rsb_std">0</td>'), 0);
  assert.equal(
    extractCitationCountFromHtml('<td class="gsc_rsb_std">1,234</td>'),
    1234
  );
  assert.equal(extractCitationCountFromHtml('<html>captcha</html>'), null);
  assert.equal(extractCitationCountFromHtml(""), null);
});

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
  assert.deepEqual(getScholarCitationStatus(), {
    unavailable: false,
    lastErrorStatus: null,
    retryAt: null,
  });
});

test("keeps the last known count when a stale profile cannot be refreshed", async (t) => {
  let cache = JSON.stringify({
    updatedAt: Date.now() - 48 * 60 * 60 * 1000,
    data: { [profileUrl]: 235 },
  });
  t.mock.method(fs, "existsSync", () => true);
  t.mock.method(fs, "readFileSync", () => cache);
  t.mock.method(fs, "writeFileSync", (_path, data) => {
    cache = data;
  });
  t.mock.method(globalThis, "fetch", async () =>
    new Response("server error", { status: 500 })
  );

  const [person] = await attachScholarCitationCounts([
    { slug: "researcher", scholarId: "Abc_123-X" },
  ]);

  assert.equal(person.scholarCitationCount, 235);
  assert.equal(JSON.parse(cache).data[profileUrl], 235);
});

test("does not refresh a cache that is younger than 24 hours", async (t) => {
  const cache = JSON.stringify({
    updatedAt: Date.now() - 2 * 60 * 60 * 1000,
    data: { [profileUrl]: 77 },
  });
  t.mock.method(fs, "existsSync", () => true);
  t.mock.method(fs, "readFileSync", () => cache);
  t.mock.method(fs, "writeFileSync", () => {});
  const fetchProfile = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("should not fetch");
  });

  const [person] = await attachScholarCitationCounts([
    { slug: "researcher", scholarId: "Abc_123-X" },
  ]);

  assert.equal(person.scholarCitationCount, 77);
  assert.equal(fetchProfile.mock.callCount(), 0);
});

test("pauses refreshes after a 429 and keeps the previous count", async (t) => {
  let cache = JSON.stringify({ updatedAt: 0, data: { [profileUrl]: 42 } });
  t.mock.method(fs, "existsSync", () => true);
  t.mock.method(fs, "readFileSync", () => cache);
  t.mock.method(fs, "writeFileSync", (_path, data) => {
    cache = data;
  });
  const fetchProfile = t.mock.method(globalThis, "fetch", async () =>
    new Response("", { status: 429, headers: { "retry-after": "7200" } })
  );

  const [first] = await attachScholarCitationCounts([
    { slug: "researcher", scholarId: "Abc_123-X" },
  ]);

  assert.equal(first.scholarCitationCount, 42);
  const parsed = JSON.parse(cache);
  assert.equal(parsed.data[profileUrl], 42);
  assert.ok(parsed.nextAttemptAt > Date.now() + 60 * 60 * 1000);
  assert.equal(parsed.lastErrorStatus, 429);
  const status = getScholarCitationStatus();
  assert.equal(status.unavailable, false);
  assert.equal(status.lastErrorStatus, 429);
  assert.equal(status.retryAt, null);
  const callsAfter429 = fetchProfile.mock.callCount();

  const [second] = await attachScholarCitationCounts([
    { slug: "another", scholarId: "Def_456-Y" },
  ]);

  assert.equal(second.scholarCitationCount, 0);
  assert.equal(fetchProfile.mock.callCount(), callsAfter429);
});

test("marks citations unavailable when the cache is empty and Scholar returns a non-200 status", async (t) => {
  let cache = JSON.stringify({ updatedAt: 0, data: {} });
  t.mock.method(fs, "existsSync", () => true);
  t.mock.method(fs, "readFileSync", () => cache);
  t.mock.method(fs, "writeFileSync", (_path, data) => {
    cache = data;
  });
  t.mock.method(globalThis, "fetch", async () =>
    new Response("", { status: 429, headers: { "retry-after": "7200" } })
  );

  const [person] = await attachScholarCitationCounts([
    { slug: "researcher", scholarId: "Abc_123-X" },
  ]);

  assert.equal(person.scholarCitationCount, 0);
  const parsed = JSON.parse(cache);
  assert.equal(parsed.lastErrorStatus, 429);
  assert.equal(Object.keys(parsed.data).length, 0);
  const status = getScholarCitationStatus();
  assert.equal(status.unavailable, true);
  assert.equal(status.lastErrorStatus, 429);
  assert.ok(status.retryAt > Date.now() + 60 * 60 * 1000);
});

test("marks citations unavailable for a server error when the cache is empty", async (t) => {
  let cache = JSON.stringify({ updatedAt: 0, data: {} });
  t.mock.method(fs, "existsSync", () => true);
  t.mock.method(fs, "readFileSync", () => cache);
  t.mock.method(fs, "writeFileSync", (_path, data) => {
    cache = data;
  });
  t.mock.method(globalThis, "fetch", async () =>
    new Response("server error", { status: 503 })
  );

  const [person] = await attachScholarCitationCounts([
    { slug: "researcher", scholarId: "Abc_123-X" },
  ]);

  assert.equal(person.scholarCitationCount, 0);
  const status = getScholarCitationStatus();
  assert.equal(status.unavailable, true);
  assert.equal(status.lastErrorStatus, 503);
  assert.ok(status.retryAt > Date.now());
});

test("marks citations unavailable when Scholar returns a blocked 200 page", async (t) => {
  let cache = JSON.stringify({ updatedAt: 0, data: {} });
  t.mock.method(fs, "existsSync", () => true);
  t.mock.method(fs, "readFileSync", () => cache);
  t.mock.method(fs, "writeFileSync", (_path, data) => {
    cache = data;
  });
  t.mock.method(globalThis, "fetch", async () =>
    new Response("<html>captcha</html>", {
      status: 200,
      headers: { "content-type": "text/html" },
    })
  );

  const [person] = await attachScholarCitationCounts([
    { slug: "researcher", scholarId: "Abc_123-X" },
  ]);

  assert.equal(person.scholarCitationCount, 0);
  const parsed = JSON.parse(cache);
  assert.equal(parsed.lastErrorStatus, 200);
  assert.equal(Object.keys(parsed.data).length, 0);
  const status = getScholarCitationStatus();
  assert.equal(status.unavailable, true);
  assert.equal(status.lastErrorStatus, 200);
  assert.ok(status.retryAt > Date.now());
});

test("marks citations unavailable when the network fails with an empty cache", async (t) => {
  let cache = JSON.stringify({ updatedAt: 0, data: {} });
  t.mock.method(fs, "existsSync", () => true);
  t.mock.method(fs, "readFileSync", () => cache);
  t.mock.method(fs, "writeFileSync", (_path, data) => {
    cache = data;
  });
  t.mock.method(globalThis, "fetch", async () => {
    throw new Error("network unavailable");
  });

  const [person] = await attachScholarCitationCounts([
    { slug: "researcher", scholarId: "Abc_123-X" },
  ]);

  assert.equal(person.scholarCitationCount, 0);
  const status = getScholarCitationStatus();
  assert.equal(status.unavailable, true);
  assert.equal(status.lastErrorStatus, 0);
  assert.ok(status.retryAt > Date.now());
});

test("shares one refresh between concurrent requests", async (t) => {
  let cache = JSON.stringify({ updatedAt: 0, data: {} });
  t.mock.method(fs, "existsSync", () => true);
  t.mock.method(fs, "readFileSync", () => cache);
  t.mock.method(fs, "writeFileSync", (_path, data) => {
    cache = data;
  });
  const fetchProfile = t.mock.method(globalThis, "fetch", async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
    return new Response('<td class="gsc_rsb_std">5</td>');
  });

  const people = Array.from({ length: 6 }, (_, index) => ({
    slug: `researcher-${index}`,
    scholarId: `Concurrent${index}`,
  }));

  const [first, second] = await Promise.all([
    attachScholarCitationCounts(people),
    attachScholarCitationCounts(people),
  ]);

  assert.equal(fetchProfile.mock.callCount(), 6);
  assert.ok(first.every((person) => person.scholarCitationCount === 5));
  assert.ok(second.every((person) => person.scholarCitationCount === 5));
});

test("stops after a failed batch instead of trying every profile", async (t) => {
  let cache = JSON.stringify({ updatedAt: 0, data: {} });
  t.mock.method(fs, "existsSync", () => true);
  t.mock.method(fs, "readFileSync", () => cache);
  t.mock.method(fs, "writeFileSync", (_path, data) => {
    cache = data;
  });
  const offline = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("network unavailable");
  });

  const people = Array.from({ length: 12 }, (_, index) => ({
    slug: `researcher-${index}`,
    scholarId: `ScholarId${index}`,
  }));

  const result = await attachScholarCitationCounts(people);

  assert.equal(offline.mock.callCount(), 5);
  assert.ok(result.every((person) => person.scholarCitationCount === 0));
});
