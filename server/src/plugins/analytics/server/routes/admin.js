'use strict';

module.exports = {
  type: 'admin',
  routes: [
    {
      method: 'GET',
      path: '/report',
      handler: 'report.get',
      config: {
        // Every authenticated Strapi admin can read aggregate traffic numbers.
        // The admin UI is currently reachable without a VPN, so this route must
        // enforce admin authentication itself rather than relying on nginx.
        policies: ['admin::isAuthenticatedAdmin'],
      },
    },
  ],
};
