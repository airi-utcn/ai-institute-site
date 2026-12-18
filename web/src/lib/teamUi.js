/**
 * Localized fallback labels for team cards. Page-specific dictionaries may
 * override these through the optional `t` prop, but cards should never fall
 * back to English when rendered on a Romanian page.
 */

const UI = {
  en: {
    lead: "Team Lead",
    members: "Members",
    projects: "Projects",
    "members.teams": "Members",
    "members.projects": "Projects",
    showMore: "Show more",
    showLess: "Show less",
    "phases.planned": "Planned",
    "phases.ongoing": "Ongoing",
    "phases.ended": "Ended",
    "phases.completed": "Completed",
    "phases.archived": "Archived",
    "phases.unknown": "Status unknown",
  },
  ro: {
    lead: "Coordonator echipă",
    members: "Membri",
    projects: "Proiecte",
    "members.teams": "Membri",
    "members.projects": "Proiecte",
    showMore: "Arată mai mult",
    showLess: "Arată mai puțin",
    "phases.planned": "Planificat",
    "phases.ongoing": "În derulare",
    "phases.ended": "Încheiat",
    "phases.completed": "Finalizat",
    "phases.archived": "Arhivat",
    "phases.unknown": "Stare necunoscută",
  },
};

export function getTeamUi(locale = "en") {
  return UI[locale === "ro" ? "ro" : "en"];
}
