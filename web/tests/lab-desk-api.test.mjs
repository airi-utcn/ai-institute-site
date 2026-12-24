import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

const publicOrigin = 'https://airi.example';
const strapiOrigin = 'http://strapi.example';
const publicStrapiOrigin = 'https://cms.airi.example';
const routePath = '/api/lab-desk-reservations';
const strapiToken = 'test-content-api-token';

Object.assign(process.env, {
  AUTH_URL: publicOrigin,
  AUTH_OIDC_ISSUER: 'https://id.example',
  AUTH_CLIENT_ID: 'test-client',
  AUTH_SECRET: 'test-session-encryption-secret',
  STRAPI_INTERNAL_URL: strapiOrigin,
  NEXT_PUBLIC_STRAPI_URL: publicStrapiOrigin,
  STRAPI_API_TOKEN: strapiToken,
});
delete process.env.AUTH_DEV_MODE;

// Resolve Next's build-time aliases and supply only the request-scoped cookie store.
// The route, session encryption/verification, and Strapi request code all run as written.
const sourceRoot = new URL('../src/', import.meta.url);
const cookieModule = `data:text/javascript,${encodeURIComponent(`
  import { AsyncLocalStorage } from 'node:async_hooks';
  const requestCookies = new AsyncLocalStorage();
  export const withCookies = (store, fn) => requestCookies.run(store, fn);
  export const cookies = async () => requestCookies.getStore();
`)}`;

const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('@/')) {
      return next(new URL(`${specifier.slice(2)}.js`, sourceRoot).href, context);
    }
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      !/\.[a-z0-9]+$/i.test(specifier) &&
      context?.parentURL?.startsWith(sourceRoot.href)
    ) {
      return next(`${specifier}.js`, context);
    }
    if (specifier === 'next/headers') return next(cookieModule, context);
    if (specifier === 'next/server' || specifier === 'next/navigation') {
      return next(`${specifier}.js`, context);
    }
    return next(specifier, context);
  },
});

const [
  { GET, POST, DELETE },
  layoutRoute,
  analyticsRoute,
  colleagueSearchRoute,
  occupancyRoute,
  equipmentReservationsRoute,
  devOidcRoute,
  {
    createSessionToken,
    getSession,
    isSessionRevoked,
    normalizeAvatarUrl,
    requireUser,
    revokeSessionToken,
    safeReturnTo,
    sealOidcTransaction,
    OIDC_COOKIE,
    SESSION_COOKIE,
  },
  {
    getAuthConfig,
  },
  {
    DEV_OIDC_CLIENT_ID,
    DEV_OIDC_CLIENT_SECRET,
    DEV_OIDC_USER_EMAIL,
    isDevOidcEnabled,
  },
  { withCookies },
  login,
  callback,
  signout,
  sessionRoute,
] = await Promise.all([
  import('../src/app/api/lab-desk-reservations/route.js'),
  import('../src/app/api/lab-desk-reservations/layout/route.js'),
  import('../src/app/api/lab-desk-reservations/analytics/route.js'),
  import('../src/app/api/lab-desk-reservations/colleague-search/route.js'),
  import('../src/app/api/lab-desk-reservations/occupancy/route.js'),
  import('../src/app/api/reservations/route.js'),
  import('../src/app/api/dev-oidc/[...path]/route.js'),
  import('../src/lib/auth/session.js'),
  import('../src/lib/auth/config.js'),
  import('../src/lib/auth/dev-oidc.js'),
  import(cookieModule),
  import('../src/app/api/auth/login/route.js'),
  import('../src/app/api/auth/callback/route.js'),
  import('../src/app/api/auth/signout/route.js'),
  import('../src/app/api/auth/session/route.js'),
]).finally(() => hooks.deregister());

const booking = {
  laboratory: 'airi-lab',
  date: '2026-12-01',
  desk: 6,
  startTime: '09:00',
  endTime: '10:30',
};
const user = {
  sub: 'researcher-1',
  email: 'user@example.test',
  name: 'Researcher Name',
  givenName: 'Researcher',
  familyName: 'Name',
  groups: [],
};
const { desk, startTime, endTime } = booking;
const reservation = {
  id: 'booking-1',
  desk,
  startTime,
  endTime,
  bookedBy: user.name,
  mine: true,
};
const sessionConfig = getAuthConfig();
const sessionToken = await createSessionToken(user, sessionConfig);
const getQuery = `?laboratory=${booking.laboratory}&date=${booking.date}`;

function withEnv(overrides, fn) {
  const previous = {};
  for (const key of Object.keys(overrides)) {
    previous[key] = process.env[key];
    if (overrides[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = overrides[key];
    }
  }
  const restore = () => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  };
  try {
    const result = fn();
    if (result && typeof result.then === 'function') {
      return result.finally(restore);
    }
    restore();
    return result;
  } catch (err) {
    restore();
    throw err;
  }
}

test('safeReturnTo blocks open redirects (/..//evil.com, //evil.com, /\\evil.com) and oversized (>2048 char) paths', () => {
  const valid = '/research/laboratories/airi-lab?tab=desk-reservations#desk-6';
  assert.equal(safeReturnTo(valid), valid);

  for (const malicious of [
    '/..//evil.com',
    '/..//evil.com/phish',
    '/a/b/../../..//evil.com',
    '//evil.com',
    '/\\evil.com',
    'https://evil.com/path',
    'javascript:alert(1)',
    '/valid\r\nSet-Cookie: hacked=1',
    '/valid\0path',
    '/login',
    '/api/auth/callback',
    '',
    null,
    undefined,
  ]) {
    assert.equal(safeReturnTo(malicious, '/fallback'), '/fallback', `Expected rejection for: ${malicious}`);
  }

  const maxAllowed = `/${'a'.repeat(2047)}`;
  assert.equal(maxAllowed.length, 2048);
  assert.equal(safeReturnTo(maxAllowed), maxAllowed);

  const oversized = `/${'a'.repeat(2048)}`;
  assert.equal(oversized.length, 2049);
  assert.equal(safeReturnTo(oversized, '/'), '/');
});

test('sign-in can be retried from the same desk tab after discovery failure or a canceled login', async (t) => {
  const returnTo = '/research/laboratories/airi-lab?tab=desk-reservations';
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('Provider offline'); });
  t.mock.method(console, 'error', () => {});
  t.mock.method(console, 'warn', () => {});
  const initial = await login.GET(new Request(`${publicOrigin}/api/auth/login?${new URLSearchParams({ returnTo })}`));
  assert.equal(new URL(initial.headers.get('Location')).searchParams.get('returnTo'), returnTo);

  const state = 'test-login-state';
  const sealed = await sealOidcTransaction({ state, returnTo });
  const cookies = new Map([[OIDC_COOKIE, { value: sealed }]]);
  const canceled = await withCookies(cookies, () =>
    callback.GET(new Request(`${publicOrigin}/api/auth/callback?error=access_denied&state=${state}`))
  );
  const retry = new URL(canceled.headers.get('Location'));
  assert.equal(retry.origin, publicOrigin);
  assert.equal(retry.pathname, '/login');
  assert.equal(retry.searchParams.get('error'), 'access_denied');
  assert.equal(retry.searchParams.get('returnTo'), returnTo);
});

test('sign-out redirects with GET and clears both cookies on their original paths', async () => {
  const response = await signout.POST();
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('location'), publicOrigin + '/');
  for (const [name, path] of [[SESSION_COOKIE, '/'], [OIDC_COOKIE, '/api/auth']]) {
    const cookie = response.cookies.get(name);
    assert.equal(cookie.path, path);
    assert.equal(cookie.maxAge, 0);
  }
});

function call(
  handler,
  method,
  { token = sessionToken, path = routePath, query = '', body, headers = {} } = {}
) {
  const store = token ? new Map([[SESSION_COOKIE, { value: token }]]) : new Map();
  const request = new Request(`http://localhost:3000${path}${query}`, {
    method,
    body,
    headers,
  });
  return withCookies(store, () => handler(request));
}

function createBooking(options = {}) {
  const { headers, ...rest } = options;
  return call(POST, 'POST', {
    body: JSON.stringify(booking),
    headers: {
      'Content-Type': 'application/json',
      Origin: publicOrigin,
      ...headers,
    },
    ...rest,
  });
}

function mockStrapi(t, respond) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const request = new Request(url, options);
    calls.push(request);
    return respond(request, calls.length);
  });
  return calls;
}

function assertStatus(response, status) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
}

