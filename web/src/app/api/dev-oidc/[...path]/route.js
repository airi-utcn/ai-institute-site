import { randomUUID } from "node:crypto";
import {
  DEV_OIDC_USER_EMAIL,
  createDevAuthorizationCode,
  exchangeDevCode,
  getDevOidcDiscovery,
  getDevOidcJwks,
  isDevOidcEnabled,
} from "@/lib/auth/dev-oidc";
import { getAuthConfig } from "@/lib/auth/config";

export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

function notFound() {
  return Response.json({ error: "not_found" }, { status: 404, headers: NO_STORE });
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

function invalidRequest(message) {
  return new Response(message, {
    status: 400,
    headers: { "content-type": "text/plain; charset=utf-8", ...NO_STORE },
  });
}

const AUTHORIZE_PARAMS = [
  "client_id",
  "redirect_uri",
  "response_type",
  "scope",
  "state",
  "nonce",
  "code_challenge",
  "code_challenge_method",
  "prompt",
];

function authorize(request) {
  let config;
  try {
    config = getAuthConfig();
  } catch {
    return invalidRequest("Development OIDC provider is not configured");
  }

  const url = new URL(request.url);
  const params = url.searchParams;
  const clientId = params.get("client_id") || "";
  const redirectUri = params.get("redirect_uri") || "";
  const responseType = params.get("response_type") || "";
  const codeChallenge = params.get("code_challenge") || "";
  const codeChallengeMethod = params.get("code_challenge_method") || "";
  const nonce = params.get("nonce") || "";
  const state = params.get("state") || "";

  if (clientId !== config.clientId || redirectUri !== config.redirectUri) {
    return invalidRequest("Unknown client_id or redirect_uri");
  }
  if (
    responseType !== "code" ||
    !codeChallenge ||
    codeChallengeMethod !== "S256" ||
    !state
  ) {
    return invalidRequest("Unsupported authorization request");
  }

  const email = (params.get("dev_email") || "").trim().toLowerCase();
  if (!email) {
    const hidden = AUTHORIZE_PARAMS.map((name) => {
      const value = params.get(name);
      return value === null
        ? ""
        : `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`;
    }).join("\n        ");
    const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Dev sign in · AIRi @ UTCN</title>
  <style>
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #f3f4f6; color: #111827; font-family: system-ui, sans-serif; }
    main { width: min(26rem, calc(100vw - 2rem)); background: white; padding: 1.5rem; border-radius: 0.75rem; box-shadow: 0 10px 30px rgba(0,0,0,.08); }
    h1 { font-size: 1.25rem; margin: 0 0 .5rem; }
    p { color: #4b5563; font-size: .9rem; line-height: 1.5; }
    label { display: block; font-size: .85rem; font-weight: 600; margin: 1rem 0 .35rem; }
    input[type=email] { box-sizing: border-box; width: 100%; padding: .6rem .75rem; border: 1px solid #d1d5db; border-radius: .5rem; font: inherit; }
    button { margin-top: 1rem; width: 100%; padding: .7rem; border: 0; border-radius: .5rem; background: #111827; color: white; font: inherit; font-weight: 600; cursor: pointer; }
    code { background: #f3f4f6; padding: .1rem .25rem; border-radius: .25rem; }
  </style>
</head>
<body>
  <main>
    <h1>Development sign in</h1>
    <p>This local-only identity provider replaces the institutional login for development. No real credentials are accepted or stored.</p>
    <form method="get" action="/api/dev-oidc/authorize">
      ${hidden}
      <label for="dev_email">Test account email</label>
      <input id="dev_email" name="dev_email" type="email" value="${escapeHtml(DEV_OIDC_USER_EMAIL)}" required>
      <button type="submit">Continue</button>
    </form>
    <p>Tip: <code>dev@example.test</code> is allowed by the default dev configuration.</p>
  </main>
</body>
</html>`;
    return new Response(html, {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8", ...NO_STORE },
    });
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return invalidRequest("Enter a valid email address");
  }

  const code = createDevAuthorizationCode({
    clientId,
    redirectUri,
    nonce,
    codeChallenge,
    email,
  });
  const redirect = new URL(redirectUri);
  redirect.searchParams.set("code", code);
  redirect.searchParams.set("state", state);
  return Response.redirect(redirect.toString(), 302);
}

async function token(request) {
  const body = new URLSearchParams(await request.text());
  const result = await exchangeDevCode(request, body);
  if (result.error) {
    return Response.json(
      { error: result.error, error_description: "Development OIDC token exchange failed" },
      { status: result.status, headers: NO_STORE }
    );
  }
  return Response.json(
    {
      access_token: `dev-${randomUUID()}`,
      token_type: result.tokenType,
      expires_in: result.expiresIn,
      id_token: result.idToken,
    },
    { headers: NO_STORE }
  );
}

export async function GET(request, { params }) {
  if (!isDevOidcEnabled()) return notFound();
  const path = ((await params).path || []).join("/");
  if (path === ".well-known/openid-configuration") {
    return Response.json(getDevOidcDiscovery(), { headers: NO_STORE });
  }
  if (path === "jwks") {
    return Response.json(getDevOidcJwks(), { headers: NO_STORE });
  }
  if (path === "authorize") {
    return authorize(request);
  }
  return notFound();
}

export async function POST(request, { params }) {
  if (!isDevOidcEnabled()) return notFound();
  const path = ((await params).path || []).join("/");
  if (path === "token") return token(request);
  return notFound();
}
