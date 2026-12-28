const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { after, before, test } = require('node:test');

const root = path.resolve(__dirname, '..');
const databaseFile = `.tmp/lab-desk-test-${process.pid}-${randomBytes(6).toString('hex')}.db`;
const postgresUrl = process.env.LAB_DESK_TEST_DATABASE_URL;

const laboratory = 'desk-reservation-test-lab';
const secondLab = 'second-desk-test-lab';
const disabledLab = 'disabled-desk-test-lab';
const sharedRoomLabA = 'room-201-ai-lab';
const sharedRoomLabB = 'room-201-vision-lab';
const analyticsLab = 'analytics-desk-test-lab';

const day = futureDate(2);
const baseBooking = { laboratory, date: day, desk: 1, startTime: '08:30', endTime: '10:15' };

const alice = {
  id: 'alice-test-id',
  name: 'Alice Popescu',
  email: 'alice.popescu@utcluj.ro',
};
const bob = {
  id: 'bob-test-id',
  name: 'Bob Ionescu',
  email: 'bob.ionescu@utcluj.ro',
};
const clara = {
  id: 'clara-test-id',
  name: 'Clara Coordinator',
  email: 'clara.coord@utcluj.ro',
};
const dan = {
  id: 'dan-test-id',
  name: 'Dan Manager',
  email: 'dan.manager@utcluj.ro',
};

const laboratoryUid = 'api::laboratory.laboratory';
const personUid = 'api::person.person';
const uploadFileUid = 'plugin::upload.file';
const reservationUid = 'api::lab-desk-reservation.lab-desk-reservation';
const labDeskUid = 'api::lab-desk.lab-desk';

let app;
let endpoint;
let accessKey;
let readOnlyKey;
let scheduleOnlyKey;
let alicePersonDocId;

function futureDate(days) {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

async function seedPublishedPerson({ firstName, lastName, email, slug, imageName }) {
  const media = await app.db.query(uploadFileUid).create({
    data: {
      name: `${imageName}.jpg`,
      hash: `${imageName}_hash`,
      ext: '.jpg',
      mime: 'image/jpeg',
      size: 14.2,
      url: `/uploads/${imageName}.jpg`,
      formats: {
        small: { url: `/uploads/small_${imageName}.jpg` },
        thumbnail: { url: `/uploads/thumb_${imageName}.jpg` },
      },
      provider: 'local',
    },
  });

  return app.documents(personUid).create({
    status: 'published',
    data: {
      firstName,
      lastName,
      slug,
      email,
      bio: `${firstName} ${lastName} biography.`,
      portrait: media.id,
      socialLinks: [{ label: 'Website', url: 'https://airi.utcluj.ro' }],
    },
  });
}

before(async () => {
  Object.assign(process.env, {
    NODE_ENV: 'test',
    DATABASE_CLIENT: postgresUrl ? 'postgres' : 'sqlite',
    DATABASE_FILENAME: databaseFile,
    HOST: '127.0.0.1',
    PUBLIC_STRAPI_URL: 'http://127.0.0.1:1337',
    STRAPI_ADMIN_URL: '/admin',
    DRAFT_NOTIFICATION_CRON_ENABLED: 'false',
    STRAPI_TELEMETRY_DISABLED: 'true',
  });
  if (postgresUrl) process.env.DATABASE_URL = postgresUrl;
  for (const key of [
    'APP_KEYS',
    'ADMIN_JWT_SECRET',
    'API_TOKEN_SALT',
    'TRANSFER_TOKEN_SALT',
    'ENCRYPTION_KEY',
    'JWT_SECRET',
  ]) {
    process.env[key] = randomBytes(32).toString('hex');
  }
  fs.mkdirSync(path.join(root, '.tmp'), { recursive: true });
  fs.mkdirSync(path.join(root, 'public', 'uploads'), { recursive: true });
  const { compileStrapi, createStrapi } = require('@strapi/strapi');
  app = createStrapi(await compileStrapi({ appDir: root }));
  await app.load();

  // Seed published Person profiles (mixed-case emails to verify case-insensitive matching)
  const alicePerson = await seedPublishedPerson({
    firstName: 'Alice',
    lastName: 'Popescu',
    email: 'Alice.Popescu@UTCLUJ.RO',
    slug: 'alice-popescu',
    imageName: 'alice_portrait',
  });
  alicePersonDocId = alicePerson.documentId;

  const claraPerson = await seedPublishedPerson({
    firstName: 'Clara',
    lastName: 'Coordinator',
    email: 'Clara.Coord@UTCLUJ.RO',
    slug: 'clara-coordinator',
    imageName: 'clara_portrait',
  });

  const bobPerson = await seedPublishedPerson({
    firstName: 'Bob',
    lastName: 'Ionescu',
    email: 'Bob.Ionescu@utcluj.ro',
    slug: 'bob-ionescu',
    imageName: 'bob_portrait',
  });

  const labs = app.documents(laboratoryUid);
  await labs.create({
    status: 'published',
    data: {
      title: 'Desk Reservation Test Lab',
      slug: laboratory,
      coordinator: claraPerson.documentId,
      deskManagerEmails: 'dan.manager@utcluj.ro\nextra.admin@utcluj.ro',
    },
  });
  await labs.create({
    status: 'published',
    data: { title: 'Second Desk Test Lab', slug: secondLab },
  });
  await labs.create({
    status: 'published',
    data: {
      title: 'Disabled Desk Test Lab',
      slug: disabledLab,
      deskReservationsEnabled: false,
    },
  });
  await labs.create({
    status: 'published',
    data: {
      title: 'Room 201 AI Lab',
      slug: sharedRoomLabA,
      roomNumber: 'L201',
    },
  });
  await labs.create({
    status: 'published',
    data: {
      title: 'Room 201 Computer Vision Lab',
      slug: sharedRoomLabB,
      roomNumber: ' l 201 ',
    },
  });
  await labs.create({
    status: 'published',
    data: {
      title: 'Analytics Desk Test Lab',
      slug: analyticsLab,
      roomNumber: 'L305',
      coordinator: claraPerson.documentId,
      researchers: [alicePerson.documentId, bobPerson.documentId],
    },
  });
  await labs.create({
    status: 'draft',
    data: { title: 'Unpublished Desk Test Lab', slug: 'unpublished-desk-test-lab' },
  });

  const tokens = app.admin.services['api-token'];
  const token = await tokens.create({
    kind: 'content-api',
    name: 'Lab desk reservations test',
    type: 'custom',
    lifespan: null,
    permissions: ['find', 'create', 'cancel'].map((action) => `${reservationUid}.${action}`),
  });
  accessKey = token.accessKey;

  const readOnlyToken = await tokens.create({
    kind: 'content-api',
    name: 'Generic read-only desk test',
    type: 'read-only',
    lifespan: null,
  });
  readOnlyKey = readOnlyToken.accessKey;

  const scheduleOnlyToken = await tokens.create({
    kind: 'content-api',
    name: 'Desk schedule test',
    type: 'custom',
    lifespan: null,
    permissions: [`${reservationUid}.find`],
  });
  scheduleOnlyKey = scheduleOnlyToken.accessKey;

  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  app.server.httpServer.keepAliveTimeout = 30000;
  endpoint = `http://127.0.0.1:${app.server.httpServer.address().port}/api/lab-desk-reservations`;
});

after(async () => {
  if (app) await app.destroy();
  for (const suffix of ['', '-wal', '-shm']) {
    fs.rmSync(path.join(root, databaseFile + suffix), { force: true });
  }
});

function requestHeaders(actor, token = accessKey, extraHeaders = {}) {
  const headers = {
    Authorization: `Bearer ${token}`,
    'x-airi-user-id': actor.id,
    ...extraHeaders,
  };
  if (actor.email) headers['x-airi-user-email'] = actor.email;
  if (actor.name) headers['x-airi-user-name'] = encodeURIComponent(actor.name);
  return headers;
}

function schedule(actor, query = { laboratory, date: day }, token, extraHeaders) {
  return fetch(`${endpoint}?${new URLSearchParams(query)}`, {
    headers: requestHeaders(actor, token, extraHeaders),
  });
}

function reserve(actor, changes = {}, token, extraHeaders) {
  return fetch(endpoint, {
    method: 'POST',
    headers: {
      ...requestHeaders(actor, token, extraHeaders),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ ...baseBooking, bookedBy: actor.name, ...changes }),
  });
}