test('missing, invalid, expired and subjectless sessions cannot reach Strapi', async (t) => {
  const calls = mockStrapi(t, () => Response.json({ reservations: [] }));
  const expiredToken = await createSessionToken(user, { ...sessionConfig, sessionMaxAgeSeconds: -120 });
  const subjectlessToken = await createSessionToken({ email: user.email }, sessionConfig);

  for (const token of [null, 'invalid-cookie', expiredToken, subjectlessToken]) {
    assertStatus(await call(GET, 'GET', { token, query: getQuery }), 401);
    assertStatus(await createBooking({ token }), 401);
    assertStatus(await call(DELETE, 'DELETE', { token, query: `?id=${reservation.id}` }), 401);
    assertStatus(
      await call(layoutRoute.PUT, 'PUT', {
        token,
        path: `${routePath}/layout`,
        headers: { 'Content-Type': 'application/json', Origin: publicOrigin },
        body: JSON.stringify({ laboratory: 'airi-lab', desks: [] }),
      }),
      401
    );
    assertStatus(
      await call(analyticsRoute.GET, 'GET', {
        token,
        path: `${routePath}/analytics`,
        query: '?laboratory=airi-lab',
      }),
      401
    );
    assertStatus(
      await call(colleagueSearchRoute.GET, 'GET', {
        token,
        path: `${routePath}/colleague-search`,
        query: '?q=ana',
      }),
      401
    );
    assertStatus(
      await call(occupancyRoute.GET, 'GET', {
        token,
        path: `${routePath}/occupancy`,
      }),
      401
    );
  }
  assert.equal(calls.length, 0);
});

test('authenticated schedule forwards verified identity headers, supports sig delta, normalizes avatars, and strips private fields', async (t) => {
  const calls = mockStrapi(t, (req) => {
    const url = new URL(req.url);
    if (url.searchParams.get('sig') === 'sig-v1') {
      return Response.json({ unchanged: true, date: booking.date, sig: 'sig-v1' });
    }
    return Response.json({
      date: booking.date,
      sig: 'sig-v1',
      room: { width: 1000, height: 640 },
      viewer: {
        name: user.name,
        isDeskAdmin: false,
        canManageLayout: false,
        avatarUrl: '/uploads/viewer.jpg',
        userObjectId: 'secret-sub',
      },
      desks: [{ id: 'desk-6', number: 6, x: 100, y: 200, status: 'active' }],
      reservations: [
        {
          ...reservation,
          deskId: 'desk-6',
          avatarUrl: '/uploads/researcher.jpg',
          personSlug: 'researcher-name',
          userObjectId: user.sub,
          email: user.email,
        },
      ],
      internal: 'private',
    });
  });

  const response = await call(GET, 'GET', {
    query: `${getQuery}&userObjectId=untrusted`,
    headers: { 'x-airi-user-id': 'untrusted', 'x-airi-desk-admin': 'true' },
  });

  assertStatus(response, 200);
  assert.deepEqual(await response.json(), {
    unchanged: false,
    date: booking.date,
    sig: 'sig-v1',
    room: { width: 1000, height: 640 },
    viewer: {
      name: user.name,
      email: user.email,
      isDeskAdmin: false,
      canManageDesks: false,
      canManageLayout: false,
      canViewOccupancy: false,
      isGlobalDeskAdmin: false,
      avatarUrl: `${publicStrapiOrigin}/uploads/viewer.jpg`,
    },
    desks: [{ id: 'desk-6', number: 6, x: 100, y: 200, status: 'active' }],
    reservations: [
      {
        ...reservation,
        deskId: 'desk-6',
        avatarUrl: `${publicStrapiOrigin}/uploads/researcher.jpg`,
        personSlug: 'researcher-name',
      },
    ],
  });

  const [request] = calls;
  assert.equal(request.url, `${strapiOrigin}${routePath}${getQuery}`);
  assert.equal(request.headers.get('x-airi-user-id'), user.sub);
  assert.equal(request.headers.get('x-airi-user-email'), user.email);
  assert.equal(request.headers.get('x-airi-user-name'), user.name);
  assert.equal(request.headers.get('x-airi-user-given-name'), user.givenName);
  assert.equal(request.headers.get('x-airi-user-family-name'), user.familyName);
  assert.equal(request.headers.has('x-airi-desk-admin'), false);
  assert.equal(request.headers.get('Authorization'), `Bearer ${strapiToken}`);
  assert.equal(request.headers.has('Cookie'), false);
  assert.equal(request.cache, 'no-store');
  assert.equal(request.redirect, 'error');

  // Delta poll with matching sig passes through { unchanged: true, date, sig }
  const deltaResponse = await call(GET, 'GET', {
    query: `${getQuery}&sig=sig-v1`,
  });
  assertStatus(deltaResponse, 200);
  assert.deepEqual(await deltaResponse.json(), {
    unchanged: true,
    date: booking.date,
    sig: 'sig-v1',
  });
  assert.equal(calls.at(-1).url, `${strapiOrigin}${routePath}${getQuery}&sig=sig-v1`);
});

test('booking derives the display name from the session without publishing an email fallback and forwards optional deskId', async (t) => {
  const calls = mockStrapi(t, async (request) => {
    const payload = await request.clone().json();
    return Response.json({
      reservation: {
        ...reservation,
        ...(payload.deskId ? { deskId: payload.deskId } : {}),
        bookedBy: payload.bookedBy,
        userObjectId: user.sub,
      },
    });
  });
  const emailOnlyToken = await createSessionToken(
    { ...user, name: user.email, givenName: user.email, familyName: '' },
    sessionConfig
  );
  const devUserToken = await createSessionToken(
    {
      ...user,
      email: 'mihai.ionescu@example.test',
      name: 'Dev User',
      givenName: 'Dev',
      familyName: 'User',
    },
    sessionConfig
  );

  for (const [token, bookedBy] of [
    [sessionToken, user.name],
    [emailOnlyToken, 'User'],
    [devUserToken, 'Mihai Ionescu'],
  ]) {
    const response = await createBooking({
      token,
      body: JSON.stringify({
        ...booking,
        deskId: 'desk-6',
        bookedBy: 'Spoofed name',
        userObjectId: 'spoofed',
        email: user.email,
      }),
    });
    assertStatus(response, 201);
    assert.deepEqual(await response.json(), {
      reservation: { ...reservation, deskId: 'desk-6', bookedBy },
    });

    const request = calls.at(-1);
    assert.equal(request.headers.get('x-airi-user-id'), user.sub);
    assert.deepEqual(await request.json(), { ...booking, deskId: 'desk-6', bookedBy });
  }
});

test('invalid request bodies and invalid reservation IDs are rejected locally', async (t) => {
  const calls = mockStrapi(t, () => Response.json(null));
  assertStatus(await createBooking({ headers: { 'Content-Type': 'text/plain' } }), 415);
  for (const body of ['{', 'null', '[]', '"text"']) {
    assertStatus(await createBooking({ body }), 400);
  }
  assertStatus(
    await call(DELETE, 'DELETE', { query: '?id=..', headers: { Origin: publicOrigin } }),
    400
  );
  assert.equal(calls.length, 0);
});

test('validation and conflict errors reach callers with their status and message', async (t) => {
  const errors = [
    [400, 'Choose a valid time.'],
    [404, 'Laboratory not found.'],
    [409, 'This desk is already booked.'],
  ];
  mockStrapi(t, (_, attempt) => {
    const [status, message] = errors[attempt - 1];
    return Response.json({ error: { status, message, details: 'internal' } }, { status });
  });
  for (const [status, message] of errors) {
    const response = await createBooking();
    assertStatus(response, status);
    assert.deepEqual(await response.json(), { error: message });
  }
});

test('permission, network and malformed upstream failures stay private and can be retried', async (t) => {
  t.mock.method(console, 'error', () => {});
  const calls = mockStrapi(t, (_, attempt) => {
    if (attempt === 1) return Response.json({ error: { message: 'internal permission name' } }, { status: 403 });
    if (attempt === 2) throw new TypeError('internal network address');
    if (attempt === 3) return Response.json({ reservations: [null] });
    return Response.json({ reservations: [reservation] });
  });

  for (let attempt = 1; attempt <= 3; attempt++) {
    const response = await call(GET, 'GET', { query: getQuery });
    assertStatus(response, 502);
    assert.deepEqual(await response.json(), { error: 'Desk reservations are temporarily unavailable.' });
    assert.equal(calls.length, attempt);
  }
  const recovery = await call(GET, 'GET', { query: getQuery });
  assertStatus(recovery, 200);
  const recoveredBody = await recovery.json();
  assert.equal(recoveredBody.unchanged, false);
  assert.deepEqual(recoveredBody.reservations, [reservation]);
});

