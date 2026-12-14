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

## Using the page

1. Open **Email lists** in the admin sidebar.
2. Choose how to split the people into lists under **Group by**:
   - **Person type** — Staff, Researchers, Students & interns, Visitors, External collaborators,
     Alumni.
   - **Department** — one list per department, plus people with no department.
   - **Team** — one list per team. Someone in several teams appears in each relevant list.
   - **One list for everyone** — a single list with everyone who matches the filters.
3. Optionally narrow the list with the person-type checkboxes, **Department**, **Team**, or the
   search box. Search matches names and email addresses.
4. Each group has its own **Open in mail app** and **Copy addresses** buttons.

**Open in mail app** puts all addresses in **BCC**, so recipients do not see each other's addresses.
Your mail app opens a new message; write and send it there. **Copy addresses** copies a
comma-separated list that can be pasted into the To, Cc or BCC field of another app.

Very large groups can produce a very long mail link. Some mail apps shorten these links. If a group
is large, use **Copy addresses** to make sure every recipient is included.

## Notes

- People without an email address are still shown in the group, marked **No email**. Invalid
  addresses are not included in the mail link or copied list.
- The page reads the current published People data each time it is opened. It does not store a
  separate mailing list.
- The page does not create a Strapi email campaign, use the Strapi email provider, or send anything
  on your behalf.
