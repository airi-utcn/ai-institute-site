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
  title: 'Associate Professor',
  department: { documentId: 'ai', name: 'AI' },
  teams: [{ documentId: 'alpha', name: 'Alpha team' }],
  projects: [{ documentId: 'proj-a', title: 'Alpha Project', role: 'Lead' }],
};
const bob = {
  documentId: 'bob',
  name: 'Bob Staff',
  email: 'bob@example.com',
  type: 'staff',
  subtype: null,
  title: null,
  department: null,
  teams: [],
  projects: [],
};
const carol = {
  documentId: 'carol',
  name: 'Carol Student',
  email: null,
  type: 'student',
  subtype: 'university',
  title: 'Student',
  department: { documentId: 'ai', name: 'AI' },
  teams: [
    { documentId: 'alpha', name: 'Alpha team' },
    { documentId: 'beta', name: 'Beta team' },
  ],
  projects: [
    { documentId: 'proj-a', title: 'Alpha Project', role: null },
    { documentId: 'proj-b', title: 'Beta Project', role: 'Researcher' },
  ],
};

function filters(overrides = {}) {
  return {
    types: [],
    subtypes: [],
    titles: [],
    departmentIds: [],
    teamIds: [],
    projectIds: [],
    emailStatuses: [],
    query: '',
    ...overrides,
  };
}