function cancel(actor, id, token, extraHeaders) {
  return fetch(`${endpoint}/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: requestHeaders(actor, token, extraHeaders),
  });
}

function updateLayout(actor, payload, token, extraHeaders) {
  return fetch(`${endpoint}/layout`, {
    method: 'PUT',
    headers: {
      ...requestHeaders(actor, token, extraHeaders),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
}

function fetchAnalytics(actor, query, token, extraHeaders) {
  return fetch(`${endpoint}/analytics?${new URLSearchParams(query)}`, {
    headers: requestHeaders(actor, token, extraHeaders),
  });
}

function searchColleagues(actor, query, token, extraHeaders) {
  return fetch(`${endpoint}/colleague-search?${new URLSearchParams(query)}`, {
    headers: requestHeaders(actor, token, extraHeaders),
  });
}

function fetchOccupancy(actor, query = {}, token, extraHeaders) {
  const qs = new URLSearchParams(query).toString();
  return fetch(`${endpoint}/occupancy${qs ? `?${qs}` : ''}`, {
    headers: requestHeaders(actor, token, extraHeaders),
  });
}

async function createBooking(actor, changes = {}) {
  const response = await reserve(actor, changes);
  const payload = await response.json();
  assert.equal(response.status, 201, JSON.stringify(payload));
  return payload.reservation;
}

test('desk schedules enforce API token & researcher headers, disabled/draft 404, and document-middleware guards', async () => {
  const url = `${endpoint}?${new URLSearchParams({ laboratory, date: day })}`;

  const guest = await fetch(url, { headers: { 'x-airi-user-id': alice.id } });
  assert.ok([401, 403].includes(guest.status));

  const missingResearcher = await fetch(url, { headers: { Authorization: `Bearer ${accessKey}` } });
  assert.equal(missingResearcher.status, 403);

  assert.equal((await schedule(alice, undefined, readOnlyKey)).status, 403);
  assert.equal((await schedule(alice, { laboratory: 'unpublished-desk-test-lab', date: day })).status, 404);
  assert.equal((await schedule(alice, { laboratory: disabledLab, date: day })).status, 404);
  assert.equal((await reserve(alice, { laboratory: disabledLab })).status, 404);
  assert.equal(
    (await fetchAnalytics(alice, { laboratory: disabledLab, startDate: day, endDate: day })).status,
    404,
  );

  // Schedule-only token can read schedule & analytics, but cannot create, cancel, or edit layout
  const response = await schedule(alice, undefined, scheduleOnlyKey);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  const body = await response.json();
  assert.equal(body.unchanged, false);
  assert.deepEqual(body.reservations, []);
  assert.equal(body.desks.length, 12);

  assert.equal((await reserve(alice, {}, scheduleOnlyKey)).status, 403);
  assert.equal(
    (await updateLayout(clara, { laboratory, desks: body.desks }, scheduleOnlyKey)).status,
    403,
  );

  const booking = await createBooking(alice, { date: futureDate(3) });
  assert.equal((await cancel(alice, booking.id, scheduleOnlyKey)).status, 403);

  // Direct unauthenticated / content-api strapi.documents calls throw ForbiddenError
  await assert.rejects(
    () => app.documents(reservationUid).delete({ documentId: booking.id }),
    { name: 'ForbiddenError' },
  );
  await assert.rejects(
    () =>
      app.documents(labDeskUid).create({
        data: {
          roomKey: 'HACK',
          label: 'D1',
          deskNumber: 1,
          colStart: 1,
          colSpan: 3,
          rowStart: 1,
          rowSpan: 6,
        },
      }),
    { name: 'ForbiddenError' },
  );
  await assert.rejects(
    () =>
      app.requestContext.run(
        { state: { route: { info: { type: 'content-api' } } } },
        () => app.documents(reservationUid).findMany(),
      ),
    { name: 'ForbiddenError' },
  );

  // Strapi Admin Content Manager (route.info.type === 'admin') is allowed to inspect/manage records
  const adminReservations = await app.requestContext.run(
    { state: { route: { info: { type: 'admin' } } } },
    () => app.documents(reservationUid).findMany(),
  );
  assert.ok(Array.isArray(adminReservations) && adminReservations.length >= 1);

  const adminDesks = await app.requestContext.run(
    { state: { route: { info: { type: 'admin' } } } },
    () => app.documents(labDeskUid).findMany(),
  );
  assert.ok(Array.isArray(adminDesks) && adminDesks.length >= 12);
});

test('auto-seeds exact Room 201 14x40 D1..D12 coordinates, matches Person portraits case-insensitively, and supports v3 sig delta polling', async () => {
  const date = futureDate(4);
  const res1 = await schedule(alice, { laboratory, date });
  assert.equal(res1.status, 200);
  const state1 = await res1.json();

  assert.equal(state1.unchanged, false);
  assert.match(state1.sig, /^v3:[0-9a-f]{8}-[0-9a-f]{8}$/);
  assert.deepEqual(state1.room, {
    roomKey: state1.room.roomKey,
    roomNumber: '',
    laboratorySlug: laboratory,
    laboratoryTitle: 'Desk Reservation Test Lab',
    gridCols: 14,
    gridRows: 40,
    openingTime: '08:00',
    closingTime: '22:00',
    slotMinutes: 30,
    calendarInviteMode: 'default_on',
    entrance: {
      colStart: 3,
      colSpan: 4,
      rowStart: 39,
      rowSpan: 2,
      orientation: 'horizontal',
    },
  });

  // Case-insensitive Person email lookup ('alice.popescu@utcluj.ro' -> 'Alice.Popescu@UTCLUJ.RO')
  assert.deepEqual(state1.viewer, {
    name: 'Alice Popescu',
    email: 'alice.popescu@utcluj.ro',
    avatarUrl: 'http://127.0.0.1:1337/uploads/small_alice_portrait.jpg',
    personSlug: 'alice-popescu',
    canManageDesks: false,
    canViewOccupancy: false,
    isGlobalDeskAdmin: false,
  });

  // Verify exact 14x40 default desk geometry (all 12 desks 3x9 vertical + entrance at (3, 39))
  assert.equal(state1.desks.length, 12);
  const byId = Object.fromEntries(state1.desks.map((d) => [d.deskId, d]));
  assert.equal(byId.D1.colStart, 9);
  assert.equal(byId.D1.colSpan, 3);
  assert.equal(byId.D1.rowStart, 31);
  assert.equal(byId.D1.rowSpan, 9);
  assert.equal(byId.D1.orientation, 'vertical');

  assert.equal(byId.D5.colStart, 9);
  assert.equal(byId.D5.colSpan, 3);
  assert.equal(byId.D5.rowStart, 11);
  assert.equal(byId.D5.rowSpan, 9);
  assert.equal(byId.D5.orientation, 'vertical');

  assert.equal(byId.D11.colStart, 2);
  assert.equal(byId.D11.colSpan, 3);
  assert.equal(byId.D11.rowStart, 2);
  assert.equal(byId.D11.rowSpan, 9);
  assert.equal(byId.D11.orientation, 'vertical');

  assert.equal(byId.D12.colStart, 5);
  assert.equal(byId.D12.colSpan, 3);
  assert.equal(byId.D12.rowStart, 2);
  assert.equal(byId.D12.rowSpan, 9);
  assert.equal(byId.D12.orientation, 'vertical');

  // Delta poll with matching sig returns compact { unchanged: true, date, sig }
  const deltaUnchanged = await (await schedule(alice, { laboratory, date, sig: state1.sig })).json();
  assert.deepEqual(deltaUnchanged, { unchanged: true, date, sig: state1.sig });

  // Booking by deskId ('D6') links Person profile & invalidates previous sig
  const booked = await createBooking(alice, {
    date,
    desk: undefined,
    deskId: 'D6',
    startTime: '09:00',
    endTime: '17:00',
  });
  assert.deepEqual(booked, {
    id: booked.id,
    desk: 6,
    deskId: 'D6',
    deskNumber: 6,
    date,
    startTime: '09:00',
    endTime: '17:00',
    bookedBy: 'Alice Popescu',
    avatarUrl: 'http://127.0.0.1:1337/uploads/small_alice_portrait.jpg',
    personSlug: 'alice-popescu',
    mine: true,
  });

  const dbRow = await app.db.query(reservationUid).findOne({
    where: { documentId: booked.id },
    populate: { desk: true, person: true },
  });
  assert.equal(dbRow.person.documentId, alicePersonDocId);
  assert.equal(dbRow.desk.deskNumber, 6);
  assert.equal(dbRow.guestName, null);
  for (const droppedCol of [
    'roomKey',
    'roomNumber',
    'laboratoryDocumentId',
    'deskId',
    'deskNumber',
    'bookedBy',
    'userFirstName',
    'userLastName',
    'personDocumentId',
    'cancelledAt',
  ]) {
    assert.equal(droppedCol in dbRow, false, `${droppedCol} must not exist on normalized lab_desk_reservations`);
  }

  const normalizedDeskRow = await app.db.query(labDeskUid).findOne({
    where: { id: dbRow.desk.id },
    populate: { laboratory: true },
  });
  assert.ok(normalizedDeskRow.laboratory);
  for (const droppedDeskCol of ['roomNumber', 'laboratoryDocumentId', 'deskId', 'sortOrder']) {
    assert.equal(droppedDeskCol in normalizedDeskRow, false, `${droppedDeskCol} must not exist on normalized lab_desks`);
  }

  const deltaChanged = await (await schedule(alice, { laboratory, date, sig: state1.sig })).json();
  assert.equal(deltaChanged.unchanged, false);
  assert.notEqual(deltaChanged.sig, state1.sig);
  assert.equal(deltaChanged.reservations.length, 1);
});

test('two Strapi laboratories with roomNumber L201 share the same 12 physical desks and prevent cross-lab double-booking', async () => {
  const date = futureDate(5);

  // Concurrent initial loads across both L201 labs seed only 12 shared rows total
  const [schedA, schedB] = await Promise.all([
    schedule(alice, { laboratory: sharedRoomLabA, date }).then((r) => r.json()),
    schedule(bob, { laboratory: sharedRoomLabB, date }).then((r) => r.json()),
  ]);

  assert.equal(schedA.room.roomKey, 'L201');
  assert.equal(schedB.room.roomKey, 'L201');
  assert.deepEqual(
    schedA.desks.map((d) => d.id),
    schedB.desks.map((d) => d.id),
  );

  const dbDesks = await app.db.query(labDeskUid).findMany({ where: { roomKey: 'L201' } });
  assert.equal(dbDesks.length, 12);

  // Alice books D3 via Lab A
  const booking = await createBooking(alice, {
    laboratory: sharedRoomLabA,
    date,
    deskId: 'D3',
    desk: undefined,
    startTime: '09:00',
    endTime: '13:00',
  });

  // Bob sees Alice's D3 booking when viewing Lab B and cannot double-book D3 via Lab B
  const viewFromB = await (await schedule(bob, { laboratory: sharedRoomLabB, date })).json();
  assert.equal(viewFromB.reservations.length, 1);
  assert.equal(viewFromB.reservations[0].id, booking.id);
  assert.equal(viewFromB.reservations[0].mine, false);

  const conflict = await reserve(bob, {
    laboratory: sharedRoomLabB,
    date,
    desk: 3,
    startTime: '11:00',
    endTime: '14:00',
  });
  assert.equal(conflict.status, 409);

  // Meanwhile, separate laboratories without shared roomNumber stay independent for distinct users
  // (or non-overlapping hours), while preventing Alice from double-booking herself across rooms at 09:00–13:00!
  const crossRoomConflict = await reserve(alice, {
    laboratory,
    date,
    desk: 5,
    startTime: '08:30',
    endTime: '10:15',
  });
  assert.equal(crossRoomConflict.status, 409);
  assert.match((await crossRoomConflict.json()).error.message, /overlapping reservation in Room L201/i);

  const [indep1, indep2] = await Promise.all([
    createBooking(clara, { laboratory, date, desk: 5, startTime: '09:00', endTime: '13:00' }),
    createBooking(bob, { laboratory: secondLab, date, desk: 5, startTime: '09:00', endTime: '13:00' }),
  ]);
  assert.notEqual(indep1.id, indep2.id);
});

test('reservations validate dates, 08:00..22:00 operating hours, and desk identifiers', async () => {
  for (const changes of [
    { date: '2099-02-29' },
    { date: '0000-02-29' },
    { desk: 0 },
    { desk: 13 },
    { desk: 1.5 },
    { desk: '1' },
    { desk: undefined, deskId: 'D99' },
    { desk: 2, deskId: 'D1' },
    { startTime: '07:59' },
    { endTime: '22:01' },
    { startTime: '10:15', endTime: '10:15' },
    { startTime: '11:00', endTime: '10:15' },
    { startTime: '8:30' },
    { startTime: '08:30:00' },
  ]) {
    assert.equal((await reserve(alice, changes)).status, 400, JSON.stringify(changes));
  }
  // 20:00..22:00 evening hours are now valid
  const evening = await createBooking(alice, {
    date: futureDate(6),
    desk: 8,
    startTime: '20:00',
    endTime: '22:00',
  });
  assert.equal(evening.endTime, '22:00');
  assert.equal((await reserve(alice, { laboratory: 'unpublished-desk-test-lab' })).status, 404);
});

test('allows booking and soft-cancelling any 08:00–22:00 time window without real-time or 30-min check-in restrictions', async (t) => {
  // Even late in the afternoon (16:30 Bucharest), earlier slots on the same day or past dates can be booked and cancelled.
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-01-15T14:30:00Z') });
  const winterDate = '2026-01-15';

  const morningBlock = await createBooking(alice, {
    date: winterDate,
    desk: 1,
    startTime: '08:00',
    endTime: '12:00',
  });
  assert.equal(morningBlock.startTime, '08:00');
  assert.equal(morningBlock.endTime, '12:00');

  assert.equal((await cancel(alice, morningBlock.id)).status, 204);
  const cancelledMorning = await app.db.query(reservationUid).findOne({
    where: { documentId: morningBlock.id },
  });
  assert.equal(cancelledMorning.reservationStatus, 'cancelled');
  assert.ok(cancelledMorning.updatedAt);

  // Ongoing-time booking is also cleanly soft-cancelled so teammates can immediately book the full slot
  const summerDate = '2026-07-15';
  t.mock.timers.setTime(Date.parse('2026-07-15T09:30:00Z'));
  const workdayBooking = await createBooking(alice, {
    date: summerDate,
    desk: 2,
    startTime: '09:30',
    endTime: '17:00',
  });
  assert.equal((await cancel(alice, workdayBooking.id)).status, 204);

  const cancelledWorkday = await app.db.query(reservationUid).findOne({
    where: { documentId: workdayBooking.id },
  });
  assert.equal(cancelledWorkday.reservationStatus, 'cancelled');
  assert.ok(cancelledWorkday.updatedAt);

  const rebooked = await createBooking(bob, {
    date: summerDate,
    desk: 2,
    startTime: '09:30',
    endTime: '17:00',
  });
  assert.equal(rebooked.startTime, '09:30');
});

test('future soft-cancel preserves cancelled row in DB, frees the slot, and supports cross-device email ownership', async () => {
  const date = futureDate(7);
  const reservation = await createBooking(alice, { date, desk: 1 });

  // Non-owner researcher cannot cancel
  assert.equal((await cancel(bob, reservation.id)).status, 404);

  // Alice on another session ID with uppercase email is recognized as owner (`mine: true`) and can cancel
  const aliceSecondDevice = {
    id: 'alice-mobile-device-oid',
    name: 'Alice Popescu',
    email: 'ALICE.POPESCU@UTCLUJ.RO',
  };
  const mobileSched = await (await schedule(aliceSecondDevice, { laboratory, date })).json();
  assert.equal(mobileSched.reservations[0].mine, true);

  assert.equal((await cancel(aliceSecondDevice, reservation.id)).status, 204);
  assert.equal((await cancel(alice, reservation.id)).status, 404);

  // Row remains in DB with reservationStatus === 'cancelled' for audit trail
  const auditRow = await app.db.query(reservationUid).findOne({
    where: { documentId: reservation.id },
  });
  assert.ok(auditRow);
  assert.equal(auditRow.reservationStatus, 'cancelled');
  assert.ok(auditRow.updatedAt);

  // Active schedule is empty and Bob can book the exact same slot
  const afterCancel = await (await schedule(alice, { laboratory, date })).json();
  assert.deepEqual(afterCancel.reservations, []);
  await createBooking(bob, { date, desk: 1 });
});

test('adjacent bookings fit on the same desk and all overlap shapes conflict', async () => {
  const desk = 2;
  const middle = await createBooking(alice, { desk, startTime: '10:00', endTime: '14:00' });
  for (const [startTime, endTime] of [
    ['11:00', '12:00'],
    ['08:00', '11:00'],
    ['13:00', '16:00'],
    ['10:00', '14:00'],
    ['09:00', '15:00'],
  ]) {
    const response = await reserve(bob, { desk, startTime, endTime });
    assert.equal(response.status, 409, `${startTime}–${endTime}`);
    assert.match((await response.json()).error.message, /already booked/);
  }
  const beforeSlot = await createBooking(bob, { desk, startTime: '08:00', endTime: '10:00' });
  const afterSlot = await createBooking(bob, { desk, startTime: '14:00', endTime: '20:00' });
  const { reservations } = await (await schedule(bob)).json();
  assert.deepEqual(
    reservations.filter((reservation) => reservation.desk === desk),
    [beforeSlot, { ...middle, mine: false }, afterSlot],
  );
});

test('sixteen concurrent overlapping requests leave exactly one booking', async () => {
  const raceDate = futureDate(14);
  const desk = 4;
  const attempts = await Promise.all(
    Array.from({ length: 16 }, (_, index) => {
      const minute = String(index).padStart(2, '0');
      return reserve(index % 2 === 0 ? alice : bob, {
        date: raceDate,
        desk,
        startTime: `09:${minute}`,
        endTime: '11:00',
      });
    }),
  );
  assert.equal(attempts.filter(({ status }) => status === 201).length, 1);
  assert.equal(attempts.filter(({ status }) => status === 409).length, 15);
  const { reservation } = await attempts.find(({ status }) => status === 201).json();
  const { reservations } = await (await schedule(alice, { laboratory, date: raceDate })).json();
  assert.deepEqual(
    reservations.filter((booking) => booking.desk === desk).map(({ id }) => id),
    [reservation.id],
  );
});

test('PUT /layout enforces RBAC, validates 14x40 collisions & bounds, updates desks/maintenance, and protects desks with future bookings', async () => {
  const date = futureDate(8);
  const initialState = await (await schedule(alice, { laboratory, date })).json();
  assert.equal(initialState.viewer.canManageDesks, false);

  // Coordinator, deskManagerEmails, and Strapi Laboratory Desk Role (allLaboratories: true) all get canManageDesks: true
  const coordState = await (await schedule(clara, { laboratory, date })).json();
  assert.equal(coordState.viewer.canManageDesks, true);

  const managerState = await (await schedule(dan, { laboratory, date })).json();
  assert.equal(managerState.viewer.canManageDesks, true);

  const globalAdminActor = {
    id: 'admin-oid',
    name: 'Global Admin',
    email: 'global.admin@airi.utcluj.ro',
  };
  await app.db.query('api::lab-desk-role.lab-desk-role').create({
    data: {
      role: 'desk_admin',
      allLaboratories: true,
      userEmail: globalAdminActor.email,
    },
  });
  const adminState = await (await schedule(globalAdminActor, { laboratory, date })).json();
  assert.equal(adminState.viewer.canManageDesks, true);

  // Regular researcher gets 403 on PUT /layout
  assert.equal(
    (await updateLayout(alice, { laboratory, desks: initialState.desks })).status,
    403,
  );

  // Out-of-bounds desk (colStart 14 + colSpan 2 = 15 > 14) -> 400
  const outOfBoundsDesks = initialState.desks.map((d) =>
    d.deskId === 'D12' ? { ...d, colStart: 14, colSpan: 2 } : d,
  );
  assert.equal(
    (await updateLayout(clara, { laboratory, desks: outOfBoundsDesks })).status,
    400,
  );

  // Colliding rectangles (move D12 onto D1 at col 9, row 31) -> 400
  const collidingDesks = initialState.desks.map((d) =>
    d.deskId === 'D12' ? { ...d, colStart: 9, colSpan: 3, rowStart: 31, rowSpan: 9 } : d,
  );
  const collisionResp = await updateLayout(clara, { laboratory, desks: collidingDesks });
  assert.equal(collisionResp.status, 400);
  assert.match((await collisionResp.json()).error.message, /overlaps/i);

  // Valid edit by coordinator Clara: reposition D12 to colStart 2, rowStart 21, set D3 to maintenance, add D13
  const editedDesks = [
    ...initialState.desks.map((d) => {
      if (d.deskId === 'D12') return { ...d, colStart: 2, rowStart: 21 };
      if (d.deskId === 'D3') return { ...d, deskStatus: 'maintenance', notes: 'Monitor upgrade' };
      return d;
    }),
    {
      deskId: 'D13',
      label: 'D13',
      colStart: 2,
      colSpan: 3,
      rowStart: 31,
      rowSpan: 6,
      orientation: 'vertical',
      deskStatus: 'active',
    },
  ];

  const saveResp = await updateLayout(clara, { laboratory, desks: editedDesks });
  assert.equal(saveResp.status, 200);
  const savedPayload = await saveResp.json();
  assert.equal(savedPayload.desks.length, 13);

  // Dan (deskManagerEmails) and globalAdminActor can also save layout
  assert.equal((await updateLayout(dan, { laboratory, desks: savedPayload.desks })).status, 200);
  assert.equal(
    (await updateLayout(globalAdminActor, { laboratory, desks: savedPayload.desks })).status,
    200,
  );

  // Maintenance desk D3 blocks bookings with 409
  const maintBook = await reserve(alice, { date, desk: 3, startTime: '09:00', endTime: '11:00' });
  assert.equal(maintBook.status, 409);

  // Newly added desk D13 can be booked
  const d13Booking = await createBooking(alice, {
    date,
    desk: undefined,
    deskId: 'D13',
    startTime: '09:00',
    endTime: '12:00',
  });
  assert.equal(d13Booking.deskId, 'D13');
  assert.equal(d13Booking.deskNumber, 13);

  // Deleting D13 while it has an upcoming active reservation fails with 409
  const withoutD13 = savedPayload.desks.filter((d) => d.deskId !== 'D13');
  const blockedDelete = await updateLayout(clara, { laboratory, desks: withoutD13 });
  assert.equal(blockedDelete.status, 409);
  assert.match((await blockedDelete.json()).error.message, /D13/);

  // Coordinator Clara can cancel D13's upcoming booking, and then remove D13 & restore D3 active
  assert.equal((await cancel(clara, d13Booking.id)).status, 204);
  const restoredDesks = withoutD13.map((d) =>
    d.deskId === 'D3' ? { ...d, deskStatus: 'active', notes: '' } : d,
  );
  const cleanDelete = await updateLayout(clara, { laboratory, desks: restoredDesks });
  assert.equal(cleanDelete.status, 200);
  const cleanDeletedBody = await cleanDelete.json();
  assert.equal(cleanDeletedBody.desks.length, 12);

  // Room entrance validation: fixed 4x2 horizontal entrance overlapping an existing desk (D1 at col 9..11, row 32..40) -> 400
  const entranceOverlapResp = await updateLayout(clara, {
    laboratory,
    desks: cleanDeletedBody.desks,
    room: {
      entrance: {
        colStart: 8,
        rowStart: 39,
      },
    },
  });
  assert.equal(entranceOverlapResp.status, 400);
  assert.match((await entranceOverlapResp.json()).error.message, /entrance overlaps with desk D1/i);

  // Out-of-bounds entrance (colStart 12 + fixed colSpan 4 = 15 > 14) -> 400
  const entranceOobResp = await updateLayout(clara, {
    laboratory,
    desks: cleanDeletedBody.desks,
    room: {
      entrance: {
        colStart: 12,
        rowStart: 39,
      },
    },
  });
  assert.equal(entranceOobResp.status, 400);

  // Attempting to rotate or resize the fixed-size (4x2 horizontal) entrance is rejected with 400
  const rotatedEntranceResp = await updateLayout(clara, {
    laboratory,
    desks: cleanDeletedBody.desks,
    room: {
      entrance: {
        colStart: 3,
        rowStart: 35,
        orientation: 'vertical',
      },
    },
  });
  assert.equal(rotatedEntranceResp.status, 400);
  assert.match((await rotatedEntranceResp.json()).error.message, /cannot be rotated/i);

  const resizedEntranceResp = await updateLayout(clara, {
    laboratory,
    desks: cleanDeletedBody.desks,
    room: {
      entrance: {
        colStart: 3,
        colSpan: 2,
        rowStart: 35,
        rowSpan: 5,
      },
    },
  });
  assert.equal(resizedEntranceResp.status, 400);
  assert.match((await resizedEntranceResp.json()).error.message, /cannot be resized/i);

  // Drag-and-drop save of the single fixed-size (4x2 horizontal) room entrance persists across shared room L201
  const sharedInitial = await (await schedule(globalAdminActor, { laboratory: sharedRoomLabA, date })).json();
  const expectedEntrance = {
    colStart: 4,
    colSpan: 4,
    rowStart: 35,
    rowSpan: 2,
    orientation: 'horizontal',
  };
  const entranceSaveResp = await updateLayout(globalAdminActor, {
    laboratory: sharedRoomLabA,
    desks: sharedInitial.desks,
    room: { entrance: { colStart: 4, rowStart: 35 } },
  });
  assert.equal(entranceSaveResp.status, 200);
  const entranceSavedBody = await entranceSaveResp.json();
  assert.deepEqual(entranceSavedBody.room.entrance, expectedEntrance);

  // Both Lab A and Lab B sharing roomNumber L201 read the exact same 1 persisted room entrance from DB
  const [afterA, afterB] = await Promise.all([
    schedule(alice, { laboratory: sharedRoomLabA, date }).then((r) => r.json()),
    schedule(bob, { laboratory: sharedRoomLabB, date }).then((r) => r.json()),
  ]);
  assert.deepEqual(afterA.room.entrance, expectedEntrance);
  assert.deepEqual(afterB.room.entrance, expectedEntrance);
  assert.notEqual(afterA.sig, sharedInitial.sig);
});

test('GET /analytics recommends optimal colleague overlap windows and computes per-person hours & desk breakdown', async () => {
  const d1 = '2027-12-01';
  const d2 = '2027-12-02';
  const d3 = '2027-12-03';
  const d4 = '2027-12-04';

  // Validation checks
  assert.equal(
    (await fetchAnalytics(alice, { laboratory: analyticsLab, startDate: d4, endDate: d1 })).status,
    400,
  );
  assert.equal(
    (
      await fetchAnalytics(alice, {
        laboratory: analyticsLab,
        startDate: '2027-01-01',
        endDate: '2027-04-01',
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await fetchAnalytics(alice, {
        laboratory: analyticsLab,
        startDate: d1,
        endDate: d4,
        windowHours: '0.5',
      })
    ).status,
    400,
  );

  // Dec 1: Alice 09:00..15:00 on D1 (6h)
  const aliceD1Booking = await createBooking(alice, {
    laboratory: analyticsLab,
    date: d1,
    deskId: 'D1',
    desk: undefined,
    startTime: '09:00',
    endTime: '15:00',
  });

  // Dec 2 (Peak collaboration day):
  // Alice 09:00..17:00 on D1 (8h), Bob 10:00..18:00 on D2 (8h), Clara 10:00..16:00 on D3 (6h)
  // Optimal 6h window: 10:00..16:00 -> 3 uniqueColleagues, 18 colleagueHours, peakConcurrent 3
  await createBooking(alice, {
    laboratory: analyticsLab,
    date: d2,
    deskId: 'D1',
    desk: undefined,
    startTime: '09:00',
    endTime: '17:00',
  });
  await createBooking(bob, {
    laboratory: analyticsLab,
    date: d2,
    deskId: 'D2',
    desk: undefined,
    startTime: '10:00',
    endTime: '18:00',
  });
  await createBooking(clara, {
    laboratory: analyticsLab,
    date: d2,
    deskId: 'D3',
    desk: undefined,
    startTime: '10:00',
    endTime: '16:00',
  });

  // Dec 3: Alice 09:00..13:00 on D5 (4h), Bob 13:00..19:00 on D2 (6h), Dan 13:00..17:00 on D4 (4h)
  await createBooking(alice, {
    laboratory: analyticsLab,
    date: d3,
    deskId: 'D5',
    desk: undefined,
    startTime: '09:00',
    endTime: '13:00',
  });
  await createBooking(bob, {
    laboratory: analyticsLab,
    date: d3,
    deskId: 'D2',
    desk: undefined,
    startTime: '13:00',
    endTime: '19:00',
  });
  await createBooking(dan, {
    laboratory: analyticsLab,
    date: d3,
    deskId: 'D4',
    desk: undefined,
    startTime: '13:00',
    endTime: '17:00',
  });

  // 1) Non-admin researcher (Alice) strictly sees only her own personal analytics
  //    even if she tries requesting another colleague's personKey (Bob)!
  const userScopedResp = await fetchAnalytics(alice, {
    laboratory: analyticsLab,
    startDate: d1,
    endDate: d4,
    windowHours: '6',
    personKey: bob.email,
  });
  assert.equal(userScopedResp.status, 200);
  const userAnalytics = await userScopedResp.json();
  assert.equal(userAnalytics.canManageDesks, false);
  assert.equal(userAnalytics.viewer.canManageDesks, false);
  assert.deepEqual(userAnalytics.days, []);
  assert.equal(userAnalytics.bestOverallDay, null);
  assert.equal(userAnalytics.people.length, 1);
  assert.equal(userAnalytics.selectedPerson.personKey, 'slug:alice-popescu');
  assert.equal(userAnalytics.selectedPerson.name, 'Alice Popescu');
  assert.equal(userAnalytics.selectedPerson.totalHours, 18);
  assert.equal(userAnalytics.reservations.every((r) => r.mine === true), true);

  // 2) Admin / Coordinator (Clara) sees Best Presence Window (Top 3 ranked per day) + everyone's analytics
  const resp = await fetchAnalytics(clara, {
    laboratory: analyticsLab,
    startDate: d1,
    endDate: d4,
    windowHours: '6',
    personKey: alice.email,
  });
  assert.equal(resp.status, 200);
  const analytics = await resp.json();

  assert.equal(analytics.canManageDesks, true);
  assert.equal(analytics.days.length, 4);
  assert.ok(analytics.bestOverallDay);
  assert.equal(analytics.bestOverallDay.date, d2);
  assert.equal(analytics.bestOverallDay.startTime, '10:00');
  assert.equal(analytics.bestOverallDay.endTime, '16:00');
  assert.equal(analytics.bestOverallDay.uniqueColleagues, 3);
  assert.equal(analytics.bestOverallDay.colleagueHours, 18);
  assert.equal(analytics.bestOverallDay.peakConcurrent, 3);
  assert.equal(analytics.bestOverallDay.colleagues.length, 3);

  // Top 3 ranked windows per day with detailed per-person time-in / time-out slots
  const dec2Day = analytics.days.find((entry) => entry.date === d2);
  assert.ok(Array.isArray(dec2Day.topWindows));
  assert.equal(dec2Day.topWindows.length, 3);
  assert.deepEqual(
    dec2Day.topWindows.map((w) => w.rank),
    [1, 2, 3],
  );
  assert.equal(dec2Day.topWindows[0].startTime, '10:00');
  assert.equal(dec2Day.topWindows[0].endTime, '16:00');
  assert.equal(dec2Day.topWindows[0].uniqueColleagues, 3);
  assert.ok(dec2Day.topWindows[0].colleagues[0].slots.length >= 1);
  assert.ok(dec2Day.topWindows[0].colleagues[0].slots[0].startTime);
  assert.ok(dec2Day.topWindows[0].colleagues[0].slots[0].endTime);

  const emptyDay = analytics.days.find((entry) => entry.date === d4);
  assert.equal(emptyDay.startTime, '09:00');
  assert.equal(emptyDay.endTime, '15:00');
  assert.equal(emptyDay.uniqueColleagues, 0);
  assert.deepEqual(emptyDay.topWindows, []);
  assert.equal(emptyDay.slotCounts.length, 28);

  // Module 2: Admin inspecting Alice's Individual Person Analytics (6h + 8h + 4h = 18h across 3 days)
  assert.ok(analytics.selectedPerson);
  assert.equal(analytics.selectedPerson.personKey, 'slug:alice-popescu');
  assert.equal(analytics.selectedPerson.isViewer, false);
  assert.equal('email' in analytics.selectedPerson, false);
  assert.equal(analytics.people.some((entry) => 'email' in entry), false);
  assert.ok(analytics.people.length >= 3);
  assert.equal(analytics.selectedPerson.name, 'Alice Popescu');
  assert.equal(
    analytics.selectedPerson.avatarUrl,
    'http://127.0.0.1:1337/uploads/small_alice_portrait.jpg',
  );
  assert.equal(analytics.selectedPerson.totalHours, 18);
  assert.equal(analytics.selectedPerson.daysPresent, 3);
  assert.equal(analytics.selectedPerson.averageHoursPerActiveDay, 6);
  assert.equal(analytics.selectedPerson.favoriteDeskId, 'D1');
  assert.deepEqual(
    analytics.selectedPerson.deskBreakdown.map((item) => ({
      deskId: item.deskId,
      hours: item.hours,
      bookingsCount: item.bookingsCount,
    })),
    [
      { deskId: 'D1', hours: 14, bookingsCount: 2 },
      { deskId: 'D5', hours: 4, bookingsCount: 1 },
    ],
  );
  assert.equal(analytics.selectedPerson.dailyActivity.length, 3);
  assert.deepEqual(analytics.selectedPerson.dailyActivity[0], {
    date: d1,
    totalHours: 6,
    desks: ['D1'],
    intervals: ['09:00–15:00'],
    slots: [
      {
        reservationId: aliceD1Booking.id,
        deskId: 'D1',
        startTime: '09:00',
        endTime: '15:00',
        hours: 6,
      },
    ],
  });

  // Module 3: Admin per-desk analytics inspector (`deskAnalytics`) vs RBAC empty array for non-admin
  assert.ok(Array.isArray(analytics.deskAnalytics));
  assert.equal(analytics.deskAnalytics.length, 12);
  const d1DeskStats = analytics.deskAnalytics.find((d) => d.deskId === 'D1');
  assert.ok(d1DeskStats);
  assert.equal(d1DeskStats.totalHours, 14);
  assert.equal(d1DeskStats.bookingsCount, 2);
  assert.equal(d1DeskStats.uniquePeopleCount, 1);
  assert.equal(d1DeskStats.topOccupantName, 'Alice Popescu');
  assert.equal(d1DeskStats.occupants[0].name, 'Alice Popescu');
  assert.equal('email' in d1DeskStats.occupants[0], false);
  assert.equal(d1DeskStats.dailySchedule.length, 2);
  assert.equal(d1DeskStats.dailySchedule[0].slots[0].reservationId, aliceD1Booking.id);
  assert.deepEqual(userAnalytics.deskAnalytics, []);

  // 3) Researcher can cancel directly using the reservationId exposed in Daily Sitting Log
  assert.equal(
    userAnalytics.selectedPerson.dailyActivity[0].slots[0].reservationId,
    aliceD1Booking.id,
  );
  const cancelFromLog = await cancel(
    alice,
    userAnalytics.selectedPerson.dailyActivity[0].slots[0].reservationId,
  );
  assert.equal(cancelFromLog.status, 204);
  const refreshedUserAnalytics = await (
    await fetchAnalytics(alice, {
      laboratory: analyticsLab,
      startDate: d1,
      endDate: d4,
      windowHours: '6',
    })
  ).json();
  assert.equal(refreshedUserAnalytics.selectedPerson.totalHours, 12);
  assert.equal(refreshedUserAnalytics.selectedPerson.daysPresent, 2);
});

test('a booking survives republishing and switching the published localization of its laboratory', async () => {
  const i18nDate = futureDate(15);
  await app.plugin('i18n').service('locales').create({ code: 'ro', name: 'Romanian (ro)' });
  const labs = app.documents(laboratoryUid);
  const { documentId, slug } = await labs.create({
    locale: 'en',
    status: 'published',
    data: { title: 'Localized Desk Laboratory' },
  });
  const booking = await createBooking(alice, { laboratory: slug, date: i18nDate });
  await labs.publish({ documentId, locale: 'en' });
  assert.deepEqual(
    (await (await schedule(alice, { laboratory: slug, date: i18nDate })).json()).reservations,
    [booking],
  );

  const translation = await labs.update({
    documentId,
    locale: 'ro',
    status: 'published',
    data: { title: 'Laborator cu rezervări' },
  });
  assert.equal(translation.documentId, documentId);
  assert.equal(translation.slug, slug);
  await labs.unpublish({ documentId, locale: 'en' });
  assert.deepEqual(
    (await (await schedule(alice, { laboratory: slug, date: i18nDate })).json()).reservations,
    [booking],
  );
  assert.equal((await reserve(bob, { laboratory: slug, date: i18nDate })).status, 409);
});

test('prevents a user from booking overlapping slots across different rooms or desks while allowing non-overlapping multi-room schedules and blocking concurrent cross-room races', async () => {
  const multiRoomDate = futureDate(16);

  // 1. Morning in Room L201 (sharedRoomLabA, D1, 08:00–10:00)
  const morningRoom1 = await createBooking(alice, {
    laboratory: sharedRoomLabA,
    date: multiRoomDate,
    deskId: 'D1',
    desk: undefined,
    startTime: '08:00',
    endTime: '10:00',
  });
  assert.equal(morningRoom1.deskId, 'D1');

  // 2. Contiguous midday slot in Room L305 (analyticsLab, D2, 10:00–13:00) -> ALLOWED (10:00 boundary does not overlap)
  const middayRoom2 = await createBooking(alice, {
    laboratory: analyticsLab,
    date: multiRoomDate,
    deskId: 'D2',
    desk: undefined,
    startTime: '10:00',
    endTime: '13:00',
  });
  assert.equal(middayRoom2.deskId, 'D2');

  // 3. Afternoon slot in Second Desk Test Lab (secondLab, D4, 14:00–17:00) -> ALLOWED
  const afternoonRoom3 = await createBooking(alice, {
    laboratory: secondLab,
    date: multiRoomDate,
    deskId: 'D4',
    desk: undefined,
    startTime: '14:00',
    endTime: '17:00',
  });
  assert.equal(afternoonRoom3.deskId, 'D4');

  // 4. Overlapping attempts by Alice in OTHER rooms are rejected with 409
  for (const [targetLab, startTime, endTime] of [
    [analyticsLab, '09:00', '10:00'],
    [secondLab, '08:00', '10:00'],
    [laboratory, '09:30', '10:30'],
    [laboratory, '12:30', '14:30'],
  ]) {
    const conflictResp = await reserve(alice, {
      laboratory: targetLab,
      date: multiRoomDate,
      deskId: 'D6',
      desk: undefined,
      startTime,
      endTime,
    });
    assert.equal(conflictResp.status, 409, `${targetLab} ${startTime}-${endTime}`);
    assert.match((await conflictResp.json()).error.message, /already have an overlapping reservation/i);
  }

  // 5. Same-user different-device / uppercase email login is STILL blocked across rooms
  const aliceOtherSession = {
    id: 'alice-second-oidc-sub',
    name: 'Alice Popescu',
    email: 'ALICE.POPESCU@UTCLUJ.RO',
  };
  const crossSessionConflict = await reserve(aliceOtherSession, {
    laboratory,
    date: multiRoomDate,
    deskId: 'D7',
    desk: undefined,
    startTime: '08:30',
    endTime: '09:30',
  });
  assert.equal(crossSessionConflict.status, 409);
  assert.match(
    (await crossSessionConflict.json()).error.message,
    /overlapping reservation in Room L201.*Desk D1 \(08:00–10:00\)/i,
  );

  // 6. Overlapping attempt by Alice on ANOTHER desk in the SAME room is also rejected with 409
  const sameRoomOtherDesk = await reserve(alice, {
    laboratory: sharedRoomLabA,
    date: multiRoomDate,
    deskId: 'D8',
    desk: undefined,
    startTime: '08:30',
    endTime: '09:30',
  });
  assert.equal(sameRoomOtherDesk.status, 409);
  assert.match(
    (await sameRoomOtherDesk.json()).error.message,
    /overlapping reservation in this room on Desk D1 \(08:00–10:00\)/i,
  );

  // 7. Another colleague (Bob) CAN book D1 in analyticsLab at 08:00–10:00 while Alice is in L201
  const bobOtherRoom = await createBooking(bob, {
    laboratory: analyticsLab,
    date: multiRoomDate,
    deskId: 'D1',
    desk: undefined,
    startTime: '08:00',
    endTime: '10:00',
  });
  assert.equal(bobOtherRoom.deskId, 'D1');

  // 8. GET schedule for `laboratory` exposes Alice's `myOtherReservations` (3 bookings across L201, L305, secondLab),
  //    while Bob only sees his own 1 booking in L305!
  const [aliceView, bobView] = await Promise.all([
    schedule(alice, { laboratory, date: multiRoomDate }).then((r) => r.json()),
    schedule(bob, { laboratory, date: multiRoomDate }).then((r) => r.json()),
  ]);
  assert.equal(aliceView.myOtherReservations.length, 3);
  assert.deepEqual(
    aliceView.myOtherReservations.map((r) => `${r.deskId}:${r.startTime}-${r.endTime}`),
    ['D1:08:00-10:00', 'D2:10:00-13:00', 'D4:14:00-17:00'],
  );
  assert.equal('userEmail' in aliceView.myOtherReservations[0], false);
  assert.equal('userObjectId' in aliceView.myOtherReservations[0], false);
  assert.equal(bobView.myOtherReservations.length, 1);
  assert.equal(bobView.myOtherReservations[0].id, bobOtherRoom.id);

  // 9. Canceling Alice's 08:00–10:00 booking in Room L201 frees her to book 09:00–10:00 in `laboratory`
  assert.equal((await cancel(alice, morningRoom1.id)).status, 204);
  const rebookedInOtherRoom = await createBooking(alice, {
    laboratory,
    date: multiRoomDate,
    deskId: 'D6',
    desk: undefined,
    startTime: '09:00',
    endTime: '10:00',
  });
  assert.equal(rebookedInOtherRoom.deskId, 'D6');

  // 10. Concurrent cross-room race condition: Alice fires 8 simultaneous overlapping POSTs across 4 different rooms
  const crossRaceDate = futureDate(17);
  const targetLabs = [laboratory, secondLab, sharedRoomLabA, analyticsLab];
  const raceResponses = await Promise.all(
    Array.from({ length: 8 }, (_, idx) =>
      reserve(alice, {
        laboratory: targetLabs[idx % targetLabs.length],
        date: crossRaceDate,
        deskId: `D${(idx % 6) + 1}`,
        desk: undefined,
        startTime: '09:00',
        endTime: '11:00',
      }),
    ),
  );
  assert.equal(raceResponses.filter((r) => r.status === 201).length, 1);
  assert.equal(raceResponses.filter((r) => r.status === 409).length, 7);
});

test('GET /colleague-search finds colleagues by name (including diacritics) or email across multiple laboratories without exposing private emails', async () => {
  const cDay1 = '2028-02-10';
  const cDay2 = '2028-02-11';
  const cDayEnd = '2028-02-16';

  // Invalid date ranges return 400
  assert.equal(
    (await searchColleagues(alice, { q: 'bob', startDate: cDayEnd, endDate: cDay1 })).status,
    400,
  );
  assert.equal(
    (
      await searchColleagues(alice, {
        q: 'bob',
        startDate: '2028-01-01',
        endDate: '2028-04-15',
      })
    ).status,
    400,
  );

  // Bob books D2 in analyticsLab (L305) on cDay1 and D8 in sharedRoomLabA (L201) on cDay2
  await createBooking(bob, {
    laboratory: analyticsLab,
    date: cDay1,
    deskId: 'D2',
    desk: undefined,
    startTime: '09:00',
    endTime: '14:00',
  });
  await createBooking(bob, {
    laboratory: sharedRoomLabA,
    date: cDay2,
    deskId: 'D8',
    desk: undefined,
    startTime: '13:00',
    endTime: '18:00',
  });

  // OIDC-only colleague with Romanian diacritics (not in Strapi `people` table) books D4 in secondLab
  const stefanita = {
    id: 'stefanita-oid',
    name: 'Ștefăniță Coleșa',
    email: 'stefanita.colesa@utcluj.ro',
  };
  const visitorBooking = await createBooking(stefanita, {
    laboratory: secondLab,
    date: cDay1,
    deskId: 'D4',
    desk: undefined,
    startTime: '10:00',
    endTime: '16:00',
  });
  assert.equal(visitorBooking.bookedBy, 'Ștefăniță Coleșa');
  assert.equal(visitorBooking.avatarUrl, null);
  assert.equal(visitorBooking.personSlug, null);

  const visitorDbRow = await app.db.query(reservationUid).findOne({
    where: { documentId: visitorBooking.id },
    populate: { desk: true, person: true },
  });
  assert.equal(visitorDbRow.person, null);
  assert.equal(visitorDbRow.guestName, 'Ștefăniță Coleșa');
  assert.equal(visitorDbRow.userEmail, 'stefanita.colesa@utcluj.ro');
  const nonExistentPerson = await app.db.query(personUid).findOne({
    where: { email: 'stefanita.colesa@utcluj.ro' },
  });
  assert.equal(nonExistentPerson, null, 'OIDC visitor must not pollute public people directory');

  // 1) Search Bob by email (case-insensitive) from regular researcher Alice
  const byEmailResp = await searchColleagues(
    alice,
    { q: 'BOB.IONESCU@UTCLUJ.RO', startDate: cDay1, endDate: cDayEnd },
    scheduleOnlyKey,
  );
  assert.equal(byEmailResp.status, 200);
  const byEmail = await byEmailResp.json();
  assert.ok(byEmail.selectedColleague);
  assert.equal(byEmail.selectedColleague.name, 'Bob Ionescu');
  assert.equal(byEmail.selectedColleague.personSlug, 'bob-ionescu');
  assert.equal(
    byEmail.selectedColleague.avatarUrl,
    'http://127.0.0.1:1337/uploads/small_bob_portrait.jpg',
  );
  assert.equal(byEmail.selectedColleague.bookingCount, 2);
  assert.equal(byEmail.selectedColleague.activeDays, 2);
  assert.equal(byEmail.selectedColleague.totalHours, 10);
  assert.equal('email' in byEmail.selectedColleague, false);
  assert.equal(byEmail.days.length, 2);
  assert.equal(byEmail.days[0].date, cDay1);
  assert.equal(byEmail.days[0].bookings[0].deskId, 'D2');
  assert.equal(byEmail.days[0].bookings[0].roomNumber, 'L305');
  assert.equal(byEmail.days[0].bookings[0].laboratorySlug, analyticsLab);
  assert.equal(byEmail.days[0].bookings[0].startTime, '09:00');
  assert.equal(byEmail.days[0].bookings[0].endTime, '14:00');
  assert.equal(byEmail.days[1].date, cDay2);
  assert.equal(byEmail.days[1].bookings[0].deskId, 'D8');
  assert.equal(byEmail.days[1].bookings[0].roomNumber, 'L201');

  // 2) Search Ștefăniță Coleșa using plain ASCII without diacritics ('stefanita colesa')
  const byDiacriticNameResp = await searchColleagues(alice, {
    q: 'stefanita colesa',
    startDate: cDay1,
    endDate: cDayEnd,
  });
  assert.equal(byDiacriticNameResp.status, 200);
  const byDiacriticName = await byDiacriticNameResp.json();
  assert.ok(byDiacriticName.selectedColleague);
  assert.equal(byDiacriticName.selectedColleague.name, 'Ștefăniță Coleșa');
  assert.equal(byDiacriticName.days.length, 1);
  assert.equal(byDiacriticName.days[0].bookings[0].deskId, 'D4');
  assert.equal(byDiacriticName.days[0].bookings[0].laboratorySlug, secondLab);
  assert.equal(byDiacriticName.days[0].bookings[0].hours, 6);

  // 3) Room-scoped search (`laboratory` param): only returns bookings in THAT room and hides colleagues booked only in other rooms
  const bobInL305Resp = await searchColleagues(alice, {
    laboratory: analyticsLab,
    q: 'bob',
    startDate: cDay1,
    endDate: cDayEnd,
  });
  assert.equal(bobInL305Resp.status, 200);
  const bobInL305 = await bobInL305Resp.json();
  assert.ok(bobInL305.selectedColleague);
  assert.equal(bobInL305.selectedColleague.name, 'Bob Ionescu');
  assert.equal(bobInL305.selectedColleague.bookingCount, 1);
  assert.equal(bobInL305.days.length, 1);
  assert.equal(bobInL305.days[0].date, cDay1);
  assert.equal(bobInL305.days[0].bookings[0].roomNumber, 'L305');

  // Ștefăniță booked `secondLab` on cDay1, NOT `analyticsLab` (L305) -> must NOT appear in L305 search!
  const stefanitaInL305Resp = await searchColleagues(alice, {
    laboratory: analyticsLab,
    q: 'stefanita colesa',
    startDate: cDay1,
    endDate: cDayEnd,
  });
  assert.equal(stefanitaInL305Resp.status, 200);
  const stefanitaInL305 = await stefanitaInL305Resp.json();
  assert.deepEqual(stefanitaInL305.matches, []);
  assert.equal(stefanitaInL305.selectedColleague, null);
  assert.deepEqual(stefanitaInL305.days, []);

  // 4) Case-insensitive / trimmed lowercase email matching between signed-in user and Strapi Person
  await seedPublishedPerson({
    firstName: 'Alexandru',
    lastName: 'Ionescu',
    email: '  Alexandru.Ionescu@EXAMPLE.TEST ',
    slug: 'alexandru-ionescu',
    imageName: 'alexandru_portrait',
  });
  const uppercaseLoginActor = {
    id: 'oidc-alexandru-sub',
    name: 'Dev User',
    email: 'ALEXANDRU.IONESCU@example.test',
  };
  const lcDay = '2027-12-28';
  const createdByUppercaseLogin = await createBooking(uppercaseLoginActor, {
    laboratory: analyticsLab,
    date: lcDay,
    deskId: 'D7',
    desk: undefined,
    startTime: '09:00',
    endTime: '17:00',
  });
  assert.equal(createdByUppercaseLogin.bookedBy, 'Alexandru Ionescu');
  assert.equal(createdByUppercaseLogin.personSlug, 'alexandru-ionescu');
  assert.equal(
    createdByUppercaseLogin.avatarUrl,
    'http://127.0.0.1:1337/uploads/small_alexandru_portrait.jpg',
  );
  assert.equal(createdByUppercaseLogin.mine, true);

  const lcSchedule = await (
    await schedule(
      { ...uppercaseLoginActor, email: 'alexandru.ionescu@EXAMPLE.TEST' },
      { laboratory: analyticsLab, date: lcDay },
    )
  ).json();
  assert.equal(lcSchedule.viewer.name, 'Alexandru Ionescu');
  assert.equal(lcSchedule.viewer.email, 'alexandru.ionescu@example.test');
  assert.equal(
    lcSchedule.viewer.avatarUrl,
    'http://127.0.0.1:1337/uploads/small_alexandru_portrait.jpg',
  );
  assert.equal(lcSchedule.reservations[0].bookedBy, 'Alexandru Ionescu');
  assert.equal(lcSchedule.reservations[0].mine, true);

  // 5) Unlisted user (not in Strapi People) with generic "Dev User" session name derives human name from email
  const unlistedDevActor = {
    id: 'dev:mihai.visitor@example.test',
    name: 'Dev User',
    givenName: 'Dev',
    familyName: 'User',
    email: 'mihai.visitor@example.test',
  };
  const createdByUnlistedDev = await createBooking(unlistedDevActor, {
    laboratory: analyticsLab,
    date: lcDay,
    deskId: 'D8',
    desk: undefined,
    startTime: '10:00',
    endTime: '12:00',
  });
  assert.equal(createdByUnlistedDev.bookedBy, 'Mihai Visitor');
  assert.equal(createdByUnlistedDev.avatarUrl, null);
  const unlistedSched = await (
    await schedule(unlistedDevActor, { laboratory: analyticsLab, date: lcDay })
  ).json();
  assert.equal(unlistedSched.viewer.name, 'Mihai Visitor');
});

test('Laboratory Desk Role (public.lab_desk_roles) grants room-scoped or global desk_admin permissions via Strapi Admin while unlisted users remain Standard Users', async () => {
  const origin = new URL(endpoint).origin;
  const labDeskRoleUid = 'api::lab-desk-role.lab-desk-role';
  const roleTestDay = futureDate(22);

  // 1. Direct unauthenticated / non-admin `strapi.documents` mutation on `lab-desk-role` is blocked
  await assert.rejects(
    () =>
      app.documents(labDeskRoleUid).create({
        data: { role: 'desk_admin', allLaboratories: true, userEmail: bob.email },
      }),
    (err) => err && err.name === 'ForbiddenError',
  );

  // Authenticate as Strapi Super Admin (just as in Strapi Admin Content Manager UI)
  await app.admin.services.role.createRolesIfNoneExist();
  const superAdminRole = await app.admin.services.role.getSuperAdmin();
  await app.admin.services.user.create({
    email: 'cm-test-admin@airi.utcluj.ro',
    firstname: 'CM',
    lastname: 'Admin',
    password: 'Password123!',
    registrationToken: null,
    isActive: true,
    roles: [superAdminRole.id],
  });
  const loginRes = await fetch(`${origin}/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'cm-test-admin@airi.utcluj.ro',
      password: 'Password123!',
    }),
  });
  assert.equal(loginRes.status, 200);
  const adminJwt = (await loginRes.json()).data.token;
  const adminHeaders = {
    Authorization: `Bearer ${adminJwt}`,
    'Content-Type': 'application/json',
  };

  // 2. Baseline: Bob is not in `lab_desk_roles` -> implicit Standard User in both labs
  const bobBaselineLab1 = await (await schedule(bob, { laboratory, date: roleTestDay })).json();
  const bobBaselineLab2 = await (await schedule(bob, { laboratory: secondLab, date: roleTestDay })).json();
  assert.equal(bobBaselineLab1.viewer.canManageDesks, false);
  assert.equal(bobBaselineLab2.viewer.canManageDesks, false);

  const aliceBookingLab1 = await createBooking(alice, {
    laboratory,
    date: roleTestDay,
    desk: 3,
    startTime: '09:00',
    endTime: '11:00',
  });
  // As Standard User, Bob cannot cancel Alice's booking
  assert.equal((await cancel(bob, aliceBookingLab1.id)).status, 404);

  // 3. Strapi Admin assigns Bob (`person` relation) as `desk_admin` for `laboratory` ONLY (`allLaboratories: false`)
  const bobPersonRow = await app.db.query(personUid).findOne({
    where: { slug: 'bob-ionescu', publishedAt: { $notNull: true } },
  });
  const lab1Row = await app.db.query(laboratoryUid).findOne({
    where: { slug: laboratory, publishedAt: { $notNull: true } },
  });
  assert.ok(bobPersonRow && lab1Row);

  const createRoleRes = await fetch(
    `${origin}/content-manager/collection-types/${labDeskRoleUid}`,
    {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        person: { connect: [{ id: bobPersonRow.id, documentId: bobPersonRow.documentId }] },
        role: 'desk_admin',
        allLaboratories: false,
        laboratories: { connect: [{ id: lab1Row.id, documentId: lab1Row.documentId }] },
      }),
    },
  );
  assert.equal(createRoleRes.status, 201);
  const createdRoleBody = await createRoleRes.json();
  const roleDocId = createdRoleBody?.data?.documentId || createdRoleBody?.documentId;
  assert.ok(roleDocId);

  // Verify Bob is now `canManageDesks: true` in `laboratory` (can view Room Analytics & cancel Alice's booking),
  // while remaining a Standard User (`canManageDesks: false`) in `secondLab`!
  const bobRoomScopedLab1 = await (await schedule(bob, { laboratory, date: roleTestDay })).json();
  const bobRoomScopedLab2 = await (await schedule(bob, { laboratory: secondLab, date: roleTestDay })).json();
  assert.equal(bobRoomScopedLab1.viewer.canManageDesks, true);
  assert.equal(bobRoomScopedLab2.viewer.canManageDesks, false);

  const bobLab1Analytics = await (
    await fetchAnalytics(bob, {
      laboratory,
      startDate: roleTestDay,
      endDate: roleTestDay,
      windowHours: '4',
    })
  ).json();
  assert.equal(bobLab1Analytics.canManageDesks, true);
  assert.ok(bobLab1Analytics.deskAnalytics.length > 0);

  const bobLab2Analytics = await (
    await fetchAnalytics(bob, {
      laboratory: secondLab,
      startDate: roleTestDay,
      endDate: roleTestDay,
      windowHours: '4',
    })
  ).json();
  assert.equal(bobLab2Analytics.canManageDesks, false);
  assert.deepEqual(bobLab2Analytics.deskAnalytics, []);

  // Bob can cancel Alice's booking in `laboratory`
  assert.equal((await cancel(bob, aliceBookingLab1.id)).status, 204);

  // 4. Strapi Admin upgrades Bob's role entry to `allLaboratories: true` (Global Admin across all rooms)
  const updateGlobalRes = await fetch(
    `${origin}/content-manager/collection-types/${labDeskRoleUid}/${roleDocId}`,
    {
      method: 'PUT',
      headers: adminHeaders,
      body: JSON.stringify({
        role: 'desk_admin',
        allLaboratories: true,
      }),
    },
  );
  assert.equal(updateGlobalRes.status, 200);

  const bobGlobalLab2 = await (await schedule(bob, { laboratory: secondLab, date: roleTestDay })).json();
  const bobGlobalAnalyticsLab = await (
    await schedule(bob, { laboratory: analyticsLab, date: roleTestDay })
  ).json();
  assert.equal(bobGlobalLab2.viewer.canManageDesks, true);
  assert.equal(bobGlobalAnalyticsLab.viewer.canManageDesks, true);

  // 5. Deleting Bob's row in Strapi Admin immediately reverts Bob back to an implicit Standard User
  const deleteRoleRes = await fetch(
    `${origin}/content-manager/collection-types/${labDeskRoleUid}/${roleDocId}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminJwt}` },
    },
  );
  assert.equal(deleteRoleRes.status, 200);

  const bobRevertedLab1 = await (await schedule(bob, { laboratory, date: roleTestDay })).json();
  const bobRevertedLab2 = await (await schedule(bob, { laboratory: secondLab, date: roleTestDay })).json();
  assert.equal(bobRevertedLab1.viewer.canManageDesks, false);
  assert.equal(bobRevertedLab2.viewer.canManageDesks, false);

  // 6. Optional `userEmail` fallback works for an external IT admin account not in `public.people` (normalized lowercase)
  const externalAdmin = {
    id: 'ext-it-admin-sub',
    name: 'IT Support Admin',
    email: 'IT.Support@AIRI.UTCLUJ.RO',
  };
  const extRoleRes = await fetch(
    `${origin}/content-manager/collection-types/${labDeskRoleUid}`,
    {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        role: 'desk_admin',
        allLaboratories: false,
        userEmail: '  IT.SUPPORT@airi.utcluj.ro  ',
        laboratories: { connect: [{ id: lab1Row.id, documentId: lab1Row.documentId }] },
      }),
    },
  );
  assert.equal(extRoleRes.status, 201);
  const extRoleBody = await extRoleRes.json();
  const extRoleDocId = extRoleBody?.data?.documentId || extRoleBody?.documentId;

  const savedExtRole = await app.db.query(labDeskRoleUid).findOne({
    where: { documentId: extRoleDocId },
  });
  assert.equal(savedExtRole.userEmail, 'it.support@airi.utcluj.ro');

  const extInLab1 = await (await schedule(externalAdmin, { laboratory, date: roleTestDay })).json();
  const extInLab2 = await (
    await schedule(externalAdmin, { laboratory: secondLab, date: roleTestDay })
  ).json();
  assert.equal(extInLab1.viewer.canManageDesks, true);
  assert.equal(extInLab2.viewer.canManageDesks, false);
});

