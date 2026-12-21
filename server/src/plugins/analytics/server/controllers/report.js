'use strict';

module.exports = ({ strapi }) => ({
  async get(ctx) {
    try {
      const report = await strapi.plugin('analytics').service('report').build({
        days: ctx.query?.days,
      });

      // Aggregate traffic data is admin-only; never let proxies cache it.
      ctx.set('Cache-Control', 'no-store');
      ctx.set('Pragma', 'no-cache');
      ctx.body = { data: report };
    } catch (error) {
      if (error instanceof RangeError) {
        ctx.badRequest(error.message);
        return;
      }
      strapi.log.error('[analytics] Failed to build report', error);
      ctx.status = 500;
      ctx.body = { error: 'Could not build analytics report' };
    }
  },
});
