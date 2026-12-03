const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const databaseFile = `.tmp/visiting-researcher-test-${process.pid}-${randomBytes(6).toString('hex')}.db`;
const uid = 'api::person.person';
const visiting = { type: 'visiting', type_visiting: 'visiting_researcher' };
let app;
let people;
let portrait;

before(async () => {
  Object.assign(process.env, {
    NODE_ENV: 'test', DATABASE_CLIENT: 'sqlite', DATABASE_FILENAME: databaseFile,
    HOST: '127.0.0.1', PUBLIC_STRAPI_URL: 'http://127.0.0.1:1337', STRAPI_ADMIN_URL: '/admin',
    DRAFT_NOTIFICATION_CRON_ENABLED: 'false', STRAPI_TELEMETRY_DISABLED: 'true',
  });
  for (const key of ['APP_KEYS', 'ADMIN_JWT_SECRET', 'API_TOKEN_SALT', 'TRANSFER_TOKEN_SALT', 'ENCRYPTION_KEY', 'JWT_SECRET']) {
    process.env[key] = randomBytes(32).toString('hex');
  }
  fs.mkdirSync(path.join(root, '.tmp'), { recursive: true });
  const { compileStrapi, createStrapi } = require('@strapi/strapi');
  app = createStrapi(await compileStrapi({ appDir: root }));
  await app.load();
  people = app.documents(uid);
  portrait = await app.db.query('plugin::upload.file').create({
    data: {
      name: 'researcher.png', hash: 'researcher', ext: '.png', mime: 'image/png',
      size: 1, url: '/uploads/researcher.png', provider: 'local',
    },
  });
});

after(async () => {
  if (app) await app.destroy();
  for (const suffix of ['', '-wal', '-shm']) fs.rmSync(path.join(root, databaseFile + suffix), { force: true });
});

function createProfile(lastName, data, status = 'published') {
  return people.create({
    status,
    data: {
      firstName: 'Test',
      lastName,
      bio: 'Research profile.',
      portrait: portrait.id,
      socialLinks: [{ label: 'Email', url: 'mailto:profile@example.com', icon: 'mail' }],
      ...data,
    },
  });
}

function visitErrors(...fields) {
  return (error) => {
    assert.equal(error.name, 'ValidationError');
    assert.deepEqual(error.details.errors.map(({ path }) => path[0]), fields);
    return true;
  };
}

test('publishes resident, affiliated and industry researchers alongside existing categories', async () => {
  const categories = [
    ['Resident', 'researcher', 'type_researcher', 'resident_researcher'],
    ['Affiliated', 'researcher', 'type_researcher', 'affiliated_researcher'],
    ['Fellow', 'external', 'type_external', 'industrial_research_fellow'],
    ['Mentor', 'external', 'type_external', 'mentor'],
    ['Scholar', 'visiting', 'type_visiting', 'visiting_scholar'],
  ];
  for (const [lastName, type, field, subtype] of categories) {
    const profile = await createProfile(lastName, { type, [field]: subtype });
    assert.equal(profile[field], subtype);
    assert(profile.publishedAt);
  }
});

test('requires both dates before publishing a visiting researcher and accepts a one-day visit', async () => {
  const { documentId } = await createProfile('OneDayVisit', visiting, 'draft');
  await assert.rejects(() => people.publish({ documentId }), visitErrors('visitStartDate', 'visitEndDate'));
  assert.equal(await people.findOne({ documentId, status: 'published' }), null);

  await people.update({ documentId, data: { visitStartDate: '2026-12-10' } });
  await assert.rejects(() => people.publish({ documentId }), visitErrors('visitEndDate'));

  const published = await people.update({
    documentId, status: 'published', data: { visitEndDate: '2026-12-10' },
  });
  assert.equal(published.visitStartDate, '2026-12-10');
  assert.equal(published.visitEndDate, '2026-12-10');
});

test('rejects an inverted interval and retains the previous published profile after a failed publish', async () => {
  await assert.rejects(() => createProfile('Inverted', {
    ...visiting, visitStartDate: '2026-12-10', visitEndDate: '2026-12-09',
  }), visitErrors('visitEndDate'));

  const { documentId } = await createProfile('Retained', {
    ...visiting, visitStartDate: '2026-12-10', visitEndDate: '2026-12-15',
  });
  await people.update({ documentId, data: { visitEndDate: '2026-12-09' } });
  await assert.rejects(() => people.publish({ documentId }), visitErrors('visitEndDate'));
  const published = await people.findOne({ documentId, status: 'published' });
  assert.equal(published.visitEndDate, '2026-12-15');
});

test('can still read previously published visiting researchers without dates', async () => {
  const { documentId } = await createProfile('LegacyVisit', {
    ...visiting, visitStartDate: '2026-12-10', visitEndDate: '2026-12-15',
  });
  await app.db.query(uid).updateMany({
    where: { documentId }, data: { visitStartDate: null, visitEndDate: null },
  });
  const published = await people.findOne({ documentId, status: 'published' });
  assert.equal(published.type_visiting, 'visiting_researcher');
  assert.equal(published.visitStartDate, null);
  assert.equal(published.visitEndDate, null);
});
