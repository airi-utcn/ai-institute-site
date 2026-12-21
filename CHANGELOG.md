# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- **Events on laboratory pages**: events can now be linked to one or more laboratories with the **Related Laboratories** field, and published events appear in the **News** tab of each linked laboratory alongside its news items.
- **Admin email lists**: an admin-only **Email lists** page groups published People profiles by person type, person sub-type, department, team or direct project contribution, and filters them with consistent multi-select person type/sub-type/job title/department/team/project/email-status filters plus free-text search. Selections inside one filter use OR and different filters use AND, active filters are shown as removable chips, and each group opens in an external mail app as a BCC `mailto:` link or copies the addresses. Strapi does not send anything, and the endpoint follows People/email permissions.
- **More footer social icons**: editors can pick WhatsApp, Instagram, Facebook, X, Bluesky, Mastodon, Threads, Telegram, Discord, ResearchGate, ORCID, Google Scholar or RSS for a footer social link in Strapi, and each renders its brand icon; unknown platforms keep the generic link icon.
- **Knowledge graph query interface and laboratory graph**:
  - `/search/knowledge-graph` is now a faceted, URL-shareable explorer over people, publications, laboratories, projects, teams, departments, and research topics.
  - Supports text search, type/year/lab/department/project/topic filters, node inspection, and scope narrowing.
  - The current scope is shown below the search bar and can be cleared from there; the similarity and external co-author toggles explain what they add.
  - Dense views stay readable: publications use square markers and only show their labels on hover, while people use a distinct colour and structural anchors and macro topics keep their labels.
  - Node-type filters now control the graph itself; hiding publications shows the membership, project, team, and department network, and removed types are also left out of the context added around each match.
  - Bounded graph views keep the scope root and every visible node connected: structural links outrank topic tags when the edge limit is reached, department scopes include their affiliated teams, projects, and laboratories, and the inspector distinguishes visible from total connections.
  - The bounded-view note is now a **How the graph works** card explaining the per-view limits, ranking, and the paper-graph alternative. Its button label, title, and Markdown body are editable and localized on the Search Page single type.
  - New `GET /api/knowledge-graph` returns a bounded, cached projection with published content only; preview sessions bypass the shared cache.
  - Laboratory pages have a new **Graph** tab showing the union of explicitly linked publications and papers authored by the laboratory's members, with optional similarity and external co-author overlays.
- **Richer publication details and author credits**:
  - Ordered author credits that link AIRi profiles or keep external authors publication-only, with publication-specific affiliations.
  - Author portraits on publication detail pages and automatic synchronization of linked credits into the Authors relation.
  - BibTeX viewing and copying alongside the existing download, uploaded or YouTube/Vimeo presentation videos, and an optional source-code link.
  - Optional DOI autofill (Crossref/DataCite) with review before applying, and explicit People profile creation for unlinked authors.
- **"Pending review" widget on the Strapi admin homepage**:
  - Lists everything that is not live on the website, grouped by content type: never-published drafts and published entries that have pending edits.
  - Uses the existing, permission-checked Content Manager views (`__status` filters `draft` and `published-modified`), so no new backend endpoints are required and editors only see content types they can read.
  - Each row deep-links to the entry's edit view in the Content Manager (current locale included); single-type content is checked per locale.
  - Results are cached in the browser for 2 minutes and can be refreshed manually; the widget shows when the data was last updated, so revisiting the dashboard does not re-query every content type.
- **Native Strapi v5 Internationalization (i18n)**:
  - Enabled `@strapi/plugin-i18n` with 11 supported locales: `en` (default), `ro`, `bg`, `de`, `el`, `es`, `fr`, `it`, `lv`, `tr`, `zh`.
  - Added 12 localized Single Types in Strapi to manage site-wide static and promotional content dynamically:
    - `global`: Site settings, localized navigation bar items, and footer labels.
    - `home-page`: Hero section, mission/about preview, feature highlights, and section titles.
    - `about-page`: Mission statements, research vision, values, leadership, and about page sections.
    - `contact-page`: Contact details, addresses, inquiry topics, and feedback form placeholders.
    - `engagement-page`: Industry collaboration highlights, student programs, and partnership details.
    - `news-page`: News, events, careers, awards, and seminar section headers and filter labels.
    - `people-page`: Leadership team headers, staff categories, directory labels, and filter titles.
    - `research-page`: Research themes, departments, projects, publications, thesis, and results page labels.
    - `resources-page`: Resource categories, download actions, filter labels, and empty states.
    - `media-page`: Media gallery headers, photo/video descriptions, and press labels.
    - `search-page`: Universal search, classic search tabs, chatbot interface copy, and knowledge graph search labels.
    - `timeline-page`: Institute history header and milestone event cards.