test('cancellation returns no body, and retrying an already canceled booking leaves its 404 intact', async (t) => {
  const calls = mockStrapi(t, (_, attempt) =>
    attempt === 1
      ? new Response(null, { status: 204 })
      : Response.json({ error: { message: 'Reservation not found.' } }, { status: 404 })
  );
  const options = { query: `?id=${reservation.id}`, headers: { Origin: publicOrigin } };

  const canceled = await call(DELETE, 'DELETE', options);
  assertStatus(canceled, 204);
  assert.equal(await canceled.text(), '');
  const retry = await call(DELETE, 'DELETE', options);
  assertStatus(retry, 404);
  assert.deepEqual(await retry.json(), { error: 'Reservation not found.' });
  for (const request of calls) {
    assert.equal(request.method, 'DELETE');
    assert.equal(request.url, `${strapiOrigin}${routePath}/${reservation.id}`);
    assert.equal(request.headers.get('x-airi-user-id'), user.sub);
  }
});

test('PUT /api/lab-desk-reservations/layout strips untrusted admin headers and passes through Strapi 403 RBAC rejections', async (t) => {
  const desksPayload = [
    { id: 'desk-1', number: 1, label: 'D1', x: 120, y: 160, status: 'active' },
    { id: 'desk-2', number: 2, label: 'D2', x: 260, y: 160, status: 'maintenance' },
  ];

  const adminToken = await createSessionToken(
    { ...user, sub: 'admin-1', email: 'admin@utcluj.ro', groups: [] },
    sessionConfig
  );

  const calls = mockStrapi(t, (request) => {
    if (request.headers.get('x-airi-user-email') !== 'admin@utcluj.ro') {
      return Response.json(
        { error: { status: 403, message: 'Desk Admin permission is required to edit this room layout.' } },
        { status: 403 }
      );
    }
    return Response.json({ desks: desksPayload, sig: 'layout-v2' });
  });

  // 1. Regular researcher receives 403 pass-through with Strapi detail (even if spoofing x-airi-desk-admin)
  const forbidden = await call(layoutRoute.PUT, 'PUT', {
    token: sessionToken,
    path: `${routePath}/layout`,
    headers: { 'Content-Type': 'application/json', Origin: publicOrigin, 'x-airi-desk-admin': 'true' },
    body: JSON.stringify({ laboratory: 'airi-lab', desks: desksPayload }),
  });
  assertStatus(forbidden, 403);
  assert.deepEqual(await forbidden.json(), {
    error: 'Desk Admin permission is required to edit this room layout.',
  });
  assert.equal(calls[0].headers.has('x-airi-desk-admin'), false);

  // 2. Desk Admin authorized by Strapi via verified x-airi-user-email succeeds with 200
  const updated = await call(layoutRoute.PUT, 'PUT', {
    token: adminToken,
    path: `${routePath}/layout`,
    headers: { 'Content-Type': 'application/json', Origin: publicOrigin },
    body: JSON.stringify({ laboratory: 'airi-lab', desks: desksPayload }),
  });
  assertStatus(updated, 200);
  assert.deepEqual(await updated.json(), { desks: desksPayload, sig: 'layout-v2' });
  assert.equal(calls[1].method, 'PUT');
  assert.equal(calls[1].url, `${strapiOrigin}${routePath}/layout`);
  assert.equal(calls[1].headers.get('x-airi-user-email'), 'admin@utcluj.ro');
});

test('GET /api/lab-desk-reservations/analytics forwards filter params and normalizes relative avatarUrls across people, selectedPerson, and recommendations', async (t) => {
  const calls = mockStrapi(t, () =>
    Response.json({
      range: { startDate: '2026-11-01', endDate: '2026-12-01', windowHours: 2 },
      heatmap: [{ deskId: 'desk-1', utilizationPct: 68 }],
      people: [
        {
          personKey: 'person:ana-popescu',
          name: 'Ana Popescu',
          avatarUrl: '/uploads/ana.jpg',
          totalHours: 42,
          userObjectId: 'hidden-sub-1',
          email: 'ana.popescu@utcluj.ro',
        },
        {
          personKey: 'person:external',
          name: 'External Fellow',
          avatarUrl: 'https://cdn.example/external.png',
          totalHours: 14,
        },
      ],
      selectedPerson: {
        personKey: 'person:ana-popescu',
        name: 'Ana Popescu',
        avatarUrl: '/uploads/ana.jpg',
        frequentColleagues: [
          {
            personKey: 'person:radu',
            name: 'Radu Munteanu',
            avatarUrl: '/uploads/radu.jpg',
            overlapHours: 18,
          },
        ],
      },
      recommendations: [
        {
          deskId: 'desk-3',
          score: 0.94,
          avatarUrl: '/uploads/rec-owner.jpg',
          nearbyColleagues: [
            { name: 'Radu Munteanu', avatarUrl: '/uploads/radu.jpg' },
          ],
        },
      ],
    })
  );

  const query =
    '?laboratory=airi-lab&startDate=2026-11-01&endDate=2026-12-01&windowHours=2&personKey=person%3Aana-popescu';
  const response = await call(analyticsRoute.GET, 'GET', {
    path: `${routePath}/analytics`,
    query,
  });

  assertStatus(response, 200);
  const body = await response.json();

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `${strapiOrigin}${routePath}/analytics${query}`);
  assert.equal(calls[0].headers.get('x-airi-user-id'), user.sub);

  assert.equal(body.people[0].avatarUrl, `${publicStrapiOrigin}/uploads/ana.jpg`);
  assert.equal('userObjectId' in body.people[0], false);
  assert.equal('email' in body.people[0], false);
  assert.equal(body.people[1].avatarUrl, 'https://cdn.example/external.png');
  assert.equal(body.selectedPerson.avatarUrl, `${publicStrapiOrigin}/uploads/ana.jpg`);
  assert.equal(
    body.selectedPerson.frequentColleagues[0].avatarUrl,
    `${publicStrapiOrigin}/uploads/radu.jpg`
  );
  assert.equal(body.recommendations[0].avatarUrl, `${publicStrapiOrigin}/uploads/rec-owner.jpg`);
  assert.equal(
    body.recommendations[0].nearbyColleagues[0].avatarUrl,
    `${publicStrapiOrigin}/uploads/radu.jpg`
  );
});

test('Romanian diacritics (ă, â, î, ș, ț) in researcher names are percent-encoded for WHATWG Headers ByteString safety', async (t) => {
  const roUser = {
    sub: 'entra-oid-stefanita-colesa',
    email: 'stefanita.colesa@utcluj.ro',
    name: 'Ștefăniță Coleșa-Mureșan',
    givenName: 'Ștefăniță',
    familyName: 'Coleșa-Mureșan',
    groups: [],
  };
  const roToken = await createSessionToken(roUser, sessionConfig);
  const calls = mockStrapi(t, () =>
    Response.json({
      date: booking.date,
      sig: 'sig-ro',
      viewer: { name: roUser.name, canManageDesks: false, avatarUrl: null },
      desks: [],
      reservations: [],
    })
  );

  const response = await call(GET, 'GET', { token: roToken, query: getQuery });
  assertStatus(response, 200);
  const body = await response.json();
  assert.equal(body.viewer.name, roUser.name);
  assert.equal(calls.length, 1);
  assert.equal(
    decodeURIComponent(calls[0].headers.get('x-airi-user-name')),
    roUser.name
  );
  assert.equal(
    decodeURIComponent(calls[0].headers.get('x-airi-user-given-name')),
    roUser.givenName
  );
  assert.equal(
    decodeURIComponent(calls[0].headers.get('x-airi-user-family-name')),
    roUser.familyName
  );
});

