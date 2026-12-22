# Institutional login for AIRi reservations

The public site uses institutional OIDC sign-in for equipment and laboratory
desk reservations. Visitors can browse the equipment catalog. The equipment
reservation form and the desk schedule require sign-in.

> **Local development:** `./scripts/dev/setup.sh` enables a development-only
> OIDC provider mounted at `/api/dev-oidc` inside the Next.js app
> (`AUTH_DEV_MODE=true`, `AUTH_OIDC_ISSUER=http://localhost:3000/api/dev-oidc`,
> `AUTH_CLIENT_ID=airi-dev-web`, `AUTH_CLIENT_SECRET=dev-oidc-secret`,
> `AUTH_ALLOWED_EMAIL_DOMAINS=example.test`). Enter any `@example.test` email
> (default `dev@example.test`) on the sign-in page. It exercises the real
> authorization-code + PKCE + ID-token verification flow. The provider returns
> 404 in production and whenever `AUTH_DEV_MODE` is not `true`; never deploy
> with `AUTH_DEV_MODE=true`. The production sections below apply to real
> deployments.

The frontend works with **Microsoft Entra ID** or **Keycloak** (or any other
standard OIDC provider). The only difference is configuration.

Strapi admin is intentionally **not** part of this flow. It keeps local admin
accounts and is separate from the reservation login.

---

## 1. Microsoft Entra ID

Ask the department that manages UTCN Microsoft accounts for **one web app
registration**:

- Platform: **Web**
- Redirect URI:
  - Deployed: `https://<your-site>/api/auth/callback`
  - Local development: `http://localhost:3000/api/auth/callback`
- API permissions: `openid`, `profile`, `email`, delegated `User.Read`
- Grant admin consent
- Single-tenant only (no personal Microsoft accounts)

The site uses the authorization-code flow with PKCE. It verifies the ID token
signature, issuer, audience, and nonce against the provider's JWKS.

---

## 2. Keycloak

Create a realm, for example `utcn`, and a client for the website.

### Client settings

- **Client ID:** `airi-web`
- **Client authentication:** On (confidential) if you want a client secret.
  Off is also supported for a public PKCE-only client.
- **Standard flow:** Enabled
- **Direct access grants:** Disabled
- **Valid redirect URIs:**
  - `https://<your-site>/api/auth/callback`
  - `http://localhost:3000/api/auth/callback`
- **Web origins:**
  - `https://<your-site>`
  - `http://localhost:3000`
- **Client scopes:** `openid`, `profile`, `email`
- **PKCE:** the app always sends `code_challenge_method=S256`; no special
  setting is required in recent Keycloak versions, but you can set the client's
  advanced PKCE method to `S256`.

### Groups / roles claim

If you want to restrict access by group:

1. Open the client scopes assigned to `airi-web` (usually `profile` or a
   dedicated `groups` scope).
2. Add a **Group Membership** mapper.
3. Set the token claim name to `groups`.
4. Enable **Add to ID token** and **Add to userinfo**.
5. Decide whether to emit the full group path. Keycloak's default is a path
   such as `/airi/staff`. The site strips the leading slash when matching, so
   `AUTH_ALLOWED_GROUPS=/airi/staff` and `AUTH_ALLOWED_GROUPS=airi/staff` are
   equivalent.

If you use realm roles instead of groups, add a **User Realm Role** mapper with
the token claim name `groups` and multivalued enabled.

### Keycloak brokering Entra ID

If Keycloak sits in front of Entra ID:

- Add an OpenID Connect identity provider in Keycloak pointing at Entra.
- Make sure the `email`, `given_name`, `family_name`, and `name` mappers are
  enabled.
- The website only talks to Keycloak, so `AUTH_OIDC_ISSUER` is the Keycloak
  realm URL, not the Entra issuer.
- Keycloak's `sub` becomes the stable `userObjectId`. Existing reservations are
  still found by email, so the change does not break the reservation list.

### Skipping the Keycloak login form

By default Keycloak shows its own username/password form with a list of
identity providers. To send users straight to the Entra ID broker, set the
Keycloak identity-provider alias:

```bash
AUTH_OIDC_IDP_HINT=UTAzure
```

The value is the **Alias** on the Keycloak identity provider (for example
`UTAzure`), not its display name. The app forwards it as `kc_idp_hint` on the
authorization request. Leave it empty to keep the normal Keycloak login page.

### Keycloak logout

