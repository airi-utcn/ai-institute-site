'use strict';

const { buildDayRange, parseReportDays } = require('../utils/report-range');

const TOP_LIMIT = 10;
const CRAWLER_LIMIT = 15;

function toNumber(value) {
  const number = Number(value ?? 0);
  return Number.isFinite(number) ? number : 0;
}

function dayKey(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const year = String(value.getFullYear()).padStart(4, '0');
    const month = String(value.getMonth() + 1).padStart(2, '0');
    const day = String(value.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  return String(value ?? '').slice(0, 10);
}

function topValueRows(db, base, column, { limit = TOP_LIMIT } = {}) {
  return base()
    .where('is_bot', false)
    .whereNotNull(column)
    .whereNot(column, '')
    .groupBy(column)
    .select(column)
    .select(
      db.raw('count(*) as pageviews'),
      db.raw('count(distinct visitor_hash) as visitors')
    )
    .orderBy('pageviews', 'desc')
    .orderBy(column, 'asc')
    .limit(limit);
}

function mapSimpleRows(rows, sourceKey, targetKey = sourceKey) {
  return rows.map((row) => ({
    [targetKey]: row[sourceKey],
    pageviews: toNumber(row.pageviews),
    visitors: toNumber(row.visitors),
  }));
}

function mapBotRows(rows) {
  return rows.map((row) => ({
    name: row.bot_name,
    category: row.bot_category || 'other',
    pageviews: toNumber(row.pageviews),
    paths: toNumber(row.paths),
  }));
}

/**
 * Build the aggregated report used by the Strapi admin Traffic page. Queries
 * only use columns already indexed by day and never return raw event rows.
 */
module.exports = ({ strapi }) => ({
  async build({ days, now = new Date() } = {}) {
    const config = strapi.config.get('plugin::analytics') || {};
    const timezone = config.timezone || 'UTC';
    const parsedDays = parseReportDays(days);
    const range = buildDayRange(parsedDays, now, timezone);
    const db = strapi.db.connection;
    const base = () => db('analytics_events').whereBetween('day', [range.from, range.to]);

    const humanTotalsQuery = base()
      .where('is_bot', false)
      .select(
        db.raw('count(*) as pageviews'),
        db.raw('count(distinct visitor_hash) as visitors'),
        db.raw('count(distinct session_hash) as sessions')
      );

    const botTotalsQuery = base()
      .where('is_bot', true)
      .select(
        db.raw('count(*) as pageviews'),
        db.raw('sum(case when bot_category = ? then 1 else 0 end) as ai_pageviews', ['ai'])
      );

    const humanDailyQuery = base()
      .where('is_bot', false)
      .groupBy('day')
      .select('day')
      .select(
        db.raw('count(*) as pageviews'),
        db.raw('count(distinct visitor_hash) as visitors')
      );

    const botDailyQuery = base()
      .where('is_bot', true)
      .groupBy('day')
      .select('day')
      .select(
        db.raw('count(*) as pageviews'),
        db.raw('sum(case when bot_category = ? then 1 else 0 end) as ai_pageviews', ['ai'])
      );

    const pagesQuery = base()
      .where('is_bot', false)
      .whereNotNull('path')
      .whereNot('path', '')
      .groupBy('path')
      .select('path')
      .select(
        db.raw('count(*) as pageviews'),
        db.raw('count(distinct visitor_hash) as visitors'),
        db.raw('count(distinct session_hash) as sessions')
      )
      .orderBy('pageviews', 'desc')
      .orderBy('path', 'asc')
      .limit(TOP_LIMIT);

    const campaignsQuery = base()
      .where('is_bot', false)
      .where((builder) => {
        builder
          .whereNot('utm_source', '')
          .orWhereNot('utm_medium', '')
          .orWhereNot('utm_campaign', '');
      })
      .groupBy('utm_source', 'utm_medium', 'utm_campaign')
      .select(['utm_source', 'utm_medium', 'utm_campaign'])
      .select(
        db.raw('count(*) as pageviews'),
        db.raw('count(distinct visitor_hash) as visitors')
      )
      .orderBy('pageviews', 'desc')
      .orderBy('utm_source', 'asc')
      .orderBy('utm_medium', 'asc')
      .orderBy('utm_campaign', 'asc')
      .limit(TOP_LIMIT);

    const botCategoriesQuery = base()
      .where('is_bot', true)
      .groupBy('bot_category')
      .select('bot_category')
      .select(db.raw('count(*) as pageviews'))
      .orderBy('pageviews', 'desc')
      .orderBy('bot_category', 'asc');

    const botCrawlersQuery = base()
      .where('is_bot', true)
      .groupBy('bot_name', 'bot_category')
      .select(['bot_name', 'bot_category'])
      .select(
        db.raw('count(*) as pageviews'),
        db.raw('count(distinct path) as paths')
      )
      .orderBy('pageviews', 'desc')
      .orderBy('bot_name', 'asc')
      .limit(CRAWLER_LIMIT);

    const botPagesQuery = base()
      .where('is_bot', true)
      .whereNotNull('path')
      .whereNot('path', '')
      .groupBy('path')
      .select('path')
      .select(db.raw('count(*) as pageviews'))
      .orderBy('pageviews', 'desc')
      .orderBy('path', 'asc')
      .limit(TOP_LIMIT);

    const [
      humanTotalsRows,
      botTotalsRows,
      humanDailyRows,
      botDailyRows,
      pageRows,
      referrerRows,
      countryRows,
      deviceRows,
      browserRows,
      osRows,
      languageRows,
      campaignRows,
      botCategoryRows,
      botCrawlerRows,
      botPageRows,
    ] = await Promise.all([
      humanTotalsQuery,
      botTotalsQuery,
      humanDailyQuery,
      botDailyQuery,
      pagesQuery,
      topValueRows(db, base, 'referrer_host'),
      topValueRows(db, base, 'country'),
      topValueRows(db, base, 'device'),
      topValueRows(db, base, 'browser'),
      topValueRows(db, base, 'os'),
      topValueRows(db, base, 'locale'),
      campaignsQuery,
      botCategoriesQuery,
      botCrawlersQuery,
      botPagesQuery,
    ]);

    const humanTotals = humanTotalsRows[0] || {};
    const botTotals = botTotalsRows[0] || {};
    const humanPageviews = toNumber(humanTotals.pageviews);
    const botPageviews = toNumber(botTotals.pageviews);

    const seriesByDay = new Map(
      range.dates.map((day) => [
        day,
        { day, humanPageviews: 0, humanVisitors: 0, botPageviews: 0, aiBotPageviews: 0 },
      ])
    );

    for (const row of humanDailyRows) {
      const entry = seriesByDay.get(dayKey(row.day));
      if (!entry) continue;
      entry.humanPageviews = toNumber(row.pageviews);
      entry.humanVisitors = toNumber(row.visitors);
    }

    for (const row of botDailyRows) {
      const entry = seriesByDay.get(dayKey(row.day));
      if (!entry) continue;
      entry.botPageviews = toNumber(row.pageviews);
      entry.aiBotPageviews = toNumber(row.ai_pageviews);
    }

    return {
      generatedAt: (now instanceof Date ? now : new Date(now)).toISOString(),
      range: {
        days: range.days,
        from: range.from,
        to: range.to,
        timezone: range.timezone,
      },
      totals: {
        pageviews: humanPageviews + botPageviews,
        humanPageviews,
        botPageviews,
        aiBotPageviews: toNumber(botTotals.ai_pageviews),
        humanVisitors: toNumber(humanTotals.visitors),
        humanSessions: toNumber(humanTotals.sessions),
      },
      series: range.dates.map((day) => seriesByDay.get(day)),
      human: {
        pages: pageRows.map((row) => ({
          path: row.path,
          pageviews: toNumber(row.pageviews),
          visitors: toNumber(row.visitors),
          sessions: toNumber(row.sessions),
        })),
        referrers: mapSimpleRows(referrerRows, 'referrer_host', 'host'),
        countries: mapSimpleRows(countryRows, 'country'),
        devices: mapSimpleRows(deviceRows, 'device', 'label'),
        browsers: mapSimpleRows(browserRows, 'browser', 'label'),
        os: mapSimpleRows(osRows, 'os', 'label'),
        languages: mapSimpleRows(languageRows, 'locale', 'locale'),
        campaigns: campaignRows.map((row) => ({
          source: row.utm_source || '',
          medium: row.utm_medium || '',
          campaign: row.utm_campaign || '',
          pageviews: toNumber(row.pageviews),
          visitors: toNumber(row.visitors),
        })),
      },
      bots: {
        pageviews: botPageviews,
        aiPageviews: toNumber(botTotals.ai_pageviews),
        categories: botCategoryRows.map((row) => ({
          category: row.bot_category || 'other',
          pageviews: toNumber(row.pageviews),
        })),
        crawlers: mapBotRows(botCrawlerRows),
        pages: botPageRows.map((row) => ({
          path: row.path,
          pageviews: toNumber(row.pageviews),
        })),
      },
    };
  },
});
