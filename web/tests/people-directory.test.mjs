import test from "node:test";
import assert from "node:assert/strict";

import {
  TAB_IDS,
  UNSET_SUBTYPE,
  countBySubtype,
  countByTab,
  filterPeople,
  filterGraphData,
  filterGraphLinksByType,
  getGraphLinkTypeCounts,
  GRAPH_LINK_TYPES,
  getCitationCount,
  getDefaultSort,
  getMatchesByTab,
  getPersonTab,
  getSortValues,
  getSubtypeOptionsForTab,
  getWosCoverage,
  isSortAvailable,
  isSortValid,
  resolveSort,
  sortPeople,
} from "../src/app/people/peopleFilters.js";
import { buildGraph } from "../src/app/people/graphModel.js";
import {
  PERSON_SUBTYPE_GROUPS,
  getPersonSubtypeLabel,
  getResearcherCategory,
  resolvePersonSubtype,
} from "../src/lib/people.js";
import {
  DEFAULT_PEOPLE_STATE,
  parsePeopleState,
  serializePeopleState,
} from "../src/app/people/peopleUrlState.js";
import {
  filterTeams,
  getOrderedTeamMembers,
  getTeamDepartmentFacets,
  getTeamKey,
  normalizeTeamSort,
  sortTeams,
} from "../src/app/people/teamFilters.js";

const people = [
  {
    id: 1,
    name: "Ana Pop",
    type: "researcher",
    subtype: "resident_researcher",
    title: "AI",
    department: { name: "Computer Science" },
    scholarCitationCount: 10,
  },
  {
    id: 2,
    name: "Bogdan Ionescu",
    type: "researcher",
    subtype: "",
    title: "ML",
    department: "Informatics",
    scholarCitationCount: 3,
  },
  {
    id: 3,
    name: "Carla Former",
    type: "researcher",
    subtype: "affiliated_researcher",
    isFormerResearcher: true,
    scholarCitationCount: 7,
  },
  {
    id: 4,
    name: "Dan Staff",
    type: "staff",
    subtype: "",
    department: { name: "Admin" },
  },
  {
    id: 5,
    name: "Elena Visitor",
    type: "visiting",
    subtype: "visiting_scholar",
    department: { name: "Physics" },
  },
  {
    id: 6,
    name: "Florin Fellow",
    type: "external",
    subtype: "industrial_research_fellow",
  },
  {
    id: 7,
    name: "Gina Student",
    type: "student",
    subtype: "highschool",
  },
  {
    id: 8,
    name: "Horia Alumni",
    type: "alumni",
    subtype: "alumni_AIRI",
  },
];

test("tab counts partition the directory without double counting", () => {
  const counts = countByTab(people);

  assert.deepEqual(Object.keys(counts).sort(), [...TAB_IDS].sort());
  assert.equal(counts.all, people.length);
  assert.equal(counts.researcher, 2);
  assert.equal(counts.former, 1);
  assert.equal(counts.staff, 1);
  assert.equal(counts.student, 1);
  assert.equal(counts.visiting, 1);
  assert.equal(counts.external, 1);
  assert.equal(counts.alumni, 1);
  assert.equal(
    counts.researcher + counts.former + counts.staff + counts.student +
      counts.visiting + counts.external + counts.alumni,
    counts.all
  );
});

test("getPersonTab puts former researchers in their own tab", () => {
  assert.equal(getPersonTab(people[0]), "researcher");
  assert.equal(getPersonTab(people[2]), "former");
  assert.equal(getPersonTab(people[7]), "alumni");
});

test("researcher tab excludes former researchers", () => {
  const result = filterPeople(people, { tab: "researcher" });
  assert.deepEqual(result.map((person) => person.id), [1, 2]);
});

test("former tab contains only former researchers", () => {
  const result = filterPeople(people, { tab: "former" });
  assert.deepEqual(result.map((person) => person.id), [3]);
});

test("subtype filters and the unspecified bucket work", () => {
  assert.deepEqual(
    filterPeople(people, { tab: "researcher", subtype: "resident_researcher" }).map(
      (person) => person.id
    ),
    [1]
  );
  assert.deepEqual(
    filterPeople(people, { tab: "former", subtype: "affiliated_researcher" }).map(
      (person) => person.id
    ),
    [3]
  );
  assert.deepEqual(
    filterPeople(people, { tab: "researcher", subtype: UNSET_SUBTYPE }).map(
      (person) => person.id
    ),
    [2]
  );
});