test('Outlook / Teams .ics calendar invite supports calendarInviteMode (default_on, opt_in, disabled), WORKINGELSEWHERE + TRANSPARENT + RSVP=FALSE without VALARM, and sends CANCEL on deletion', async (t) => {
  const sentEmails = [];
  const emailService = app.plugin('email').service('email');
  t.mock.method(emailService, 'send', async (mailOptions) => {
    sentEmails.push(mailOptions);
    return { accepted: [mailOptions.to] };
  });

  const inviteDay = '2028-04-12';
  const analyticsLabRow = await app.db.query(laboratoryUid).findOne({
    where: { slug: analyticsLab, publishedAt: { $notNull: true } },
  });
  await app.db.query(laboratoryUid).update({
    where: { id: analyticsLabRow.id },
    data: {
      calendarInviteMode: 'opt_in',
    },
  });

  const optInSchedule = await (await schedule(alice, { laboratory: analyticsLab, date: inviteDay })).json();
  assert.equal(optInSchedule.room.calendarInviteMode, 'opt_in');

  // 1. Booking with sendCalendarInvite: true dispatches user-only METHOD:REQUEST .ics (zero room mailboxes, zero VALARM)
  const createRes = await reserve(alice, {
    laboratory: analyticsLab,
    date: inviteDay,
    deskId: 'D9',
    desk: undefined,
    startTime: '09:30',
    endTime: '15:30',
    sendCalendarInvite: true,
  });
  assert.equal(createRes.status, 201);
  const createdBody = await createRes.json();
  assert.equal(createdBody.calendarInviteSent, true);

  const dbRow = await app.db.query(reservationUid).findOne({
    where: { documentId: createdBody.reservation.id },
  });
  assert.equal(dbRow.calendarInviteSent, true);

  assert.equal(sentEmails.length, 1);
  const reqMail = sentEmails[0];
  assert.equal(reqMail.to, 'alice.popescu@utcluj.ro');
  assert.equal(reqMail.subject, 'AIRi Working Hours, Analytics Desk Test Lab (Room L305), Desk D9');
  assert.equal(reqMail.icalEvent.method, 'REQUEST');

  // Unfold RFC 5545 folded lines (\r\n + single space) to assert full ICS properties cleanly
  const unfoldedRequestIcs = reqMail.icalEvent.content.replace(/\r\n /g, '');
  assert.match(unfoldedRequestIcs, /METHOD:REQUEST\r\n/);
  assert.doesNotMatch(unfoldedRequestIcs, /VALARM/i, 'Must not contain annoying VALARM popup reminders');
  assert.doesNotMatch(unfoldedRequestIcs, /CUTYPE=RESOURCE/i, 'Must not require any extra room mailbox');
  assert.doesNotMatch(unfoldedRequestIcs, /\r\nLOCATION:/i, 'Location must remain empty');
  assert.match(
    unfoldedRequestIcs,
    new RegExp(`UID:airi-desk-${createdBody.reservation.id}@airi\\.utcluj\\.ro\\r\\n`),
  );
  assert.match(
    unfoldedRequestIcs,
    /SUMMARY:AIRi Working Hours\\, Analytics Desk Test Lab \(Room L305\)\\, Desk D9\r\n/,
  );
  assert.match(unfoldedRequestIcs, /DTSTART;TZID=Europe\/Bucharest:20280412T093000\r\n/);
  assert.match(unfoldedRequestIcs, /DTEND;TZID=Europe\/Bucharest:20280412T153000\r\n/);
  assert.match(unfoldedRequestIcs, /STATUS:CONFIRMED\r\n/);
  assert.match(unfoldedRequestIcs, /TRANSP:TRANSPARENT\r\n/);
  assert.match(unfoldedRequestIcs, /X-MICROSOFT-CDO-BUSYSTATUS:WORKINGELSEWHERE\r\n/);
  assert.match(
    unfoldedRequestIcs,
    /ATTENDEE;CN="Alice Popescu";CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;RSVP=FALSE:mailto:alice\.popescu@utcluj\.ro\r\n/,
  );

  // 2. Canceling the booking automatically dispatches matching METHOD:CANCEL .ics
  const cancelRes = await cancel(alice, createdBody.reservation.id);
  assert.equal(cancelRes.status, 204);
  assert.equal(sentEmails.length, 2);

  const cancelMail = sentEmails[1];
  assert.equal(cancelMail.to, 'alice.popescu@utcluj.ro');
  assert.equal(cancelMail.icalEvent.method, 'CANCEL');
  const unfoldedCancelIcs = cancelMail.icalEvent.content.replace(/\r\n /g, '');
  assert.match(unfoldedCancelIcs, /METHOD:CANCEL\r\n/);
  assert.match(
    unfoldedCancelIcs,
    new RegExp(`UID:airi-desk-${createdBody.reservation.id}@airi\\.utcluj\\.ro\\r\\n`),
  );
  assert.match(unfoldedCancelIcs, /SEQUENCE:1\r\n/);
  assert.match(unfoldedCancelIcs, /STATUS:CANCELLED\r\n/);
  assert.match(unfoldedCancelIcs, /X-MICROSOFT-CDO-BUSYSTATUS:FREE\r\n/);

  // 3. Setting calendarInviteMode: 'disabled' suppresses invites even if client requests one
  await app.db.query(laboratoryUid).update({
    where: { id: analyticsLabRow.id },
    data: { calendarInviteMode: 'disabled' },
  });
  const disabledSchedule = await (await schedule(bob, { laboratory: analyticsLab, date: inviteDay })).json();
  assert.equal(disabledSchedule.room.calendarInviteMode, 'disabled');

  const suppressedRes = await reserve(bob, {
    laboratory: analyticsLab,
    date: inviteDay,
    deskId: 'D10',
    desk: undefined,
    startTime: '10:00',
    endTime: '12:00',
    sendCalendarInvite: true,
  });
  assert.equal(suppressedRes.status, 201);
  const suppressedBody = await suppressedRes.json();
  assert.equal('calendarInviteSent' in suppressedBody, false);
  assert.equal(sentEmails.length, 2);

  // 4. Setting calendarInviteMode: 'mandatory' exposes 'mandatory' and ALWAYS dispatches the invite even if sendCalendarInvite: false
  await app.db.query(laboratoryUid).update({
    where: { id: analyticsLabRow.id },
    data: { calendarInviteMode: 'mandatory' },
  });
  const mandatorySchedule = await (await schedule(bob, { laboratory: analyticsLab, date: inviteDay })).json();
  assert.equal(mandatorySchedule.room.calendarInviteMode, 'mandatory');

  const mandatoryRes = await reserve(bob, {
    laboratory: analyticsLab,
    date: inviteDay,
    deskId: 'D11',
    desk: undefined,
    startTime: '13:00',
    endTime: '15:00',
    sendCalendarInvite: false,
  });
  assert.equal(mandatoryRes.status, 201);
  const mandatoryBody = await mandatoryRes.json();
  assert.equal(mandatoryBody.calendarInviteSent, true);
  assert.equal(sentEmails.length, 3);
  assert.equal(sentEmails[2].to, 'bob.ionescu@utcluj.ro');

  // Restore calendarInviteMode to 'default_on'
  await app.db.query(laboratoryUid).update({
    where: { id: analyticsLabRow.id },
    data: { calendarInviteMode: 'default_on' },
  });
});

