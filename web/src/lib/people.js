/**
 * Shared helpers for working with people and teams.
 *
 * These are intentionally small and reusable so that pages such as
 * departments and laboratories can keep the same rules: a person that is
 * already part of any team should not also show up as an independent
 * researcher/individual contributor.
 */

// Google Scholar citation scraping is paused while Scholar rate-limits the
// production server. Flip this back to true to restore citation badges,
// citation sorting and the graph citation glow without changing call sites.
export const SCHOLAR_CITATIONS_ENABLED = false;

const normalizePersonKey = (person) => {
  const slug = String(person?.slug || '').trim().toLowerCase();
  const name = String(person?.name || '').trim().toLowerCase();

  if (slug && slug !== 'null') return `slug:${slug}`;
  if (name && name !== 'null') return `name:${name}`;
  return null;
};

export function buildTeamMemberKeys(teams = []) {
  const keys = new Set();

  teams.forEach((team) => {
    (team?.members || []).forEach((member) => {
      const key = normalizePersonKey(member?.person);
      if (key) keys.add(key);
    });
  });

  return keys;
}

export function isPersonInTeams(person, teamMemberKeys = []) {
  const key = normalizePersonKey(person);
  return Boolean(key && teamMemberKeys.has(key));
}

export function getPeopleOutsideTeams(people = [], teams = []) {
  const teamMemberKeys = buildTeamMemberKeys(teams);
  return people.filter((person) => !isPersonInTeams(person, teamMemberKeys));
}

export function getPeopleCount(people = [], teams = []) {
  return getPeopleOutsideTeams(people, teams).length + buildTeamMemberKeys(teams).size;
}

/**
 * Human-friendly labels for the subtype values stored on person records.
 *
 * `label` is the full label used on profile badges. `shortLabel` is used for
 * the directory's category chips. Both have Romanian variants because the
 * directory supports the `ro` locale.
 */
export const RESEARCHER_CATEGORIES = [
  {
    type: "researcher",
    subtype: "resident_researcher",
    label: "AIRi Resident Researcher",
    labelRo: "Cercetător rezident AIRi",
    shortLabel: "Resident",
    shortLabelRo: "Rezident",
  },
  {
    type: "researcher",
    subtype: "affiliated_researcher",
    label: "AIRi Affiliated Researcher",
    labelRo: "Cercetător afiliat AIRi",
    shortLabel: "Affiliated",
    shortLabelRo: "Afiliat",
  },
  {
    type: "visiting",
    subtype: "visiting_researcher",
    label: "Visiting Researcher",
    labelRo: "Cercetător vizitator",
    shortLabel: "Visiting researcher",
    shortLabelRo: "Cercetător vizitator",
  },
  {
    type: "external",
    subtype: "industrial_research_fellow",
    label: "Industrial Research Fellow",
    labelRo: "Cercetător din industrie",
    shortLabel: "Industrial fellow",
    shortLabelRo: "Cercetător din industrie",
  },
];

const toSubtypeOption = (entry) => ({
  value: entry.value ?? entry.subtype,
  label: entry.label,
  labelRo: entry.labelRo || entry.label,
  shortLabel: entry.shortLabel || entry.label,
  shortLabelRo: entry.shortLabelRo || entry.labelRo || entry.label,
});

const researcherCategories = RESEARCHER_CATEGORIES.filter(
  (category) => category.type === "researcher"
).map(toSubtypeOption);

/**
 * Every subtype the directory knows how to display and filter, grouped by the
 * tab it belongs to. `former` reuses the researcher categories because former
 * researchers keep their original subtype.
 */
