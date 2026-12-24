import { NextResponse } from "next/server";
import {
  buildStrapiUserHeaders,
  getRequestSession,
  normalizeAvatarUrl,
} from "@/lib/auth/session";
import { strapiRequest } from "@/lib/db";

export const dynamic = "force-dynamic";

const STRAPI_ANALYTICS_PATH = "/api/lab-desk-reservations/analytics";
const PRIVATE_HEADERS = { "Cache-Control": "private, no-store" };

function json(data, status = 200) {
  return NextResponse.json(data, { status, headers: PRIVATE_HEADERS });
}

function normalizeAnalyticsPayload(value) {
  if (Array.isArray(value)) {
    return value.map(normalizeAnalyticsPayload);
  }
  if (!value || typeof value !== "object") {
    return value;
  }
  const out = {};
  for (const [key, entry] of Object.entries(value)) {
    if (key === "userObjectId" || key === "userEmail" || key === "email") {
      continue;
    }
    if (key === "avatarUrl") {
      out[key] = normalizeAvatarUrl(entry);
    } else {
      out[key] = normalizeAnalyticsPayload(entry);
    }
  }
  return out;
}

export async function GET(request) {
  const session = await getRequestSession(request);
  if (
    typeof session?.sub !== "string" ||
    !session.sub.trim() ||
    typeof session?.email !== "string" ||
    !session.email.trim()
  ) {
    return json({ error: "Institutional sign-in required." }, 401);
  }

  const { searchParams } = new URL(request.url);
  const params = new URLSearchParams();
  params.set("laboratory", searchParams.get("laboratory") || "");

  for (const key of ["startDate", "endDate", "windowHours", "personKey"]) {
    const value = searchParams.get(key);
    if (value !== null && value !== "") {
      params.set(key, value);
    }
  }

  try {
    const analytics = await strapiRequest(
      `${STRAPI_ANALYTICS_PATH}?${params}`,
      {
        headers: buildStrapiUserHeaders(session),
        redirect: "error",
      }
    );

    if (
      !analytics ||
      typeof analytics !== "object" ||
      Array.isArray(analytics)
    ) {
      throw new Error("Strapi returned invalid desk analytics");
    }

    return json(normalizeAnalyticsPayload(analytics), 200);
  } catch (error) {
    if (
      [400, 404, 409].includes(error?.status) &&
      typeof error.detail === "string"
    ) {
      return json({ error: error.detail }, error.status);
    }

    console.error("Desk analytics request failed", error);
    return json({ error: "Desk analytics are temporarily unavailable." }, 502);
  }
}
