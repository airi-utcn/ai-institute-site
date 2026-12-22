# Laboratory Desk Reservations

Developer guide for the **AIRi @ UTCN Laboratory Desk Reservation System**.

---

## 1. Architecture & File Map

The browser talks only to Next.js BFF routes using the encrypted `HttpOnly` `airi_session` cookie; Next.js verifies the session and calls Strapi internally with `STRAPI_API_TOKEN` and verified `x-airi-user-*` headers.

```mermaid
flowchart LR
  Browser["Browser UI"] <-->|"Cookie + JSON"| BFF["Next.js BFF (/api/lab-desk-reservations/*)"]
  BFF -->|"JWE + jti Revocation Check"| Auth["airi_session Cookie"]
  BFF <-->|"STRAPI_API_TOKEN + x-airi-*"| Strapi["Strapi v5 Controller & Services"]
  Strapi <-->|"Advisory Locks + 3NF FKs"| PG[("PostgreSQL")]
```

- **Strapi Schemas:** `server/src/api/lab-desk/` (`lab_desks`), `lab-desk-reservation/` (`lab_desk_reservations`), `lab-desk-role/` (`lab_desk_roles`), and `laboratory/` (`laboratories`).
- **Strapi Backend (`server/src/api/lab-desk-reservation/`):**
  - `controllers/lab-desk-reservation.ts` & `document-middleware.ts` — endpoints and Content-API mutation guard.
  - `services/` — `room-layout.ts` (`14 × 40` grid, fixed `4 × 2` door, advisory locks), `people.ts` (lowercase email matching & RBAC), `analytics.ts` (`By Person`, `By Desk`, Top-3 Best Windows), `colleague-search.ts`, `occupancy.ts` (`Live Now` & custom window), `calendar-invite.ts` (`.ics` `REQUEST` / `CANCEL`), `migration.ts` (Admin UI layout & defaults backfill).
- **Next.js BFF & Auth (`web/src/`):**
  - `app/api/lab-desk-reservations/` (`route.js`, `layout/`, `analytics/`, `colleague-search/`, `occupancy/`), `app/api/auth/session/route.js`, `app/api/auth/signout/route.js`.
  - `lib/auth/session.js` & `lib/auth/clientSignOut.js` — JWE session cookies, server-side `jti` revocation, `x-airi-expected-email` guard, and cross-tab sign-out sync.
  - `app/research/desk-occupancy/` & `app/research/desk-finder/` — standalone protected pages.
- **UI Components (`web/src/components/laboratory/`):**
  - `LaboratoryDeskReservations.js` and `desk-reservations/` (`deskLogic.js`, `SpatialFloorPlan.js`, `FloorPlanEditor.js`, `DeskAnalyticsView.js`, `ColleagueFinderView.js`, `InstituteOccupancyView.js`, `SmartCancelModal.js`, `ResearcherAvatar.js`, `excelExport.js`).

---

## 2. Authentication, Sign-Out & Person Matching

- **OIDC + PKCE (`S256`):** Direct SSO redirect via `/api/auth/login` $\rightarrow$ Microsoft Entra ID / Keycloak (or `/api/dev-oidc` when `AUTH_DEV_MODE=true` locally) $\rightarrow$ `/api/auth/callback` (verifies RS256 `id_token` against provider JWKS and mints `HttpOnly`, `SameSite=Lax`, A256GCM-encrypted `airi_session` with a unique `jti`). See [authentication.md](./authentication.md).
- **Sign-Out & Stolen-Cookie Revocation:** `POST /api/auth/signout` revokes `jti` and token SHA-256 server-side (so replayed cookies fail immediately with `401`), expires `airi_session` (`Path=/`) and `airi_oidc` (`Path=/api/auth`), syncs all open tabs, and redirects to `/`. Mutating requests send `x-airi-expected-email` (`409 SESSION_MISMATCH` if another tab switched accounts).
- **Lowercase Email Matching & Visitors:** Login emails match published Strapi `Person` rows by `LOWER(TRIM(email))`. Matched users link `person` (`guest_name = NULL`) and show their Strapi portrait; unlisted visitors never pollute `/people` (`person = NULL`, `guest_name` stored, initials avatar shown, history preserved). Private emails are never exposed in reservation responses or the Signed-In header.