test("search matches names, departments and localized category labels", () => {
  assert.deepEqual(filterPeople(people, { query: "ana" }).map((p) => p.id), [1]);
  assert.deepEqual(filterPeople(people, { query: "computer" }).map((p) => p.id), [1]);
  assert.deepEqual(filterPeople(people, { query: "rezident" }).map((p) => p.id), [1]);
  assert.deepEqual(filterPeople(people, { query: "visiting scholar" }).map((p) => p.id), [5]);
  assert.deepEqual(filterPeople(people, { query: "utcn" }), []);
});

test("search is scoped by tab and reports matches in other tabs", () => {
  assert.deepEqual(filterPeople(people, { tab: "staff", query: "ana" }), []);

  const matches = getMatchesByTab(people, "carla");
  assert.equal(matches.former, 1);
  assert.equal(matches.researcher, 0);
  assert.equal(matches.all, 1);

  const anaMatches = getMatchesByTab(people, "ana");
  assert.equal(anaMatches.researcher, 1);
  assert.equal(anaMatches.all, 1);
});

test("subtype options hide empty categories and include unspecified records", () => {
  const researcherCounts = countBySubtype(people, "researcher");
  const researcherOptions = getSubtypeOptionsForTab(
    "researcher",
    researcherCounts,
    "en"
  );

  assert.deepEqual(
    researcherOptions.map((option) => [option.value, option.count]),
    [
      ["resident_researcher", 1],
      [UNSET_SUBTYPE, 1],
    ]
  );

  const visitingOptions = getSubtypeOptionsForTab(
    "visiting",
    countBySubtype(people, "visiting"),
    "en"
  );
  assert.deepEqual(visitingOptions.map((option) => option.value), ["visiting_scholar"]);

  assert.deepEqual(getSubtypeOptionsForTab("all", countByTab(people), "en"), []);
  assert.deepEqual(getSubtypeOptionsForTab("staff", countByTab(people), "en"), []);
});

test("sorting keeps citation and name ordering deterministic", () => {
  const alphabetical = [
    "Ana Pop",
    "Bogdan Ionescu",
    "Carla Former",
    "Dan Staff",
    "Elena Visitor",
    "Florin Fellow",
    "Gina Student",
    "Horia Alumni",
  ];

  assert.deepEqual(
    sortPeople(people, "name-asc").map((person) => person.name),
    alphabetical
  );

  assert.deepEqual(
    sortPeople(people, "name-desc").map((person) => person.name),
    [...alphabetical].reverse()
  );

  assert.deepEqual(
    sortPeople(people, "most-citations").map((person) => person.id),
    [1, 3, 2, 4, 5, 6, 7, 8]
  );

  assert.deepEqual(
    sortPeople(people, "least-citations").map((person) => person.id),
    [4, 5, 6, 7, 8, 2, 3, 1]
  );
});

test("WoS rankings distinguish missing counts from zero and break ties by name", () => {
  const entries = [
    { name: "D", scholarCitationCount: 999, wosCitationCount: null },
    { name: "B", wosCitationCount: "10", wosCitationCountExcludingSelf: 1 },
    { name: "C", wosCitationCount: 9, wosCitationCountExcludingSelf: 8 },
    { name: "A", wosCitationCount: 10, wosCitationCountExcludingSelf: 0 },
    { name: "E", wosCitationCount: 0 },
  ];
  const order = (sort) => sortPeople(entries, sort).map(({ name }) => name).join("");
  assert.equal(order("most-citations"), "DABCE");
  assert.equal(order("most-wos-citations"), "ABCED");
  assert.equal(order("least-wos-citations"), "ECABD");
  assert.equal(order("most-wos-citations-without-self"), "CBADE");
  assert.equal(order("least-wos-citations-without-self"), "ABCDE");
  for (const wosCitationCount of [-1, 0.5, "", " ", "unknown", null, undefined]) {
    assert.equal(getCitationCount({ wosCitationCount }, "most-wos-citations"), null);
  }
});

