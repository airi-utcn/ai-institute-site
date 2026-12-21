'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  normalizeEvent,
  normalizeIp,
  normalizeLanguage,
  normalizePath,
  normalizeReferrer,
  parseOccurredAt,
  parseUserAgent,
  parseUtm,
  sectionForPath,
} = require('../src/plugins/analytics/server/utils/normalize');
const { classifyBot } = require('../src/plugins/analytics/server/utils/bots');
const { dayFor, sessionHash, visitorHash } = require('../src/plugins/analytics/server/utils/hash');
const retentionService = require('../src/plugins/analytics/server/services/retention');
const { candidateUrls } = require('../scripts/fetch-geoip');

test('normalizePath strips query/hash, collapses slashes, and rejects junk', () => {
  assert.equal(normalizePath('/a//b/?x=1#y'), '/a/b');
  assert.equal(normalizePath('/'), '/');
  assert.equal(normalizePath('/research/projects/'), '/research/projects');
  assert.equal(normalizePath('no-leading-slash'), '');
  assert.equal(normalizePath(''), '');
  assert.equal(normalizePath(`/${'a'.repeat(600)}`), '');
});

test('sectionForPath keeps the first meaningful segment', () => {
  assert.equal(sectionForPath('/'), 'home');
  assert.equal(sectionForPath('/research/projects'), 'research');
  assert.equal(sectionForPath('/news&events/news/slug'), 'news&events');
});

test('parseUtm keeps only the whitelisted campaign fields', () => {
  assert.deepEqual(parseUtm('?utm_source=chatgpt.com&utm_medium=referral&utm_campaign=spring&other=secret'), {
    utm_source: 'chatgpt.com',
    utm_medium: 'referral',
    utm_campaign: 'spring',
  });
  assert.deepEqual(parseUtm(''), { utm_source: '', utm_medium: '', utm_campaign: '' });
});

test('normalizeReferrer stores only external hostnames', () => {
  assert.equal(normalizeReferrer('https://www.ChatGPT.com/foo?q=1', 'airi.utcluj.ro'), 'chatgpt.com');
  assert.equal(normalizeReferrer('https://airi.utcluj.ro/research', 'airi.utcluj.ro'), '');
  assert.equal(normalizeReferrer('android-app://com.example', 'airi.utcluj.ro'), '');
  assert.equal(normalizeReferrer('not a url', 'airi.utcluj.ro'), '');
});

test('normalizeLanguage keeps the primary subtag', () => {
  assert.equal(normalizeLanguage('en-US,en;q=0.9'), 'en');
  assert.equal(normalizeLanguage('ro-RO'), 'ro');
  assert.equal(normalizeLanguage('*'), '');
  assert.equal(normalizeLanguage(''), '');
});

test('normalizeIp accepts IPv4/IPv6 and strips ports', () => {
  assert.equal(normalizeIp('203.0.113.10'), '203.0.113.10');
  assert.equal(normalizeIp('203.0.113.10:443'), '203.0.113.10');
  assert.equal(normalizeIp('[2001:db8::1]:443'), '2001:db8::1');
  assert.equal(normalizeIp('not-an-ip'), '');
  assert.equal(normalizeIp(''), '');
});

test('parseOccurredAt clamps implausible timestamps', () => {
  const now = new Date('2026-12-11T10:00:00.000Z');
  assert.equal(parseOccurredAt('2026-12-11T09:59:00.000Z', now).toISOString(), '2026-12-11T09:59:00.000Z');
  assert.equal(parseOccurredAt('2020-01-01T00:00:00.000Z', now).toISOString(), now.toISOString());
  assert.equal(parseOccurredAt('2030-01-01T00:00:00.000Z', now).toISOString(), now.toISOString());
  assert.equal(parseOccurredAt('garbage', now).toISOString(), now.toISOString());
});

test('parseUserAgent classifies devices/browsers/OS', () => {
  const chrome = parseUserAgent(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    { mobile: false, platform: 'Windows' }
  );
  assert.equal(chrome.device, 'desktop');
  assert.equal(chrome.browser, 'Chrome');
  assert.equal(chrome.os, 'Windows');

  const iphone = parseUserAgent(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    { mobile: true, platform: 'iOS' }
  );
  assert.equal(iphone.device, 'mobile');
  assert.equal(iphone.os, 'iOS');

  const androidTablet = parseUserAgent(
    'Mozilla/5.0 (Linux; Android 13; SM-X700) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    { mobile: false, platform: 'Android' }
  );
  assert.equal(androidTablet.device, 'tablet');
});

test('classifyBot separates AI, search, social, and monitoring crawlers', () => {
  assert.deepEqual(classifyBot('Mozilla/5.0 (compatible; GPTBot/1.0; +https://openai.com/gptbot)'), {
    isBot: true,
    name: 'GPTBot',
    category: 'ai',
  });
  assert.equal(classifyBot('Mozilla/5.0 (compatible; ClaudeBot/1.0)').name, 'ClaudeBot');
  assert.equal(classifyBot('Mozilla/5.0 (compatible; PerplexityBot/1.0)').name, 'PerplexityBot');
  assert.equal(classifyBot('CCBot/2.0 (https://commoncrawl.org/faq/)').name, 'CCBot');
  assert.equal(classifyBot('Mozilla/5.0 (compatible; Googlebot/2.1)').category, 'search');
  assert.equal(classifyBot('UptimeRobot/2.0').category, 'monitor');
  assert.equal(classifyBot('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36').isBot, false);
  assert.equal(classifyBot('').isBot, false);
});

