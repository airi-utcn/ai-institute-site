const BODY_EN = `This explorer is a **bounded, query-time view** of how AIRi's people, publications, laboratories, projects, teams, departments, and research topics connect. It is built from Strapi records when you open it — there is no separate graph database to maintain.

### Why the graph is bounded

Each view keeps a limited number of nodes and links so it stays fast and readable. When there are more matches than the view can hold, the most strongly connected and most cited items are kept first.

That means a paper can be absent from a particular view even though it exists in the institute's records. This is most likely when the paper is connected only to a person or project that already has many more prominent papers.

The node panel shows both numbers: the connections that exist in the full graph and the connections visible in the current view.

### How to see more

- **Scope to this** on a person, laboratory, project, team, or department to focus on its neighbourhood.
- Use the **type chips** to hide node types you do not need. Hiding publications, for example, reveals the organisational network.
- Use the **year, laboratory, department, project, and topic** filters to narrow the view.

### Looking for every paper?

The [paper graph](/research/paper-graph) is the full publication atlas. It covers every graph-eligible paper and organises them by macro and meso layers down to the individual paper. This explorer is the directory of connections; the paper graph is the atlas.`;

const BODY_RO = `Acest explorator este o **vedere limitată, construită la momentul interogării** a modului în care persoanele, publicațiile, laboratoarele, proiectele, echipele, departamentele și temele de cercetare AIRi sunt conectate. Este construit din înregistrările Strapi atunci când îl deschizi — nu există o bază de date separată pentru graf.

### De ce graful este limitat

Fiecare vedere păstrează un număr limitat de noduri și legături pentru a rămâne rapidă și lizibilă. Când există mai multe potriviri decât poate cuprinde vederea, sunt păstrate mai întâi elementele cel mai puternic conectate și cele mai citate.

Asta înseamnă că o lucrare poate lipsi dintr-o anumită vedere, chiar dacă există în evidențele institutului. Este cel mai probabil atunci când lucrarea este conectată doar la o persoană sau un proiect care are deja multe alte lucrări proeminente.

Panoul nodului arată ambele numere: conexiunile care există în graful complet și conexiunile vizibile în vederea curentă.

### Cum să vezi mai mult

- Folosește **Domeniu** pe o persoană, un laborator, un proiect, o echipă sau un departament pentru a te concentra pe vecinătatea acestuia.
- Folosește **filtrele de tip** pentru a ascunde tipurile de noduri de care nu ai nevoie. Ascunderea publicațiilor, de exemplu, scoate la iveală rețeaua organizațională.
- Folosește filtrele de **an, laborator, departament, proiect și temă** pentru a restrânge vederea.

### Cauți fiecare lucrare?

[Graful lucrărilor](/research/paper-graph) este atlasul complet al publicațiilor. Acoperă fiecare lucrare eligibilă pentru graf și le organizează pe straturi macro și mezo până la lucrarea individuală. Acest explorator este directorul conexiunilor; graful lucrărilor este atlasul.`;

export const DEFAULT_GRAPH_HELP = {
  label: "How the graph works",
  title: "How the graph works",
  body: BODY_EN,
};

export const DEFAULT_GRAPH_HELP_RO = {
  label: "Cum funcționează graful",
  title: "Cum funcționează graful",
  body: BODY_RO,
};

export function resolveGraphHelp(help, locale = "en") {
  const defaults = locale === "ro" ? DEFAULT_GRAPH_HELP_RO : DEFAULT_GRAPH_HELP;
  return {
    label: help?.label?.trim() || defaults.label,
    title: help?.title?.trim() || defaults.title,
    body: help?.body?.trim() || defaults.body,
  };
}
