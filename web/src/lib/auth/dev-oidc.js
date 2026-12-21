/**
 * Development-only OIDC provider.
 *
 * Mounted at /api/dev-oidc so the real institutional login flow can be
 * exercised locally without production identity-provider credentials. It is
 * only active when AUTH_DEV_MODE=true and NODE_ENV is not production.
 *
 * The signing key is deliberately public and must never be used outside local
 * development.
 */

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { SignJWT, importJWK } from "jose";
import { getAuthConfig, getAuthPublicBaseUrl } from "./config";

export const DEV_OIDC_CLIENT_ID = "airi-dev-web";
export const DEV_OIDC_CLIENT_SECRET = "dev-oidc-secret";
export const DEV_OIDC_USER_EMAIL = "dev@example.test";

const DEV_PRIVATE_JWK = {
  kty: "RSA",
  n: "xncQRuCZDhkQW4kamD69xjIF7Nm0YLu0RWUW1WiG3SGfJp8Iaya10RFJJ7y-PcXxG9iGv0a0ML6ptVXLgx311MnZR84Rgjl__23hmSg4gO_HTlJu2QLXrDSrQPgWat4ruHeA_w9dDUZ_i0v4k8WIxwflpxW8rBk2EOV6SylJ-ibLergET6gp-W1349LP-GCFs13Oefvu8zSDIBRvm6TC-BZ2_hn5iHSclVBcBP1B6DcFRJ85y6QnErchQU9GmzZHnlf0DgltwFsaQ9wKcNuzuUof40zrDoE9iI3qnE59ibE_KbqcPKLgP4_9M0HaoqnqMnisWrBJpEbr9chRLHUQHw",
  e: "AQAB",
  d: "I4ix217fSIzoRttXbabeJ5xRP0UDbMZu0nX1DqS2cOVSL4IN6dF2gEZOCNVcYocMUmYESj8IiCm7DQKde45js4OoaZjVvbE536v21otDAqLr1nQf8K73mpebifhhWyUIQvDyobhIetYChBhIG30kri4VykK0E0Q4T_ImYUq1Ohpi08278aXmQQTMl6zFjMvEfispy5AhYbRPl-PO657bOxv5UkfFphRFEKmPATEmnXPFwjKTI-lXg5hc2IIOboAYu5WFZOp0UXTzyfgq2pclZQpqP5ryD6YLI_JH8-kmC2kfM8uzyTZZ5_wP0APzRPl_3QPAAeaptp4-tlbXXMvP0Q",
  p: "_Vh7Zk8to3DsGmganOFJbJR8u2C1TxevZgvjS3yUMZZ5PTubFxl6uTaO81GjzLCaxq_zLR2mWAwuu8stAPufLBxMAcEFWX1Kxo-L9GMLmGeM4EScFS27tnVnrYGTAI65gl82b_kpBj4TDaCkgzSIzYFRhy0jZnR91MzFYlh0MU0",
  q: "yIth16fckq_iPanxEkl1aA5DHuhdKZz_09AuBoGjdvCep_kwTSpMVMxDUHenp206WOSDyjbym3k0kObdOQBFfDUogV3n0jPDopMFaR3IbW8nE4FuFTixC88uLqhM4JWUrNg9wcbl87Lnc1hphSNpTtDtQ6-FZA2e_5XM67HE0Rs",
  dp: "yin2ZsDeMWNl9PiH7BJWrh-bnUbhx9ilra_k1BL4is2Bt9w9uWQqq2ufDQljxW5URCKZ0bGsUOx_ynmqUvN3pBJ8kJW_uBakOejIjN8QnLBdGYWGa9wPw9zSPAF_Fd3OqPtjjFzuYL3eJGzBerXMSPld3pmlexeQZeR1yjG9nq0",
  dq: "xcpalLT1YiNgcsryfcO_rQIsBwbMI6e51bGEQ1yG2V8WS7sEfYbTQ-s2FN3-l62uF1BB_yXUf6y6QJPB6l8vKQLQ0U7JvlLZh7WTZ4o9TFmNY7qK1RlV3LzY4qGROQuuWA7qUf0WfRWdGvE_GVXEnjyHVfN-DyE0CQY41tk8sbM",
  qi: "Sh0-xzYfB2zDu-KoecDhMJFYO_usC2YoaBzGrwY_dbzqPrcHiQTTiaCfBcNEp09USnrc96ktqKRK38q2CcJfSZpUlORCnS-paPoQcsIrFZntDuPidPTjoAz-8hdS2-KaADFl92V84Hez-twqfZUBwV2SYUovdfVvaLKVCJEBTyo",
  kid: "airi-dev-oidc-key-1",
  alg: "RS256",
  use: "sig",
};

const PUBLIC_JWK = (({ n, e, kid, alg, use, kty }) => ({ kty, n, e, kid, alg, use }))(
  DEV_PRIVATE_JWK
);

let signingKeyPromise = null;
function signingKey() {
  if (!signingKeyPromise) signingKeyPromise = importJWK(DEV_PRIVATE_JWK, "RS256");
  return signingKeyPromise;
}

