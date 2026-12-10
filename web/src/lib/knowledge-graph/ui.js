/**
 * Localised copy for the knowledge-graph explorer chrome.
 *
 * The graph projection and query results only carry data. Everything the user
 * reads around that data lives here so the explorer is not hard-coded English.
 * Topic and entity labels still come from Strapi (default locale), matching the
 * topology contract documented on `getKnowledgeGraphSource`.
 */

const EN = {
  title: "Knowledge Graph",
  subtitle:
    "Explore AIRi people, publications, laboratories, projects, and topics. Everything is connected through authorship, membership, and research similarity.",
  requestFailed: "Request failed ({status})",
  loadFailed: "Failed to load the knowledge graph.",
  loadFailedShort: "Failed to load the knowledge graph.",
  scopeWhole: "Whole institute",
  loading: "Loading…",
  membersPapers: "{count} members · {papers} papers",
  nodesLinks: "{nodes} nodes · {links} links",
  updating: "Updating…",
  searchLabel: "Search the knowledge graph",
  searchPlaceholder: "Search people, publications, labs, projects, or topics…",
  clearSearch: "Clear search",
  filters: "Filters",
  scope: "Scope",
  clearScope: "Clear scope",
  publicationsHidden:
    "Publications are hidden. Remaining links come from membership, projects, teams, and departments; topics need publications to appear, so they stay out of this view.",
  fromYear: "From year",
  toYear: "To year",
  any: "Any",
  laboratory: "Laboratory",
  allLaboratories: "All laboratories",
  department: "Department",
  allDepartments: "All departments",
  project: "Project",
  allProjects: "All projects",
  topic: "Topic",
  allTopics: "All topics",
  similarPapers: "Similar papers",
  similarPapersHint:
    "Add links between papers with related content, even when they share no authors or topics.",
  externalCoauthors: "External co-authors",
  externalCoauthorsHint: "Include authors from outside this laboratory.",
  clearFilters: "Clear filters",
  matches: "{count} matches",
  viewLimitedTitle:
    "Large result sets are bounded. Open a node and choose Scope to see all links.",
  viewLimited: "view limited",
  loadingGraph: "Loading the knowledge graph…",
  noNodes: "No nodes match this view.",
  noEntities:
    "No entities match this view. Try another search or clear the filters.",
  dragHint: "Drag to pan · scroll to zoom · hover for labels · click to inspect",
  fitGraph: "Fit graph",
  zoomIn: "Zoom in",
  showLegend: "Show legend",
  hideLegend: "Hide legend",
  legendNodes: "Nodes",
  legendLinks: "Links",
  flagLab: "lab",
  flagAuthor: "author",
  panelExplicit: "explicit lab paper",
  panelMemberAuthored: "member-authored",
  closeDetails: "Close details",
  connections: "Connections",
  publications: "Publications",
  year: "Year",
  type: "Type",
  citations: "Citations",
  graph: "Graph",
  eligible: "eligible",
  reference: "reference",
  connectionsFull:
    "{degree} connections in the full graph · showing {shown} in this view",
  openPage: "Open page",
  scopeTitle:
    "Rebuild the graph around this node and prioritise its direct connections.",
  scopeButton: "Scope to see all links",
  authors: "Authors",
  connected: "Connected ({count})",
  types: {
    person: { label: "People", singular: "Person" },
    publication: { label: "Publications", singular: "Publication" },
    laboratory: { label: "Laboratories", singular: "Laboratory" },
    project: { label: "Projects", singular: "Project" },
    team: { label: "Teams", singular: "Team" },
    department: { label: "Departments", singular: "Department" },
    topic: { label: "Topics", singular: "Topic" },
  },
  edges: {
    authored: "Authored",
    labPublication: "Lab publication",
    memberOf: "Member of",
    taggedWith: "Topic",
    contributesTo: "Contributes to",
    teamMember: "Team member",
    projectTeam: "Team project",
    belongsTo: "Belongs to",
    inDepartment: "Department",
    similarTo: "Similar paper",
  },
  // Match reasons are fixed sentinel strings produced by `runKnowledgeGraphQuery`.
  reasons: {
    name: "name or title match",
    relatedContext: "related author, topic, or context match",
    related: "related match",
  },
  // Strapi fills structural node subtitles with a canonical English word. Map
  // those sentinels back to localised copy; free-form values (a department name
  // or a year) pass through unchanged.
  subtitles: {
    person: "Person",
    publication: "Publication",
    laboratory: "Laboratory",
    project: "Project",
    team: "Team",
    department: "Department",
    topic: "Topic",
    researchDomain: "Research domain",
  },
};