- **I18n Content Migration Script (`server/scripts/migrate-i18n.js`)**:
  - Automated migration tool using Strapi's Document Service API.
  - Automatically provisions required Strapi locales if missing.
  - Maps nested keys from translation files into structured Strapi attributes.
  - Links all 11 locale translations under identical `documentId` records to maintain proper document localization groupings.
  - Idempotent: safe to run multiple times without duplicating entries.
- **Bundled Translation Assets for Production Containers (`server/messages/`)**:
  - Translation files (`en.json`, `ro.json`, `fr.json`, etc.) are packaged directly into the Strapi server image build context (`/app/messages`).
  - Allows zero-downtime execution of migrations in Docker environments via `docker compose exec`.
- **Dynamic Frontend Locale Context**:
  - Created `web/src/context/LocaleContext.js` providing `LocaleProvider`, `useLocale()`, and `useGlobalData()` hooks.
  - Added Strapi client helpers (`getGlobal(locale)`, `getSingleType(endpoint, locale)`) in `web/src/lib/strapi.js` with query parameter encoding.
  - Updated `LanguageSwitcher` to support all 11 languages with cookie-based persistence (`NEXT_LOCALE`) and synchronized reloads.
- **Documentation**:
  - Added a comprehensive production migration tutorial.
  - Updated [`SETUP.md`](./SETUP.md) with i18n migration instructions for local and Docker development.

### Changed
- **Publications listing rework**:
  - The publications page now uses server-side pagination (25 per page), search, filtering and sorting through shareable URL query parameters.
  - Only the current page is fetched and serialized; the filter sidebar, result counts, empty/error states and pagination were rebuilt.
  - The search field keeps its own debounced draft state, so typing no longer re-renders the filter lists or gets overwritten by in-flight navigations.
  - Added `research-page` Strapi fields and i18n migration mappings for all publication listing labels.
- **Publication and department page performance**:
  - Publication listings now request only the columns they render, dropping embedding vectors, raw import metadata and other unused fields from Strapi responses.
  - Raw Strapi records are no longer serialized into the browser payload for transformed content.
  - Publication collections use the Next.js Data Cache again instead of bypassing it, and cold renders fetch known pages in small parallel batches.
  - Cached Strapi fetches carry resource tags so the revalidation webhook can invalidate every route that uses a changed collection.
  - The sitemap is generated on demand from hourly-cached slug collections, so a production build no longer needs Strapi to be reachable and crawlers never receive a static-only sitemap.
- **Frontend Architecture**:
  - Replaced static file-based localization across all routes with dynamic server-side and client-side Strapi CMS data fetching.
  - `RootLayout` (`web/src/app/layout.js`) dynamically reads `NEXT_LOCALE` cookie and passes localized `global` navigation and footer data to all child components.
  - Research pages (`departments`, `projects`, `publications`, `thesis`, `themes`, `results`) updated to consume Strapi dynamic single types.
- **Docker Compose Production Setup**:
  - Retained image-based production deployment while supporting running database migrations seamlessly inside running or ephemeral containers.

### Removed
- **Footer EERTIS button**: removed the EERTIS shortcut, its `eertisUrl` field in the Strapi footer component, and the frontend default URL.
- **Legacy Static i18n System**:
  - Completely uninstalled `next-intl` from `web/package.json`.
  - Removed `web/next.config.mjs` Next-Intl plugin wrapper.
  - Removed legacy configuration file `web/src/i18n.js`.
  - Deleted static JSON translation files from `web/src/messages/`.

### Fixed
- **Researcher citation counts**:
  - A failed Google Scholar refresh no longer overwrites cached counts with 0; the last known value is kept and a failed batch stops early instead of delaying the People page for every profile.
  - Counts are refreshed at most once per 24 hours, concurrent requests share one in-flight refresh, and a 429 pauses refreshes for several hours (honouring `Retry-After`) so the shared university IP is not hammered.
- **Publication listing regressions**:
  - Research-theme cards and laboratory/search links now pass theme slugs; legacy name-based `?theme=` URLs still resolve case-insensitively.
  - Source filtering treats publications without an explicit `sourceKind` as manual, matching the badge they render.
  - Citation counts flow through the detail transform again, and legacy `NULL` counts are backfilled so "Most cited" sorts highest-first.
  - Publication author filter options come from actual authors and author credits instead of the whole people directory.
  - A failed Strapi request now shows the retry state instead of the empty state, and failed facet builds are no longer cached as empty lists for an hour.
  - The publication search clear control uses its own localized `Clear search` label.
  - Regenerated Strapi content-type definitions for the new `research-page` publication labels.
