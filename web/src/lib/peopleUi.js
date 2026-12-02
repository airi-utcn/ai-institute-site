/**
 * Small UI dictionary for the People directory.
 *
 * Tab names and page copy still come from the localized People Page single
 * type when available. These labels cover structural controls (tabs fallback,
 * category chips, sort options, empty states) that are not stored in Strapi.
 */

const UI = {
  en: {
    all: "All",
    people: "people",
    peopleTabs: "People categories",
    unspecified: "Unspecified",
    researchers: "Researchers",
    formerResearchers: "Former Researchers",
    staff: "Staff",
    students: "Students",
    visiting: "Visitors",
    external: "External",
    alumni: "Alumni",
    searchAll: "Search all people by name, title, or department…",
    searchIn: "Search {tab} by name, title, or department…",
    searchTeams: "Search teams by name, department, member, or project…",
    category: "Category",
    allCategories: "All categories",
    sectionSwitcher: "People or teams",
    viewSwitcher: "Cards or graph",
    sortBy: "Sort by",
    clearAllFilters: "Clear all filters",
    clearSearch: "Clear search",
    showing: "Showing {count} {label}",
    showingCategory: "Showing {count} {category} {label}",
    resultsFor: "{count} results for “{query}” in {tab}",
    resultsForOne: "1 result for “{query}” in {tab}",
    noResultsInTab: "No matches in {tab}.",
    matchesInOtherTabs: "Matches in other tabs",
    matchesIn: "{count} in {tab}",
    noPeopleInTab: "No {label} yet.",
    noPeopleInCategory: "No {category} in {tab}.",
    showAll: "Show all {label}",
    noPeopleMatch: "No people match your filters.",
    nameAsc: "Name: A to Z",
    nameDesc: "Name: Z to A",
    citationsDesc: "Citations: High to Low",
    citationsAsc: "Citations: Low to High",
    formerResearcher: "Former Researcher",
    visitPeriod: "Visit period",
    graphShowing: "Showing {count} of {total} people",
    noGraphMatches: "No people match the current filters.",
    graphTitle: "AIRI People Graph",
    graphSearch: "Jump to person, department or project…",
  },
  ro: {
    all: "Toate",
    people: "persoane",
    peopleTabs: "Categorii de persoane",
    unspecified: "Nespecificat",
    researchers: "Cercetători",
    formerResearchers: "Cercetători foști",
    staff: "Personal",
    students: "Studenți",
    visiting: "Vizitatori",
    external: "Externi",
    alumni: "Absolvenți",
    searchAll: "Caută toate persoanele după nume, titlu sau departament…",
    searchIn: "Caută în {tab} după nume, titlu sau departament…",
    searchTeams: "Caută echipe după nume, departament, membru sau proiect…",
    category: "Categorie",
    allCategories: "Toate categoriile",
    sectionSwitcher: "Persoane sau echipe",
    viewSwitcher: "Carduri sau grafic",
    sortBy: "Sortează după",
    clearAllFilters: "Șterge toate filtrele",
    clearSearch: "Șterge căutarea",
    showing: "Se afișează {count} {label}",
    showingCategory: "Se afișează {count} {category} din {label}",
    resultsFor: "{count} rezultate pentru „{query}” în {tab}",
    resultsForOne: "1 rezultat pentru „{query}” în {tab}",
    noResultsInTab: "Niciun rezultat în {tab}.",
    matchesInOtherTabs: "Rezultate în alte taburi",
    matchesIn: "{count} în {tab}",
    noPeopleInTab: "Nu există {label} momentan.",
    noPeopleInCategory: "Nu există {category} în {tab}.",
    showAll: "Arată toate {label}",
    noPeopleMatch: "Nicio persoană nu corespunde filtrelor.",
    nameAsc: "Nume: A–Z",
    nameDesc: "Nume: Z–A",
    citationsDesc: "Citări: descrescător",
    citationsAsc: "Citări: crescător",
    formerResearcher: "Cercetător fost",
    visitPeriod: "Perioada vizitei",
    graphShowing: "Se afișează {count} din {total} persoane",
    noGraphMatches: "Nicio persoană nu corespunde filtrelor curente.",
    graphTitle: "Graficul persoanelor AIRI",
    graphSearch: "Sari la persoană, departament sau proiect…",
  },
};

export function getPeopleUi(locale) {
  return UI[locale === "ro" ? "ro" : "en"];
}

export function formatUi(template, values = {}) {
  if (!template) return "";
  return template.replace(/\{(\w+)\}/g, (match, key) =>
    Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : match
  );
}