test('site-wide session status, JSON sign-out, and empty default OIDC prompt', async (t) => {
  assert.equal(getAuthConfig().prompt, '');

  // Unauthenticated GET /api/auth/session
  const anonRes = await withCookies(new Map(), () => sessionRoute.GET());
  assertStatus(anonRes, 200);
  assert.deepEqual(await anonRes.json(), { authenticated: false, user: null });

  // Authenticated GET /api/auth/session resolves Strapi avatarUrl & canonical Person name via lowercase email matching
  mockStrapi(t, () =>
    Response.json({
      data: [
        {
          email: '  OTHER.PERSON@Example.Test ',
          fullName: 'Wrong Person',
          portrait: { url: '/uploads/wrong.jpg' },
        },
        {
          email: `  ${user.email.toUpperCase()}  `,
          portrait: { formats: { small: { url: '/uploads/small_person.jpg' } } },
        },
      ],
    })
  );
  const mixedCaseSessionToken = await createSessionToken(
    { ...user, email: `  ${user.email.toUpperCase()} ` },
    sessionConfig
  );
  const authedRes = await withCookies(
    new Map([[SESSION_COOKIE, { value: mixedCaseSessionToken }]]),
    () => sessionRoute.GET()
  );
  assertStatus(authedRes, 200);
  const authedBody = await authedRes.json();
  assert.equal(authedBody.authenticated, true);
  assert.equal(authedBody.user.name, user.name);
  assert.equal(authedBody.user.email, user.email.toLowerCase());
  assert.equal(
    authedBody.user.avatarUrl,
    `${publicStrapiOrigin}/uploads/small_person.jpg`
  );

  // Unlisted dev-oidc user (not in Strapi /api/people, session name "Dev User") derives human name from email
  const unlistedDevSessionToken = await createSessionToken(
    {
      sub: 'dev:mihai.ionescu@example.test',
      email: 'mihai.ionescu@example.test',
      name: 'Dev User',
      givenName: 'Dev',
      familyName: 'User',
      groups: ['airi-dev'],
    },
    sessionConfig
  );
  const unlistedRes = await withEnv(
    { NODE_ENV: 'development', AUTH_DEV_MODE: 'true' },
    () =>
      withCookies(
        new Map([[SESSION_COOKIE, { value: unlistedDevSessionToken }]]),
        () => sessionRoute.GET()
      )
  );
  assertStatus(unlistedRes, 200);
  const unlistedBody = await unlistedRes.json();
  assert.equal(unlistedBody.authenticated, true);
  assert.equal(unlistedBody.user.name, 'Mihai Ionescu');
  assert.equal(unlistedBody.user.email, 'mihai.ionescu@example.test');
  assert.equal(unlistedBody.user.avatarUrl, null);

  // JSON POST /api/auth/signout expires both cookies site-wide
  const jsonSignOut = await signout.POST(
    new Request(`${publicOrigin}/api/auth/signout`, {
      method: 'POST',
      headers: { Origin: publicOrigin, Accept: 'application/json' },
    })
  );
  assertStatus(jsonSignOut, 200);
  assert.deepEqual(await jsonSignOut.json(), { ok: true, signedOut: true });
  assert.equal(jsonSignOut.cookies.get(SESSION_COOKIE).maxAge, 0);
  assert.equal(jsonSignOut.cookies.get(SESSION_COOKIE).path, '/');
  assert.equal(jsonSignOut.cookies.get(OIDC_COOKIE).maxAge, 0);
  assert.equal(jsonSignOut.cookies.get(OIDC_COOKIE).path, '/api/auth');
});

test('GET /api/lab-desk-reservations/colleague-search forwards q, startDate, endDate, personKey, normalizes avatarUrls, and strips private identity fields', async (t) => {
  const calls = mockStrapi(t, () =>
    Response.json({
      query: 'ana',
      startDate: '2026-12-21',
      endDate: '2026-12-27',
      matches: [
        {
          personKey: 'slug:ana-popescu',
          name: 'Ana Popescu',
          title: 'PhD Student',
          personSlug: 'ana-popescu',
          avatarUrl: '/uploads/small_ana.jpg',
          isViewer: false,
          bookingCount: 2,
          activeDays: 2,
          totalHours: 14,
          laboratories: ['Room 111 AI Lab (111)', 'Vision Lab (L201)'],
          email: 'ana.popescu@utcluj.ro',
          userEmail: 'ana.popescu@utcluj.ro',
          userObjectId: 'secret-oid',
        },
      ],
      selectedColleague: {
        personKey: 'slug:ana-popescu',
        name: 'Ana Popescu',
        title: 'PhD Student',
        personSlug: 'ana-popescu',
        avatarUrl: '/uploads/small_ana.jpg',
        isViewer: false,
        bookingCount: 2,
        activeDays: 2,
        totalHours: 14,
        laboratories: ['Room 111 AI Lab (111)', 'Vision Lab (L201)'],
        email: 'ana.popescu@utcluj.ro',
      },
      days: [
        {
          date: '2026-12-21',
          totalHours: 8,
          bookings: [
            {
              id: 'b-1',
              date: '2026-12-21',
              startTime: '09:00',
              endTime: '17:00',
              hours: 8,
              deskId: 'D5',
              deskNumber: 5,
              roomKey: '111',
              roomNumber: '111',
              laboratorySlug: 'ai-lab',
              laboratoryTitle: 'Room 111 AI Lab',
              mine: false,
              userEmail: 'ana.popescu@utcluj.ro',
              userObjectId: 'secret-oid',
            },
          ],
        },
      ],
    })
  );

  const query =
    '?laboratory=ai-lab&q=ana&startDate=2026-12-21&endDate=2026-12-27&personKey=slug%3Aana-popescu&ignored=1';
  const response = await call(colleagueSearchRoute.GET, 'GET', {
    path: `${routePath}/colleague-search`,
    query,
  });

  assertStatus(response, 200);
  const body = await response.json();

  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].url,
    `${strapiOrigin}${routePath}/colleague-search?laboratory=ai-lab&q=ana&startDate=2026-12-21&endDate=2026-12-27&personKey=slug%3Aana-popescu`
  );
  assert.equal(calls[0].headers.get('x-airi-user-id'), user.sub);

  assert.equal(body.matches[0].avatarUrl, `${publicStrapiOrigin}/uploads/small_ana.jpg`);
  assert.equal(body.selectedColleague.avatarUrl, `${publicStrapiOrigin}/uploads/small_ana.jpg`);
  assert.equal('email' in body.matches[0], false);
  assert.equal('userEmail' in body.matches[0], false);
  assert.equal('userObjectId' in body.matches[0], false);
  assert.equal('email' in body.selectedColleague, false);
  assert.equal('userEmail' in body.days[0].bookings[0], false);
  assert.equal('userObjectId' in body.days[0].bookings[0], false);
  assert.equal(body.days[0].bookings[0].deskId, 'D5');
  assert.equal(body.days[0].bookings[0].laboratoryTitle, 'Room 111 AI Lab');

  // External unauthenticated / expired / subjectless access to /research/desk-finder server page redirects to /login
  const expiredToken = await createSessionToken(user, { ...sessionConfig, sessionMaxAgeSeconds: -120 });
  const subjectlessToken = await createSessionToken({ email: user.email }, sessionConfig);
  for (const badCookie of [null, 'tampered', expiredToken, subjectlessToken]) {
    const store = badCookie ? new Map([[SESSION_COOKIE, { value: badCookie }]]) : new Map();
    await assert.rejects(
      () => withCookies(store, () => requireUser('/research/desk-finder?q=adrian')),
      (err) =>
        typeof err?.digest === 'string' &&
        err.digest.includes('/login?returnTo=%2Fresearch%2Fdesk-finder%3Fq%3Dadrian')
    );
  }

  // Valid authenticated institutional session resolves requireUser cleanly
  const authedSession = await withCookies(
    new Map([[SESSION_COOKIE, { value: sessionToken }]]),
    () => requireUser('/research/desk-finder?q=adrian')
  );
  assert.equal(authedSession.sub, user.sub);
  assert.equal(authedSession.email, user.email);
});

test('POST /api/auth/signout revokes the session token jti server-side so replayed cookies immediately fail across all rooms and endpoints', async (t) => {
  const calls = mockStrapi(t, () => Response.json({ reservations: [] }));
  const ephemeralToken = await createSessionToken(
    {
      sub: 'user-to-revoke',
      email: 'revoke.me@example.test',
      name: 'Revocable User',
      groups: [],
    },
    sessionConfig
  );

  // Valid before sign-out
  const beforeSession = await withCookies(
    new Map([[SESSION_COOKIE, { value: ephemeralToken }]]),
    () => getSession()
  );
  assert.ok(beforeSession?.jti, 'minted session token must carry a unique jti');
  assert.equal(isSessionRevoked(beforeSession, ephemeralToken), false);

  // Sign out while carrying the cookie -> expires cookies AND revokes jti server-side
  const signOutResp = await withCookies(
    new Map([[SESSION_COOKIE, { value: ephemeralToken }]]),
    () =>
      signout.POST(
        new Request(`${publicOrigin}/api/auth/signout`, {
          method: 'POST',
          headers: { Origin: publicOrigin, Accept: 'application/json' },
        })
      )
  );
  assertStatus(signOutResp, 200);
  assert.equal(isSessionRevoked(beforeSession, ephemeralToken), true);

  // Replaying the revoked cookie on another room tab or endpoint is immediately rejected!
  const afterSession = await withCookies(
    new Map([[SESSION_COOKIE, { value: ephemeralToken }]]),
    () => sessionRoute.GET()
  );
  assertStatus(afterSession, 200);
  assert.deepEqual(await afterSession.json(), { authenticated: false, user: null });

  assertStatus(await call(GET, 'GET', { token: ephemeralToken, query: getQuery }), 401);
  assertStatus(await createBooking({ token: ephemeralToken }), 401);
  assertStatus(
    await call(DELETE, 'DELETE', {
      token: ephemeralToken,
      query: `?id=${reservation.id}`,
      headers: { Origin: publicOrigin },
    }),
    401
  );
  assert.equal(calls.length, 0);
});

