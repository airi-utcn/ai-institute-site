export default {
  routes: [
    {
      method: 'GET',
      path: '/lab-desk-reservations',
      handler: 'lab-desk-reservation.find',
      config: { auth: { scope: ['api::lab-desk-reservation.lab-desk-reservation.find'] } },
    },
    {
      method: 'GET',
      path: '/lab-desk-reservations/analytics',
      handler: 'lab-desk-reservation.analytics',
      config: { auth: { scope: ['api::lab-desk-reservation.lab-desk-reservation.find'] } },
    },
    {
      method: 'GET',
      path: '/lab-desk-reservations/colleague-search',
      handler: 'lab-desk-reservation.colleagueSearch',
      config: { auth: { scope: ['api::lab-desk-reservation.lab-desk-reservation.find'] } },
    },
    {
      method: 'GET',
      path: '/lab-desk-reservations/occupancy',
      handler: 'lab-desk-reservation.occupancy',
      config: { auth: { scope: ['api::lab-desk-reservation.lab-desk-reservation.find'] } },
    },
    {
      method: 'POST',
      path: '/lab-desk-reservations',
      handler: 'lab-desk-reservation.create',
      config: { auth: { scope: ['api::lab-desk-reservation.lab-desk-reservation.create'] } },
    },
    {
      method: 'PUT',
      path: '/lab-desk-reservations/layout',
      handler: 'lab-desk-reservation.updateLayout',
      config: { auth: { scope: ['api::lab-desk-reservation.lab-desk-reservation.create'] } },
    },
    {
      method: 'DELETE',
      path: '/lab-desk-reservations/:id',
      handler: 'lab-desk-reservation.cancel',
      config: { auth: { scope: ['api::lab-desk-reservation.lab-desk-reservation.cancel'] } },
    },
  ],
};
