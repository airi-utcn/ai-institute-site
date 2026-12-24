import { NextResponse } from "next/server";
import {
  buildStrapiUserHeaders,
  getRequestSession,
  normalizeAvatarUrl,
} from "@/lib/auth/session";
import { strapiRequest } from "@/lib/db";

export const dynamic = "force-dynamic";

const STRAPI_OCCUPANCY_PATH = "/api/lab-desk-reservations/occupancy";
const PRIVATE_HEADERS = { "Cache-Control": "private, no-store" };

function json(data, status = 200) {
  return NextResponse.json(data, { status, headers: PRIVATE_HEADERS });
}

function sanitizeOccupancyPayload(value) {
  if (Array.isArray(value)) {
    return value.map(sanitizeOccupancyPayload);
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
      out[key] = sanitizeOccupancyPayload(entry);
    }
  }
  return out;
}

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const session = await getRequestSession(request);
  if (
    typeof session?.sub !== "string" ||
    !session.sub.trim() ||
    typeof session?.email !== "string" ||
    !session.email.trim()
  ) {
    if (searchParams.get("checkOnly") === "1") {
      return json(
        { allowed: false, isGlobalAdmin: false, totalLaboratories: 0 },
        200
      );
    }
    return json({ error: "Institutional sign-in required." }, 401);
  }

  const params = new URLSearchParams();
  for (const key of ["mode", "date", "startTime", "endTime", "checkOnly"]) {
    const value = searchParams.get(key);
    if (value !== null && value !== "") {
      params.set(key, value);
    }
  }

  try {
    const qs = params.toString();
    const payload = await strapiRequest(
      `${STRAPI_OCCUPANCY_PATH}${qs ? `?${qs}` : ""}`,
      {
        headers: buildStrapiUserHeaders(session),
        redirect: "error",
      }
    );

    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw new Error("Strapi returned invalid multi-laboratory occupancy");
    }

    return json(sanitizeOccupancyPayload(payload), 200);
  } catch (error) {
    if (
      [400, 403, 404, 409].includes(error?.status) &&
      typeof error.detail === "string"
    ) {
      return json({ error: error.detail }, error.status);
    }

    console.error("Multi-laboratory occupancy request failed", error);
    return json(
      { error: "Laboratory occupancy overview is temporarily unavailable." },
      502
    );
  }
}