test('GET /occupancy defaults to Live Now in Europe/Bucharest, supports Date + Time In/Out windows, deduplicates shared rooms, and enforces room vs global RBAC', async (t) => {
  // Mock wall clock to 2028-05-10 08:15:00Z -> 11:15 Europe/Bucharest (EEST UTC+3)
  const occDay = '2028-05-10';
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2028-05-10T08:15:00Z') });

  // Seed bookings on occDay:
  // - analyticsLab (L305): Alice D1 09:00-17:00 (active at 11:15 live), Bob D2 14:00-18:00 (NOT active at 11:15 live, active in 09:00-17:00 window)
  // - sharedRoomLabA (L201): Clara D4 10:00-13:00 (active at 11:15 live)
  await createBooking(alice, {
    laboratory: analyticsLab,
    date: occDay,
    deskId: 'D1',
    desk: undefined,
    startTime: '09:00',
    endTime: '17:00',
  });
  await createBooking(bob, {
    laboratory: analyticsLab,
    date: occDay,
    deskId: 'D2',
    desk: undefined,
    startTime: '14:00',
    endTime: '18:00',
  });
  await createBooking(clara, {
    laboratory: sharedRoomLabA,
    date: occDay,
    deskId: 'D4',
    desk: undefined,
    startTime: '10:00',
    endTime: '13:00',
  });

  // 1. Standard user Alice gets 403 Forbidden on /occupancy and { allowed: false } on checkOnly=1
  const aliceCheck = await (await fetchOccupancy(alice, { checkOnly: '1' })).json();
  assert.deepEqual(aliceCheck, {
    allowed: false,
    isGlobalAdmin: false,
    totalLaboratories: 0,
  });
  assert.equal((await fetchOccupancy(alice)).status, 403);

  // 2. Room-scoped coordinator Clara sees ONLY her 2 coordinated labs (laboratory & analyticsLab), NOT L201 or secondLab
  const claraLiveResp = await fetchOccupancy(clara);
  assert.equal(claraLiveResp.status, 200);
  const claraLive = await claraLiveResp.json();
  assert.equal(claraLive.summary.mode, 'live');
  assert.equal(claraLive.summary.isGlobalAdmin, false);
  assert.equal(claraLive.summary.effectiveDate, occDay);
  assert.equal(claraLive.summary.effectiveStartTime, '11:15');
  assert.deepEqual(
    claraLive.laboratories.map((l) => l.laboratorySlug).sort(),
    [analyticsLab, laboratory].sort(),
  );
  const claraL305Live = claraLive.laboratories.find((l) => l.laboratorySlug === analyticsLab);
  assert.equal(claraL305Live.bookableDesks, 12);
  assert.equal(claraL305Live.occupiedDesks, 1); // Only Alice is present at 11:15!
  assert.equal(claraL305Live.availableDesks, 11);
  assert.equal(claraL305Live.occupants.length, 1);
  assert.equal(claraL305Live.occupants[0].bookedBy, 'Alice Popescu');
  assert.equal('email' in claraL305Live.occupants[0], false);
  assert.equal('userObjectId' in claraL305Live.occupants[0], false);

  // 3. Global Admin / Director (via Strapi Laboratory Desk Role allLaboratories=true) sees ALL published desk-enabled physical rooms (sharedRoomLabA & sharedRoomLabB deduplicated into 1 L201 room!)
  const director = {
    id: 'director-oid',
    name: 'Institute Director',
    email: 'director@airi.utcluj.ro',
  };
  await app.db.query('api::lab-desk-role.lab-desk-role').create({
    data: {
      role: 'desk_admin',
      allLaboratories: true,
      userEmail: director.email,
    },
  });
  const directorLiveResp = await fetchOccupancy(director);
  assert.equal(directorLiveResp.status, 200);
  const directorLive = await directorLiveResp.json();
  assert.equal(directorLive.summary.mode, 'live');
  assert.equal(directorLive.summary.isGlobalAdmin, true);
  assert.equal(directorLive.summary.totalOccupiedDesks, 2); // Alice in L305 + Clara in L201 at 11:15
  const l201Rooms = directorLive.laboratories.filter((l) => l.roomKey === 'L201');
  assert.equal(l201Rooms.length, 1, 'Shared physical room L201 must appear once');
  assert.equal(l201Rooms[0].occupiedDesks, 1);
  assert.equal(l201Rooms[0].availableDesks, 11);

  // 4. Custom Date + Time In + Time Out window mode (09:00-17:00 includes BOTH Alice and Bob in L305 -> Occupied: 2 / 12, Available: 10 / 12)
  const directorWindowResp = await fetchOccupancy(director, {
    mode: 'window',
    date: occDay,
    startTime: '09:00',
    endTime: '17:00',
  });
  assert.equal(directorWindowResp.status, 200);
  const directorWindow = await directorWindowResp.json();
  assert.equal(directorWindow.summary.mode, 'window');
  assert.equal(directorWindow.summary.effectiveDate, occDay);
  assert.equal(directorWindow.summary.effectiveStartTime, '09:00');
  assert.equal(directorWindow.summary.effectiveEndTime, '17:00');
  assert.equal(directorWindow.summary.totalOccupiedDesks, 3); // Alice + Bob in L305, Clara in L201

  const l305Window = directorWindow.laboratories.find((l) => l.laboratorySlug === analyticsLab);
  assert.equal(l305Window.occupiedDesks, 2);
  assert.equal(l305Window.availableDesks, 10);
  assert.equal(l305Window.occupants.length, 2);
  assert.equal(l305Window.halfHourSlots.length, 28);

  // Validation guard on invalid window times
  assert.equal(
    (
      await fetchOccupancy(director, {
        mode: 'window',
        date: occDay,
        startTime: '16:00',
        endTime: '10:00',
      })
    ).status,
    400,
  );
});