test('x-airi-expected-email rejects stale-tab cross-user mutations with 409 SESSION_MISMATCH so User B cannot accidentally book or cancel in User A stale tab', async (t) => {
  const calls = mockStrapi(t, () =>
    Response.json({
      reservation: { ...reservation, deskId: 'D6' },
    })
  );
  const userBToken = await createSessionToken(
    {
      sub: 'user-b',
      email: 'bob.colleague@example.test',
      name: 'Bob Colleague',
      groups: ['desk-admin'],
    },
    sessionConfig
  );

  // Tab 1 still displays User A (user@example.test) while browser cookie switched to User B (bob.colleague@example.test)
  const mismatchedPost = await createBooking({
    token: userBToken,
    headers: { 'x-airi-expected-email': 'user@example.test' },
  });
  assertStatus(mismatchedPost, 409);
  const postBody = await mismatchedPost.json();
  assert.equal(postBody.code, 'SESSION_MISMATCH');

  const mismatchedDelete = await call(DELETE, 'DELETE', {
    token: userBToken,
    query: `?id=${reservation.id}`,
    headers: {
      Origin: publicOrigin,
      'x-airi-expected-email': 'user@example.test',
    },
  });
  assertStatus(mismatchedDelete, 409);
  assert.equal((await mismatchedDelete.json()).code, 'SESSION_MISMATCH');

  const mismatchedLayout = await call(layoutRoute.PUT, 'PUT', {
    token: userBToken,
    path: `${routePath}/layout`,
    headers: {
      'Content-Type': 'application/json',
      Origin: publicOrigin,
      'x-airi-expected-email': 'user@example.test',
    },
    body: JSON.stringify({ laboratory: 'airi-lab', desks: [] }),
  });
  assertStatus(mismatchedLayout, 409);
  assert.equal((await mismatchedLayout.json()).code, 'SESSION_MISMATCH');
  assert.equal(calls.length, 0, 'Zero mismatched mutations may reach Strapi');

  // Matching x-airi-expected-email succeeds normally
  const matchedPost = await createBooking({
    token: userBToken,
    headers: { 'x-airi-expected-email': 'BOB.COLLEAGUE@example.test' },
  });
  assertStatus(matchedPost, 201);
  assert.equal(calls.length, 1);
});

test('master /api/dev-oidc provider executes full OIDC + PKCE (S256) + RS256 JWKS ID-token exchange end-to-end and returns 404 in production or when AUTH_DEV_MODE is disabled', async (t) => {
  t.mock.method(console, 'warn', () => {});

  // 1. Strictly 404 whenever NODE_ENV === 'production' even if AUTH_DEV_MODE=true
  await withEnv(
    {
      NODE_ENV: 'production',
      AUTH_URL: 'http://localhost:3000',
      AUTH_DEV_MODE: 'true',
      AUTH_OIDC_ISSUER: 'http://localhost:3000/api/dev-oidc',
      AUTH_CLIENT_ID: DEV_OIDC_CLIENT_ID,
      AUTH_CLIENT_SECRET: DEV_OIDC_CLIENT_SECRET,
    },
    async () => {
      assert.equal(isDevOidcEnabled(), false);
      const blockedDiscovery = await devOidcRoute.GET(
        new Request('http://localhost:3000/api/dev-oidc/.well-known/openid-configuration'),
        { params: Promise.resolve({ path: ['.well-known', 'openid-configuration'] }) }
      );
      assert.equal(blockedDiscovery.status, 404);
    }
  );

  // 2. Full end-to-end OIDC + PKCE + RS256 JWKS login with dev@example.test in NODE_ENV=development
  const localOrigin = 'http://localhost:3000';
  const localIssuer = `${localOrigin}/api/dev-oidc`;
  await withEnv(
    {
      NODE_ENV: 'development',
      AUTH_DEV_MODE: 'true',
      AUTH_DEV_INTERNAL_URL: 'http://127.0.0.1:3000',
      AUTH_URL: localOrigin,
      AUTH_REDIRECT_URI: `${localOrigin}/api/auth/callback`,
      AUTH_OIDC_ISSUER: localIssuer,
      AUTH_CLIENT_ID: DEV_OIDC_CLIENT_ID,
      AUTH_CLIENT_SECRET: DEV_OIDC_CLIENT_SECRET,
      AUTH_ALLOWED_EMAIL_DOMAINS: 'example.test',
    },
    async () => {
      assert.equal(isDevOidcEnabled(), true);

      // Route server-side discovery, token, and JWKS fetches directly into devOidcRoute handlers!
      t.mock.method(globalThis, 'fetch', async (input, init) => {
        const req = new Request(input, init);
        const u = new URL(req.url);
        if (u.pathname.startsWith('/api/dev-oidc/')) {
          const subPath = u.pathname.slice('/api/dev-oidc/'.length).split('/');
          if (req.method === 'POST') {
            return devOidcRoute.POST(req, { params: Promise.resolve({ path: subPath }) });
          }
          return devOidcRoute.GET(req, { params: Promise.resolve({ path: subPath }) });
        }
        return Response.json({ data: [] });
      });

      // Step A: /api/auth/login seals PKCE verifier + state + nonce and redirects to /api/dev-oidc/authorize
      const returnTo = '/research/laboratories/airi-lab?tab=desk-reservations';
      const loginRes = await login.GET(
        new Request(
          `${localOrigin}/api/auth/login?${new URLSearchParams({ returnTo })}`
        )
      );
      assert.equal(loginRes.status, 307);
      assert.equal(loginRes.headers.get('Cache-Control'), 'private, no-store');
      const oidcCookie = loginRes.cookies.get(OIDC_COOKIE)?.value;
      assert.ok(oidcCookie, 'login must set sealed airi_oidc transaction cookie');

      const authorizeUrl = new URL(loginRes.headers.get('location'));
      assert.equal(authorizeUrl.origin, localOrigin);
      assert.equal(authorizeUrl.pathname, '/api/dev-oidc/authorize');
      assert.equal(authorizeUrl.searchParams.get('code_challenge_method'), 'S256');

      // Step B: Interactive authorize screen renders HTML with default dev@example.test
      const htmlRes = await devOidcRoute.GET(new Request(authorizeUrl), {
        params: Promise.resolve({ path: ['authorize'] }),
      });
      assert.equal(htmlRes.status, 200);
      const htmlText = await htmlRes.text();
      assert.ok(htmlText.includes('Development sign in'));
      assert.ok(htmlText.includes(DEV_OIDC_USER_EMAIL));

      // Step C: Submitting dev_email=dev@example.test issues single-use PKCE authorization code
      const submitAuthorizeUrl = new URL(authorizeUrl);
      submitAuthorizeUrl.searchParams.set('dev_email', DEV_OIDC_USER_EMAIL);
      const authzRes = await devOidcRoute.GET(new Request(submitAuthorizeUrl), {
        params: Promise.resolve({ path: ['authorize'] }),
      });
      assert.equal(authzRes.status, 302);
      const callbackUrl = new URL(authzRes.headers.get('location'));
      assert.equal(callbackUrl.pathname, '/api/auth/callback');
      assert.ok(callbackUrl.searchParams.get('code'));
      assert.equal(
        callbackUrl.searchParams.get('state'),
        authorizeUrl.searchParams.get('state')
      );

      // Step D: /api/auth/callback exchanges PKCE code at /api/dev-oidc/token, verifies RS256 ID token against /api/dev-oidc/jwks, and mints airi_session!
      const cbRes = await withCookies(
        new Map([[OIDC_COOKIE, { value: oidcCookie }]]),
        () => callback.GET(new Request(callbackUrl))
      );
      assert.equal(cbRes.status, 307);
      assert.equal(cbRes.headers.get('Cache-Control'), 'private, no-store');
      assert.equal(cbRes.headers.get('location'), `${localOrigin}${returnTo}`);
      assert.equal(cbRes.cookies.get(OIDC_COOKIE)?.maxAge, 0);

      const mintedSessionCookie = cbRes.cookies.get(SESSION_COOKIE)?.value;
      assert.ok(mintedSessionCookie, 'callback must set encrypted airi_session cookie');

      const verifiedSession = await withCookies(
        new Map([[SESSION_COOKIE, { value: mintedSessionCookie }]]),
        () => getSession()
      );
      assert.equal(verifiedSession?.sub, 'dev:dev@example.test');
      assert.equal(verifiedSession?.email, 'dev@example.test');
      assert.equal(verifiedSession?.name, 'Dev User');
      assert.deepEqual(verifiedSession?.groups, ['airi-dev']);
      assert.ok(verifiedSession?.jti);

      // Step E: Replaying the consumed authorization code fails (single-use code guarantee)
      const replayRes = await withCookies(
        new Map([[OIDC_COOKIE, { value: oidcCookie }]]),
        () => callback.GET(new Request(callbackUrl))
      );
      assert.equal(
        new URL(replayRes.headers.get('location')).searchParams.get('error'),
        'auth'
      );
    }
  );
});