test("WoS coverage follows the selected count and includes only matching researchers", () => {
  const entries = [
    { type: "researcher", name: "Ana", wosCitationCount: 0 },
    { type: "researcher", name: "Dan", wosCitationCount: 7, wosCitationCountExcludingSelf: 0 },
    { type: "researcher", name: "Former", isFormerResearcher: true },
    { type: "staff", name: "Other" },
  ];
  assert.deepEqual(getWosCoverage(entries, "most-wos-citations"), { ranked: 2, total: 3 });
  assert.deepEqual(getWosCoverage(entries, "least-wos-citations-without-self"), { ranked: 1, total: 3 });
  const active = filterPeople(entries, { tab: "researcher" });
  assert.deepEqual(getWosCoverage(active, "least-wos-citations"), { ranked: 2, total: 2 });
  const former = filterPeople(entries, { tab: "former" });
  assert.deepEqual(getWosCoverage(former, "most-wos-citations"), { ranked: 0, total: 1 });
  assert.equal(getWosCoverage(entries, "most-citations"), null);
});

test("WoS sorts survive shared URLs and remain available during Scholar outages", () => {
  for (const tab of ["all", "researcher", "former"]) {
    for (const sort of getSortValues(tab).filter((value) => value.includes("wos"))) {
      assert.equal(parsePeopleState(serializePeopleState({ tab, sort })).sort, sort);
      assert.equal(resolveSort(tab, sort, { citationsAvailable: false }), sort);
      assert.equal(isSortValid("staff", sort), false);
    }
  }
});

test("graph carries Scholar citation totals", () => {
  const { nodes } = buildGraph(
    [
      {
        id: 1,
        firstName: "Ana",
        lastName: "Pop",
        type: "researcher",
        scholarCitationCount: 120,
        publications: [],
      },
    ],
    [],
    []
  );

  assert.equal(nodes[0].citationCount, 120);
});

test("sort options adapt to the active tab and rate-limit availability", () => {
  assert.deepEqual(getSortValues("researcher"), [
    "name-asc",
    "name-desc",
    "most-citations",
    "least-citations",
    "most-wos-citations",
    "least-wos-citations",
    "most-wos-citations-without-self",
    "least-wos-citations-without-self",
  ]);
  assert.deepEqual(getSortValues("staff"), ["name-asc", "name-desc"]);
  assert.equal(getDefaultSort("all"), "most-citations");
  assert.equal(getDefaultSort("researcher"), "most-citations");
  assert.equal(getDefaultSort("former"), "most-citations");
  assert.equal(getDefaultSort("staff"), "name-asc");
  assert.equal(isSortValid("staff", "most-citations"), false);
  assert.equal(isSortValid("researcher", "name-asc"), true);
  assert.equal(isSortValid("researcher", "most-citations"), true);
  assert.equal(isSortValid("researcher", "least-citations"), true);
  assert.equal(isSortAvailable("name-asc"), true);
  assert.equal(isSortAvailable("name-desc"), true);
  assert.equal(isSortAvailable("most-citations"), true);
  assert.equal(isSortAvailable("least-citations"), true);
  assert.equal(isSortAvailable("most-citations", false), false);
  assert.equal(isSortAvailable("least-citations", false), false);
  assert.equal(isSortAvailable("name-desc", false), true);
  assert.equal(
    resolveSort("researcher", "", { citationsAvailable: true }),
    "most-citations"
  );
  assert.equal(
    resolveSort("researcher", "least-citations", { citationsAvailable: true }),
    "least-citations"
  );
  assert.equal(
    resolveSort("all", "", { citationsAvailable: false }),
    "name-asc"
  );
  assert.equal(
    resolveSort("researcher", "most-citations", { citationsAvailable: false }),
    "name-asc"
  );
  assert.equal(
    resolveSort("researcher", "name-desc", { citationsAvailable: false }),
    "name-desc"
  );
  assert.equal(
    resolveSort("staff", "", { citationsAvailable: false }),
    "name-asc"
  );
});

test("subtype metadata covers every enum and resolves raw Strapi records", () => {
  assert.deepEqual(
    PERSON_SUBTYPE_GROUPS.researcher.map((option) => option.value),
    ["resident_researcher", "affiliated_researcher"]
  );
  assert.equal(
    resolvePersonSubtype({ type: "visiting", type_visiting: "visiting_scholar" }),
    "visiting_scholar"
  );

  assert.equal(getPersonSubtypeLabel(people[0], "en"), "AIRi Resident Researcher");
  assert.equal(getPersonSubtypeLabel(people[0], "ro"), "Cercetător rezident AIRi");
  assert.equal(getPersonSubtypeLabel(people[3], "en"), "");
  assert.equal(getResearcherCategory(people[0])?.subtype, "resident_researcher");
});

