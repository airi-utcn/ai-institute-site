export const DEFAULT_GRAPH_HELP = {
  label: "How the graph works",
  title: "How the graph works",
  body: `This explorer is a **bounded, query-time view** of how AIRi's people, publications, laboratories, projects, teams, departments, and research topics connect. It is built from Strapi records when you open it — there is no separate graph database to maintain.

### Why the graph is bounded

Each view keeps a limited number of nodes and links so it stays fast and readable. When there are more matches than the view can hold, the most strongly connected and most cited items are kept first.

That means a paper can be absent from a particular view even though it exists in the institute's records. This is most likely when the paper is connected only to a person or project that already has many more prominent papers.

The node panel shows both numbers: the connections that exist in the full graph and the connections visible in the current view.

### How to see more

- **Scope to this** on a person, laboratory, project, team, or department to focus on its neighbourhood.
- Use the **type chips** to hide node types you do not need. Hiding publications, for example, reveals the organisational network.
- Use the **year, laboratory, department, project, and topic** filters to narrow the view.

### Looking for every paper?

The [paper graph](/research/paper-graph) is the full publication atlas. It covers every graph-eligible paper and organises them by macro and meso layers down to the individual paper. This explorer is the directory of connections; the paper graph is the atlas.`,
};

export function resolveGraphHelp(help) {
  return {
    label: help?.label?.trim() || DEFAULT_GRAPH_HELP.label,
    title: help?.title?.trim() || DEFAULT_GRAPH_HELP.title,
    body: help?.body?.trim() || DEFAULT_GRAPH_HELP.body,
  };
}
