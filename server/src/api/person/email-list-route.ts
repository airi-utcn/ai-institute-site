const PERSON_UID = "api::person.person";
const TEAM_UID = "api::team.team";
const PROJECT_UID = "api::project.project";

const SUBTYPE_FIELDS: Record<string, string> = {
  researcher: "type_researcher",
  student: "type_student",
  visiting: "type_visiting",
  external: "type_external",
  alumni: "type_alumni",
};

export interface PeopleEmailProject {
  documentId: string;
  title: string;
  role: string | null;
}

export interface PeopleEmailPerson {
  documentId: string;
  name: string;
  email: string | null;
  type: string | null;
  subtype: string | null;
  title: string | null;
  department: { documentId: string; name: string } | null;
  teams: Array<{ documentId: string; name: string }>;
  projects: PeopleEmailProject[];
}

export interface PeopleEmailOptions {
  types: string[];
  subtypes: Array<{ type: string; value: string }>;
  titles: string[];
  departments: Array<{ documentId: string; name: string }>;
  teams: Array<{ documentId: string; name: string }>;
  projects: Array<{ documentId: string; title: string }>;
}

export interface PeopleEmailModelOptions {
  types?: string[];
  subtypes?: Array<{ type: string; value: string }>;
  titles?: string[];
}

export interface PeopleEmailPayload {
  generatedAt: string;
  people: PeopleEmailPerson[];
  options: PeopleEmailOptions;
}

interface PersonRow {
  documentId?: string | null;
  fullName?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  type?: string | null;
  title?: string | null;
  type_researcher?: string | null;
  type_student?: string | null;
  type_visiting?: string | null;
  type_external?: string | null;
  type_alumni?: string | null;
  department?: { documentId?: string | null; name?: string | null } | null;
}

interface TeamRow {
  documentId?: string | null;
  name?: string | null;
  members?: Array<{ person?: { documentId?: string | null } | null }> | null;
}

interface ProjectRow {
  documentId?: string | null;
  title?: string | null;
  locale?: string | null;
  individualContributors?: Array<{
    person?: { documentId?: string | null } | null;
    role?: string | null;
  }> | null;
}

function trimmedString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text || null;
}

function normalizeEmail(value: unknown): string | null {
  return trimmedString(value);
}

function personName(row: PersonRow): string {
  const fullName = typeof row.fullName === "string" ? row.fullName.trim() : "";
  if (fullName) return fullName;

  const combined = [row.firstName, row.lastName]
    .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
    .join(" ")
    .trim();

  return combined || "Unnamed person";
}

function personSubtype(type: string | null, row: PersonRow): string | null {
  if (!type) return null;
  const field = SUBTYPE_FIELDS[type];
  if (!field) return null;
  return trimmedString((row as Record<string, unknown>)[field]);
}

function sortByName<T extends { name: string }>(items: T[]): T[] {
  return items.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}

function sortByTitle<T extends { title: string }>(items: T[]): T[] {
  return items.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" }));
}

/**
 * Projects are localized, so the same project can appear once per locale. Keep
 * one row per documentId, prefer the English title/role when both are loaded,
 * and collect the direct individual contributors of each project.
 */
function collectProjects(projectRows: ProjectRow[]): {
  byPerson: Map<string, Map<string, PeopleEmailProject>>;
  options: Array<{ documentId: string; title: string }>;
} {
  const projects = new Map<string, { documentId: string; title: string; locale: string | null }>();
  const byPerson = new Map<string, Map<string, PeopleEmailProject>>();

  for (const row of projectRows) {
    const documentId = trimmedString(row.documentId);
    if (!documentId) continue;

    const title = trimmedString(row.title) || "Untitled project";
    const locale = trimmedString(row.locale);
    const existingProject = projects.get(documentId);

    if (!existingProject) {
      projects.set(documentId, { documentId, title, locale });
    } else if (locale === "en" && existingProject.locale !== "en") {
      existingProject.title = title;
      existingProject.locale = locale;
    }

    for (const contributor of row.individualContributors || []) {
      const personId = contributor?.person?.documentId;
      if (!personId) continue;

      const role = trimmedString(contributor.role);
      const personProjects =
        byPerson.get(personId) || new Map<string, PeopleEmailProject>();
      const existing = personProjects.get(documentId);

      if (!existing) {
        personProjects.set(documentId, { documentId, title, role });
      } else if (locale === "en") {
        existing.title = title;
        if (role) existing.role = role;
      } else if (!existing.role && role) {
        existing.role = role;
      }

      byPerson.set(personId, personProjects);
    }
  }

  return {
    byPerson,
    options: sortByTitle(
      Array.from(projects.values()).map((project) => ({
        documentId: project.documentId,
        title: project.title,
      })),
    ),
  };
}

