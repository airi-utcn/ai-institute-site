# People and teams

How to add and update people, teams and the leadership page. For saving, publishing and the edit
view in general, see the [Content Manager basics](./CONTENT_MANAGER_BASICS.md).

## People

Open **Content Manager → Person**. Each person has a page at `/people/{slug}` and appears on
`/people`.

Person entries are **not translated**. There is one version for all languages, so there is no
language selector.

### Before you add someone

Search the list first, by last name and by first name, so you don't create a duplicate. People are
also linked from news items, events, projects and publications, and a duplicate splits those links
between two pages.

### Required fields

- **First Name**, **Last Name**
- **Bio**
- **Portrait**, a square-ish photo works best
- **Social Links**, a list of label + URL (email, website, LinkedIn, Google Scholar…). Pick an
  **Icon** for each

### Researcher profiles and citation rankings

When **Type** is `researcher`, you can save a draft while gathering profile links. Before
publishing or republishing, provide all four profiles. Existing published pages stay online
while you update the draft.

| Profile | Where to enter it |
| --- | --- |
| ORCID | **Orcid** ID or a Social Link to `https://orcid.org/…` |
| Scopus | Social Link to the author page at `https://www.scopus.com/authid/detail.uri?authorId=…` |
| Google Scholar | **Scholar Id** or a Social Link to `https://scholar.google.com/citations?user=…` |
| LinkedIn | Social Link to the personal profile at `https://www.linkedin.com/in/…` |

Use the full URL in each Social Link. The profile page also displays links generated from
the ORCID and Scholar IDs, so you only need to enter each profile once.

Google Scholar remains the default ranking on `/people`. To include someone in the Web of
Science (WoS) rankings, copy the totals **including self-citations** and **excluding
self-citations** from the same Web of Science citation report into the matching fields.
Editors maintain these figures manually. Enter the **Web of Science report date** if known
and update it when you refresh the figures. The profile shows this date alongside the
available counts. A report date requires at least one count and cannot be in the future.

The second count cannot exceed the first. Enter `0` for a confirmed zero and leave unknown
counts blank. Each ranking shows how many researchers in the filtered results have that
count. People without it appear last in alphabetical order.

### Slug

The slug is generated from the last name. If two people share a last name, the second gets a suffix
like `popescu-1`. In that case change it to something readable such as `ion-popescu`. Don't change
the slug of a published person, because links to their page will break.

### Type: which tab a person appears in

**Type** decides the tab on `/people`:

| Type | Tab | Extra field |
| --- | --- | --- |
| `researcher` (default) | Researchers | **Type Researcher**: `resident_researcher` or `affiliated_researcher` |
| `staff` | Staff | — |
| `student` | Students | **Type Student**: `highschool` or `university` |
| `visiting` | Visitors | **Type Visiting**: visiting researcher, scholar, student, industry partner, guest speaker… |
| `external` | External Collaborators | **Type External**: `mentor` or `industrial_research_fellow` |
| `alumni` | Alumni | **Type Alumni**: `alumni_AIRI` or `alumni_UTCN` |

Fill in the extra field only for the matching type. It's ignored for the others.

### Researcher categories

| Category | When to use it |
| --- | --- |
| **AIRi Resident Researcher** | A researcher physically based at AIRi |
| **AIRi Affiliated Researcher** | A researcher collaborating with AIRi from UTCN or another institution |
| **Visiting Researcher** | An international scientist hosted at AIRi for a defined period |
| **Industrial Research Fellow** | An industry researcher contributing to joint projects |

For **Visiting Researcher**, select `visiting` and `visiting_researcher`. Enter **Visit Start Date**
and **Visit End Date** before publishing. The two dates can match for a one-day visit. The period is
shown in the directory and on the person's profile. Previously published profiles remain visible
while editors add these dates.

Use the **Researchers** or **Former Researchers** tab on `/people` and the category chips below the
tabs to find people in these categories. The **Visitors** and **External** tabs have their own
category chips for their subtypes.

### Former researchers

Researchers move to **Former Researchers** on their own: when every project they are linked to
(directly or through a team) has an end date in the past, the site lists them as former. You don't
need to change their type. The end date is inclusive, so someone whose project ends today still
appears as a researcher today and moves to **Former Researchers** the next day.

### How the directory is organized

The directory has one primary row of tabs: **All**, **Researchers**, **Former Researchers**,
**Staff**, **Students**, **Visitors**, **External** and **Alumni**. Each tab has a count and the
counts always match the list you see.

When a tab has subtypes, a second row of category chips appears below it. For example, the
**Researchers** and **Former Researchers** tabs show Resident and Affiliated, **Visitors** shows the
visiting subtypes, and **External** shows Mentor and Industrial Research Fellow. The **All** and
**Staff** tabs have no category row. Categories with no people are hidden, and an **Unspecified**
chip appears only when older records have no subtype yet.

Search is scoped to the active tab and category. If a search has no matches in the current tab but
matches in another tab, the empty state offers links to those tabs. The filter state is stored in
the URL, so a filtered view can be bookmarked or shared (for example
`/people?tab=researcher&category=resident_researcher&q=vision`).

### Other fields

- **Title**: academic title (Professor, Associate Professor, PhD Student…).
- **Email**, **Phone**, **Location**: shown on the person's page.
- **Department**: the department the person belongs to. This also lists them on the department page.
- **Publications**: the person's publications. Many are added automatically by the publication
  import.
- **Scholar Id** and **Import Eligible**: used by the publication import. See the
  [paper graph author guide](./PAPER_GRAPH.md) before changing them.

## Teams

Open **Content Manager → Team**. Teams group people around a department, a laboratory or a set of
projects. Teams are **not translated**.

| Field | What it does |
| --- | --- |
| **Name**, **Subtitle**, **Description**, **Image** | How the team is presented |
| **Category** | `leadership`, `research`, `project`, `support` or `other` |
| **Members** | One row per person: the **Person**, their **Role** in the team (required), and **Is Lead** for team leads |
| **Department**, **Laboratory** | Where the team belongs. It's then listed on that page |
| **Projects** | The team's projects. Members count as working on them, which matters for [Former Researchers](#type-which-tab-a-person-appears-in) |
| **Display Order** | Sort order on the leadership page, lowest first |

### The leadership page

`/about/leadership` shows the teams with category **leadership**, sorted by **Display Order** and
then by name. Within a team, members with **Is Lead** ticked are shown first and highlighted.

To change the leadership page, edit those teams. For example, to add a board member, open the
board's team, add a row under **Members** and publish the team.

## Departments and laboratories

The coordinator and co-coordinator of a department or laboratory are set on the **Department** or
**Laboratory** entry, not on the person. A laboratory also has a **Researchers** list. A person's
**Department** field is what places them on a department page.

To show an item in a laboratory's **Results** tab, link the laboratory from the Result entry's
**Laboratories** field. To show an item in the **News** tab, use **Related Laboratories** on the
News Item or Event. You can link a laboratory, a project, both or neither. Set the links and
publish the entry in each language where it should appear.
