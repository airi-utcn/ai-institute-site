const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const path = require('node:path');
const { before, after, test } = require('node:test');

const root = path.resolve(__dirname, '..');
const databaseFile = `.tmp/project-director-${process.pid}-${randomBytes(6).toString('hex')}.db`;
const projectAlpha = 'projectalpha';
const projectBeta = 'projectbeta';
const project = 'api::project.project';
const result = 'api::result.result';
const team = 'api::team.team';
const password = 'Test-password-162!';
let app, origin, alphaToken, betaToken, unassignedToken, adminToken, alphaResult, betaResult, sharedResult, person;

async function request(method, route, token, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${origin}${route}`, { method, headers, body: JSON.stringify(body) });
  return { status: response.status, data: await response.json() };
}

function content(method, model, token, { suffix = '', body } = {}) {
  return request(method, `/content-manager/collection-types/${model}${suffix}`, token, body);
}

function check(response, status) {
  assert.equal(response.status, status, JSON.stringify(response.data));
  return response.data;
}

before(async () => {
  Object.assign(process.env, {
    NODE_ENV: 'test',
    DATABASE_CLIENT: 'sqlite',
    DATABASE_FILENAME: databaseFile,
    PUBLIC_STRAPI_URL: 'http://127.0.0.1:1337',
    STRAPI_ADMIN_URL: '/admin',
    STRAPI_TELEMETRY_DISABLED: 'true',
    DRAFT_NOTIFICATION_CRON_ENABLED: 'false',
    PROJECT_DIRECTOR_ASSIGNMENTS: JSON.stringify({ 1: [projectAlpha], 2: [projectBeta] }),
  });
  for (const key of ['APP_KEYS', 'ADMIN_JWT_SECRET', 'API_TOKEN_SALT', 'TRANSFER_TOKEN_SALT', 'ENCRYPTION_KEY', 'JWT_SECRET']) {
    process.env[key] = randomBytes(32).toString('hex');
  }
  await fs.mkdir(path.join(root, '.tmp'), { recursive: true });

  const { compileStrapi, createStrapi } = require('@strapi/strapi');
  app = createStrapi(await compileStrapi({ appDir: root }));
  await app.load();

  const roles = app.service('admin::role');
  const directorRole = await roles.findOne({ code: 'airi-project-director' });
  const adminRole = await roles.getSuperAdmin();
  const httpServer = app.server.listen(0, '127.0.0.1');
  await once(httpServer, 'listening');
  origin = `http://127.0.0.1:${httpServer.address().port}`;

  async function login(id, name, role) {
    const email = `${name}@example.test`;
    const account = await app.service('admin::user').create({
      firstname: name, lastname: 'Test', email, password, isActive: true, roles: [role.id],
    });
    assert.equal(account.id, id);
    const login = await request('POST', '/admin/login', undefined, { email, password });
    return check(login, 200).data.token;
  }

  alphaToken = await login(1, 'alpha', directorRole);
  betaToken = await login(2, 'beta', directorRole);
  unassignedToken = await login(3, 'unassigned', directorRole);
  adminToken = await login(4, 'admin', adminRole);

  await app.plugin('i18n').service('locales').create({ code: 'ro', name: 'Romanian (ro)' });
  for (const [documentId, title] of [[projectAlpha, 'Project Alpha'], [projectBeta, 'Project Beta']]) {
    await app.documents(project).create({ data: { documentId, title, startDate: '2026-01-01' }, status: 'published' });
  }
  await app.documents(project).update({
    documentId: projectAlpha, locale: 'ro', data: { title: 'Proiect Alpha', startDate: '2026-01-01' },
  });
  person = await app.documents('api::person.person').create({
    data: { firstName: 'Test', lastName: 'Member', socialLinks: [] },
  });
  const makeResult = (title, projects, status) => app.documents(result).create({
    data: { title, category: 'dataset', projects, createdBy: 4 }, status,
  });
  alphaResult = await makeResult('Alpha result', [projectAlpha]);
  betaResult = await makeResult('Beta result', [projectBeta]);
  sharedResult = await makeResult('Shared result', [projectBeta], 'published');
  await app.documents(result).update({
    documentId: sharedResult.documentId, data: { projects: [projectAlpha] },
  });
  for (const [status, expected] of [['draft', projectAlpha], ['published', projectBeta]]) {
    const version = await app.documents(result).findOne({
      documentId: sharedResult.documentId, populate: ['projects'], status,
    });
    assert.deepEqual(version.projects.map(({ documentId }) => documentId), [expected]);
  }
});

after(async () => {
  await app?.destroy();
  await fs.rm(path.join(root, databaseFile), { force: true });
});

