'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const knexFactory = require('knex');

const migration = require('../database/migrations/2026.12.11T00.00.00.analytics-events');
const {
  buildDayRange,
  parseReportDays,
} = require('../src/plugins/analytics/server/utils/report-range');
const reportService = require('../src/plugins/analytics/server/services/report');
const reportController = require('../src/plugins/analytics/server/controllers/report');
const adminRoutes = require('../src/plugins/analytics/server/routes/admin');

function event(overrides = {}) {
  return {
    event_id: overrides.event_id || `evt-${Math.random().toString(36).slice(2)}`,
    occurred_at: overrides.occurred_at || new Date('2026-12-16T10:00:00.000Z'),
    day: '2026-12-16',
    path: '/',
    section: 'home',
    referrer_host: '',
    utm_source: '',
    utm_medium: '',
    utm_campaign: '',
    country: '',
    device: 'desktop',
    browser: 'Chrome',
    os: 'Linux',
    locale: '',
    visitor_hash: 'visitor-1',
    session_hash: 'session-1',
    is_bot: false,
    bot_name: '',
    bot_category: '',
    is_rsc: false,
    ...overrides,
  };
}

async function createDb(rows) {
  const knex = knexFactory({
    client: 'better-sqlite3',
    connection: { filename: ':memory:' },
    useNullAsDefault: true,
  });
  await migration.up(knex);
  if (rows.length) await knex('analytics_events').insert(rows);
  return knex;
}

function createStrapi(knex, timezone = 'Europe/Bucharest') {
  const report = reportService({
    strapi: {
      config: { get: () => ({ timezone }) },
      db: { connection: knex },
    },
  });
  return { report };
}

test('parseReportDays validates the supported range', () => {
  assert.equal(parseReportDays(undefined), 30);
  assert.equal(parseReportDays(''), 30);
  assert.equal(parseReportDays('7'), 7);
  assert.equal(parseReportDays(365), 365);

  for (const invalid of [0, -1, 366, 7.5, 'abc', '7.5', '-2', ['7']]) {
    assert.throws(() => parseReportDays(invalid), RangeError);
  }
});

test('buildDayRange follows the report timezone and fills every day', () => {
  const now = new Date('2026-01-15T22:30:00.000Z');
  const utc = buildDayRange(3, now, 'UTC');
  assert.deepEqual(utc.dates, ['2026-01-13', '2026-01-14', '2026-01-15']);
  assert.equal(utc.from, '2026-01-13');
  assert.equal(utc.to, '2026-01-15');

  const bucharest = buildDayRange(3, now, 'Europe/Bucharest');
  assert.deepEqual(bucharest.dates, ['2026-01-14', '2026-01-15', '2026-01-16']);
  assert.equal(bucharest.timezone, 'Europe/Bucharest');
});

