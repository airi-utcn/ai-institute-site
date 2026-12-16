'use strict';

const { normalizeEvent } = require('../utils/normalize');

module.exports = ({ strapi }) => ({
  async collect(rawEvents) {
    const config = strapi.config.get('plugin::analytics');
    const geo = strapi.plugin('analytics').service('geo');
    const bots = strapi.plugin('analytics').service('bots');
    const now = new Date();
    const rows = [];

    for (const raw of rawEvents) {
      const row = normalizeEvent(raw, {
        now,
        timezone: config.timezone,
        hashSecret: config.hashSecret,
        siteUrl: config.siteUrl,
        countryForIp: (ip) => geo.country(ip),
        classifyBot: (userAgent) => bots.classify(userAgent),
      });
      if (row) rows.push(row);
    }

    if (!rows.length) {
      return { accepted: 0, skipped: rawEvents.length };
    }

    await strapi.db
      .connection('analytics_events')
      .insert(rows)
      .onConflict('event_id')
      .ignore();

    return { accepted: rows.length, skipped: rawEvents.length - rows.length };
  },
});