The app clears its own encrypted session cookie on sign-out. It does not call
Keycloak's `end_session_endpoint`, so the Keycloak SSO session can remain alive
until it expires or the user signs out of Keycloak. RP-initiated logout can be
added later if needed.

---

## 3. Environment variables

Set these on the Next.js service.

### Entra ID

```bash
AUTH_MICROSOFT_TENANT_ID=<tenant-id>
# AUTH_OIDC_ISSUER is not needed for Entra when the tenant ID is set.

AUTH_CLIENT_ID=<client-id>
AUTH_CLIENT_SECRET=<client-secret>
AUTH_TOKEN_AUTH_METHOD=client_secret_post

AUTH_URL=https://<your-site>
AUTH_REDIRECT_URI=https://<your-site>/api/auth/callback
AUTH_SECRET=<random-secret>
```

### Keycloak

```bash
AUTH_OIDC_ISSUER=https://sso.example.com/realms/utcn
AUTH_CLIENT_ID=airi-web
AUTH_CLIENT_SECRET=<keycloak-client-secret>
# Keycloak's default client authenticator accepts both; use basic if your
# client is configured for Client Secret Basic only.
AUTH_TOKEN_AUTH_METHOD=client_secret_basic

AUTH_URL=https://<your-site>
AUTH_REDIRECT_URI=https://<your-site>/api/auth/callback
AUTH_SECRET=<random-secret>

AUTH_PROVIDER_NAME=Keycloak
AUTH_PROVIDER_LABEL=Continue with Keycloak
# Optional: skip the Keycloak login form and go straight to the Entra broker.
# The value is the identity-provider alias from the Keycloak admin console.
AUTH_OIDC_IDP_HINT=UTAzure
```

### Shared

```bash
AUTH_SCOPES="openid profile email"
AUTH_ALLOWED_EMAIL_DOMAINS=utcluj.ro
# Optional. For Keycloak, paths such as /airi/staff are accepted.
AUTH_ALLOWED_GROUPS=
AUTH_SESSION_MAX_AGE_HOURS=12
```

`AUTH_CLIENT_SECRET` is optional for a public PKCE-only client. If it is empty,
the token request is sent without a client secret.

`AUTH_PROVIDER_NAME` and `AUTH_PROVIDER_LABEL` only change the login page text
and button. They do not affect the OIDC flow.

---

## 4. What is protected

| Route | Access |
|---|---|
| `/equipment` | Public catalog |
| `/api/equipment` | Public catalog data |
| `/api/equipment/[id]` | Public, numeric ID only |
| `/reserve/[id]` | Login required |
| `POST /api/reservations` | Login required |
| `GET /api/reservations` | Login required; returns only the caller's rows |
| `GET /api/lab-desk-reservations` | Login required; room layout, viewer permissions & day bookings |
| `POST /api/lab-desk-reservations` | Login required |
| `DELETE /api/lab-desk-reservations` | Login required; caller's booking (or Desk Admin / Lab Manager) |
| `PUT /api/lab-desk-reservations/layout` | Login required + Desk Admin / Lab Manager RBAC |
| `GET /api/lab-desk-reservations/analytics` | Login required; occupancy heatmap, co-presence & desk recommendations |
| `GET /api/lab-desk-reservations/colleague-search` | Login required; room-scoped colleague schedule finder |
| `GET /api/lab-desk-reservations/occupancy` | Login required + Desk Admin RBAC; `Live Now` (default) & custom `Date` / `Time In` / `Time Out` multi-laboratory occupancy |
| `/research/desk-occupancy` | Login required + Desk Admin RBAC; standalone Multi-Laboratory Occupancy page |

The reservation email, first name, last name, and stable subject ID are taken
from the encrypted session cookie. The browser cannot supply a different email.

### Laboratory desk reservations & Desk Admin RBAC

The **Desk reservations** tab shows the interactive room floorplan, selected
day's bookings, researcher avatars/names, occupancy analytics, and desk
recommendations to signed-in users. Users can book active desks between 08:00
and 22:00 and cancel their own bookings (or any room booking when signed in as
Desk Admin). The existing **Room schedule** tab shows room-level bookings from
UTCN Timetable.

Editing a laboratory's desk layout (`PUT /api/lab-desk-reservations/layout` —
dragging/moving desks and the room entrance, adding or removing desks, toggling
maintenance status, and saving the room configuration) and viewing full **Room
Analytics** require **Desk Admin** permissions. Role assignment follows a sparse
model in **Strapi Admin $\rightarrow$ Content Manager $\rightarrow$ Laboratory
Desk Role** (`public.lab_desk_roles`):