const RO = {
  title: "Graf de cunoștințe",
  subtitle:
    "Explorează persoanele, publicațiile, laboratoarele, proiectele și temele AIRi. Totul este conectat prin autorat, apartenență și similaritate de cercetare.",
  requestFailed: "Cererea a eșuat ({status})",
  loadFailed: "Nu s-a putut încărca graful de cunoștințe.",
  loadFailedShort: "Nu s-a putut încărca graful de cunoștințe.",
  scopeWhole: "Întregul institut",
  loading: "Se încarcă…",
  membersPapers: "{count} membri · {papers} lucrări",
  nodesLinks: "{nodes} noduri · {links} legături",
  updating: "Se actualizează…",
  searchLabel: "Caută în graful de cunoștințe",
  searchPlaceholder: "Caută persoane, publicații, laboratoare, proiecte sau teme…",
  clearSearch: "Golește căutarea",
  filters: "Filtre",
  scope: "Domeniu",
  clearScope: "Golește domeniul",
  publicationsHidden:
    "Publicațiile sunt ascunse. Legăturile rămase provin din apartenență, proiecte, echipe și departamente; temele au nevoie de publicații pentru a apărea, așa că rămân în afara acestei vizualizări.",
  fromYear: "Din anul",
  toYear: "Până în anul",
  any: "Oricare",
  laboratory: "Laborator",
  allLaboratories: "Toate laboratoarele",
  department: "Departament",
  allDepartments: "Toate departamentele",
  project: "Proiect",
  allProjects: "Toate proiectele",
  topic: "Temă",
  allTopics: "Toate temele",
  similarPapers: "Publicații similare",
  similarPapersHint:
    "Adaugă legături între publicații cu conținut apropiat, chiar dacă nu au autori sau teme comune.",
  externalCoauthors: "Coautori externi",
  externalCoauthorsHint: "Include autori din afara acestui laborator.",
  clearFilters: "Golește filtrele",
  matches: "{count} potriviri",
  viewLimitedTitle:
    "Seturile mari de rezultate sunt limitate. Deschide un nod și alege „Domeniu” pentru a vedea toate legăturile.",
  viewLimited: "vedere limitată",
  loadingGraph: "Se încarcă graful de cunoștințe…",
  noNodes: "Niciun nod nu corespunde acestei vizualizări.",
  noEntities:
    "Nicio entitate nu corespunde acestei vizualizări. Încearcă altă căutare sau golește filtrele.",
  dragHint:
    "Trage pentru a deplasa · derulează pentru zoom · treci cu mouse-ul pentru etichete · clic pentru detalii",
  fitGraph: "Încadrează graful",
  zoomIn: "Mărește",
  showLegend: "Arată legenda",
  hideLegend: "Ascunde legenda",
  legendNodes: "Noduri",
  legendLinks: "Legături",
  flagLab: "lab",
  flagAuthor: "autor",
  panelExplicit: "lucrare de laborator explicită",
  panelMemberAuthored: "scrisă de membri",
  closeDetails: "Închide detaliile",
  connections: "Conexiuni",
  publications: "Publicații",
  year: "An",
  type: "Tip",
  citations: "Citări",
  graph: "Graf",
  eligible: "eligibil",
  reference: "referință",
  connectionsFull:
    "{degree} conexiuni în graful complet · {shown} afișate în această vizualizare",
  openPage: "Deschide pagina",
  scopeTitle:
    "Reconstruiește graful în jurul acestui nod și prioritizează conexiunile sale directe.",
  scopeButton: "Domeniu pentru a vedea toate legăturile",
  authors: "Autori",
  connected: "Conectate ({count})",
  types: {
    person: { label: "Persoane", singular: "Persoană" },
    publication: { label: "Publicații", singular: "Publicație" },
    laboratory: { label: "Laboratoare", singular: "Laborator" },
    project: { label: "Proiecte", singular: "Proiect" },
    team: { label: "Echipe", singular: "Echipă" },
    department: { label: "Departamente", singular: "Departament" },
    topic: { label: "Teme", singular: "Temă" },
  },
  edges: {
    authored: "Autor",
    labPublication: "Publicație de laborator",
    memberOf: "Membru al",
    taggedWith: "Temă",
    contributesTo: "Contribuie la",
    teamMember: "Membru al echipei",
    projectTeam: "Echipă de proiect",
    belongsTo: "Aparține de",
    inDepartment: "Departament",
    similarTo: "Publicație similară",
  },
  reasons: {
    name: "potrivire după nume sau titlu",
    relatedContext: "potrivire prin autor, temă sau context",
    related: "potrivire conexă",
  },
  subtitles: {
    person: "Persoană",
    publication: "Publicație",
    laboratory: "Laborator",
    project: "Proiect",
    team: "Echipă",
    department: "Departament",
    topic: "Temă",
    researchDomain: "Domeniu de cercetare",
  },
};

export function getGraphUi(locale) {
  return locale === "ro" ? RO : EN;
}

/** Replace `{name}` placeholders without pulling in an i18n dependency. */
export function formatGraphText(template, values = {}) {
  if (!template) return "";
  return template.replace(/\{(\w+)\}/g, (match, key) =>
    Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : match,
  );
}

// Canonical English subtitle values produced by `getKnowledgeGraphSource`.
const SUBTITLE_KEYS = {
  Person: "person",
  Publication: "publication",
  Laboratory: "laboratory",
  Project: "project",
  Team: "team",
  Department: "department",
  Topic: "topic",
  "Research domain": "researchDomain",
};

/** Localise a structural subtitle, leaving free-form values untouched. */
export function localizeNodeSubtitle(node, ui) {
  const subtitle = node?.subtitle;
  const key = subtitle && SUBTITLE_KEYS[subtitle];
  return key ? ui.subtitles[key] : subtitle;
}

const REASON_KEYS = {
  "name or title match": "name",
  "related author, topic, or context match": "relatedContext",
  "related match": "related",
};

/** Localise a query match reason, leaving unknown values untouched. */
export function localizeMatchReason(reason, ui) {
  const key = reason && REASON_KEYS[reason];
  return key ? ui.reasons[key] : reason;
}
