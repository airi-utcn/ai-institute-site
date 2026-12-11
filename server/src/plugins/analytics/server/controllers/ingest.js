'use strict';

const MAX_BATCH_SIZE = 50;
const MAX_BODY_BYTES = 64 * 1024;

module.exports = ({ strapi }) => ({
  async collect(ctx) {
    const contentLength = Number(ctx.request.get('content-length') || 0);
    if (contentLength > MAX_BODY_BYTES) {
      ctx.status = 413;
      ctx.body = { error: 'Analytics payload is too large' };
      return;
    }

    const events = ctx.request.body?.events;
    if (!Array.isArray(events) || events.length === 0) {
      ctx.status = 400;
      ctx.body = { error: 'Expected a non-empty events array' };
      return;
    }

    if (events.length > MAX_BATCH_SIZE) {
      ctx.status = 413;
      ctx.body = { error: `At most ${MAX_BATCH_SIZE} events are allowed per request` };
      return;
    }

    try {
      const result = await strapi.plugin('analytics').service('ingest').collect(events);
      ctx.status = 202;
      ctx.body = result;
    } catch (error) {
      strapi.log.error('[analytics] Failed to ingest events', error);
      ctx.status = 500;
      ctx.body = { error: 'Could not store analytics events' };
    }
  },
});
