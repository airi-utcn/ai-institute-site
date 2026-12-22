import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getAuthPublicBaseUrl } from "@/lib/auth/config";
import {
  OIDC_COOKIE,
  OIDC_COOKIE_PATH,
  SESSION_COOKIE,
  revokeSessionToken,
  safeReturnTo,
} from "@/lib/auth/session";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
};

function expireAuthCookies(response, secure) {
  const expired = {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
    expires: new Date(0),
  };

  response.cookies.set(SESSION_COOKIE, "", expired);
  response.cookies.set(OIDC_COOKIE, "", { ...expired, path: OIDC_COOKIE_PATH });
  return response;
}

function extractCookieFromHeader(cookieHeader, name) {
  if (typeof cookieHeader !== "string" || !cookieHeader) return "";
  for (const part of cookieHeader.split(";")) {
    const eqIdx = part.indexOf("=");
    if (eqIdx <= 0) continue;
    if (part.slice(0, eqIdx).trim() === name) {
      const rawVal = part.slice(eqIdx + 1).trim();
      try {
        return decodeURIComponent(rawVal);
      } catch {
        return rawVal;
      }
    }
  }
  return "";
}

export async function POST(request) {
  let existingToken = "";
  try {
    const store = await cookies();
    existingToken = store?.get?.(SESSION_COOKIE)?.value || "";
  } catch {
    existingToken = "";
  }
  if (!existingToken && request?.headers) {
    existingToken = extractCookieFromHeader(
      request.headers.get("cookie"),
      SESSION_COOKIE
    );
  }
  if (existingToken) {
    await revokeSessionToken(existingToken);
  }

  const baseUrl = getAuthPublicBaseUrl();
  const secure = baseUrl.startsWith("https://");

  const wantsJson =
    Boolean(request?.headers?.get("accept")?.includes("application/json")) ||
    request?.headers?.get("x-airi-signout") === "json";

  if (wantsJson) {
    const response = NextResponse.json(
      { ok: true, signedOut: true },
      { status: 200, headers: NO_STORE_HEADERS }
    );
    return expireAuthCookies(response, secure);
  }

  let returnTo = "/";
  if (request?.url) {
    try {
      const parsed = new URL(request.url);
      returnTo = safeReturnTo(parsed.searchParams.get("returnTo"), "/");
    } catch {
      returnTo = "/";
    }
  }

  const response = NextResponse.redirect(new URL(returnTo, `${baseUrl}/`), 303);
  for (const [key, value] of Object.entries(NO_STORE_HEADERS)) {
    response.headers.set(key, value);
  }
  return expireAuthCookies(response, secure);
}
