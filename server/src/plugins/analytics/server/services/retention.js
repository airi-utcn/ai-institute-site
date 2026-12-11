'use strict';

module.exports = ({ strapi }) => ({
  async purge() {
    const config = strapi.config.get('plugin::analytics');
    const days = Number(config.retentionDays || 0);
    if (!Number.isFinite(days) || days <= 0) return { deleted: 0 };

    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const deleted = await strapi.db
      .connection('analytics_events')
      .where('occurred_at', '<', cutoff)
      .del();

    if (deleted > 0) {
      console.log(`[analytics] Purged ${deleted} event(s) older than ${days} day(s).`);
    }

    return { deleted };
  },
});