function state() {
  if (!globalThis.__airiDevOidc) {
    globalThis.__airiDevOidc = { codes: new Map() };
  }
  return globalThis.__airiDevOidc;
}

export function isDevOidcEnabled() {
  return process.env.NODE_ENV !== "production" && process.env.AUTH_DEV_MODE === "true";
}

export function getDevOidcIssuer() {
  if (process.env.AUTH_OIDC_ISSUER?.trim()) {
    return process.env.AUTH_OIDC_ISSUER.trim().replace(/\/+$/, "");
  }
  return `${getAuthPublicBaseUrl()}/api/dev-oidc`;
}

export function getDevOidcDiscovery() {
  const issuer = getDevOidcIssuer();
  const internal =
    (process.env.AUTH_DEV_INTERNAL_URL || "").trim().replace(/\/+$/, "") || issuer;
  const issuerPath = new URL(issuer).pathname.replace(/\/+$/, "");
  const serverBase = `${internal}${issuerPath}`;
  return {
    issuer,
    authorization_endpoint: `${issuer}/authorize`,
    // Token exchange and JWKS fetching happen server-side; use the internal
    // address so Docker host-port overrides do not break them.
    token_endpoint: `${serverBase}/token`,
    jwks_uri: `${serverBase}/jwks`,
    response_types_supported: ["code"],
    subject_types_supported: ["public"],
    id_token_signing_alg_values_supported: ["RS256"],
    scopes_supported: ["openid", "profile", "email"],
    token_endpoint_auth_methods_supported: ["client_secret_post", "client_secret_basic", "none"],
    code_challenge_methods_supported: ["S256"],
    claims_supported: [
      "sub",
      "iss",
      "aud",
      "exp",
      "iat",
      "nonce",
      "email",
      "email_verified",
      "name",
      "given_name",
      "family_name",
      "groups",
    ],
  };
}

export function getDevOidcJwks() {
  return { keys: [PUBLIC_JWK] };
}

export function createDevAuthorizationCode({
  clientId,
  redirectUri,
  nonce,
  codeChallenge,
  email,
}) {
  const code = randomBytes(24).toString("base64url");
  state().codes.set(code, {
    clientId,
    redirectUri,
    nonce,
    codeChallenge,
    email,
    expiresAt: Date.now() + 5 * 60 * 1000,
  });
  // Keep the in-memory store bounded; codes live for only a few minutes.
  for (const [key, entry] of state().codes) {
    if (entry.expiresAt < Date.now()) state().codes.delete(key);
  }
  return code;
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left || ""));
  const b = Buffer.from(String(right || ""));
  return a.length === b.length && timingSafeEqual(a, b);
}

function pkceChallenge(verifier) {
  return createHash("sha256").update(verifier).digest("base64url");
}

function clientCredentials(request, body) {
  const authorization = request.headers.get("authorization") || "";
  if (authorization.toLowerCase().startsWith("basic ")) {
    const decoded = Buffer.from(authorization.slice(6), "base64").toString("utf8");
    const separator = decoded.indexOf(":");
    if (separator > 0) {
      return {
        clientId: decodeURIComponent(decoded.slice(0, separator)),
        clientSecret: decodeURIComponent(decoded.slice(separator + 1)),
      };
    }
  }
  return {
    clientId: body.get("client_id") || "",
    clientSecret: body.get("client_secret") || "",
  };
}

export async function exchangeDevCode(request, body) {
  const config = getAuthConfig();
  const credentials = clientCredentials(request, body);
  if (credentials.clientId !== config.clientId) {
    return { error: "invalid_client", status: 401 };
  }
  if (config.clientSecret && !safeEqual(credentials.clientSecret, config.clientSecret)) {
    return { error: "invalid_client", status: 401 };
  }

  const code = state().codes.get(body.get("code") || "");
  if (!code || code.expiresAt < Date.now()) return { error: "invalid_grant", status: 400 };
  state().codes.delete(body.get("code") || "");

  if (
    body.get("grant_type") !== "authorization_code" ||
    code.clientId !== config.clientId ||
    body.get("redirect_uri") !== code.redirectUri
  ) {
    return { error: "invalid_grant", status: 400 };
  }

  const verifier = body.get("code_verifier") || "";
  if (!verifier || !safeEqual(pkceChallenge(verifier), code.codeChallenge)) {
    return { error: "invalid_grant", status: 400 };
  }

  const issuer = getDevOidcIssuer();
  const now = Math.floor(Date.now() / 1000);
  const name = "Dev User";
  const idToken = await new SignJWT({
    nonce: code.nonce,
    email: code.email,
    email_verified: true,
    name,
    given_name: "Dev",
    family_name: "User",
    groups: ["airi-dev"],
  })
    .setProtectedHeader({ alg: "RS256", kid: PUBLIC_JWK.kid, typ: "JWT" })
    .setIssuer(issuer)
    .setSubject(`dev:${code.email}`)
    .setAudience(config.clientId)
    .setIssuedAt(now)
    .setExpirationTime(now + 5 * 60)
    .sign(await signingKey());

  return {
    tokenType: "Bearer",
    expiresIn: 300,
    idToken,
  };
}
