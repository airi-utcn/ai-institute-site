import { NextResponse } from "next/server";
import {
  buildStrapiUserHeaders,
  getRequestSession,
  normalizeAvatarUrl,
} from "@/lib/auth/session";
import { strapiRequest } from "@/lib/db";

export const dynamic = "force-dynamic";

const STRAPI_COLLEAGUE_SEARCH_PATH =
  "/api/lab-desk-reservations/colleague-search";
const PRIVATE_HEADERS = { "Cache-Control": "private, no-store" };

function json(data, status = 200) {
  return NextResponse.json(data, { status, headers: PRIVATE_HEADERS });
}

function sanitizePayload(value) {
  if (Array.isArray(value)) {
    return value.map(sanitizePayload);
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
      out[key] = sanitizePayload(entry);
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
  for (const key of ["laboratory", "q", "startDate", "endDate", "personKey"]) {
    const value = searchParams.get(key);
    if (value !== null && value !== "") {
      params.set(key, value);
    }
  }

  try {
    const payload = await strapiRequest(
      `${STRAPI_COLLEAGUE_SEARCH_PATH}?${params.toString()}`,
      {
        headers: buildStrapiUserHeaders(session),
        redirect: "error",
      }
    );

    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw new Error("Strapi returned invalid colleague schedule payload");
    }

    return json(sanitizePayload(payload), 200);
  } catch (error) {
    if (
      [400, 404, 409].includes(error?.status) &&
      typeof error.detail === "string"
    ) {
      return json({ error: error.detail }, error.status);
    }

    console.error("Colleague desk search failed", error);
    return json(
      { error: "Colleague desk search is temporarily unavailable." },
      502
    );
  }
}
