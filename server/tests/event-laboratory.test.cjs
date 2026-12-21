const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const databaseFile = `.tmp/event-laboratory-test-${process.pid}-${randomBytes(6).toString('hex')}.db`;
const eventUid = 'api::event.event';
const laboratoryUid = 'api::laboratory.laboratory';
let app;
let sequence = 0;

before(async () => {
  // Always use a fresh local database, regardless of the developer's .env.
  Object.assign(process.env, {
    NODE_ENV: 'test',
    DATABASE_CLIENT: 'sqlite',
    DATABASE_FILENAME: databaseFile,
    HOST: '127.0.0.1',
    PUBLIC_STRAPI_URL: 'http://127.0.0.1:1337',
    STRAPI_ADMIN_URL: '/admin',
    DRAFT_NOTIFICATION_CRON_ENABLED: 'false',
    STRAPI_TELEMETRY_DISABLED: 'true',
  });
  for (const key of ['APP_KEYS', 'ADMIN_JWT_SECRET', 'API_TOKEN_SALT',
    'TRANSFER_TOKEN_SALT', 'ENCRYPTION_KEY', 'JWT_SECRET']) {
    process.env[key] = randomBytes(32).toString('hex');
  }
  fs.mkdirSync(path.join(root, '.tmp'), { recursive: true });
  const { compileStrapi, createStrapi } = require('@strapi/strapi');
  const context = await compileStrapi({ appDir: root });
  app = createStrapi(context);
  await app.load();
});

after(async () => {
  if (app) await app.destroy();
  for (const suffix of ['', '-wal', '-shm']) {
    fs.rmSync(path.join(root, databaseFile + suffix), { force: true });
  }
});

async function createLaboratory() {
  return app.documents(laboratoryUid).create({
    data: { title: `Event Test Laboratory ${++sequence}` },
    status: 'published',
    locale: 'en',
  });
}

function eventData(overrides = {}) {
  return {
    title: `Test Event ${++sequence}`,
    startDate: '2026-12-01T10:00:00.000Z',
    endDate: '2026-12-01T12:00:00.000Z',
    ...overrides,
  };
}

test('publishes an event linked to a laboratory and exposes it on the laboratory', async () => {
  const laboratory = await createLaboratory();
  const event = await app.documents(eventUid).create({
    data: { ...eventData(), relatedLaboratories: [laboratory.documentId] },
    locale: 'en',
    status: 'published',
    populate: ['relatedLaboratories'],
  });
  assert.ok(event.publishedAt);
  assert.deepEqual(
    event.relatedLaboratories.map((lab) => lab.documentId),
    [laboratory.documentId],
  );

  const lab = await app.documents(laboratoryUid).findOne({
    documentId: laboratory.documentId,
    locale: 'en',
    status: 'published',
    populate: ['events'],
  });
  assert.deepEqual(
    lab.events.map((item) => item.documentId),
    [event.documentId],
  );
});

test('publishes an event without a laboratory', async () => {
  const event = await app.documents(eventUid).create({
    data: eventData(),
    locale: 'en',
    status: 'published',
    populate: ['relatedLaboratories'],
  });
  assert.ok(event.publishedAt);
  assert.deepEqual(event.relatedLaboratories, []);
});

test('filters events by related laboratory slug', async () => {
  const laboratory = await createLaboratory();
  const otherLaboratory = await createLaboratory();

  const linked = await app.documents(eventUid).create({
    data: { ...eventData(), relatedLaboratories: [laboratory.documentId] },
    locale: 'en',
    status: 'published',
  });
  await app.documents(eventUid).create({
    data: eventData(),
    locale: 'en',
    status: 'published',
  });
  await app.documents(eventUid).create({
    data: { ...eventData(), relatedLaboratories: [otherLaboratory.documentId] },
    locale: 'en',
    status: 'published',
  });

  const results = await app.documents(eventUid).findMany({
    filters: { relatedLaboratories: { slug: { $eq: laboratory.slug } } },
    locale: 'en',
    status: 'published',
    populate: ['relatedLaboratories'],
  });

  assert.deepEqual(
    results.map((event) => event.documentId),
    [linked.documentId],
  );
});

test('removing the laboratory also clears the reverse relation', async () => {
  const laboratory = await createLaboratory();
  const event = await app.documents(eventUid).create({
    data: { ...eventData(), relatedLaboratories: [laboratory.documentId] },
    locale: 'en',
    status: 'published',
  });

  const updated = await app.documents(eventUid).update({
    documentId: event.documentId,
    locale: 'en',
    status: 'published',
    data: { relatedLaboratories: { set: [] } },
    populate: ['relatedLaboratories'],
  });
  assert.ok(updated.publishedAt);
  assert.deepEqual(updated.relatedLaboratories, []);

  const lab = await app.documents(laboratoryUid).findOne({
    documentId: laboratory.documentId,
    locale: 'en',
    status: 'published',
    populate: ['events'],
  });
  assert.deepEqual(lab.events, []);
});
