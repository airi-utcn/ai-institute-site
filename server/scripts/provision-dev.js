#!/usr/bin/env node
/**
 * Development-only bootstrap for a freshly seeded Strapi database.
 *
 * Creates the documented local admin account, a read-only Content API token
 * for Next.js, and the revalidation webhook pointing at the local Next.js
 * container. Safe to run repeatedly; prints only the new token on stdout so
 * scripts/dev/setup.sh can write it to .env.
 */
const baseUrl = (process.env.STRAPI_PROVISION_URL || "http://127.0.0.1:1337").replace(/\/+$/, "");
const adminEmail = process.env.DEV_ADMIN_EMAIL || "admin@example.test";
const adminPassword = process.env.DEV_ADMIN_PASSWORD || "DevAdmin123!";
const apiTokenName = "Dev Next.js local";
const legacyApiTokenNames = new Set([apiTokenName, "Dev Next.js read-only"]);
const webhookName = "Dev Next.js revalidation";
const revalidationSecret = process.env.REVALIDATION_SECRET || "";
const webhookUrl = process.env.DEV_REVALIDATION_WEBHOOK_URL || "http://nextjs:3000/api/revalidate";

async function request(path, { method = "GET", token, body } = {}) {
  const headers = { accept: "application/json" };
  if (body !== undefined) headers["content-type"] = "application/json";
  if (token) headers.authorization = `Bearer ${token}`;
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { response, json, text };
}

async function adminToken() {
  const login = await request("/admin/login", {
    method: "POST",
    body: { email: adminEmail, password: adminPassword },
  });
  if (login.response.ok && login.json?.data?.token) {
    return login.json.data.token;
  }

  const register = await request("/admin/register-admin", {
    method: "POST",
    body: {
      email: adminEmail,
      firstname: "Dev",
      lastname: "Admin",
      password: adminPassword,
    },
  });
  if (register.response.ok && register.json?.data?.token) {
    return register.json.data.token;
  }

  throw new Error(
    `Could not sign in as ${adminEmail} or register the first admin. ` +
      `Login: ${login.response.status} ${login.text.slice(0, 200)}; ` +
      `register: ${register.response.status} ${register.text.slice(0, 200)}`
  );
}

async function ensureApiToken(token) {
  const list = await request("/admin/api-tokens", { token });
  if (!list.response.ok) throw new Error(`Could not list API tokens: ${list.text}`);
  for (const item of list.json?.data || []) {
    if (legacyApiTokenNames.has(item.name)) {
      const removal = await request(`/admin/api-tokens/${item.id}`, {
        method: "DELETE",
        token,
      });
      if (!removal.response.ok) {
        throw new Error(`Could not revoke old dev API token: ${removal.text}`);
      }
    }
  }

  // The web app uses this token to create and update reservation documents,
  // not just for reads, so the local dev token needs full access.
  const created = await request("/admin/api-tokens", {
    method: "POST",
    token,
    body: {
      name: apiTokenName,
      description: "Auto-provisioned by scripts/dev/setup.sh for local development",
      type: "full-access",
      lifespan: null,
    },
  });
  const accessKey = created.json?.data?.accessKey;
  if (!created.response.ok || !accessKey) {
    throw new Error(`Could not create dev API token: ${created.response.status} ${created.text}`);
  }
  return accessKey;
}

async function ensureWebhook(token) {
  if (!revalidationSecret) {
    throw new Error("REVALIDATION_SECRET is required to create the dev webhook");
  }
  const list = await request("/admin/webhooks", { token });
  if (!list.response.ok) throw new Error(`Could not list webhooks: ${list.text}`);
  for (const webhook of list.json?.data || []) {
    if (webhook.name === webhookName) {
      const removal = await request(`/admin/webhooks/${webhook.id}`, {
        method: "DELETE",
        token,
      });
      if (!removal.response.ok) {
        throw new Error(`Could not remove old dev webhook: ${removal.text}`);
      }
    }
  }

  const created = await request("/admin/webhooks", {
    method: "POST",
    token,
    body: {
      name: webhookName,
      url: webhookUrl,
      headers: { "x-revalidate-secret": revalidationSecret },
      events: ["entry.publish", "entry.unpublish", "entry.update", "entry.delete"],
      contentTypeEvents: {},
    },
  });
  if (!created.response.ok) {
    throw new Error(`Could not create dev webhook: ${created.response.status} ${created.text}`);
  }
}

async function main() {
  const token = await adminToken();
  console.error(`✔ Admin account ready: ${adminEmail}`);
  const apiToken = await ensureApiToken(token);
  console.error("✔ Local API token created");
  await ensureWebhook(token);
  console.error(`✔ Revalidation webhook → ${webhookUrl}`);
  // The only stdout line is parsed by scripts/dev/setup.sh.
  process.stdout.write(`STRAPI_API_TOKEN=${apiToken}\n`);
}

main().catch((error) => {
  console.error(`✖ Provisioning failed: ${error.message}`);
  process.exit(1);
});