1. **Standard User (Default):** Anyone **not** present in `Laboratory Desk Role`
   (and not assigned via the existing mechanisms below) is automatically treated
   as a **Standard User** (can book/cancel their own desks, see `My Analytics`,
   and use `Find Colleague`).
2. **Per-Laboratory / Per-Room Admin:** Create an entry in **Laboratory Desk
   Role**, link a **`person`** (and/or optional **`userEmail`** for external
   IT/staff not listed in `People`), leave **`allLaboratories`** `false`, and
   select one or more rooms in **`laboratories`**. They gain **Room Analytics**
   (`By Person`, `By Desk`, `Best Presence Window`, Excel export), **Edit Room
   Desks** (spatial layout + entrance placement), and booking management for
   those rooms.
3. **Admin on All Laboratories:** Create an entry in **Laboratory Desk Role**,
   link the **`person`** (or **`userEmail`**), and toggle **`allLaboratories`**
   to **`true`**. They automatically receive full admin permissions across every
   room.
4. **Coexistence with Existing Admin Mechanisms:** Existing
   `Laboratory.coordinator`, `Laboratory.coCoordinator`, and
   `Laboratory.deskManagerEmails` remain active alongside `Laboratory Desk Role`
   in `server/src/api/lab-desk-reservation/services/people.ts` and
   `server/src/api/lab-desk-reservation/controllers/lab-desk-reservation.ts`.

> **Scope of `userEmail` on `Laboratory Desk Role`:**
> - **If the user exists in Strapi `Person` (normal case):** Link **`person`**
>   and **leave `userEmail` empty** (stored as `NULL` in PostgreSQL so there is
>   zero email duplication; `people.ts` resolves them via the `person`
>   relation).
> - **If the user does NOT exist in Strapi `Person` (e.g., IT support,
>   secretariat, or facilities staff who should not appear on `/people`):**
>   Leave **`person`** empty and fill in **`userEmail`** with their UTCN login
>   email (`document-middleware.ts` trims and lowercases it on save).

If `STRAPI_API_TOKEN` is a custom content API token (never a Strapi `Read-Only`
token, which reservation endpoints reject with `403`), grant `find`, `create`,
and `cancel` on `api::lab-desk-reservation.lab-desk-reservation` (those three
scopes cover all desk schedule, analytics, colleague-search, occupancy, layout,
create, and cancel routes). Next.js uses that token to call Strapi and supplies
the researcher's verified identity headers from the encrypted session.

---

## 5. Reservation emails