test('report service aggregates human and bot traffic in memory', async () => {
  const rows = [
    event({
      event_id: 'human-home-1',
      day: '2026-12-10',
      path: '/',
      referrer_host: 'google.com',
      country: 'RO',
      locale: 'ro',
      utm_source: 'google',
      utm_medium: 'cpc',
      utm_campaign: 'winter',
      visitor_hash: 'v1',
      session_hash: 's1',
    }),
    event({
      event_id: 'human-home-2',
      day: '2026-12-15',
      path: '/',
      referrer_host: 'google.com',
      country: 'RO',
      locale: 'ro',
      visitor_hash: 'v2',
      session_hash: 's2',
      device: 'mobile',
      browser: 'Safari',
      os: 'iOS',
    }),
    event({
      event_id: 'human-people-1',
      day: '2026-12-15',
      path: '/people',
      referrer_host: 'bing.com',
      country: 'US',
      locale: 'en',
      visitor_hash: 'v2',
      session_hash: 's2',
      device: 'mobile',
      browser: 'Safari',
      os: 'iOS',
    }),
    event({
      event_id: 'human-people-2',
      day: '2026-12-16',
      path: '/people',
      country: 'RO',
      visitor_hash: 'v3',
      session_hash: 's3',
    }),
    event({
      event_id: 'bot-gpt-1',
      day: '2026-12-15',
      path: '/research/projects',
      country: 'US',
      visitor_hash: 'b1',
      session_hash: 'bs1',
      is_bot: true,
      bot_name: 'GPTBot',
      bot_category: 'ai',
      device: 'unknown',
      browser: 'Other',
      os: 'Other',
    }),
    event({
      event_id: 'bot-gpt-2',
      day: '2026-12-16',
      path: '/research/projects',
      visitor_hash: 'b1',
      session_hash: 'bs1',
      is_bot: true,
      bot_name: 'GPTBot',
      bot_category: 'ai',
    }),
    event({
      event_id: 'bot-google-1',
      day: '2026-12-16',
      path: '/people',
      visitor_hash: 'b2',
      session_hash: 'bs2',
      is_bot: true,
      bot_name: 'Googlebot',
      bot_category: 'search',
    }),
    event({
      event_id: 'old-row',
      day: '2026-11-01',
      path: '/old',
      visitor_hash: 'old',
      session_hash: 'old',
      is_bot: true,
      bot_name: 'GPTBot',
      bot_category: 'ai',
    }),
  ];

  const knex = await createDb(rows);
  try {
    const { report } = createStrapi(knex);
    const now = new Date('2026-12-16T10:00:00.000Z');
    const data = await report.build({ days: 7, now });

    assert.equal(data.generatedAt, now.toISOString());
    assert.deepEqual(data.range, {
      days: 7,
      from: '2026-12-10',
      to: '2026-12-16',
      timezone: 'Europe/Bucharest',
    });
    assert.deepEqual(data.totals, {
      pageviews: 7,
      humanPageviews: 4,
      botPageviews: 3,
      aiBotPageviews: 2,
      humanVisitors: 3,
      humanSessions: 3,
    });
    assert.equal(data.series.length, 7);
    assert.deepEqual(data.series[0], {
      day: '2026-12-10',
      humanPageviews: 1,
      humanVisitors: 1,
      botPageviews: 0,
      aiBotPageviews: 0,
    });
    assert.deepEqual(data.series[5], {
      day: '2026-12-15',
      humanPageviews: 2,
      humanVisitors: 1,
      botPageviews: 1,
      aiBotPageviews: 1,
    });
    assert.deepEqual(data.series[6], {
      day: '2026-12-16',
      humanPageviews: 1,
      humanVisitors: 1,
      botPageviews: 2,
      aiBotPageviews: 1,
    });

    assert.deepEqual(data.human.pages[0], {
      path: '/',
      pageviews: 2,
      visitors: 2,
      sessions: 2,
    });
    assert.deepEqual(data.human.pages[1], {
      path: '/people',
      pageviews: 2,
      visitors: 2,
      sessions: 2,
    });

    assert.deepEqual(data.human.referrers, [
      { host: 'google.com', pageviews: 2, visitors: 2 },
      { host: 'bing.com', pageviews: 1, visitors: 1 },
    ]);
    assert.deepEqual(data.human.countries, [
      { country: 'RO', pageviews: 3, visitors: 3 },
      { country: 'US', pageviews: 1, visitors: 1 },
    ]);
    assert.deepEqual(data.human.devices, [
      { label: 'desktop', pageviews: 2, visitors: 2 },
      { label: 'mobile', pageviews: 2, visitors: 1 },
    ]);
    assert.deepEqual(data.human.browsers[0], {
      label: 'Chrome',
      pageviews: 2,
      visitors: 2,
    });
    assert.deepEqual(data.human.os[0], {
      label: 'Linux',
      pageviews: 2,
      visitors: 2,
    });
    assert.deepEqual(data.human.languages, [
      { locale: 'ro', pageviews: 2, visitors: 2 },
      { locale: 'en', pageviews: 1, visitors: 1 },
    ]);
    assert.deepEqual(data.human.campaigns, [
      {
        source: 'google',
        medium: 'cpc',
        campaign: 'winter',
        pageviews: 1,
        visitors: 1,
      },
    ]);

    assert.equal(data.bots.pageviews, 3);
    assert.equal(data.bots.aiPageviews, 2);
    assert.deepEqual(data.bots.categories, [
      { category: 'ai', pageviews: 2 },
      { category: 'search', pageviews: 1 },
    ]);
    assert.deepEqual(data.bots.crawlers[0], {
      name: 'GPTBot',
      category: 'ai',
      pageviews: 2,
      paths: 1,
    });
    assert.deepEqual(data.bots.pages, [
      { path: '/research/projects', pageviews: 2 },
      { path: '/people', pageviews: 1 },
    ]);

    // The old row is outside the range and must not leak into bot totals.
    const yesterday = await report.build({ days: 1, now });
    assert.equal(yesterday.range.from, '2026-12-16');
    assert.equal(yesterday.totals.pageviews, 3);
    assert.deepEqual(yesterday.bots.crawlers.map((row) => row.name).sort(), [
      'GPTBot',
      'Googlebot',
    ]);
  } finally {
    await knex.destroy();
  }
});

test('report service handles an empty range', async () => {
  const knex = await createDb([]);
  try {
    const { report } = createStrapi(knex);
    const data = await report.build({
      days: 7,
      now: new Date('2026-12-16T10:00:00.000Z'),
    });
    assert.deepEqual(data.totals, {
      pageviews: 0,
      humanPageviews: 0,
      botPageviews: 0,
      aiBotPageviews: 0,
      humanVisitors: 0,
      humanSessions: 0,
    });
    assert.equal(data.series.length, 7);
    assert.ok(data.series.every((day) => day.humanPageviews === 0 && day.botPageviews === 0));
    assert.deepEqual(data.human.pages, []);
    assert.deepEqual(data.bots.crawlers, []);
    assert.deepEqual(data.bots.categories, []);
  } finally {
    await knex.destroy();
  }
});

test('report controller validates input and disables caching', async () => {
  const reportPayload = { range: { days: 7 } };
  const plugin = {
    service: (name) => {
      assert.equal(name, 'report');
      return {
        build: async ({ days }) => {
          if (days === '7') return reportPayload;
          throw new RangeError('days must be an integer between 1 and 365');
        },
      };
    },
  };
  const controller = reportController({
    strapi: {
      plugin: () => plugin,
      log: { error: () => {} },
    },
  });

  const headers = {};
  const validCtx = {
    query: { days: '7' },
    set: (name, value) => {
      headers[name] = value;
    },
  };
  await controller.get(validCtx);
  assert.deepEqual(validCtx.body, { data: reportPayload });
  assert.equal(headers['Cache-Control'], 'no-store');
  assert.equal(headers.Pragma, 'no-cache');

  const invalidCtx = {
    query: { days: '999' },
    badRequest: (message) => {
      invalidCtx.status = 400;
      invalidCtx.body = { error: message };
    },
  };
  await controller.get(invalidCtx);
  assert.equal(invalidCtx.status, 400);
  assert.match(invalidCtx.body.error, /between 1 and 365/);
});

test('admin report route requires an authenticated Strapi admin', () => {
  assert.equal(adminRoutes.type, 'admin');
  assert.equal(adminRoutes.routes.length, 1);
  const route = adminRoutes.routes[0];
  assert.equal(route.method, 'GET');
  assert.equal(route.path, '/report');
  assert.deepEqual(route.config.policies, ['admin::isAuthenticatedAdmin']);
});