test('builds a compact payload from published Person, Team and Project rows', () => {
  const payload = server.buildPeopleEmailPayload(
    [
      {
        documentId: 'alice',
        firstName: 'Alice',
        lastName: 'Researcher',
        email: ' alice@example.com ',
        type: 'researcher',
        type_researcher: 'resident_researcher',
        title: 'Associate Professor',
        department: { documentId: 'ai', name: ' AI ' },
      },
      {
        documentId: 'carol',
        fullName: 'Carol Student',
        email: '   ',
        type: 'student',
        type_student: 'university',
        title: 'Student',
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
    [
      {
        documentId: 'proj-a',
        title: 'Alpha Project',
        locale: 'en',
        individualContributors: [
          { person: { documentId: 'alice' }, role: ' Lead ' },
          { person: { documentId: 'carol' }, role: null },
        ],
      },
      // The same project in another locale must not create a second option or
      // overwrite the English title.
      {
        documentId: 'proj-a',
        title: 'Proiect Alfa',
        locale: 'ro',
        individualContributors: [{ person: { documentId: 'alice' }, role: 'Lead' }],
      },
      {
        documentId: 'proj-b',
        title: 'Beta Project',
        locale: 'en',
        individualContributors: [{ person: { documentId: 'carol' }, role: 'Researcher' }],
      },
    ],
    {
      types: ['staff', 'researcher'],
      subtypes: [
        { type: 'researcher', value: 'resident_researcher' },
        { type: 'student', value: 'university' },
        { type: 'visiting', value: 'guest_speaker' },
      ],
      titles: ['Professor'],
    },
    new Date('2026-01-02T03:04:05.000Z'),
  );

  assert.equal(payload.generatedAt, '2026-01-02T03:04:05.000Z');
  assert.equal(payload.people.length, 2);

  const aliceRow = payload.people.find((person) => person.documentId === 'alice');
  assert.equal(aliceRow.name, 'Alice Researcher');
  assert.equal(aliceRow.email, 'alice@example.com');
  assert.equal(aliceRow.subtype, 'resident_researcher');
  assert.equal(aliceRow.title, 'Associate Professor');
  assert.equal(aliceRow.department.name, 'AI');
  assert.deepEqual(aliceRow.teams, [{ documentId: 'alpha', name: 'Alpha team' }]);
  assert.deepEqual(aliceRow.projects, [
    { documentId: 'proj-a', title: 'Alpha Project', role: 'Lead' },
  ]);

  const carolRow = payload.people.find((person) => person.documentId === 'carol');
  assert.equal(carolRow.email, null);
  assert.equal(carolRow.subtype, 'university');
  assert.equal(carolRow.department, null);
  assert.deepEqual(carolRow.teams.map((team) => team.documentId), ['alpha', 'beta']);
  assert.deepEqual(carolRow.projects, [
    { documentId: 'proj-a', title: 'Alpha Project', role: null },
    { documentId: 'proj-b', title: 'Beta Project', role: 'Researcher' },
  ]);

  assert.deepEqual(payload.options.types.sort(), ['researcher', 'staff', 'student']);
  assert.deepEqual(payload.options.subtypes, [
    { type: 'researcher', value: 'resident_researcher' },
    { type: 'student', value: 'university' },
    { type: 'visiting', value: 'guest_speaker' },
  ]);
  assert.deepEqual(payload.options.titles, ['Associate Professor', 'Professor', 'Student']);
  assert.deepEqual(payload.options.departments, [{ documentId: 'ai', name: 'AI' }]);
  assert.deepEqual(payload.options.teams.map((team) => team.documentId), ['alpha', 'beta']);
  assert.deepEqual(payload.options.projects, [
    { documentId: 'proj-a', title: 'Alpha Project' },
    { documentId: 'proj-b', title: 'Beta Project' },
  ]);
});

test('filters people with multi-select facets and search text', () => {
  const people = [alice, bob, carol];
  const dave = { ...alice, documentId: 'dave', email: 'not-an-email' };
  const eve = { ...bob, documentId: 'eve', name: 'Eve Unset', email: null, type: null };
  const ids = (result) => result.map((person) => person.documentId);

  // Values inside one filter are combined with OR.
  assert.deepEqual(
    ids(lists.filterPeople(people, filters({ types: ['researcher', 'student'] }))),
    ['alice', 'carol'],
  );
  assert.deepEqual(
    ids(lists.filterPeople([...people, eve], filters({ types: [lists.NONE] }))),
    ['eve'],
  );
  assert.deepEqual(
    ids(lists.filterPeople(people, filters({ subtypes: ['resident_researcher', 'university'] }))),
    ['alice', 'carol'],
  );
  assert.deepEqual(
    ids(lists.filterPeople(people, filters({ subtypes: [lists.NONE] }))),
    ['bob'],
  );
  assert.deepEqual(
    ids(lists.filterPeople(people, filters({ titles: ['Associate Professor', 'Student'] }))),
    ['alice', 'carol'],
  );
  assert.deepEqual(
    ids(lists.filterPeople(people, filters({ titles: [lists.NONE] }))),
    ['bob'],
  );
  assert.deepEqual(
    ids(lists.filterPeople(people, filters({ departmentIds: ['ai'] }))),
    ['alice', 'carol'],
  );
  assert.deepEqual(
    ids(lists.filterPeople(people, filters({ departmentIds: [lists.NONE] }))),
    ['bob'],
  );
  assert.deepEqual(
    ids(lists.filterPeople(people, filters({ teamIds: ['alpha', 'beta'] }))),
    ['alice', 'carol'],
  );
  assert.deepEqual(
    ids(lists.filterPeople(people, filters({ teamIds: ['beta', lists.NONE] }))),
    ['bob', 'carol'],
  );
  assert.deepEqual(
    ids(lists.filterPeople(people, filters({ teamIds: [lists.NONE] }))),
    ['bob'],
  );
  assert.deepEqual(
    ids(lists.filterPeople(people, filters({ projectIds: ['proj-a', 'proj-b'] }))),
    ['alice', 'carol'],
  );
  assert.deepEqual(
    ids(lists.filterPeople(people, filters({ projectIds: ['proj-b', lists.NONE] }))),
    ['bob', 'carol'],
  );
  assert.deepEqual(
    ids(lists.filterPeople(people, filters({ projectIds: [lists.NONE] }))),
    ['bob'],
  );

  // Email statuses are disjoint states, but the same multi-select OR applies.
  assert.deepEqual(
    ids(lists.filterPeople(people, filters({ emailStatuses: ['has'] }))),
    ['alice', 'bob'],
  );
  assert.deepEqual(
    ids(lists.filterPeople(people, filters({ emailStatuses: ['missing', 'invalid'] }))),
    ['carol'],
  );
  assert.deepEqual(
    ids(lists.filterPeople([...people, dave], filters({ emailStatuses: ['missing', 'invalid'] }))),
    ['carol', 'dave'],
  );
  assert.deepEqual(
    ids(lists.filterPeople([...people, dave], filters({ emailStatuses: ['has', 'missing'] }))),
    ['alice', 'bob', 'carol'],
  );

  // Different filters are combined with AND.
  assert.deepEqual(
    ids(lists.filterPeople(people, filters({ types: ['student'], subtypes: ['resident_researcher'] }))),
    [],
  );
  assert.deepEqual(
    ids(lists.filterPeople(people, filters({ types: ['researcher', 'student'], departmentIds: ['ai'] }))),
    ['alice', 'carol'],
  );
  assert.deepEqual(
    ids(lists.filterPeople(people, filters({ subtypes: ['university'], projectIds: ['proj-a'] }))),
    ['carol'],
  );

  // Search covers the extra fields exposed by the page.
  assert.deepEqual(
    ids(lists.filterPeople(people, filters({ query: 'BOB@' }))),
    ['bob'],
  );
  assert.deepEqual(
    ids(lists.filterPeople(people, filters({ query: 'Alpha Project' }))),
    ['alice', 'carol'],
  );
  assert.deepEqual(
    ids(lists.filterPeople(people, filters({ query: 'Beta' }))),
    ['carol'],
  );
  assert.deepEqual(
    ids(lists.filterPeople(people, filters({ query: 'Associate' }))),
    ['alice'],
  );
  assert.deepEqual(
    ids(lists.filterPeople(people, filters({ query: 'University' }))),
    ['carol'],
  );
});

test('groups by type, sub-type, department, team, project and everyone', () => {
  const people = [alice, bob, carol];

  const byType = lists.groupPeople(people, 'type');
  assert.deepEqual(byType.map((group) => group.label), ['Staff', 'Researchers', 'Students & interns']);
  assert.deepEqual(byType.map((group) => group.people.length), [1, 1, 1]);

  const bySubtype = lists.groupPeople(people, 'subtype');
  assert.deepEqual(bySubtype.map((group) => group.label), [
    'Staff · no sub-type',
    'Resident researcher',
    'University student',
  ]);
  assert.deepEqual(bySubtype.map((group) => group.people.length), [1, 1, 1]);

  const byDepartment = lists.groupPeople(people, 'department');
  assert.deepEqual(byDepartment.map((group) => group.label), ['AI', 'No department']);

  const byTeam = lists.groupPeople(people, 'team');
  assert.deepEqual(byTeam.map((group) => group.label), ['Alpha team', 'Beta team', 'No team']);
  assert.deepEqual(
    byTeam.map((group) => group.people.map((person) => person.documentId)),
    [['alice', 'carol'], ['carol'], ['bob']],
  );

  const byProject = lists.groupPeople(people, 'project');
  assert.deepEqual(byProject.map((group) => group.label), [
    'Alpha Project',
    'Beta Project',
    'No project',
  ]);
  assert.deepEqual(
    byProject.map((group) => group.people.map((person) => person.documentId)),
    [['alice', 'carol'], ['carol'], ['bob']],
  );

  const everyone = lists.groupPeople(people, 'all');
  assert.equal(everyone.length, 1);
  assert.equal(everyone[0].label, 'Everyone');
  assert.equal(everyone[0].people.length, 3);

  assert.deepEqual(lists.groupPeople([], 'type'), []);
});

test('describes a person with title, sub-type, team and project details', () => {
  const description = lists.describePerson(alice);
  assert.match(description, /Associate Professor/);
  assert.match(description, /Researchers/);
  assert.match(description, /Resident researcher/);
  assert.match(description, /Alpha team/);
  assert.match(description, /Alpha Project \(Lead\)/);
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

test('the endpoint reads published people, teams and projects for permitted admins', async () => {
  const queries = [];
  const strapi = {
    db: {
      query(uid) {
        return {
          findMany: async () => {
            queries.push(uid);
            if (uid === 'api::person.person') {
              return [
                {
                  documentId: 'alice',
                  fullName: 'Alice Researcher',
                  email: 'alice@example.com',
                  type: 'researcher',
                  type_researcher: 'resident_researcher',
                  title: 'Associate Professor',
                },
              ];
            }
            if (uid === 'api::project.project') {
              return [
                {
                  documentId: 'proj-a',
                  title: 'Alpha Project',
                  locale: 'en',
                  individualContributors: [{ person: { documentId: 'alice' }, role: 'Lead' }],
                },
              ];
            }
            return [];
          },
        };
      },
    },
    contentType(uid) {
      if (uid !== 'api::person.person') return null;
      return {
        attributes: {
          type: { enum: ['researcher'] },
          title: { enum: ['Professor'] },
          type_researcher: { enum: ['resident_researcher'] },
        },
      };
    },
  };

  const headers = [];
  const ctx = {
    state: { userAbility: { can: () => true } },
    set(name, value) {
      headers.push([name, value]);
    },
    body: null,
  };

  await server.createPeopleEmailListHandler(strapi)(ctx);

  assert.equal(queries.length, 3);
  assert.deepEqual(headers, [['Cache-Control', 'no-store']]);
  assert.equal(ctx.body.data.people[0].projects[0].title, 'Alpha Project');
  assert.deepEqual(ctx.body.data.options.projects, [
    { documentId: 'proj-a', title: 'Alpha Project' },
  ]);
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
