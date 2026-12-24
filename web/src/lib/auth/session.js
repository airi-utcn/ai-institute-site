/**
 * Encrypted, stateless session helpers for the public site.
 *
 * Only the claims needed by the reservation flow are stored. The OAuth access
 * and ID tokens are never written to the browser.
 */

import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { EncryptJWT, jwtDecrypt } from "jose";
import {
  getAuthConfig,
  getAuthPublicBaseUrl,
} from "./config.js";
import { isDevOidcEnabled } from "./dev-oidc.js";
import { strapiRequest } from "../db.js";

export const SESSION_COOKIE = "airi_session";
export const OIDC_COOKIE = "airi_oidc";
export const OIDC_COOKIE_PATH = "/api/auth";
export const EXPECTED_EMAIL_HEADER = "x-airi-expected-email";

const SESSION_PURPOSE = "session";
const OIDC_PURPOSE = "oidc";
const MAX_RETURN_TO_LENGTH = 2048;
const MAX_REVOKED_ENTRIES = 10_000;
const SAFE_ASCII_HEADER_VALUE = /^[\x20-\x24\x26-\x7E]*$/;

function getRevokedSessionStore() {
  if (!globalThis.__airiRevokedSessions) {
    globalThis.__airiRevokedSessions = new Map();
  }
  return globalThis.__airiRevokedSessions;
}

function pruneRevokedSessions(store, now = Date.now()) {
  for (const [key, expiresAtMs] of store) {
    if (expiresAtMs <= now) {
      store.delete(key);
    }
  }
  while (store.size > MAX_REVOKED_ENTRIES) {
    const oldestKey = store.keys().next().value;
    if (oldestKey === undefined) break;
    store.delete(oldestKey);
  }
}

function hashRawToken(rawToken) {
  return `sha256:${createHash("sha256").update(rawToken).digest("hex")}`;
}

export function isSessionRevoked(payload, rawToken = "") {
  const store = getRevokedSessionStore();
  if (store.size === 0) return false;
  const now = Date.now();

  if (typeof payload?.jti === "string" && payload.jti) {
    const exp = store.get(`jti:${payload.jti}`);
    if (typeof exp === "number") {
      if (exp > now) return true;
      store.delete(`jti:${payload.jti}`);
    }
  }

  if (typeof rawToken === "string" && rawToken) {
    const digestKey = hashRawToken(rawToken);
    const exp = store.get(digestKey);
    if (typeof exp === "number") {
      if (exp > now) return true;
      store.delete(digestKey);
    }
  }

  return false;
}

export function getPublicStrapiBaseUrl() {
  return (
    process.env.NEXT_PUBLIC_STRAPI_URL ||
    process.env.PUBLIC_STRAPI_URL ||
    ""
  )
    .trim()
    .replace(/\/+$/, "");
}

/**
 * Normalizes and sanitizes Strapi media/avatar URLs across all BFF endpoints:
 * - Rejects dangerous schemes (`javascript:`, `data:`, `vbscript:`, `file:`),
 *   protocol-relative URLs (`//evil.example`), backslashes, and control chars.
 * - Avoids double-prefixing reverse-proxy subpaths (`/strapi` + `/strapi/uploads/...`).
 * - Rewrites accidental internal Docker Strapi URLs (`http://strapi:1337/uploads/...`)
 *   to the browser-facing public Strapi base URL.
 */
export function normalizeAvatarUrl(
  value,
  publicBase = getPublicStrapiBaseUrl(),
  internalBase = process.env.STRAPI_INTERNAL_URL || ""
) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (
    !trimmed ||
    trimmed.startsWith("//") ||
    /[\u0000-\u001F\u007F\\]/.test(trimmed)
  ) {
    return null;
  }

  const cleanBase = String(publicBase || "").trim().replace(/\/+$/, "");
  let basePath = "";
  if (cleanBase) {
    try {
      basePath = cleanBase.startsWith("/")
        ? cleanBase
        : new URL(cleanBase).pathname.replace(/\/+$/, "");
    } catch {
      basePath = "";
    }
  }

  if (trimmed.startsWith("/")) {
    const suffix =
      basePath && (trimmed === basePath || trimmed.startsWith(`${basePath}/`))
        ? trimmed.slice(basePath.length) || "/"
        : trimmed;
    return cleanBase ? `${cleanBase}${suffix}` : trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    const cleanInternal = String(internalBase || "").trim().replace(/\/+$/, "");
    if (cleanInternal && cleanBase && trimmed.startsWith(`${cleanInternal}/`)) {
      return `${cleanBase}${parsed.pathname}${parsed.search}`;
    }
    return trimmed;
  } catch {
    return null;
  }
}

