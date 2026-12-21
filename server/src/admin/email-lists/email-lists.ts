export interface EmailProject {
  documentId: string;
  title: string;
  role: string | null;
}

export interface EmailPerson {
  documentId: string;
  name: string;
  email: string | null;
  type: string | null;
  subtype: string | null;
  title: string | null;
  department: { documentId: string; name: string } | null;
  teams: Array<{ documentId: string; name: string }>;
  projects: EmailProject[];
}

export interface EmailOptions {
  types: string[];
  subtypes: Array<{ type: string; value: string }>;
  titles: string[];
  departments: Array<{ documentId: string; name: string }>;
  teams: Array<{ documentId: string; name: string }>;
  projects: Array<{ documentId: string; title: string }>;
}

export type GroupBy = "type" | "subtype" | "department" | "team" | "project" | "all";

export type EmailStatus = "has" | "missing" | "invalid";

export interface EmailFilters {
  types: string[];
  subtypes: string[];
  titles: string[];
  departmentIds: string[];
  teamIds: string[];
  projectIds: string[];
  emailStatuses: EmailStatus[];
  query: string;
}

export interface EmailGroup {
  key: string;
  label: string;
  people: EmailPerson[];
}

export const NONE = "__none__";

const TYPE_ORDER = ["staff", "researcher", "student", "visiting", "external", "alumni"];

const TYPE_LABELS: Record<string, string> = {
  staff: "Staff",
  researcher: "Researchers",
  student: "Students & interns",
  visiting: "Visitors",
  external: "External collaborators",
  alumni: "Alumni",
};

const SUBTYPE_LABELS: Record<string, string> = {
  resident_researcher: "Resident researcher",
  affiliated_researcher: "Affiliated researcher",
  alumni_AIRI: "AIRI alum",
  alumni_UTCN: "UTCN alum",
  visiting_researcher: "Visiting researcher",
  visiting_scholar: "Visiting scholar",
  visiting_student: "Visiting student",
  industry_partner: "Industry partner",
  guest_speaker: "Guest speaker",
  media_press: "Media & press",
  other_guest: "Other guest",
  highschool: "High-school student",
  university: "University student",
  mentor: "Mentor",
  industrial_research_fellow: "Industrial research fellow",
};

export function humanize(value: string): string {
  const text = value.replace(/[_-]+/g, " ").trim();
  return text ? text[0].toUpperCase() + text.slice(1) : "";
}

export function personTypeLabel(type: string | null): string {
  if (!type) return "No person type";
  return TYPE_LABELS[type] || humanize(type);
}

export function personSubtypeLabel(type: string | null, subtype: string | null): string {
  if (!subtype) return "No sub-type";
  return SUBTYPE_LABELS[subtype] || humanize(subtype);
}

/** Group label for "Group by → Person sub-type". */
export function subtypeGroupLabel(person: EmailPerson): string {
  if (person.subtype) return personSubtypeLabel(person.type, person.subtype);
  if (person.type) return `${personTypeLabel(person.type)} · no sub-type`;
  return "No person type";
}

export function describePerson(person: EmailPerson): string {
  const projects = (person.projects || []).map((project) =>
    project.role ? `${project.title} (${project.role})` : project.title,
  );

  const parts = [
    person.title || null,
    personTypeLabel(person.type),
    person.subtype ? personSubtypeLabel(person.type, person.subtype) : null,
    person.department?.name || null,
    person.teams?.length ? person.teams.map((team) => team.name).join(", ") : null,
    projects.length ? projects.join(", ") : null,
  ];

  return parts.filter(Boolean).join(" · ");
}