test("URL state parses valid values and falls back for invalid ones", () => {
  assert.deepEqual(parsePeopleState(""), DEFAULT_PEOPLE_STATE);

  assert.deepEqual(
    parsePeopleState(
      "?section=teams&tab=former&category=affiliated_researcher&q=ana&view=graph&sort=name-asc"
    ),
    {
      section: "teams",
      tab: "former",
      subtype: "affiliated_researcher",
      query: "ana",
      view: "graph",
      sort: "name-asc",
      team: "",
      teamDept: "",
      teamSort: "",
    }
  );

  assert.deepEqual(parsePeopleState("?tab=nope&view=nope&sort=nope"), {
    ...DEFAULT_PEOPLE_STATE,
  });

  assert.deepEqual(parsePeopleState({ tab: ["researcher", "staff"], q: "ana" }), {
    ...DEFAULT_PEOPLE_STATE,
    tab: "researcher",
    query: "ana",
  });

  // A category that does not belong to the active tab is ignored.
  assert.deepEqual(parsePeopleState("?tab=all&category=resident_researcher"), {
    ...DEFAULT_PEOPLE_STATE,
  });
  assert.deepEqual(parsePeopleState("?tab=staff&category=resident_researcher"), {
    ...DEFAULT_PEOPLE_STATE,
    tab: "staff",
  });
  assert.deepEqual(parsePeopleState("?tab=researcher&category=visiting_scholar"), {
    ...DEFAULT_PEOPLE_STATE,
    tab: "researcher",
  });
  assert.deepEqual(
    parsePeopleState("?tab=visiting&category=visiting_scholar"),
    { ...DEFAULT_PEOPLE_STATE, tab: "visiting", subtype: "visiting_scholar" }
  );
  assert.deepEqual(
    parsePeopleState("?tab=researcher&category=__unspecified__"),
    { ...DEFAULT_PEOPLE_STATE, tab: "researcher", subtype: "__unspecified__" }
  );

  // A sort that does not apply to the active tab is ignored.
  assert.deepEqual(parsePeopleState("?tab=staff&sort=most-citations"), {
    ...DEFAULT_PEOPLE_STATE,
    tab: "staff",
  });
  assert.deepEqual(parsePeopleState("?tab=researcher&sort=most-citations"), {
    ...DEFAULT_PEOPLE_STATE,
    tab: "researcher",
    sort: "most-citations",
  });
  assert.deepEqual(parsePeopleState("?tab=all&sort=least-citations"), {
    ...DEFAULT_PEOPLE_STATE,
    sort: "least-citations",
  });
});

test("URL state omits defaults and round-trips non-default filters", () => {
  assert.equal(serializePeopleState(DEFAULT_PEOPLE_STATE).toString(), "");

  const serialized = serializePeopleState({
    section: "teams",
    tab: "researcher",
    subtype: "resident_researcher",
    query: "ana pop",
    view: "graph",
    sort: "name-desc",
  });
  assert.equal(
    serialized.toString(),
    "section=teams&tab=researcher&category=resident_researcher&q=ana+pop&view=graph&sort=name-desc"
  );

  assert.deepEqual(
    parsePeopleState(serialized.toString()),
    {
      section: "teams",
      tab: "researcher",
      subtype: "resident_researcher",
      query: "ana pop",
      view: "graph",
      sort: "name-desc",
      team: "",
      teamDept: "",
      teamSort: "",
    }
  );

  // Default and explicit non-default sorts serialize accordingly.
  assert.equal(
    serializePeopleState({ ...DEFAULT_PEOPLE_STATE, tab: "researcher", sort: "most-citations" }).toString(),
    "tab=researcher"
  );
  assert.equal(
    serializePeopleState({ ...DEFAULT_PEOPLE_STATE, tab: "researcher", sort: "name-asc" }).toString(),
    "tab=researcher&sort=name-asc"
  );
});

test("category counts follow the active tab search", () => {
  const matching = filterPeople(people, { tab: "researcher", query: "ana" });
  const options = getSubtypeOptionsForTab(
    "researcher",
    countBySubtype(matching, "researcher"),
    "en"
  );

  assert.deepEqual(
    options.map((option) => [option.value, option.count]),
    [["resident_researcher", 1]]
  );
});