test('localized en re-publish preserves deskReservationsEnabled authority, Person re-publish keeps reservation person FK linked, and name-sharing OIDC guests are not merged into directory People', async () => {
  const auditDay = '2028-06-15';
  const labs = app.documents(laboratoryUid);
  const peopleDocs = app.documents(personUid);

  // 1. Create localized Lab in 'en' + 'ro', then re-publish 'en' (giving 'en' a higher DB id than 'ro')
  //    and disable deskReservationsEnabled on 'en': bookings MUST be blocked (404), not served from stale 'ro'!
  const createdEnLab = await labs.create({
    locale: 'en',
    status: 'published',
    data: {
      title: 'Audit Localized Lab EN',
      roomNumber: 'L909',
      deskReservationsEnabled: true,
    },
  });
  await labs.update({
    documentId: createdEnLab.documentId,
    locale: 'ro',
    status: 'published',
    data: {
      title: 'Laborator Audit RO',
      roomNumber: 'L909',
      deskReservationsEnabled: true,
    },
  });
  const disabledEnLab = await labs.update({
    documentId: createdEnLab.documentId,
    locale: 'en',
    status: 'published',
    data: {
      title: 'Audit Localized Lab EN',
      roomNumber: 'L909',
      deskReservationsEnabled: false,
    },
  });

  const disabledCheck = await schedule(alice, {
    laboratory: disabledEnLab.slug,
    date: auditDay,
  });
  assert.equal(disabledCheck.status, 404, 'Canonical en deskReservationsEnabled=false must take effect after en re-publish');
  assert.match((await disabledCheck.json()).error.message, /not enabled/i);

  // Re-enable on 'en' and verify title is canonical 'en' (even though 'en' now has a higher DB row id than 'ro')
  const reEnabledEnLab = await labs.update({
    documentId: createdEnLab.documentId,
    locale: 'en',
    status: 'published',
    data: {
      title: 'Audit Localized Lab EN',
      roomNumber: 'L909',
      deskReservationsEnabled: true,
    },
  });
  const activeCheck = await schedule(alice, {
    laboratory: reEnabledEnLab.slug,
    date: auditDay,
  });
  assert.equal(activeCheck.status, 200);
  const activeBody = await activeCheck.json();
  assert.equal(activeBody.room.laboratoryTitle, 'Audit Localized Lab EN');

  // 2. Book as Alice (who matches published Person 'Alice Popescu'), re-publish Alice's Person document,
  //    and verify her reservation's `person` FK relation is automatically preserved/re-linked!
  const aliceAuditBooking = await createBooking(alice, {
    laboratory: reEnabledEnLab.slug,
    date: auditDay,
    deskId: 'D1',
    desk: undefined,
    startTime: '09:00',
    endTime: '12:00',
  });
  assert.ok(alicePersonDocId);
  await peopleDocs.publish({ documentId: alicePersonDocId });

  const afterPersonRepublish = await app.db.query(reservationUid).findOne({
    where: { documentId: aliceAuditBooking.id },
    populate: { person: true },
  });
  assert.ok(afterPersonRepublish?.person, 'Reservation person FK must remain linked after Person re-publish');
  assert.equal(afterPersonRepublish.person.email.toLowerCase(), alice.email.toLowerCase());

  // 3. An OIDC student/guest who shares display name 'Alice Popescu' with a DIFFERENT email must NOT be merged into Alice's colleague schedule!
  const studentSameName = {
    id: 'student-alice-oid',
    name: 'Alice Popescu',
    email: 'alice.popescu.student@student.utcluj.ro',
  };
  await createBooking(studentSameName, {
    laboratory: reEnabledEnLab.slug,
    date: auditDay,
    deskId: 'D2',
    desk: undefined,
    startTime: '13:00',
    endTime: '16:00',
  });

  const searchAlice = await (
    await searchColleagues(bob, {
      q: 'alice.popescu@utcluj.ro',
      startDate: auditDay,
      endDate: auditDay,
    })
  ).json();
  assert.equal(searchAlice.selectedColleague.personSlug, 'alice-popescu');
  assert.equal(searchAlice.selectedColleague.bookingCount, 1, 'Directory Alice must not absorb bookings of distinct-email namesake');
});