export async function revokeSessionToken(rawToken, config = null) {
  if (typeof rawToken !== "string" || !rawToken.trim()) return false;
  const store = getRevokedSessionStore();
  const now = Date.now();
  pruneRevokedSessions(store, now);

  let resolvedConfig = config;
  if (!resolvedConfig) {
    try {
      resolvedConfig = getAuthConfig();
    } catch {
      resolvedConfig = null;
    }
  }

  const fallbackExpiryMs =
    now + (resolvedConfig?.sessionMaxAgeSeconds || 12 * 60 * 60) * 1000;

  if (resolvedConfig?.secret) {
    try {
      const payload = await decrypt(rawToken, resolvedConfig.secret);
      const expiresAtMs =
        typeof payload?.exp === "number" && Number.isFinite(payload.exp)
          ? Math.max(now + 60_000, payload.exp * 1000 + 60_000)
          : fallbackExpiryMs;

      if (typeof payload?.jti === "string" && payload.jti) {
        store.set(`jti:${payload.jti}`, expiresAtMs);
      }
      store.set(hashRawToken(rawToken), expiresAtMs);
      return true;
    } catch {
      // Do not insert forged/undecryptable cookies into the bounded revocation map
      // (prevents unauthenticated callers from FIFO-evicting active jti revocations).
      return false;
    }
  }

  store.set(hashRawToken(rawToken), now + 15 * 60 * 1000);
  return true;
}

function sessionKey(secret) {
  // jose's "dir" + A256GCM needs exactly 32 bytes. Deriving with SHA-256 lets
  // operators provide any sufficiently random secret.
  return new Uint8Array(createHash("sha256").update(secret).digest());
}

function baseCookieOptions(config, maxAge) {
  return {
    httpOnly: true,
    secure: config.baseUrl.startsWith("https://"),
    sameSite: "lax",
    path: "/",
    maxAge,
  };
}

export function sessionCookieOptions(config = getAuthConfig()) {
  return baseCookieOptions(config, config.sessionMaxAgeSeconds);
}

export function oidcCookieOptions() {
  return {
    httpOnly: true,
    secure: getAuthPublicBaseUrl().startsWith("https://"),
    sameSite: "lax",
    path: OIDC_COOKIE_PATH,
    maxAge: 10 * 60,
  };
}

async function encrypt(payload, secret, expiresIn, jti = "") {
  const builder = new EncryptJWT(payload)
    .setProtectedHeader({ alg: "dir", enc: "A256GCM" })
    .setIssuedAt()
    .setExpirationTime(expiresIn);
  if (jti) {
    builder.setJti(jti);
  }
  return builder.encrypt(sessionKey(secret));
}

async function decrypt(token, secret) {
  const { payload } = await jwtDecrypt(token, sessionKey(secret), {
    clockTolerance: 30,
  });
  return payload;
}

export async function createSessionToken(user, config = getAuthConfig()) {
  const normalizedEmail =
    typeof user?.email === "string" ? user.email.trim().toLowerCase() : user?.email;
  const rawIssuer =
    typeof user?.iss === "string" && user.iss.trim()
      ? user.iss
      : typeof config?.issuer === "string" && config.issuer.trim()
      ? config.issuer
      : "";
  const normalizedIssuer = rawIssuer ? rawIssuer.trim().replace(/\/+$/, "") : "";

  return encrypt(
    {
      purpose: SESSION_PURPOSE,
      sub: user?.sub,
      email: normalizedEmail,
      name: user?.name,
      givenName: user?.givenName,
      familyName: user?.familyName,
      groups: Array.isArray(user?.groups) ? user.groups : [],
      ...(normalizedIssuer ? { iss: normalizedIssuer } : {}),
    },
    config.secret,
    `${config.sessionMaxAgeSeconds}s`,
    randomUUID()
  );
}

