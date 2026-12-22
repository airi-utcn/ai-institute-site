import { NextResponse } from "next/server";
import {
  AuthConfigurationError,
  getAuthConfig,
  getAuthPublicBaseUrl,
} from "@/lib/auth/config";
import { buildAuthorizationUrl, createPkcePair, createRandomToken, getOidcMetadata } from "@/lib/auth/oidc";
import {
  OIDC_COOKIE,
  oidcCookieOptions,
  safeReturnTo,
  sealOidcTransaction,
} from "@/lib/auth/session";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

function loginErrorRedirect(code, returnTo) {
  const url = new URL("/login", getAuthPublicBaseUrl());
  url.searchParams.set("error", code);
  if (returnTo && returnTo !== "/") url.searchParams.set("returnTo", returnTo);
  const response = NextResponse.redirect(url);
  response.headers.set("Cache-Control", NO_STORE_HEADERS["Cache-Control"]);
  return response;
}

export async function GET(request) {
  const returnTo = safeReturnTo(
    new URL(request.url).searchParams.get("returnTo"),
    "/"
  );

  let config;
  try {
    config = getAuthConfig();
  } catch (error) {
    if (error instanceof AuthConfigurationError) {
      return loginErrorRedirect("config", returnTo);
    }
    console.error("Auth login configuration failed", error);
    return loginErrorRedirect("config", returnTo);
  }

  try {
    const metadata = await getOidcMetadata(config);
    const state = createRandomToken();
    const nonce = createRandomToken();
    const { verifier, challenge } = createPkcePair();

    const transaction = await sealOidcTransaction({
      state,
      nonce,
      codeVerifier: verifier,
      returnTo,
    });

    const authorizationUrl = buildAuthorizationUrl({
      config,
      metadata,
      state,
      nonce,
      codeChallenge: challenge,
    });

    const response = NextResponse.redirect(authorizationUrl);
    response.headers.set("Cache-Control", NO_STORE_HEADERS["Cache-Control"]);
    response.cookies.set(OIDC_COOKIE, transaction, oidcCookieOptions());
    return response;
  } catch (error) {
    console.error("Could not start institutional sign-in", error);
    return loginErrorRedirect("config", returnTo);
  }
}