test('GET sanitizes myOtherReservations without private fields and POST forwards 409 cross-room personal overlap conflicts', async (t) => {
  mockStrapi(t, (req) => {
    if (req.method === 'GET') {
      return Response.json({
        date: booking.date,
        sig: 'sig-cross-1',
        room: { roomKey: 'L305', roomNumber: 'L305' },
        viewer: { name: user.name, canManageDesks: false, avatarUrl: null },
        desks: [],
        reservations: [],
        myOtherReservations: [
          {
            id: 'other-doc-1',
            roomKey: 'L201',
            roomNumber: 'L201',
            laboratorySlug: 'room-201-ai-lab',
            laboratoryTitle: 'Room 201 AI Lab',
            desk: 1,
            deskNumber: 1,
            deskId: 'D1',
            date: booking.date,
            startTime: '09:00',
            endTime: '10:00',
            userEmail: 'secret@utcluj.ro',
            userObjectId: 'secret-oid',
          },
        ],
      });
    }
    return Response.json(
      {
        error: {
          status: 409,
          message:
            'You already have an overlapping reservation in Room L201 (Room 201 AI Lab) on Desk D1 (09:00–10:00).',
        },
      },
      { status: 409 }
    );
  });

  const getRes = await call(GET, 'GET', { query: getQuery });
  assertStatus(getRes, 200);
  const getBody = await getRes.json();
  assert.deepEqual(getBody.myOtherReservations, [
    {
      id: 'other-doc-1',
      roomKey: 'L201',
      roomNumber: 'L201',
      laboratorySlug: 'room-201-ai-lab',
      laboratoryTitle: 'Room 201 AI Lab',
      desk: 1,
      deskNumber: 1,
      deskId: 'D1',
      date: booking.date,
      startTime: '09:00',
      endTime: '10:00',
    },
  ]);

  const conflictPost = await createBooking();
  assertStatus(conflictPost, 409);
  assert.deepEqual(await conflictPost.json(), {
    error:
      'You already have an overlapping reservation in Room L201 (Room 201 AI Lab) on Desk D1 (09:00–10:00).',
  });
});

test('all desk reservation endpoints enforce OIDC callback JWKS verification on airi_session cookies and reject unauthenticated, wrong-domain, or disabled-dev sessions', async (t) => {
  const localOrigin = 'http://localhost:3001';
  const localIssuer = `${localOrigin}/api/dev-oidc`;

  await withEnv(
    {
      NODE_ENV: 'development',
      AUTH_DEV_MODE: 'true',
      AUTH_DEV_INTERNAL_URL: 'http://127.0.0.1:3001',
      AUTH_URL: localOrigin,
      AUTH_REDIRECT_URI: `${localOrigin}/api/auth/callback`,
      AUTH_OIDC_ISSUER: localIssuer,
      AUTH_CLIENT_ID: DEV_OIDC_CLIENT_ID,
      AUTH_CLIENT_SECRET: DEV_OIDC_CLIENT_SECRET,
      AUTH_ALLOWED_EMAIL_DOMAINS: 'example.test',
    },
    async () => {
      let jwksFetchCount = 0;

      // Route OIDC discovery, token exchange, and JWKS calls to /api/dev-oidc, and Strapi upstream calls to mock
      t.mock.method(globalThis, 'fetch', async (input, init) => {
        const req = new Request(input, init);
        const u = new URL(req.url);
        if (u.pathname.startsWith('/api/dev-oidc/')) {
          const subPath = u.pathname.slice('/api/dev-oidc/'.length).split('/');
          if (subPath[0] === 'jwks') {
            jwksFetchCount += 1;
          }
          if (req.method === 'POST') {
            return devOidcRoute.POST(req, { params: Promise.resolve({ path: subPath }) });
          }
          return devOidcRoute.GET(req, { params: Promise.resolve({ path: subPath }) });
        }

        // Upstream Strapi responses for authenticated calls
        if (u.pathname === '/api/lab-desk-reservations/layout' && req.method === 'PUT') {
          return Response.json({
            desks: [{ id: 'd1', deskId: 'D1', deskNumber: 1, label: 'D1', colStart: 9, colSpan: 3, rowStart: 31, rowSpan: 9 }],
            room: { roomKey: '111', entrance: { colStart: 3, colSpan: 4, rowStart: 39, rowSpan: 2, orientation: 'horizontal' } },
          });
        }
        if (u.pathname === '/api/lab-desk-reservations/analytics') {
          return Response.json({
            viewer: { name: 'Dr. Mihai Ionescu', canManageDesks: true },
            people: [],
            deskAnalytics: [],
            reservations: [],
          });
        }
        if (u.pathname === '/api/lab-desk-reservations/colleague-search') {
          return Response.json({ query: 'mihai', matches: [], bookings: [] });
        }
        if (u.pathname === '/api/lab-desk-reservations' && req.method === 'GET') {
          return Response.json({
            unchanged: false,
            date: booking.date,
            sig: 'sig-cookie-1',
            room: { roomKey: '111', roomNumber: '111' },
            viewer: { name: 'Dr. Mihai Ionescu', canManageDesks: true, avatarUrl: null },
            desks: [],
            reservations: [],
          });
        }
        if (u.pathname === '/api/lab-desk-reservations' && req.method === 'POST') {
          return Response.json(
            {
              reservation: {
                id: 'booking-cookie-1',
                desk: 1,
                deskId: 'D1',
                startTime: '09:00',
                endTime: '11:00',
                bookedBy: 'Dr. Mihai Ionescu',
                mine: true,
              },
            },
            { status: 201 }
          );
        }
        if (u.pathname.startsWith('/api/lab-desk-reservations/') && req.method === 'DELETE') {
          return new Response(null, { status: 204 });
        }
        return Response.json({ data: [] });
      });

      // 1. Every desk reservation endpoint rejects unauthenticated requests with 401
      const unauthChecks = await Promise.all([
        withCookies(new Map(), () =>
          GET(new Request(`${localOrigin}/api/lab-desk-reservations?laboratory=airi-lab&date=2026-12-01`))
        ),
        withCookies(new Map(), () =>
          POST(
            new Request(`${localOrigin}/api/lab-desk-reservations`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Origin: localOrigin },
              body: JSON.stringify(booking),
            })
          )
        ),
        withCookies(new Map(), () =>
          DELETE(
            new Request(`${localOrigin}/api/lab-desk-reservations?id=booking-1`, {
              method: 'DELETE',
              headers: { Origin: localOrigin },
            })
          )
        ),
        withCookies(new Map(), () =>
          layoutRoute.PUT(
            new Request(`${localOrigin}/api/lab-desk-reservations/layout`, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json', Origin: localOrigin },
              body: JSON.stringify({ laboratory: 'airi-lab', desks: [] }),
            })
          )
        ),
        withCookies(new Map(), () =>
          analyticsRoute.GET(
            new Request(`${localOrigin}/api/lab-desk-reservations/analytics?laboratory=airi-lab&startDate=2026-12-01&endDate=2026-12-07`)
          )
        ),
        withCookies(new Map(), () =>
          colleagueSearchRoute.GET(
            new Request(`${localOrigin}/api/lab-desk-reservations/colleague-search?laboratory=airi-lab&q=mihai`)
          )
        ),
      ]);
      for (const res of unauthChecks) {
        assert.equal(res.status, 401, 'unauthenticated request must return 401');
      }

      // 2. Complete the full OIDC + PKCE + JWKS callback flow (/api/auth/login -> /api/dev-oidc/authorize -> /api/auth/callback)
      async function completeOidcCallbackFlow(email) {
        const loginRes = await login.GET(
          new Request(`${localOrigin}/api/auth/login?returnTo=%2Fresearch%2Flaboratories%2Fairi-lab`)
        );
        assert.equal(loginRes.status, 307);
        const oidcCookieVal = loginRes.cookies.get(OIDC_COOKIE)?.value;
        assert.ok(oidcCookieVal);

        const authzUrl = new URL(loginRes.headers.get('location'));
        authzUrl.searchParams.set('dev_email', email);
        const authzRes = await devOidcRoute.GET(new Request(authzUrl), {
          params: Promise.resolve({ path: ['authorize'] }),
        });
        assert.equal(authzRes.status, 302);

        const callbackUrl = new URL(authzRes.headers.get('location'));
        return withCookies(new Map([[OIDC_COOKIE, { value: oidcCookieVal }]]), () =>
          callback.GET(new Request(callbackUrl))
        );
      }

      const cbRes = await completeOidcCallbackFlow(DEV_OIDC_USER_EMAIL);
      assert.equal(cbRes.status, 307);
      const mintedCookie = cbRes.cookies.get(SESSION_COOKIE)?.value;
      assert.ok(mintedCookie, 'callback must mint airi_session cookie after JWKS verification');
      assert.ok(jwksFetchCount >= 1, 'callback must fetch provider JWKS to verify ID token signature');

      const cookieStore = new Map([[SESSION_COOKIE, { value: mintedCookie }]]);

      // 3. All 6 desk reservation endpoints accept the JWKS-verified airi_session cookie
      const [bGet, bPost, bDel, bLayout, bAnalytics, bSearch] = await Promise.all([
        withCookies(cookieStore, () =>
          GET(new Request(`${localOrigin}/api/lab-desk-reservations?laboratory=airi-lab&date=2026-12-01`))
        ),
        withCookies(cookieStore, () =>
          POST(
            new Request(`${localOrigin}/api/lab-desk-reservations`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(booking),
            })
          )
        ),
        withCookies(cookieStore, () =>
          DELETE(
            new Request(`${localOrigin}/api/lab-desk-reservations?id=booking-cookie-1`, {
              method: 'DELETE',
            })
          )
        ),
        withCookies(cookieStore, () =>
          layoutRoute.PUT(
            new Request(`${localOrigin}/api/lab-desk-reservations/layout`, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ laboratory: 'airi-lab', desks: [] }),
            })
          )
        ),
        withCookies(cookieStore, () =>
          analyticsRoute.GET(
            new Request(
              `${localOrigin}/api/lab-desk-reservations/analytics?laboratory=airi-lab&startDate=2026-12-01&endDate=2026-12-07`
            )
          )
        ),
        withCookies(cookieStore, () =>
          colleagueSearchRoute.GET(
            new Request(`${localOrigin}/api/lab-desk-reservations/colleague-search?laboratory=airi-lab&q=mihai`)
          )
        ),
      ]);

      assert.equal(bGet.status, 200);
      assert.equal(bPost.status, 201);
      assert.equal(bDel.status, 204);
      assert.equal(bLayout.status, 200);
      assert.equal(bAnalytics.status, 200);
      assert.equal(bSearch.status, 200);

      // 4. Provider-signed login for an email outside AUTH_ALLOWED_EMAIL_DOMAINS is rejected at /api/auth/callback
      const wrongDomainCb = await completeOidcCallbackFlow('intruder@gmail.com');
      assert.equal(wrongDomainCb.cookies.get(SESSION_COOKIE), undefined);
      assert.match(wrongDomainCb.headers.get('location') || '', /error=domain/);

      // 5. Disabling AUTH_DEV_MODE immediately rejects dev: session cookies
      await withEnv({ AUTH_DEV_MODE: 'false' }, async () => {
        const disabledCookieRes = await withCookies(
          cookieStore,
          () => GET(new Request(`${localOrigin}/api/lab-desk-reservations?laboratory=airi-lab&date=2026-12-01`))
        );
        assert.equal(disabledCookieRes.status, 401);
      });
    }
  );
});