export async function getSession() {
  const cookieStore = await cookies();
  const raw = cookieStore?.get?.(SESSION_COOKIE)?.value;
  if (!raw) return null;

  let config;
  try {
    config = getAuthConfig();
  } catch {
    return null;
  }

  try {
    const payload = await decrypt(raw, config.secret);
    if (
      payload.purpose !== SESSION_PURPOSE ||
      typeof payload.sub !== "string" ||
      !payload.sub.trim() ||
      typeof payload.email !== "string" ||
      !payload.email.trim()
    ) {
      return null;
    }
    if (payload.sub.trim().startsWith("dev:") && !isDevOidcEnabled()) {
      return null;
    }
    if (typeof payload.iss === "string" && payload.iss.trim()) {
      if (
        config.issuer &&
        config.issuer !== payload.iss.trim().replace(/\/+$/, "")
      ) {
        return null;
      }
    }
    if (isSessionRevoked(payload, raw)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

/**
 * Resolves and verifies the caller's institutional identity for API/BFF routes
 * from the encrypted `airi_session` cookie minted by `/api/auth/callback`
 * after OIDC JWKS verification.
 */
export async function getRequestSession() {
  return getSession();
}

export function verifyExpectedSessionActor(request, session) {
  if (!request?.headers) return { ok: true };
  const rawExpected = request.headers.get(EXPECTED_EMAIL_HEADER);
  if (typeof rawExpected !== "string" || !rawExpected.trim()) {
    return { ok: true };
  }
  const expectedEmail = rawExpected.trim().toLowerCase();
  const activeEmail =
    typeof session?.email === "string" ? session.email.trim().toLowerCase() : "";

  if (!activeEmail || expectedEmail !== activeEmail) {
    return {
      ok: false,
      expectedEmail,
      activeEmail,
    };
  }
  return { ok: true };
}

export async function requireUser(returnTo = "/") {
  const session = await getSession();
  if (!session) {
    const target = safeReturnTo(returnTo, "/");
    redirect(`/login?returnTo=${encodeURIComponent(target)}`);
  }
  return session;
}

export async function clearSession() {
  const cookieStore = await cookies();
  const raw = cookieStore?.get?.(SESSION_COOKIE)?.value;
  if (raw) {
    await revokeSessionToken(raw);
  }
  cookieStore?.delete?.(SESSION_COOKIE);
}

export async function sealOidcTransaction(transaction) {
  const config = getAuthConfig();
  return encrypt(
    { purpose: OIDC_PURPOSE, ...transaction },
    config.secret,
    "10m"
  );
}

export async function unsealOidcTransaction(token) {
  const config = getAuthConfig();
  const payload = await decrypt(token, config.secret);
  if (payload.purpose !== OIDC_PURPOSE) {
    throw new Error("Invalid OIDC transaction");
  }
  return payload;
}

export function safeReturnTo(value, fallback = "/") {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > MAX_RETURN_TO_LENGTH
  ) {
    return fallback;
  }
  if (!value.startsWith("/") || value.startsWith("//")) return fallback;
  if (
    value.includes("\\") ||
    value.includes("\n") ||
    value.includes("\r") ||
    value.includes("\0")
  ) {
    return fallback;
  }

  try {
    const parsed = new URL(value, "http://local.invalid");
    if (parsed.origin !== "http://local.invalid") return fallback;
    if (!parsed.pathname.startsWith("/") || parsed.pathname.startsWith("//")) {
      return fallback;
    }
    if (parsed.pathname.startsWith("/api/auth")) return fallback;
    if (parsed.pathname === "/login") return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}

export function safeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

const GENERIC_PLACEHOLDER_NAMES = new Set([
  "dev user",
  "researcher",
  "authenticated member",
]);

export function isGenericPlaceholderName(value) {
  if (typeof value !== "string") return true;
  const trimmed = value.trim();
  if (!trimmed || trimmed.includes("@")) return true;
  return GENERIC_PLACEHOLDER_NAMES.has(trimmed.toLowerCase());
}

export function formatDisplayNameFromEmail(emailRaw) {
  if (typeof emailRaw !== "string") return "";
  const email = emailRaw.trim().toLowerCase();
  if (!email) return "";
  const atIdx = email.indexOf("@");
  const localPart = (atIdx >= 0 ? email.slice(0, atIdx) : email).trim();
  if (!localPart) return "";

  const words = localPart
    .split(/[._+]+/)
    .map((rawToken) => {
      const trimmed = rawToken.replace(/^-+|-+$/g, "");
      if (!trimmed) return "";
      const cleaned = trimmed.replace(/^([a-zA-Z\u00C0-\u024F]{2,})\d+$/, "$1");
      return cleaned
        .split("-")
        .filter(Boolean)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
        .join("-");
    })
    .filter(Boolean);

  return words.join(" ").slice(0, 255);
}

export function getSessionDisplayName(session) {
  if (!session || typeof session !== "object") return "Researcher";
  const nameParts = [session.givenName, session.familyName].filter(
    (part) => typeof part === "string" && part.trim() && !part.includes("@")
  );
  const name = [session.name, nameParts.join(" ")].find(
    (candidate) =>
      typeof candidate === "string" && !isGenericPlaceholderName(candidate)
  );
  if (name) {
    return name.trim().slice(0, 255);
  }
  return formatDisplayNameFromEmail(session.email) || "Researcher";
}

export async function resolvePersonForEmail(email) {
  const targetEmail =
    typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!targetEmail) return null;

  try {
    const params = new URLSearchParams({
      "filters[email][$containsi]": targetEmail,
      "populate[portrait][fields][0]": "url",
      "populate[portrait][fields][1]": "formats",
      "fields[0]": "email",
      "fields[1]": "fullName",
      "fields[2]": "firstName",
      "fields[3]": "lastName",
      "fields[4]": "slug",
      "pagination[pageSize]": "20",
    });
    const res = await strapiRequest(`/api/people?${params.toString()}`);
    const rows = Array.isArray(res?.data) ? res.data : [];
    const matchedEntry =
      rows.find((row) => {
        const attrs = row?.attributes || row || {};
        return (
          typeof attrs.email === "string" &&
          attrs.email.trim().toLowerCase() === targetEmail
        );
      }) || null;

    if (!matchedEntry) return null;

    const attrs = matchedEntry?.attributes || matchedEntry || {};
    const firstName =
      typeof attrs.firstName === "string" ? attrs.firstName.trim() : "";
    const lastName =
      typeof attrs.lastName === "string" ? attrs.lastName.trim() : "";
    const fullName =
      (typeof attrs.fullName === "string" && attrs.fullName.trim()) ||
      [firstName, lastName].filter(Boolean).join(" ").trim() ||
      "";
    const portrait =
      attrs?.portrait?.data?.attributes || attrs?.portrait || null;
    const rawUrl =
      portrait?.formats?.small?.url ||
      portrait?.formats?.thumbnail?.url ||
      portrait?.url ||
      null;

    return {
      name: fullName || null,
      firstName,
      lastName,
      avatarUrl: normalizeAvatarUrl(rawUrl),
      personSlug:
        typeof attrs.slug === "string" && attrs.slug.trim()
          ? attrs.slug.trim()
          : null,
    };
  } catch {
    return null;
  }
}

export async function resolveSessionPersonProfile(session) {
  const email =
    typeof session?.email === "string" ? session.email.trim().toLowerCase() : "";
  const matchedPerson = await resolvePersonForEmail(email);
  const fallbackName = getSessionDisplayName(session);
  return {
    name: matchedPerson?.name || fallbackName,
    firstName: matchedPerson?.firstName || "",
    lastName: matchedPerson?.lastName || "",
    email,
    avatarUrl: matchedPerson?.avatarUrl ?? null,
    personSlug: matchedPerson?.personSlug ?? null,
  };
}

function encodeHeaderValue(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed) return "";
  // WHATWG fetch() Headers require ByteString values (code points <= 255).
  // Percent-encode Romanian diacritics / Unicode (e.g. ă, â, î, ș, ț) and '%';
  // Strapi's decodeHeaderText() automatically runs decodeURIComponent().
  return SAFE_ASCII_HEADER_VALUE.test(trimmed)
    ? trimmed
    : encodeURIComponent(trimmed);
}

export function buildStrapiUserHeaders(session) {
  const resolvedName = getSessionDisplayName(session);
  const combinedGivenFamily = [session?.givenName, session?.familyName]
    .filter((part) => typeof part === "string" && part.trim())
    .join(" ")
    .trim();
  const hasRealGivenFamily =
    Boolean(combinedGivenFamily) &&
    !isGenericPlaceholderName(combinedGivenFamily);
  const nameTokens = resolvedName.split(/\s+/).filter(Boolean);
  const givenName = hasRealGivenFamily
    ? session?.givenName
    : nameTokens[0] || "";
  const familyName = hasRealGivenFamily
    ? session?.familyName
    : nameTokens.slice(1).join(" ");

  return {
    "x-airi-user-id": encodeHeaderValue(session?.sub),
    "x-airi-user-email": encodeHeaderValue(
      typeof session?.email === "string" ? session.email.toLowerCase() : ""
    ),
    "x-airi-user-name": encodeHeaderValue(resolvedName),
    "x-airi-user-given-name": encodeHeaderValue(givenName),
    "x-airi-user-family-name": encodeHeaderValue(familyName),
  };
}
