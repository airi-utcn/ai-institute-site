# Procedures and Regulations page

The page at `/about/procedures-regulations` is powered by the localized **Regulations Page** single type. It is meant for long-form policies, procedures, and reference links.

## Open the page

1. Open the Strapi admin panel.
2. Go to **Content Manager → Single Types → Regulations Page**.
3. Select the locale you want to edit.
4. Save a draft, preview it, then publish it when the copy is ready.

## Page fields

| Field | Purpose |
| --- | --- |
| `eyebrow` | Small label above the title, for example `Governance` |
| `title` | Main page title |
| `subtitle` | Short introduction under the title |
| `tocTitle` | Heading for the generated table of contents, for example `On this page` |
| `backToTop` | Label for the desktop back-to-top link |
| `emptyState` | Message shown when the dynamic zone has no blocks yet |
| `content` | The page body, built from dynamic-zone blocks |

All fields are localized. Translate each locale separately.

## Content blocks

The `content` dynamic zone uses the same shared blocks as other long-form pages:

| Block | Use it for |
| --- | --- |
| **Rich text** | Policies, paragraphs, lists, and inline links |
| **Section** | A titled section with rich body text and optional media |
| **Card** | One linked reference, download, or related page |
| **Card Grid** | A group of reference links or related pages |
| **Call to action** | A highlighted banner with one or two buttons |
| **Focus item** | A short highlighted rule or note |
| **Media** | An image, video, or downloadable file |
| **Slider** | A small image gallery |
| **Quote** | An emphasized statement or citation |
| **Separator** | A section heading and scroll target |

Drag blocks to change their order.

## Table of contents and anchor links

The table of contents on the left is generated automatically from **Separator** blocks that have a visible heading style. To add an entry:

1. Add a **Separator** block where the section starts.
2. Enter a `Label`, for example `General provisions`.
3. Enter an `Anchor ID`, for example `general-provisions`.
4. Keep the style as `heading` (the default).

The entry is numbered and linked automatically. To link to it from text or a card, use `#general-provisions` (with the `#`).

The `line` and `spacer` separator styles do not appear in the table of contents. A separator with style `spacer` is also skipped.

Anchor IDs must be lowercase letters, numbers, and hyphens. Do not type a leading `#` in the Anchor ID field.

If a table-of-contents entry is missing, check that the separator has a label, an anchor ID, and a style other than `spacer`.

## Preview and publish

Use **Preview** from the entry actions to check the draft version. Preview respects the locale currently selected in Strapi and does not publish changes.

Before publishing:

- Check that the right locale is selected.
- Check the block order and every link.
- Open the table of contents and test each anchor.
- Check media and downloads.
- Publish after the draft preview looks correct.
