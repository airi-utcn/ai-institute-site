const PERSON_UID = "api::person.person";
const TEAM_UID = "api::team.team";

const SUBTYPE_FIELDS: Record<string, string> = {
  researcher: "type_researcher",
  student: "type_student",
  visiting: "type_visiting",
  external: "type_external",
  alumni: "type_alumni",
};

export interface PeopleEmailPerson {
  documentId: string;
  name: string;
  email: string | null;
  type: string | null;
  subtype: string | null;
  department: { documentId: string; name: string } | null;
  teams: Array<{ documentId: string; name: string }>;
}

export interface PeopleEmailOptions {
  types: string[];
  departments: Array<{ documentId: string; name: string }>;
  teams: Array<{ documentId: string; name: string }>;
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

function normalizeEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim();
  return email || null;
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
  const value = (row as Record<string, unknown>)[field];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function sortByName<T extends { name: string }>(items: T[]): T[] {
  return items.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}

/**
 * Converts raw Person and Team rows into the small, stable payload the admin
 * page needs. Keeping this pure makes it easy to test without booting Strapi.
 */
export function buildPeopleEmailPayload(
  personRows: PersonRow[],
  teamRows: TeamRow[],
  modelTypes: string[] = [],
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
        department,
        teams: sortByName([...(teamsByPerson.get(row.documentId) || [])]),
      },
    ];
  });

  sortByName(people);

  const departments = new Map<string, { documentId: string; name: string }>();
  const teams = new Map<string, { documentId: string; name: string }>();
  const typeSet = new Set<string>(modelTypes.filter(Boolean));

  for (const person of people) {
    if (person.department) departments.set(person.department.documentId, person.department);
    for (const team of person.teams) teams.set(team.documentId, team);
    if (person.type) typeSet.add(person.type);
  }

  return {
    generatedAt: now.toISOString(),
    people,
    options: {
      types: Array.from(typeSet),
      departments: sortByName(Array.from(departments.values())),
      teams: sortByName(Array.from(teams.values())),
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

    const [people, teams] = await Promise.all([
      strapi.db.query(PERSON_UID).findMany({
        where: { publishedAt: { $notNull: true } },
        select: [
          "documentId",
          "fullName",
          "firstName",
          "lastName",
          "email",
          "type",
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
    ]);

    const model = strapi.contentType(PERSON_UID);
    const modelTypes: string[] = Array.isArray(model?.attributes?.type?.enum)
      ? model.attributes.type.enum
      : [];

    // Admin API responses can be cached by intermediaries; emails must not be.
    ctx.set("Cache-Control", "no-store");
    ctx.body = {
      data: buildPeopleEmailPayload(people, teams, modelTypes),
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
