const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');

function loadTsModule(relativePath) {
  const source = fs.readFileSync(path.join(root, relativePath), 'utf8');
  const js = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const module = { exports: {} };
  new Function('exports', 'module', 'require', js)(module.exports, module, require);
  return module.exports;
}

const server = loadTsModule('src/api/person/email-list-route.ts');
const lists = loadTsModule('src/admin/email-lists/email-lists.ts');

const alice = {
  documentId: 'alice',
  name: 'Alice Researcher',
  email: 'alice@example.com',
  type: 'researcher',
  subtype: 'resident_researcher',
  department: { documentId: 'ai', name: 'AI' },
  teams: [{ documentId: 'alpha', name: 'Alpha team' }],
};
const bob = {
  documentId: 'bob',
  name: 'Bob Staff',
  email: 'bob@example.com',
  type: 'staff',
  subtype: null,
  department: null,
  teams: [],
};
const carol = {
  documentId: 'carol',
  name: 'Carol Student',
  email: null,
  type: 'student',
  subtype: 'university',
  department: { documentId: 'ai', name: 'AI' },
  teams: [
    { documentId: 'alpha', name: 'Alpha team' },
    { documentId: 'beta', name: 'Beta team' },
  ],
};

test('builds a compact payload from published Person and Team rows', () => {
  const payload = server.buildPeopleEmailPayload(
    [
      {
        documentId: 'alice',
        firstName: 'Alice',
        lastName: 'Researcher',
        email: ' alice@example.com ',
        type: 'researcher',
        type_researcher: 'resident_researcher',
        department: { documentId: 'ai', name: ' AI ' },
      },
      {
        documentId: 'carol',
        fullName: 'Carol Student',
        email: '   ',
        type: 'student',
        type_student: 'university',
      },
      { documentId: null, email: 'ignored@example.com' },
    ],
    [
      {
        documentId: 'alpha',
        name: 'Alpha team',
        members: [{ person: { documentId: 'alice' } }, { person: { documentId: 'carol' } }],
      },
      { documentId: 'beta', name: 'Beta team', members: [{ person: { documentId: 'carol' } }] },
    ],
    ['staff', 'researcher'],
    new Date('2026-01-02T03:04:05.000Z'),
  );

  assert.equal(payload.generatedAt, '2026-01-02T03:04:05.000Z');
  assert.equal(payload.people.length, 2);

  const aliceRow = payload.people.find((person) => person.documentId === 'alice');
  assert.equal(aliceRow.name, 'Alice Researcher');
  assert.equal(aliceRow.email, 'alice@example.com');
  assert.equal(aliceRow.subtype, 'resident_researcher');
  assert.equal(aliceRow.department.name, 'AI');
  assert.deepEqual(aliceRow.teams, [{ documentId: 'alpha', name: 'Alpha team' }]);

  const carolRow = payload.people.find((person) => person.documentId === 'carol');
  assert.equal(carolRow.email, null);
  assert.equal(carolRow.subtype, 'university');
  assert.equal(carolRow.department, null);
  assert.deepEqual(carolRow.teams.map((team) => team.documentId), ['alpha', 'beta']);

  assert.deepEqual(payload.options.types.sort(), ['researcher', 'staff', 'student']);
  assert.deepEqual(payload.options.departments, [{ documentId: 'ai', name: 'AI' }]);
  assert.deepEqual(payload.options.teams.map((team) => team.documentId), ['alpha', 'beta']);
});