test("graph filters respect tabs, categories, search and link endpoints", () => {
  const graphNodes = [
    {
      id: 1,
      name: "Ana Pop",
      type: "researcher",
      subtype: "resident_researcher",
      title: "AI",
      departmentName: "Computer Science",
      subtypeLabel: "AIRi Resident Researcher",
      subtypeLabelRo: "Cercetător rezident AIRi",
    },
    {
      id: 2,
      name: "Carla Former",
      type: "researcher",
      subtype: "affiliated_researcher",
      title: "ML",
      departmentName: "Informatics",
      subtypeLabel: "AIRi Affiliated Researcher",
      subtypeLabelRo: "Cercetător afiliat AIRi",
    },
    {
      id: 3,
      name: "Dan Staff",
      type: "staff",
      subtype: null,
      title: "Admin",
      departmentName: "Admin",
    },
    {
      id: 4,
      name: "Elena Visitor",
      type: "visiting",
      subtype: "visiting_scholar",
      title: "Physics",
      departmentName: "Physics",
      subtypeLabel: "Visiting Scholar",
      subtypeLabelRo: "Savant vizitator",
    },
  ];

  const graphLinks = [
    { source: 1, target: 2, weight: 1 },
    { source: 1, target: 3, weight: 1 },
    { source: { id: 4 }, target: { id: 1 }, weight: 1 },
  ];

  assert.deepEqual(
    filterGraphData(graphNodes, graphLinks, {
      tab: "researcher",
      formerIds: new Set([2]),
    }).nodes.map((node) => node.id),
    [1]
  );

  assert.deepEqual(
    filterGraphData(graphNodes, graphLinks, {
      tab: "former",
      formerIds: new Set([2]),
    }).nodes.map((node) => node.id),
    [2]
  );

  assert.deepEqual(
    filterGraphData(graphNodes, graphLinks, { tab: "staff" }).nodes.map((node) => node.id),
    [3]
  );

  assert.deepEqual(
    filterGraphData(graphNodes, graphLinks, { subtype: "visiting_scholar" }).nodes.map(
      (node) => node.id
    ),
    [4]
  );

  assert.deepEqual(
    filterGraphData(graphNodes, graphLinks, { query: "visiting scholar" }).nodes.map(
      (node) => node.id
    ),
    [4]
  );

  assert.deepEqual(
    filterGraphData(graphNodes, graphLinks, { subtype: UNSET_SUBTYPE }).nodes.map(
      (node) => node.id
    ),
    [3]
  );

  const all = filterGraphData(graphNodes, graphLinks);
  assert.equal(all.nodes.length, 4);
  assert.equal(all.links.length, 3);

  const researcher = filterGraphData(graphNodes, graphLinks, {
    tab: "researcher",
    formerIds: new Set([2]),
  });
  assert.equal(researcher.links.length, 0);
});


test("team URL state round-trips filters, sort and expanded team", () => {
  const parsed = parsePeopleState(
    "?section=teams&q=lab&dept=trustworthy-ai&team=5g-ai&teamSort=members-desc"
  );

  assert.deepEqual(parsed, {
    ...DEFAULT_PEOPLE_STATE,
    section: "teams",
    query: "lab",
    teamDept: "trustworthy-ai",
    team: "5g-ai",
    teamSort: "members-desc",
  });
  assert.equal(
    serializePeopleState(parsed).toString(),
    "section=teams&q=lab&team=5g-ai&dept=trustworthy-ai&teamSort=members-desc"
  );

  // Default sort and team-only params are omitted outside the teams section.
  assert.equal(
    serializePeopleState({
      ...DEFAULT_PEOPLE_STATE,
      section: "teams",
      teamSort: "name-asc",
    }).toString(),
    "section=teams"
  );
  assert.deepEqual(parsePeopleState("?team=5g-ai&dept=lab&teamSort=members-desc"), {
    ...DEFAULT_PEOPLE_STATE,
  });
  assert.equal(normalizeTeamSort("name-asc"), "");
  assert.equal(normalizeTeamSort("bogus"), "");
});