/**
 * Converts raw Person, Team and Project rows into the small, stable payload the
 * admin page needs. Keeping this pure makes it easy to test without booting
 * Strapi.
 */
export function buildPeopleEmailPayload(
  personRows: PersonRow[],
  teamRows: TeamRow[],
  projectRows: ProjectRow[] = [],
  model: PeopleEmailModelOptions = {},
  now: Date = new Date(),
): PeopleEmailPayload {
  const teamsByPerson = new Map<string, Array<{ documentId: string; name: string }>>();

  for (const team of teamRows) {
    const documentId = team.documentId;
    if (!documentId) continue;

    const info = {
      documentId,
      name: typeof team.name === "string" && team.name.trim() ? team.name.trim() : "Untitled team",
    };

    for (const member of team.members || []) {
      const personId = member?.person?.documentId;
      if (!personId) continue;

      const current = teamsByPerson.get(personId) || [];
      if (!current.some((entry) => entry.documentId === info.documentId)) {
        current.push(info);
        teamsByPerson.set(personId, current);
      }
    }
  }

  const projectData = collectProjects(projectRows);

  const people: PeopleEmailPerson[] = personRows.flatMap((row) => {
    if (!row.documentId) return [];

    const type = typeof row.type === "string" && row.type.trim() ? row.type.trim() : null;
    const department =
      row.department?.documentId
        ? {
            documentId: row.department.documentId,
            name:
              typeof row.department.name === "string" && row.department.name.trim()
                ? row.department.name.trim()
                : "Untitled department",
          }
        : null;

    return [
      {
        documentId: row.documentId,
        name: personName(row),
        email: normalizeEmail(row.email),
        type,
        subtype: personSubtype(type, row),
        title: trimmedString(row.title),
        department,
        teams: sortByName([...(teamsByPerson.get(row.documentId) || [])]),
        projects: sortByTitle(
          Array.from((projectData.byPerson.get(row.documentId) || new Map()).values()),
        ),
      },
    ];
  });

  sortByName(people);

  const departments = new Map<string, { documentId: string; name: string }>();
  const teams = new Map<string, { documentId: string; name: string }>();
  const typeSet = new Set<string>((model.types || []).filter(Boolean));
  const subtypeMap = new Map<string, { type: string; value: string }>();
  const titleSet = new Set<string>((model.titles || []).filter(Boolean));

  for (const subtype of model.subtypes || []) {
    if (!subtype?.type || !subtype?.value) continue;
    subtypeMap.set(`${subtype.type}:${subtype.value}`, {
      type: subtype.type,
      value: subtype.value,
    });
  }

  for (const person of people) {
    if (person.department) departments.set(person.department.documentId, person.department);
    for (const team of person.teams) teams.set(team.documentId, team);
    if (person.type) typeSet.add(person.type);
    if (person.type && person.subtype) {
      subtypeMap.set(`${person.type}:${person.subtype}`, {
        type: person.type,
        value: person.subtype,
      });
    }
    if (person.title) titleSet.add(person.title);
  }

  const subtypes = Array.from(subtypeMap.values()).sort(
    (a, b) => a.type.localeCompare(b.type) || a.value.localeCompare(b.value),
  );

  return {
    generatedAt: now.toISOString(),
    people,
    options: {
      types: Array.from(typeSet),
      subtypes,
      titles: Array.from(titleSet).sort((a, b) =>
        a.localeCompare(b, undefined, { sensitivity: "base" }),
      ),
      departments: sortByName(Array.from(departments.values())),
      teams: sortByName(Array.from(teams.values())),
      projects: projectData.options,
    },
  };
}