export function isEmail(value: string | null | undefined): boolean {
  return typeof value === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export function emailAddresses(people: EmailPerson[]): string[] {
  const seen = new Set<string>();
  const emails: string[] = [];

  for (const person of people) {
    const email = person.email?.trim();
    if (!email || !isEmail(email)) continue;

    const key = email.toLowerCase();
    if (seen.has(key)) continue;

    seen.add(key);
    emails.push(email);
  }

  return emails;
}

/** Number of people whose email is present but does not look like an address. */
export function invalidEmailCount(people: EmailPerson[]): number {
  return people.filter((person) => Boolean(person.email?.trim()) && !isEmail(person.email)).length;
}

/** Number of people with no email at all. */
export function missingEmailCount(people: EmailPerson[]): number {
  return people.filter((person) => !person.email?.trim()).length;
}

/**
 * Builds a `mailto:` URL. Addresses go in BCC by default so a group message
 * does not expose every recipient to everyone else.
 */
export function mailtoHref(emails: string[], { bcc = true }: { bcc?: boolean } = {}): string {
  if (emails.length === 0) return "";

  const addresses = emails.map((email) => encodeURIComponent(email)).join(",");
  return `mailto:?${bcc ? "bcc" : "to"}=${addresses}`;
}

/** Copy format accepted by common mail apps when pasted into To/BCC. */
export function copyableAddresses(emails: string[]): string {
  return emails.join(", ");
}

/**
 * Mail clients and operating systems can shorten very long `mailto:` URLs.
 * The link still contains every address; this threshold only drives a warning
 * telling the admin to use "Copy addresses" instead.
 */
export const MAILTO_WARN_LENGTH = 1800;

export function mailtoMayBeTruncated(href: string): boolean {
  return href.length > MAILTO_WARN_LENGTH;
}

/**
 * Every filter is a multi-select. An empty selection means "do not restrict".
 * Selected values inside one filter are combined with OR; different filters
 * are combined with AND. The NONE sentinel matches people without a value.
 */
function matchesSelected(selected: string[], value: string | null): boolean {
  if (selected.length === 0) return true;
  return selected.includes(value || NONE);
}

function matchesRelated(selected: string[], documentIds: string[]): boolean {
  if (selected.length === 0) return true;
  if (documentIds.length === 0) return selected.includes(NONE);
  return documentIds.some((documentId) => selected.includes(documentId));
}

function matchesEmailStatus(statuses: EmailStatus[], email: string | null): boolean {
  if (statuses.length === 0) return true;

  const value = email?.trim();
  return statuses.some((status) => {
    if (status === "missing") return !value;
    if (status === "invalid") return Boolean(value) && !isEmail(email);
    return isEmail(email);
  });
}

export function filterPeople(people: EmailPerson[], filters: EmailFilters): EmailPerson[] {
  const query = filters.query.trim().toLowerCase();
  const types = filters.types || [];
  const subtypes = filters.subtypes || [];
  const titles = filters.titles || [];
  const departmentIds = filters.departmentIds || [];
  const teamIds = filters.teamIds || [];
  const projectIds = filters.projectIds || [];
  const emailStatuses = filters.emailStatuses || [];

  return people.filter((person) => {
    if (!matchesSelected(types, person.type)) return false;
    if (!matchesSelected(subtypes, person.subtype)) return false;
    if (!matchesSelected(titles, person.title)) return false;
    if (!matchesSelected(departmentIds, person.department?.documentId || null)) return false;
    if (!matchesRelated(teamIds, (person.teams || []).map((team) => team.documentId))) {
      return false;
    }
    if (!matchesRelated(projectIds, (person.projects || []).map((project) => project.documentId))) {
      return false;
    }
    if (!matchesEmailStatus(emailStatuses, person.email)) return false;

    if (query) {
      const haystack = [
        person.name,
        person.email || "",
        person.title || "",
        personTypeLabel(person.type),
        person.subtype ? personSubtypeLabel(person.type, person.subtype) : "",
        person.department?.name || "",
        ...(person.teams || []).map((team) => team.name),
        ...(person.projects || []).flatMap((project) => [project.title, project.role || ""]),
      ]
        .join(" ")
        .toLowerCase();

      if (!haystack.includes(query)) return false;
    }

    return true;
  });
}

function groupKey(prefix: string, value: string): string {
  return `${prefix}:${value || NONE}`;
}

function addToGroup(
  groups: Map<string, EmailGroup>,
  key: string,
  label: string,
  person: EmailPerson,
): void {
  const existing = groups.get(key);
  if (existing) {
    existing.people.push(person);
    return;
  }

  groups.set(key, {
    key,
    label,
    people: [person],
  });
}

function compareGroupLabels(a: EmailGroup, b: EmailGroup): number {
  const aIsNone = a.key.endsWith(`:${NONE}`);
  const bIsNone = b.key.endsWith(`:${NONE}`);
  if (aIsNone !== bIsNone) return aIsNone ? 1 : -1;
  return a.label.localeCompare(b.label, undefined, { sensitivity: "base" });
}

function compareTypeOrder(aType: string, bType: string): number {
  if (aType === NONE) return 1;
  if (bType === NONE) return -1;

  const aIndex = TYPE_ORDER.indexOf(aType);
  const bIndex = TYPE_ORDER.indexOf(bType);

  if (aIndex === -1 && bIndex === -1) return 0;
  if (aIndex === -1) return 1;
  if (bIndex === -1) return -1;
  return aIndex - bIndex;
}

function compareTypeGroups(a: EmailGroup, b: EmailGroup): number {
  const aType = a.key.slice("type:".length);
  const bType = b.key.slice("type:".length);
  return compareTypeOrder(aType, bType) || compareGroupLabels(a, b);
}

function compareSubtypeGroups(a: EmailGroup, b: EmailGroup): number {
  const [, aType] = a.key.split(":");
  const [, bType] = b.key.split(":");
  return compareTypeOrder(aType, bType) || compareGroupLabels(a, b);
}

/**
 * Turns the flat People list into the mailing groups shown on the page.
 * Grouping by team or project can place the same person in several groups,
 * which is intentional: each group is its own independent mailing list.
 */
export function groupPeople(people: EmailPerson[], groupBy: GroupBy): EmailGroup[] {
  if (groupBy === "all") {
    return people.length > 0
      ? [{ key: "all", label: "Everyone", people: [...people] }]
      : [];
  }

  const groups = new Map<string, EmailGroup>();

  for (const person of people) {
    if (groupBy === "type") {
      addToGroup(
        groups,
        groupKey("type", person.type || ""),
        personTypeLabel(person.type),
        person,
      );
    } else if (groupBy === "subtype") {
      addToGroup(
        groups,
        `subtype:${person.type || NONE}:${person.subtype || NONE}`,
        subtypeGroupLabel(person),
        person,
      );
    } else if (groupBy === "department") {
      const documentId = person.department?.documentId || "";
      addToGroup(
        groups,
        groupKey("department", documentId),
        person.department?.name || "No department",
        person,
      );
    } else if (groupBy === "team") {
      if (person.teams.length === 0) {
        addToGroup(groups, groupKey("team", ""), "No team", person);
      } else {
        for (const team of person.teams) {
          addToGroup(groups, groupKey("team", team.documentId), team.name, person);
        }
      }
    } else {
      const projects = person.projects || [];
      if (projects.length === 0) {
        addToGroup(groups, groupKey("project", ""), "No project", person);
      } else {
        for (const project of projects) {
          addToGroup(groups, groupKey("project", project.documentId), project.title, person);
        }
      }
    }
  }

  const result = Array.from(groups.values());

  for (const group of result) {
    group.people.sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
    );
  }

  if (groupBy === "type") return result.sort(compareTypeGroups);
  if (groupBy === "subtype") return result.sort(compareSubtypeGroups);
  return result.sort(compareGroupLabels);
}
