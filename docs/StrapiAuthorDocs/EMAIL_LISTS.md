# Email lists

**Email lists** is a page in the Strapi admin sidebar for collecting the email addresses of people
already recorded under **Content Manager → Person**. It is meant for administrators who need to
send a message to a group of people from their own email app.

Strapi does not send any email from this page. It only builds the recipient list and opens a
prefilled message in your default mail app, or copies the addresses to the clipboard.

## Who can use it

The page is visible to admin accounts that can read **Person** in the Content Manager. The server
checks the same permission, including the permission to read the **Email** field, so a role without
access to people's email addresses cannot load the page.

Only **published** Person profiles are listed. Publish a profile if someone is missing from a list
you expect them to be in.

Project information comes from the **Individual contributors** component on each **published**
project. A person is linked to a project when their Person profile is selected there; being in a
team that works on a project does not automatically add them to that project's list. Project titles
are public metadata and are shown even if the admin role cannot edit projects.

## Using the page

1. Open **Email lists** in the admin sidebar.
2. Choose how to split the people into lists under **Group into lists by**:
   - **Person type** — Staff, Researchers, Students & interns, Visitors, External collaborators,
     Alumni.
   - **Person sub-type** — the detailed value inside each person type, such as Resident researcher,
     Affiliated researcher, University student, High-school student, Visiting scholar, Industry
     partner, Mentor, or AIRI/UTCN alum. People without a sub-type are grouped by their person type.
   - **Department** — one list per department, plus people with no department.
   - **Team** — one list per team. Someone in several teams appears in each relevant list.
   - **Project** — one list per published project, plus people who are not a direct contributor to
     any project. Someone in several projects appears in each relevant list.
   - **One list for everyone** — a single list with everyone who matches the filters.
3. Optionally narrow the list with the filters. Every filter accepts any number of values; leaving a
   filter empty means it does not restrict the list. Values selected inside one filter are combined
   with OR, while different filters are combined with AND. For example, selecting **Researchers** and
   **Students & interns** keeps both types, but also selecting **AI** keeps only people from those
   types who are in the AI department.
   - **Person types** — any number of types, or people with no person type.
   - **Sub-types** — any number of sub-types, or people with no sub-type. The choices are limited to
     the selected person types; removing a person type also removes its sub-types from this filter.
   - **Job titles** — any number of titles recorded on the Person profile, such as Professor or PhD
     Student, or people with no title.
   - **Departments** — any number of departments, or people with no department.
   - **Teams** — any number of teams, or people with no team.
   - **Projects** — any number of projects, or people who are not direct project contributors.
   - **Email status** — any combination of has a valid email, is missing an email, or has an invalid
     email address.
   - **Search** — matches names, email addresses, job titles, person types and sub-types, department
     names, team names, project titles and project roles.
4. The **Active filters** row lists every selected value. Remove one with its cross button, or use
   **Clear filters** to reset everything at once.
5. Each group has its own **Open in mail app** and **Copy addresses** buttons.

**Open in mail app** puts all addresses in **BCC**, so recipients do not see each other's addresses.
Your mail app opens a new message; write and send it there. **Copy addresses** copies a
comma-separated list that can be pasted into the To, Cc or BCC field of another app.

Very large groups can produce a very long mail link. Some mail apps shorten these links. If a group
is large, use **Copy addresses** to make sure every recipient is included.

## Notes

- People without an email address are still shown in the group, marked **No email**. Invalid
  addresses are not included in the mail link or copied list.
- A person can appear in more than one group when grouping by team or project. This is intentional:
  each card is an independent mailing list.
- The page reads the current published People, Team and Project data each time it is opened. It does
  not store a separate mailing list.
- The page does not create a Strapi email campaign, use the Strapi email provider, or send anything
  on your behalf.