---

## 3. Normalized 3NF Database Schema

Only three tables were added (`lab_desks`, `lab_desk_reservations`, `lab_desk_roles`), linked to `laboratories` and `people` via Strapi `*_lnk` foreign-key tables without duplicating room, desk, or person fields. Laboratories sharing the same `roomNumber` normalize to one `room_key` and share physical desks and entrance placement.

```mermaid
erDiagram
  LABORATORIES ||--o{ LAB_DESKS : "lab_desks_laboratory_lnk"
  LAB_DESKS ||--o{ LAB_DESK_RESERVATIONS : "lab_desk_reservations_desk_lnk"
  PEOPLE ||--o{ LAB_DESK_RESERVATIONS : "lab_desk_reservations_person_lnk"
  PEOPLE ||--o{ LAB_DESK_ROLES : "lab_desk_roles_person_lnk"
  LABORATORIES }o--o{ LAB_DESK_ROLES : "lab_desk_roles_labs_lnk"

  LABORATORIES {
    boolean desk_reservations_enabled
    varchar calendar_invite_mode "disabled | opt_in | default_on | mandatory"
    int default_desk_count
    text desk_manager_emails
    int entrance_col_start "1..11 (default 3)"
    int entrance_row_start "1..39 (default 39)"
  }
  LAB_DESKS {
    varchar room_key
    int desk_number "1..99"
    varchar label "D1..DN"
    int col_start
    int col_span
    int row_start
    int row_span
    varchar orientation "vertical | horizontal"
    varchar desk_status "active | maintenance | disabled"
    varchar notes
  }
  LAB_DESK_RESERVATIONS {
    date date
    varchar start_time "08:00..21:30"
    varchar end_time "08:30..22:00"
    varchar reservation_status "active | cancelled"
    varchar user_object_id
    varchar user_email
    varchar guest_name "NULL when person FK linked"
    boolean calendar_invite_sent
  }
  LAB_DESK_ROLES {
    varchar role "desk_admin"
    boolean all_laboratories
    varchar user_email "Optional fallback if not in People"
  }
```

---

## 4. Core Features & Rules

- **Spatial `14 × 40` Floor Plan & Booking (`08:00–22:00`, 30-min slots):** Tap an available desk on desktop or phone to book. Occupied tiles render single portraits, `50/50` split tiles (2 occupants), or a `+N` popover (3+ occupants). A collapsible 28-slot 30-minute occupancy heatmap sits below the map.
- **Overlap & Concurrency Protection (UI + DB):** Users may book multiple rooms/desks on the same day only in **non-overlapping** intervals. The UI disables booking and lists conflicts on the button; `POST /api/lab-desk-reservations` acquires ordered PostgreSQL transactional advisory locks (`user+date`, then `room+date`) and rejects same-desk or cross-room personal overlaps with `409 Conflict`.
- **Cancellation (Soft Delete):** Bookings can be canceled from the desk tile, "Bookings on Selected Date", the synced left-panel "Cancel Booking" button, or the Analytics sitting log (`reservation_status = 'cancelled'`). Users cancel their own bookings; Desk Admins can cancel any booking in managed rooms.
- **Desk Admin RBAC (`Laboratory Desk Role` in Strapi Admin — Sparse Model):**
  - **Standard User (Default):** Anyone not in `Laboratory Desk Role` (and not assigned via existing lab fields) can book/cancel their own desks, view `My Analytics`, and use `Find Colleague`.
  - **Per-Laboratory Admin:** Entry in `Laboratory Desk Role` linking `person` (or `userEmail`), `allLaboratories = false`, and selected `laboratories`. Grants `Room Analytics`, `Edit Room Desks`, `Labs Occupancy` (for those rooms), and booking management.
  - **Admin on All Laboratories:** Entry in `Laboratory Desk Role` with `allLaboratories = true` grants full admin access across all rooms.
  - **Coexistence & `userEmail` Scope:** Coexists with `Laboratory.coordinator`, `coCoordinator`, and `deskManagerEmails`. Leave `userEmail` empty when `person` is linked; fill `userEmail` **only** for staff/IT users who do not have a Strapi `Person` profile.
