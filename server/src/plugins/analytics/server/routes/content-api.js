'use strict';

module.exports = {
  type: 'content-api',
  routes: [
    {
      method: 'POST',
      path: '/collect',
      handler: 'ingest.collect',
      config: {
        auth: false,
        policies: ['plugin::analytics.ingest-secret'],
      },
    },
  ],
};