export const PERSON_SUBTYPE_GROUPS = {
  researcher: researcherCategories,
  former: researcherCategories,
  visiting: [
    ...RESEARCHER_CATEGORIES.filter((category) => category.type === "visiting"),
    {
      type: "visiting",
      value: "visiting_scholar",
      label: "Visiting Scholar",
      labelRo: "Savant vizitator",
      shortLabel: "Visiting scholar",
      shortLabelRo: "Savant vizitator",
    },
    {
      type: "visiting",
      value: "visiting_student",
      label: "Visiting Student",
      labelRo: "Student vizitator",
      shortLabel: "Visiting student",
      shortLabelRo: "Student vizitator",
    },
    {
      type: "visiting",
      value: "industry_partner",
      label: "Industry Partner",
      labelRo: "Partener industrial",
      shortLabel: "Industry partner",
      shortLabelRo: "Partener industrial",
    },
    {
      type: "visiting",
      value: "guest_speaker",
      label: "Guest Speaker",
      labelRo: "Invitat special",
      shortLabel: "Guest speaker",
      shortLabelRo: "Invitat special",
    },
    {
      type: "visiting",
      value: "media_press",
      label: "Media / Press",
      labelRo: "Mass-media",
      shortLabel: "Media / press",
      shortLabelRo: "Mass-media",
    },
    {
      type: "visiting",
      value: "other_guest",
      label: "Other Guest",
      labelRo: "Alt invitat",
      shortLabel: "Other guest",
      shortLabelRo: "Alt invitat",
    },
  ].map(toSubtypeOption),
  external: [
    {
      type: "external",
      value: "mentor",
      label: "Mentor",
      labelRo: "Mentor",
      shortLabel: "Mentor",
      shortLabelRo: "Mentor",
    },
    ...RESEARCHER_CATEGORIES.filter((category) => category.type === "external"),
  ].map(toSubtypeOption),
  student: [
    {
      type: "student",
      value: "highschool",
      label: "Highschool Student",
      labelRo: "Elev de liceu",
      shortLabel: "Highschool",
      shortLabelRo: "Liceu",
    },
    {
      type: "student",
      value: "university",
      label: "University Student",
      labelRo: "Student universitar",
      shortLabel: "University",
      shortLabelRo: "Universitate",
    },
  ].map(toSubtypeOption),
  alumni: [
    {
      type: "alumni",
      value: "alumni_AIRI",
      label: "AIRi Alumni",
      labelRo: "Absolvent AIRi",
      shortLabel: "AIRi alumni",
      shortLabelRo: "Absolvent AIRi",
    },
    {
      type: "alumni",
      value: "alumni_UTCN",
      label: "UTCN Alumni",
      labelRo: "Absolvent UTCN",
      shortLabel: "UTCN alumni",
      shortLabelRo: "Absolvent UTCN",
    },
  ].map(toSubtypeOption),
};

/** Turn a snake_case/camelCase subtype into a readable fallback label. */
export function formatSubtypeLabel(subtype) {
  if (!subtype) return "";

  return String(subtype)
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .split(/\s+/)
    .map((word) => {
      const upper = word.toUpperCase();
      if (upper === "AIRI" || upper === "UTCN") return upper;
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(" ");
}

/**
 * Read the subtype from either a transformed person record (`subtype`) or a
 * raw Strapi record (`type_researcher`, `type_visiting`, …).
 */
export function resolvePersonSubtype(person) {
  if (!person) return "";

  if (person.subtype) return person.subtype;

  const attributes = person.attributes ?? person;
  const type = attributes.type || person.type;
  if (!type) return "";

  return attributes[`type_${type}`] || "";
}

export function getSubtypeGroup(type) {
  if (!type) return [];
  const key = type === "researcher" ? "researcher" : type;
  return PERSON_SUBTYPE_GROUPS[key] || [];
}

export function getSubtypeOption(type, subtype) {
  if (!subtype) return null;
  return getSubtypeGroup(type).find((option) => option.value === subtype) || null;
}

export function getSubtypeLabelForType(type, subtype, locale = "en") {
  if (!subtype) return "";

  const option = getSubtypeOption(type, subtype);
  if (!option) return formatSubtypeLabel(subtype);

  return locale === "ro" ? option.labelRo || option.label : option.label;
}

export function getPersonSubtypeLabel(person, locale = "en") {
  if (!person) return "";

  const subtype = resolvePersonSubtype(person);
  if (!subtype) return "";

  const type = person.isFormerResearcher ? "former" : person.type;
  return getSubtypeLabelForType(type, subtype, locale);
}

export function getPersonSubtypeShortLabel(person, locale = "en") {
  if (!person) return "";

  const subtype = resolvePersonSubtype(person);
  if (!subtype) return "";

  const type = person.isFormerResearcher ? "former" : person.type;
  const option = getSubtypeOption(type, subtype);
  if (!option) return formatSubtypeLabel(subtype);

  return locale === "ro"
    ? option.shortLabelRo || option.labelRo || option.label
    : option.shortLabel || option.label;
}

export function getResearcherCategory(person) {
  if (!person) return null;

  const subtype = resolvePersonSubtype(person);
  return RESEARCHER_CATEGORIES.find(
    ({ type, subtype: categorySubtype }) =>
      type === person.type && categorySubtype === subtype
  ) || null;
}

export function getResearcherCategoryLabel(person, locale = "en") {
  const category = getResearcherCategory(person);
  if (!category) return "";

  return locale === "ro" ? category.labelRo || category.label : category.label;
}
