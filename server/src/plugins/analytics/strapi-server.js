'use strict';

const config = require('./server/config');
const routes = require('./server/routes');
const controllers = require('./server/controllers');
const services = require('./server/services');
const policies = require('./server/policies');

module.exports = () => ({
  config,
  routes,
  controllers,
  services,
  policies,

  register() {},

  async bootstrap({ strapi }) {
    const pluginConfig = strapi.config.get('plugin::analytics');

    if (!pluginConfig.ingestSecret) {
      console.warn('[analytics] ANALYTICS_INGEST_SECRET is not set; ingest requests will be rejected.');
    }
    if (!pluginConfig.hashSecret) {
      console.warn('[analytics] ANALYTICS_HASH_SECRET is not set; a development fallback is in use.');
    }

    try {
      strapi.cron.add({
        analyticsRetention: {
          task: async () => {
            await strapi.plugin('analytics').service('retention').purge();
          },
          options: {
            rule: '30 3 * * *',
            tz: pluginConfig.timezone || 'UTC',
          },
        },
      });
    } catch (error) {
      console.warn(`[analytics] Could not schedule retention job: ${error.message}`);
    }
  },
});