test('filters people by type, department, team and search text', () => {
  const people = [alice, bob, carol];

  assert.deepEqual(
    lists.filterPeople(people, { types: ['researcher', 'student'], departmentId: lists.ALL, teamId: lists.ALL, query: '' }).map((person) => person.documentId),
    ['alice', 'carol'],
  );
  assert.deepEqual(
    lists.filterPeople(people, { types: [], departmentId: 'ai', teamId: lists.ALL, query: '' }).map((person) => person.documentId),
    ['alice', 'carol'],
  );
  assert.deepEqual(
    lists.filterPeople(people, { types: [], departmentId: lists.NONE, teamId: lists.ALL, query: '' }).map((person) => person.documentId),
    ['bob'],
  );
  assert.deepEqual(
    lists.filterPeople(people, { types: [], departmentId: lists.ALL, teamId: 'beta', query: '' }).map((person) => person.documentId),
    ['carol'],
  );
  assert.deepEqual(
    lists.filterPeople(people, { types: [], departmentId: lists.ALL, teamId: lists.NONE, query: '' }).map((person) => person.documentId),
    ['bob'],
  );
  assert.deepEqual(
    lists.filterPeople(people, { types: [], departmentId: lists.ALL, teamId: lists.ALL, query: 'BOB@' }).map((person) => person.documentId),
    ['bob'],
  );
});

test('groups by type, department, team and everyone', () => {
  const people = [alice, bob, carol];

  const byType = lists.groupPeople(people, 'type');
  assert.deepEqual(byType.map((group) => group.label), ['Staff', 'Researchers', 'Students & interns']);
  assert.deepEqual(byType.map((group) => group.people.length), [1, 1, 1]);

  const byDepartment = lists.groupPeople(people, 'department');
  assert.deepEqual(byDepartment.map((group) => group.label), ['AI', 'No department']);

  const byTeam = lists.groupPeople(people, 'team');
  assert.deepEqual(byTeam.map((group) => group.label), ['Alpha team', 'Beta team', 'No team']);
  assert.deepEqual(
    byTeam.map((group) => group.people.map((person) => person.documentId)),
    [['alice', 'carol'], ['carol'], ['bob']],
  );

  const everyone = lists.groupPeople(people, 'all');
  assert.equal(everyone.length, 1);
  assert.equal(everyone[0].label, 'Everyone');
  assert.equal(everyone[0].people.length, 3);

  assert.deepEqual(lists.groupPeople([], 'type'), []);
});

test('collects unique valid addresses and builds a BCC mailto link', () => {
  const people = [
    { ...alice, email: 'Alice@Example.com' },
    { ...bob, email: 'alice@example.com' },
    { ...carol, email: 'not-an-email' },
    { ...alice, documentId: 'dave', email: ' dave@example.com ' },
    { ...bob, documentId: 'empty', email: '   ' },
  ];

  assert.deepEqual(lists.emailAddresses(people), ['Alice@Example.com', 'dave@example.com']);
  assert.equal(lists.invalidEmailCount(people), 1);
  assert.equal(lists.missingEmailCount(people), 1);
  assert.equal(lists.copyableAddresses(['a@example.com', 'b@example.com']), 'a@example.com, b@example.com');
  assert.equal(
    lists.mailtoHref(['a@example.com', 'b@example.com']),
    'mailto:?bcc=a%40example.com,b%40example.com',
  );
  assert.equal(lists.mailtoHref([]), '');
  assert.equal(lists.mailtoHref(['a@example.com'], { bcc: false }), 'mailto:?to=a%40example.com');
  assert.equal(lists.mailtoMayBeTruncated('mailto:?bcc=short'), false);
  assert.equal(lists.mailtoMayBeTruncated(`mailto:?bcc=${'a'.repeat(lists.MAILTO_WARN_LENGTH)}`), true);
});

test('the endpoint refuses callers without People email permission', async () => {
  let queried = false;
  const strapi = {
    db: {
      query() {
        queried = true;
        return { findMany: async () => [] };
      },
    },
    contentType() {
      return null;
    },
  };
  const handler = server.createPeopleEmailListHandler(strapi);
  const ctx = {
    state: { userAbility: { can: () => false } },
    forbidden(message) {
      this.status = 403;
      this.body = { error: { message } };
    },
  };

  await handler(ctx);

  assert.equal(ctx.status, 403);
  assert.equal(queried, false);
});