test('equipment reservations (/api/reservations) enforce OIDC cookie verification, body-spoofing immunity, and PII stripping', async (t) => {
  const localOrigin = 'http://localhost:3002';
  const localIssuer = `${localOrigin}/api/dev-oidc`;
  const futureStart = '2099-05-10';
  const futureEnd = '2099-05-12';

  await withEnv(
    {
      NODE_ENV: 'development',
      AUTH_DEV_MODE: 'true',
      AUTH_DEV_INTERNAL_URL: 'http://127.0.0.1:3002',
      AUTH_URL: localOrigin,
      AUTH_REDIRECT_URI: `${localOrigin}/api/auth/callback`,
      AUTH_OIDC_ISSUER: localIssuer,
      AUTH_CLIENT_ID: DEV_OIDC_CLIENT_ID,
      AUTH_CLIENT_SECRET: DEV_OIDC_CLIENT_SECRET,
      AUTH_ALLOWED_EMAIL_DOMAINS: 'example.test',
      SNIPEIT_URL: 'http://snipeit.example',
      SNIPEIT_API_KEY: 'test-snipeit-key',
    },
    async () => {
      let capturedCreatePayload = null;

      t.mock.method(globalThis, 'fetch', async (input, init) => {
        const req = new Request(input, init);
        const u = new URL(req.url);

        if (u.origin === 'http://snipeit.example' && u.pathname === '/api/v1/hardware/42') {
          return Response.json({
            id: 42,
            name: 'NVIDIA DGX Station',
            asset_tag: 'AIRI-GPU-042',
            serial: 'SN-42',
            model: { name: 'DGX A100' },
            location: { name: 'L201' },
            status_label: { name: 'Ready to Deploy', status_meta: 'deployable' },
          });
        }

        if (u.pathname === '/api/reservations' && req.method === 'GET') {
          if (u.searchParams.has('filters[assetId][$eq]')) {
            return Response.json({ data: [] });
          }
          return Response.json({
            data: [
              {
                id: 1,
                documentId: 'eq-res-1',
                assetId: '42',
                assetName: 'NVIDIA DGX Station',
                userEmail: DEV_OIDC_USER_EMAIL,
                userObjectId: `dev:${DEV_OIDC_USER_EMAIL}`,
                snipeitUserId: '77',
                startDate: futureStart,
                endDate: futureEnd,
                assetStatus: 'pending',
              },
            ],
          });
        }

        if (u.pathname === '/api/reservations' && req.method === 'POST') {
          capturedCreatePayload = await req.json();
          return Response.json(
            {
              data: {
                id: 2,
                documentId: 'eq-res-2',
                ...capturedCreatePayload.data,
                snipeitUserId: '77',
              },
            },
            { status: 201 }
          );
        }

        return Response.json({ data: [] });
      });

      // 1. Unauthenticated GET and POST /api/reservations -> 401
      const unauthGet = await withCookies(new Map(), () =>
        equipmentReservationsRoute.GET(new Request(`${localOrigin}/api/reservations`))
      );
      assert.equal(unauthGet.status, 401);

      const unauthPost = await withCookies(new Map(), () =>
        equipmentReservationsRoute.POST(
          new Request(`${localOrigin}/api/reservations`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: localOrigin },
            body: JSON.stringify({ assetId: '42', startDate: futureStart, endDate: futureEnd }),
          })
        )
      );
      assert.equal(unauthPost.status, 401);

      // 2. Valid OIDC cookie session GET /api/reservations -> 200 with internal IDs stripped
      const cookieSession = await createSessionToken({
        sub: 'dev:mihai.ionescu@example.test',
        email: 'mihai.ionescu@example.test',
        name: 'Dev User',
        givenName: 'Dev',
        familyName: 'User',
        groups: ['airi-dev'],
      });
      const cookieStore = new Map([[SESSION_COOKIE, { value: cookieSession }]]);
      const eqGetRes = await withCookies(cookieStore, () =>
        equipmentReservationsRoute.GET(new Request(`${localOrigin}/api/reservations`))
      );
      assert.equal(eqGetRes.status, 200);
      const eqList = await eqGetRes.json();
      assert.equal(eqList.length, 1);
      assert.equal('userObjectId' in eqList[0], false, 'internal userObjectId stripped');
      assert.equal('snipeitUserId' in eqList[0], false, 'internal snipeitUserId stripped');

      // 3. Attempt body-spoofing userEmail -> backend ignores spoofed body email and uses verified session email
      const eqPostRes = await withCookies(cookieStore, () =>
        equipmentReservationsRoute.POST(
          new Request(`${localOrigin}/api/reservations`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              assetId: '42',
              startDate: futureStart,
              endDate: futureEnd,
              userEmail: 'spoofed-victim@example.test',
              userObjectId: 'spoofed-sub',
            }),
          })
        )
      );
      assert.equal(eqPostRes.status, 201);
      assert.equal(capturedCreatePayload.data.userEmail, 'mihai.ionescu@example.test');
      assert.equal(capturedCreatePayload.data.userFirstName, 'Mihai');
      assert.equal(capturedCreatePayload.data.userLastName, 'Ionescu');
      assert.equal(capturedCreatePayload.data.userObjectId, 'dev:mihai.ionescu@example.test');
      const eqCreated = await eqPostRes.json();
      assert.equal('userObjectId' in eqCreated, false);
      assert.equal('snipeitUserId' in eqCreated, false);
    }
  );
});