const sampleTeams = [
  {
    id: 1,
    slug: "vision-lab",
    name: "Vision Lab",
    description: "Computer vision research",
    department: { slug: "ai", name: "Artificial Intelligence" },
    members: [
      { role: "Researcher", person: { id: 1, name: "Ana Pop", title: "Professor" } },
      { role: "Lead", isLead: true, person: { id: 2, name: "Vlad Lead", title: "Professor" } },
    ],
    projects: [{ id: 10, title: "Vision Grant" }],
  },
  {
    id: 2,
    slug: "robotics-lab",
    name: "Robotics Lab",
    subtitle: "Robots in the real world",
    department: { slug: "ai", name: "Artificial Intelligence" },
    members: [{ role: "Researcher", person: { id: 3, name: "Radu Robot" } }],
    projects: [
      { id: 11, title: "Arm Project" },
      { id: 12, title: "Leg Project" },
    ],
  },
  {
    id: 3,
    slug: "security-lab",
    name: "Security Lab",
    department: { slug: "cyber", name: "Cybersecurity" },
    members: [
      { role: "Researcher", person: { id: 4, name: "Sara Secure" } },
      { role: "Researcher", person: { id: 5, name: "Dan Defense" } },
      { role: "Researcher", person: { id: 6, name: "Eva Encryption" } },
    ],
    projects: [],
  },
];

test("team helpers key teams, order leads first and facet departments", () => {
  assert.equal(getTeamKey(sampleTeams[0]), "vision-lab");
  assert.equal(getTeamKey({ id: 9, name: "No Slug" }), "9");
  assert.deepEqual(
    getOrderedTeamMembers(sampleTeams[0]).map((member) => member.person.name),
    ["Vlad Lead", "Ana Pop"]
  );
  assert.deepEqual(getTeamDepartmentFacets(sampleTeams), [
    { value: "ai", label: "Artificial Intelligence", count: 2 },
    { value: "cyber", label: "Cybersecurity", count: 1 },
  ]);
});

test("team filters search name, department and members and apply facets", () => {
  assert.deepEqual(
    filterTeams(sampleTeams, { query: "computer vision" }).map((team) => team.slug),
    ["vision-lab"]
  );
  assert.deepEqual(
    filterTeams(sampleTeams, { query: "vlad" }).map((team) => team.slug),
    ["vision-lab"]
  );
  assert.deepEqual(
    filterTeams(sampleTeams, { query: "cyber" }).map((team) => team.slug),
    ["security-lab"]
  );
  assert.deepEqual(
    filterTeams(sampleTeams, { query: "arm project" }).map((team) => team.slug),
    ["robotics-lab"]
  );
  assert.deepEqual(
    filterTeams(sampleTeams, { department: "ai" }).map((team) => team.slug),
    ["robotics-lab", "vision-lab"]
  );
  assert.deepEqual(
    filterTeams(sampleTeams, { department: "cyber", query: "vision" }),
    []
  );
});

test("team sorting supports name, member count and project count", () => {
  assert.deepEqual(
    sortTeams(sampleTeams, "name-asc").map((team) => team.slug),
    ["robotics-lab", "security-lab", "vision-lab"]
  );
  assert.deepEqual(
    sortTeams(sampleTeams, "name-desc").map((team) => team.slug),
    ["vision-lab", "security-lab", "robotics-lab"]
  );
  assert.deepEqual(
    sortTeams(sampleTeams, "members-desc").map((team) => team.slug),
    ["security-lab", "vision-lab", "robotics-lab"]
  );
  assert.deepEqual(
    sortTeams(sampleTeams, "projects-desc").map((team) => team.slug),
    ["robotics-lab", "vision-lab", "security-lab"]
  );
});


test("graph link type filters keep links with any enabled relationship type", () => {
  const links = [
    { source: 1, target: 2, sharedProjects: 2, sharedPublications: 0, sharedTeams: 0 },
    { source: 1, target: 3, sharedProjects: 0, sharedPublications: 1, sharedTeams: 0 },
    { source: 2, target: 3, sharedProjects: 1, sharedPublications: 2, sharedTeams: 1 },
  ];

  assert.equal(GRAPH_LINK_TYPES.length, 3);
  assert.equal(filterGraphLinksByType(links, GRAPH_LINK_TYPES), links);
  assert.deepEqual(
    filterGraphLinksByType(links, ["projects"]).map((link) => [link.source, link.target]),
    [[1, 2], [2, 3]]
  );
  assert.deepEqual(
    filterGraphLinksByType(links, ["publications", "teams"]).map((link) => [link.source, link.target]),
    [[1, 3], [2, 3]]
  );
  assert.deepEqual(filterGraphLinksByType(links, []), []);
  assert.deepEqual(filterGraphLinksByType(links, ["bogus"]), links);
  assert.deepEqual(getGraphLinkTypeCounts(links), {
    projects: 2,
    publications: 2,
    teams: 1,
  });
});