function canRead(ability: any, field?: string): boolean {
  if (!ability || typeof ability.can !== "function") return false;
  return field
    ? ability.can("plugin::content-manager.explorer.read", PERSON_UID, field)
    : ability.can("plugin::content-manager.explorer.read", PERSON_UID);
}

export function createPeopleEmailListHandler(strapi: any) {
  return async (ctx: any) => {
    // The page lists personal contact details, so it follows the same field
    // permissions as the Content Manager rather than just "logged in admin".
    const ability = ctx.state?.userAbility;
    if (!canRead(ability) || !canRead(ability, "email")) {
      return ctx.forbidden("You do not have permission to read People email addresses.");
    }

    const canReadNames =
      canRead(ability, "fullName") ||
      (canRead(ability, "firstName") && canRead(ability, "lastName"));
    if (!canReadNames) {
      return ctx.forbidden("You do not have permission to read People names.");
    }

    const [people, teams, projects] = await Promise.all([
      strapi.db.query(PERSON_UID).findMany({
        where: { publishedAt: { $notNull: true } },
        select: [
          "documentId",
          "fullName",
          "firstName",
          "lastName",
          "email",
          "type",
          "title",
          "type_researcher",
          "type_student",
          "type_visiting",
          "type_external",
          "type_alumni",
        ],
        populate: {
          department: {
            select: ["documentId", "name"],
          },
        },
        orderBy: { fullName: "asc" },
      }),
      strapi.db.query(TEAM_UID).findMany({
        where: { publishedAt: { $notNull: true } },
        select: ["documentId", "name"],
        populate: {
          members: {
            populate: {
              person: {
                select: ["documentId"],
              },
            },
          },
        },
      }),
      // Project membership comes from the "Individual contributors" component,
      // matching what the public site shows on a project page. Only published
      // projects are returned; their titles are already public metadata.
      strapi.db.query(PROJECT_UID).findMany({
        where: { publishedAt: { $notNull: true } },
        select: ["documentId", "title", "locale"],
        populate: {
          individualContributors: {
            populate: {
              person: {
                select: ["documentId"],
              },
            },
          },
        },
      }),
    ]);

    const model = strapi.contentType(PERSON_UID);
    const attributes = model?.attributes || {};
    const modelTypes: string[] = Array.isArray(attributes?.type?.enum)
      ? attributes.type.enum
      : [];
    const modelSubtypes = Object.entries(SUBTYPE_FIELDS).flatMap(([type, field]) => {
      const values = attributes?.[field]?.enum;
      return Array.isArray(values) ? values.map((value: string) => ({ type, value })) : [];
    });
    const modelTitles: string[] = Array.isArray(attributes?.title?.enum)
      ? attributes.title.enum
      : [];

    // Admin API responses can be cached by intermediaries; emails must not be.
    ctx.set("Cache-Control", "no-store");
    ctx.body = {
      data: buildPeopleEmailPayload(people, teams, projects, {
        types: modelTypes,
        subtypes: modelSubtypes,
        titles: modelTitles,
      }),
    };
  };
}

/**
 * Admin-only endpoint used by the custom "Email lists" page. It returns only
 * published People profiles, because those are the people currently shown on
 * the public site, and never sends email itself.
 */
export function registerPeopleEmailListRoute(strapi: any) {
  strapi.server.routes({
    type: "admin",
    routes: [
      {
        method: "GET",
        path: "/people-emails",
        handler: createPeopleEmailListHandler(strapi),
        config: {
          policies: ["admin::isAuthenticatedAdmin"],
        },
      },
    ],
  });
}