test('dayFor uses the configured report time zone', () => {
  const lateUtc = new Date('2026-01-15T22:30:00.000Z');
  assert.equal(dayFor(lateUtc, 'UTC'), '2026-01-15');
  assert.equal(dayFor(lateUtc, 'Europe/Bucharest'), '2026-01-16');
  assert.equal(dayFor(new Date('2026-01-15T21:30:00.000Z'), 'Europe/Bucharest'), '2026-01-15');
});

test('visitor and session hashes are stable but rotate', () => {
  const day = '2026-12-11';
  const ip = '203.0.113.10';
  const ua = 'Mozilla/5.0';

  const first = visitorHash('secret', day, ip, ua);
  assert.equal(first, visitorHash('secret', day, ip, ua));
  assert.match(first, /^[a-f0-9]{64}$/);
  assert.notEqual(first, visitorHash('secret', '2026-12-12', ip, ua));
  assert.notEqual(first, visitorHash('other-secret', day, ip, ua));

  const at1000 = new Date('2026-12-11T10:00:00.000Z');
  const at1010 = new Date('2026-12-11T10:10:00.000Z');
  const at1031 = new Date('2026-12-11T10:31:00.000Z');
  assert.equal(sessionHash('secret', at1000, ip, ua), sessionHash('secret', at1010, ip, ua));
  assert.notEqual(sessionHash('secret', at1000, ip, ua), sessionHash('secret', at1031, ip, ua));
});

test('normalizeEvent produces a storage row without raw identifiers', () => {
  const now = new Date('2026-12-11T10:00:00.000Z');
  const row = normalizeEvent({
    id: 'evt-1',
    occurredAt: '2026-12-11T09:59:00.000Z',
    path: '/research/projects/',
    query: '?utm_source=chatgpt.com&utm_medium=referral',
    referrer: 'https://airi.utcluj.ro/research',
    userAgent: 'Mozilla/5.0 (compatible; GPTBot/1.0)',
    ip: '203.0.113.10',
    language: 'en-US,en;q=0.9',
    locale: 'en',
    mobile: false,
    platform: 'Linux',
    isRsc: true,
  }, {
    now,
    timezone: 'Europe/Bucharest',
    hashSecret: 'secret',
    siteUrl: 'https://airi.utcluj.ro',
    countryForIp: () => 'RO',
  });

  assert.equal(row.event_id, 'evt-1');
  assert.equal(row.path, '/research/projects');
  assert.equal(row.section, 'research');
  assert.equal(row.day, '2026-12-11');
  assert.equal(row.referrer_host, '');
  assert.equal(row.utm_source, 'chatgpt.com');
  assert.equal(row.utm_medium, 'referral');
  assert.equal(row.locale, 'en');
  assert.equal(row.country, 'RO');
  assert.equal(row.is_bot, true);
  assert.equal(row.bot_name, 'GPTBot');
  assert.equal(row.bot_category, 'ai');
  assert.equal(row.is_rsc, true);
  assert.match(row.visitor_hash, /^[a-f0-9]{64}$/);
  assert.match(row.session_hash, /^[a-f0-9]{64}$/);
  assert.equal(Object.hasOwn(row, 'ip'), false);
  assert.equal(Object.hasOwn(row, 'userAgent'), false);
});

test('normalizeEvent rejects malformed events and generates missing ids', () => {
  assert.equal(normalizeEvent(null), null);
  assert.equal(normalizeEvent({ path: 'no-slash' }), null);

  const row = normalizeEvent({
    path: '/people',
    occurredAt: '2026-12-11T10:00:00.000Z',
    userAgent: 'Mozilla/5.0',
  }, { now: new Date('2026-12-11T10:00:00.000Z') });

  assert.ok(row);
  assert.match(row.event_id, /^[0-9a-f-]{36}$/);
});

test('GeoIP download falls back to the previous month and supports an override', () => {
  const previous = process.env.DBIP_COUNTRY_URL;
  delete process.env.DBIP_COUNTRY_URL;
  try {
    assert.deepEqual(candidateUrls(new Date('2026-01-15T10:00:00.000Z')), [
      'https://download.db-ip.com/free/dbip-country-lite-2026-01.mmdb.gz',
      'https://download.db-ip.com/free/dbip-country-lite-2025-12.mmdb.gz',
    ]);
    process.env.DBIP_COUNTRY_URL = 'https://example.test/custom.mmdb.gz';
    assert.deepEqual(candidateUrls(new Date('2026-01-15T10:00:00.000Z')), [
      'https://example.test/custom.mmdb.gz',
    ]);
  } finally {
    if (previous === undefined) delete process.env.DBIP_COUNTRY_URL;
    else process.env.DBIP_COUNTRY_URL = previous;
  }
});

test('retention service deletes only old rows and can be disabled', async () => {
  let deletedCutoff = null;
  const knex = () => ({
    where: (column, operator, value) => {
      assert.equal(column, 'occurred_at');
      assert.equal(operator, '<');
      deletedCutoff = value;
      return { del: async () => 3 };
    },
  });

  const strapi = {
    config: { get: () => ({ retentionDays: 30 }) },
    db: { connection: knex },
  };

  const result = await retentionService({ strapi }).purge();
  assert.deepEqual(result, { deleted: 3 });
  assert.ok(deletedCutoff instanceof Date);
  assert.ok(Date.now() - deletedCutoff.getTime() >= 30 * 24 * 60 * 60 * 1000 - 5000);

  const disabled = retentionService({
    strapi: {
      config: { get: () => ({ retentionDays: 0 }) },
      db: { connection: () => { throw new Error('should not query'); } },
    },
  });
  assert.deepEqual(await disabled.purge(), { deleted: 0 });
});