- **Blueprint Editor & Fixed-Size Entrance Door:** Admins can drag, resize (`min 2 × 3`), rotate, add, mark `maintenance`/`disabled`, `Reset to Default`, or delete desks (`409` if future bookings exist). Each room has **1 fixed-size (`4 × 2`, non-rotated) entrance door** stored on `public.laboratories` (`entrance_col_start`, `entrance_row_start`), repositioned only via drag-and-drop.
- **Analytics & Best Presence Window:** Standard users see `My Analytics`. Admins see `Room Analytics` (`By Person` and `By Desk` with persistent mode selection and `View Person` jump) plus the **Best Presence Window Finder** (Top-3 daily colleague overlap windows with `.xlsx` Excel export).
- **Find Colleague & `Labs Occupancy`:** `Find Colleague` performs diacritic-insensitive, room-scoped schedule search. `Labs Occupancy` (`AIRI` header group and `/research/desk-occupancy`) defaults to **`Live Now`** (`Europe/Bucharest`) and supports custom `Date` / `Time In` / `Time Out` windows with collapsible 30-min heatmaps, scoped to the admin's rooms (or all rooms when `allLaboratories = true`).
- **Outlook / Teams `.ics` Calendar Sync:** Controlled per laboratory via `calendarInviteMode` (`default_on` | `opt_in` | `mandatory` | `disabled`). Sends a formal `.ics` (`METHOD:REQUEST`) **only** to the user's email (never to physical room screens) with `SUMMARY:AIRi Working Hours, <Lab> (Room <N>), Desk <D#>`, empty `LOCATION`, deterministic `UID:airi-desk-<documentId>@airi.utcluj.ro`, `WORKINGELSEWHERE`, `TRANSP:TRANSPARENT`, `PARTSTAT=ACCEPTED;RSVP=FALSE`, and no `VALARM`. Canceling dispatches `METHOD:CANCEL` (`SEQUENCE:1`, `STATUS:CANCELLED`).

---

## 5. API Endpoints

| Next.js BFF Route | Role | Purpose |
| :--- | :--- | :--- |
| `GET /api/lab-desk-reservations?laboratory=<slug>&date=<YYYY-MM-DD>&sig=<sig>` | Signed-in | Room layout, `entrance`, `calendarInviteMode`, day bookings, `myOtherReservations`, `viewer`, delta `sig`. |
| `POST /api/lab-desk-reservations` | Signed-in | Transactional desk booking (`201` / `409`) + optional `.ics` `METHOD:REQUEST`. |
| `DELETE /api/lab-desk-reservations?id=<documentId>` | Owner / Admin | Soft-cancels booking (`204`) + `.ics` `METHOD:CANCEL` if invite was sent. |
| `PUT /api/lab-desk-reservations/layout` | Desk Admin | Saves `14 × 40` desk layout and fixed `4 × 2` entrance coordinates. |
| `GET /api/lab-desk-reservations/analytics` | Signed-in / Admin | Personal analytics; admins also get `By Desk` schedules & Top-3 Best Windows. |
| `GET /api/lab-desk-reservations/colleague-search` | Signed-in | Room-scoped colleague schedule search across `[startDate, endDate]`. |
| `GET /api/lab-desk-reservations/occupancy` | Desk Admin | `mode=live` (default) or `mode=window` multi-lab occupancy (`?checkOnly=1` supported). |
| `GET /api/auth/session` & `POST /api/auth/signout` | Cookie | Live session/avatar lookup and server-side `jti` revocation + cookie clear. |

---

## 6. Testing

```bash
# Strapi backend, 3NF DB, RBAC, concurrency & .ics integration tests (17 tests):
docker exec ai-institute-site-strapi-1 npm run test:lab-desks

# Next.js BFF auth, cookie revocation & UI logic unit tests (49 tests):
docker exec ai-institute-site-nextjs-1 npm run test:lab-desks
```