test('a director can manage an assigned existing project and its members in Content Manager', async () => {
  const list = check(await content('GET', project, alphaToken), 200);
  assert.deepEqual(list.results.map(({ documentId }) => documentId), [projectAlpha]);
  const betaList = check(await content('GET', project, betaToken), 200);
  assert.deepEqual(betaList.results.map(({ documentId }) => documentId), [projectBeta]);
  assert.deepEqual(check(await content('GET', project, unassignedToken), 200).results, []);

  const projectUpdate = check(await content('PUT', project, alphaToken, {
    suffix: `/${projectAlpha}`,
    body: { individualContributors: [{ person: person.documentId, role: 'Researcher' }] },
  }), 200);
  assert.equal(projectUpdate.data.individualContributors[0].role, 'Researcher');
  check(await content('PUT', project, alphaToken, {
    suffix: `/${projectAlpha}`, body: { locale: 'ro', abstract: 'Descriere actualizată' },
  }), 200);
  check(await content('POST', project, alphaToken, {
    suffix: `/${projectAlpha}/actions/publish`, body: { locale: 'en' },
  }), 200);

  const alphaProject = await app.documents(project).findOne({ documentId: projectAlpha });
  const projectOptions = check(await request('GET', `/content-manager/relations/${team}/projects`, alphaToken), 200);
  assert.deepEqual(new Set(projectOptions.results.map(({ documentId }) => documentId)), new Set([projectAlpha]));
  const teamCreate = check(await content('POST', team, alphaToken, {
    body: {
      name: 'Alpha team',
      projects: { connect: [{ id: alphaProject.id, documentId: projectAlpha, locale: 'en' }] },
    },
  }), 201);
  const teamId = teamCreate.data.documentId;
  const teamUpdate = check(await content('PUT', team, alphaToken, {
    suffix: `/${teamId}`,
    body: { members: [{ person: person.documentId, role: 'Team Lead', isLead: true }] },
  }), 200);
  assert.equal(teamUpdate.data.members[0].role, 'Team Lead');
  check(await content('POST', team, alphaToken, { suffix: `/${teamId}/actions/publish`, body: {} }), 200);
  check(await content('GET', team, betaToken, { suffix: `/${teamId}` }), 403);
});

test('directors can publish assigned results and invalid changes are rolled back', async () => {
  check(await content('POST', result, alphaToken, {
    suffix: `/${alphaResult.documentId}/actions/publish`, body: { locale: 'en', description: 'Published by director' },
  }), 200);
  const published = await app.documents(result).findOne({ documentId: alphaResult.documentId, status: 'published' });
  assert.equal(published.description, 'Published by director');

  const created = check(await content('POST', result, alphaToken, {
    suffix: '/actions/publish',
    body: { title: 'New Alpha result', category: 'code', projects: { connect: [projectAlpha] } },
  }), 200);
  assert.ok(created.data.publishedAt);

  for (const projects of [[projectBeta], []]) {
    check(await content('PUT', result, alphaToken, {
      suffix: `/${alphaResult.documentId}`,
      body: { title: 'Rejected update', projects: { set: projects } },
    }), 403);
  }
  const saved = await app.documents(result).findOne({ documentId: alphaResult.documentId, populate: ['projects'] });
  assert.equal(saved.title, 'Alpha result');
  assert.deepEqual(saved.projects.map(({ documentId }) => documentId), [projectAlpha]);

  check(await content('POST', result, alphaToken, {
    body: { title: 'Rejected create', category: 'dataset', projects: { connect: [projectBeta] } },
  }), 403);
  assert.equal(await app.documents(result).count({ filters: { title: 'Rejected create' } }), 0);
  check(await content('POST', result, alphaToken, {
    suffix: '/actions/publish',
    body: { title: 'Rejected publish', category: 'dataset', projects: { connect: [projectBeta] } },
  }), 403);
  assert.equal(await app.db.query(result).count({ where: { title: 'Rejected publish' } }), 0);
});

test('reads and writes stay within assignments, including shared results and bulk actions', async () => {
  const list = check(await content('GET', result, alphaToken), 200);
  assert.ok(list.results.some(({ documentId }) => documentId === alphaResult.documentId));
  assert.ok(list.results.every(({ documentId }) => ![betaResult.documentId, sharedResult.documentId].includes(documentId)));
  for (const documentId of [betaResult.documentId, sharedResult.documentId]) {
    check(await content('GET', result, alphaToken, { suffix: `/${documentId}` }), 403);
    check(await content('PUT', result, alphaToken, { suffix: `/${documentId}`, body: { description: 'Denied' } }), 403);
    check(await content('POST', result, alphaToken, { suffix: `/${documentId}/actions/publish`, body: {} }), 403);
  }
  check(await content('PUT', project, alphaToken, { suffix: `/${projectBeta}`, body: { abstract: 'Denied' } }), 403);
  check(await content('PUT', 'api::person.person', alphaToken, {
    suffix: `/${person.documentId}`, body: { firstName: 'Denied' },
  }), 403);
  const validated = check(await content('POST', result, alphaToken, {
    suffix: '/actions/bulkFindForValidation', body: { documentIds: [alphaResult.documentId, betaResult.documentId] },
  }), 200);
  assert.deepEqual(validated.results.map(({ documentId }) => documentId), [alphaResult.documentId]);

  check(await content('PUT', project, adminToken, { suffix: `/${projectBeta}`, body: { abstract: 'Allowed' } }), 200);
});