test('POST /api/lab-desk-reservations forwards optional sendCalendarInvite and returns calendarInviteSent boolean', async (t) => {
  const calls = mockStrapi(t, async (request) => {
    const payload = await request.clone().json();
    return Response.json(
      {
        reservation: {
          ...reservation,
          deskId: 'D6',
          bookedBy: payload.bookedBy,
        },
        calendarInviteSent: payload.sendCalendarInvite === true,
      },
      { status: 201 }
    );
  });

  const response = await createBooking({
    body: JSON.stringify({
      ...booking,
      deskId: 'D6',
      sendCalendarInvite: true,
    }),
  });
  assertStatus(response, 201);
  const body = await response.json();
  assert.equal(body.calendarInviteSent, true);
  assert.equal(body.reservation.deskId, 'D6');

  const sentPayload = await calls[0].json();
  assert.equal(sentPayload.sendCalendarInvite, true);
});

test('GET /api/lab-desk-reservations/occupancy enforces RBAC 403 passthrough, forwards live/window params, normalizes avatarUrl, and strips PII', async (t) => {
  const adminToken = await createSessionToken(
    { ...user, sub: 'director-1', email: 'director@utcluj.ro', groups: [] },
    sessionConfig
  );

  const calls = mockStrapi(t, (request) => {
    if (request.headers.get('x-airi-user-email') !== 'director@utcluj.ro') {
      return Response.json(
        {
          error: {
            status: 403,
            message: 'Desk Admin permission is required to view multi-laboratory occupancy.',
          },
        },
        { status: 403 }
      );
    }

    const u = new URL(request.url);
    const mode = u.searchParams.get('mode') || 'live';
    return Response.json({
      summary: {
        mode,
        isGlobalAdmin: true,
        effectiveDate: u.searchParams.get('date') || '2026-12-22',
        effectiveStartTime: u.searchParams.get('startTime') || '10:15',
        effectiveEndTime: u.searchParams.get('endTime') || '10:16',
        totalLaboratories: 2,
        totalBookableDesks: 24,
        totalOccupiedDesks: 3,
        totalAvailableDesks: 21,
      },
      laboratories: [
        {
          laboratorySlug: 'airi-lab',
          laboratoryTitle: 'AIRi Vision Lab',
          roomNumber: 'L201',
          roomKey: 'L201',
          bookableDesks: 12,
          occupiedDesks: 3,
          availableDesks: 9,
          occupants: [
            {
              id: 'occ-1',
              deskId: 'D2',
              deskLabel: 'D2',
              startTime: '09:00',
              endTime: '17:00',
              bookedBy: 'Ana Popescu',
              avatarUrl: '/uploads/small_ana.jpg',
              email: 'ana.popescu@utcluj.ro',
              userEmail: 'ana.popescu@utcluj.ro',
              userObjectId: 'secret-oid-1',
              mine: false,
            },
          ],
        },
      ],
    });
  });

  // 1. Non-admin receives 403 passthrough
  const forbidden = await call(occupancyRoute.GET, 'GET', {
    token: sessionToken,
    path: `${routePath}/occupancy`,
  });
  assertStatus(forbidden, 403);
  assert.deepEqual(await forbidden.json(), {
    error: 'Desk Admin permission is required to view multi-laboratory occupancy.',
  });

  // 2. Global admin default Live mode + custom Date/Time In/Time Out window mode
  const liveRes = await call(occupancyRoute.GET, 'GET', {
    token: adminToken,
    path: `${routePath}/occupancy`,
  });
  assertStatus(liveRes, 200);
  const liveBody = await liveRes.json();
  assert.equal(liveBody.summary.mode, 'live');
  assert.equal(liveBody.laboratories[0].availableDesks, 9);
  assert.equal(liveBody.laboratories[0].occupiedDesks, 3);
  assert.equal(
    liveBody.laboratories[0].occupants[0].avatarUrl,
    `${publicStrapiOrigin}/uploads/small_ana.jpg`
  );
  assert.equal('email' in liveBody.laboratories[0].occupants[0], false);
  assert.equal('userEmail' in liveBody.laboratories[0].occupants[0], false);
  assert.equal('userObjectId' in liveBody.laboratories[0].occupants[0], false);

  const winQuery = '?mode=window&date=2026-12-23&startTime=09:00&endTime=15:00&untrusted=ignored';
  const winRes = await call(occupancyRoute.GET, 'GET', {
    token: adminToken,
    path: `${routePath}/occupancy`,
    query: winQuery,
  });
  assertStatus(winRes, 200);
  const winBody = await winRes.json();
  assert.equal(winBody.summary.mode, 'window');
  assert.equal(winBody.summary.effectiveDate, '2026-12-23');
  assert.equal(winBody.summary.effectiveStartTime, '09:00');
  assert.equal(winBody.summary.effectiveEndTime, '15:00');
  assert.equal(
    calls.at(-1).url,
    `${strapiOrigin}${routePath}/occupancy?mode=window&date=2026-12-23&startTime=09%3A00&endTime=15%3A00`
  );

  // 3. Anonymous ?checkOnly=1 returns 200 { allowed: false } without 401 console error on public /research/laboratories
  const anonCheckOnly = await call(occupancyRoute.GET, 'GET', {
    token: null,
    path: `${routePath}/occupancy`,
    query: '?checkOnly=1',
  });
  assertStatus(anonCheckOnly, 200);
  assert.deepEqual(await anonCheckOnly.json(), {
    allowed: false,
    isGlobalAdmin: false,
    totalLaboratories: 0,
  });
});

test('normalizeAvatarUrl blocks unsafe URL schemes, deduplicates /strapi reverse-proxy subpaths, and rewrites internal Docker Strapi URLs', () => {
  const prodSubpathBase = 'https://airi.utcluj.ro/strapi';
  const internalStrapi = 'http://strapi:1337';

  // Reject dangerous schemes, protocol-relative URLs, backslashes, and control chars
  for (const unsafe of [
    'javascript:alert(1)',
    'JAVASCRIPT:alert(1)',
    'data:image/svg+xml,<svg onload=alert(1)>',
    'data:text/html,<h1>x</h1>',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
    '//evil.example/track.png',
    '/uploads/..\\secret.jpg',
    '/uploads/bad\0.jpg',
    '',
    '   ',
    null,
    undefined,
  ]) {
    assert.equal(
      normalizeAvatarUrl(unsafe, prodSubpathBase, internalStrapi),
      null,
      `Expected null for unsafe avatar URL: ${unsafe}`
    );
  }

  // Standard relative upload path + subpath base
  assert.equal(
    normalizeAvatarUrl('/uploads/small_ana.jpg', prodSubpathBase, internalStrapi),
    'https://airi.utcluj.ro/strapi/uploads/small_ana.jpg'
  );

  // Already-prefixed relative /strapi/uploads/... must NOT double-prefix to /strapi/strapi/uploads/...
  assert.equal(
    normalizeAvatarUrl('/strapi/uploads/small_ana.jpg', prodSubpathBase, internalStrapi),
    'https://airi.utcluj.ro/strapi/uploads/small_ana.jpg'
  );

  // Accidental internal Docker origin http://strapi:1337/uploads/... is rewritten to public base
  assert.equal(
    normalizeAvatarUrl('http://strapi:1337/uploads/small_ana.jpg', prodSubpathBase, internalStrapi),
    'https://airi.utcluj.ro/strapi/uploads/small_ana.jpg'
  );

  // External HTTPS CDN URL passes through unchanged
  assert.equal(
    normalizeAvatarUrl('https://cdn.utcluj.ro/portraits/ana.jpg', prodSubpathBase, internalStrapi),
    'https://cdn.utcluj.ro/portraits/ana.jpg'
  );
});

test('revokeSessionToken ignores forged cookie revocation floods and preserves genuine revoked jtis', async () => {
  const realToken = await createSessionToken(
    { sub: 'real-revoke-check', email: 'real@example.test', name: 'Real User', groups: [] },
    sessionConfig
  );
  const realDecoded = await withCookies(
    new Map([[SESSION_COOKIE, { value: realToken }]]),
    () => getSession()
  );
  assert.equal(await revokeSessionToken(realToken, sessionConfig), true);
  assert.equal(isSessionRevoked(realDecoded, realToken), true);

  for (let i = 0; i < 50; i += 1) {
    assert.equal(await revokeSessionToken(`forged-garbage-token-${i}`, sessionConfig), false);
  }
  assert.equal(isSessionRevoked(realDecoded, realToken), true);
});