Strapi currently sends the **request received** email, immediately after the
reservation is created. It uses the SMTP settings in
`server/config/plugins.ts` (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`,
`SMTP_PASSWORD`, `SMTP_DEFAULT_FROM`). The email identifies the asset by its
Snipe-IT tag, name, model, serial, and location.

The acceptance/decision email is not implemented yet. Only the request-received
email is sent when a reservation is created.

The `checked_out` status triggers the Snipe-IT checkout, and `returned`
triggers the check-in. Snipe-IT keeps its own mail settings for account and
admin mail, but it must not send reservation email. To avoid duplicates, leave
the checkout notification disabled on each equipment **Category** in Snipe-IT.

### Laboratory desk calendar invites (`.ics`)

Implemented in `server/src/api/lab-desk-reservation/services/calendar-invite.ts`
using the existing Strapi SMTP configuration (`SMTP_HOST`, `SMTP_PORT`,
`SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_DEFAULT_FROM`):

- **Per-Laboratory Mode (`Laboratory.calendarInviteMode`):**
  - `default_on` *(default)* — shows **"Sync to my Outlook / Teams calendar"**
    checked by default; user can untoggle.
  - `opt_in` — shows the checkbox unchecked by default.
  - `mandatory` — shows the checkbox checked and locked (`disabled` on `true`)
    and enforces calendar sync on the backend regardless of request payload.
  - `disabled` — hides the checkbox and suppresses `.ics` dispatch.
- **User-Only Recipient (Zero Extra Room Mailboxes):** Sent strictly to the
  authenticated user's own email address (`x-airi-user-email`). No room or
  equipment mailbox is added as an attendee, keeping physical room interactive
  screens and Teams Room videoconferencing displays completely clean.
- **Event Summary, Empty Location & Formal Body:**
  - `SUMMARY`: `AIRi Working Hours, <Laboratory Title> (Room <Number>), Desk <D#>`
    (or `<Laboratory Title>` without duplicate room suffix if the room number is
    already part of the title).
  - `LOCATION`: intentionally omitted (empty).
  - Formal HTML + plain-text confirmation/cancellation email body and `.ics`
    `DESCRIPTION` listing `Laboratory`, `Desk`, `Date`, and `Time Interval` in
    `Europe/Bucharest` (with no external links).
- **Outlook & Microsoft Teams Auto-Accept Metadata (RFC 5545 / 5546):**
  - Deterministic `UID`: `airi-desk-<reservationDocumentId>@airi.utcluj.ro`
    (allowing multiple non-overlapping bookings by the same user on the same
    desk and day without UID collisions).
  - `X-MICROSOFT-CDO-BUSYSTATUS:WORKINGELSEWHERE` +
    `X-MICROSOFT-CDO-INTENDEDSTATUS:WORKINGELSEWHERE` + `TRANSP:TRANSPARENT` so
    colleagues see where the researcher is working while still being able to
    invite them to Teams calls.
  - `ATTENDEE;...;PARTSTAT=ACCEPTED;RSVP=FALSE` so Exchange/Outlook auto-accepts
    the entry without prompting for `"Send Response Now"` RSVP replies.
  - Embedded `VTIMEZONE` for `Europe/Bucharest` (`EET` / `EEST`) and **zero
    `VALARM` components** (no 15-minute morning popup alarms).
- **Automatic Cancellation (`METHOD:CANCEL`):** When a reservation has
  `calendarInviteSent = true`, canceling it from any UI view (floor plan,
  Bookings on Selected Date, Smart Cancel modal, or Analytics sitting log)
  dispatches a matching `text/calendar; method=CANCEL` `.ics` with the exact
  same `UID`, `SEQUENCE:1`, `STATUS:CANCELLED`, and
  `X-MICROSOFT-CDO-BUSYSTATUS:FREE` to remove it from Outlook and Teams.

---

## 6. Strapi admin

The Strapi admin uses local accounts and is not part of the OIDC flow.

- Keep one break-glass Super Admin account with a strong password.
- The Next.js server reads content through the internal Docker URL
  (`STRAPI_INTERNAL_URL`); the public site does not need direct browser access
  to `/api/*`.

---

## 7. Testing checklist

1. Sign out and open `/reserve/<id>`: you should be redirected to `/login`.
2. Sign in and confirm the reservation form shows your authenticated email (it
   is not editable).
3. Submit a reservation and confirm:
   - the reservation appears in Strapi with `userEmail` equal to the signed-in
     account;
   - the “request received” email arrives.
4. In Strapi, change the status to `checked_out` and confirm:
   - Snipe-IT checks out the asset to that user;
   - no duplicate Snipe-IT checkout email arrives.
5. Save the same `checked_out` status again and confirm Snipe-IT is not called
   a second time.
6. Change the status to `returned` and confirm the asset is checked in.
7. Try `POST /api/reservations` without a session: expect `401`.
8. Try `POST /api/reservations` with a different `userEmail` in the body:
   the body value must be ignored.
9. Try `/api/equipment/abc` and `/api/equipment/..%2Fusers%2F1`: expect `404`.
10. Submit a reservation with a start date in the past: expect `400`.
11. Submit a reservation longer than 365 days: expect `400`.
12. Submit a second reservation that overlaps an active one: expect `409`.
13. Confirm the Strapi reservation stores `assetTag`, `assetModel`,
    `assetSerial`, `assetLocation`, `assetImageUrl`, and `assetUrl`.
14. In Strapi, edit a reservation so it overlaps another active reservation:
    the save must be rejected.
15. In Strapi, create a reservation with `checked_out` as the initial status:
    the save must be rejected. Create it as `pending` first.

### Keycloak-specific checks

- Discovery works: open
  `https://sso.example.com/realms/utcn/.well-known/openid-configuration` and
  confirm `issuer` matches `AUTH_OIDC_ISSUER` exactly.
- The ID token or userinfo response contains `email`.
- If you use groups, the token/userinfo contains a `groups` array. The site
  accepts values with or without the leading slash.
- If the provider returns `error=invalid_client`, check
  `AUTH_TOKEN_AUTH_METHOD` against the Keycloak client authenticator.
