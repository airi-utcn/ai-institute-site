import { NextResponse } from "next/server";
import {
  buildStrapiUserHeaders,
  getRequestSession,
  normalizeAvatarUrl,
  verifyExpectedSessionActor,
} from "@/lib/auth/session";
import { strapiRequest } from "@/lib/db";

export const dynamic = "force-dynamic";

const STRAPI_LAYOUT_PATH = "/api/lab-desk-reservations/layout";
const PRIVATE_HEADERS = { "Cache-Control": "private, no-store" };

function json(data, status = 200) {
  return NextResponse.json(data, { status, headers: PRIVATE_HEADERS });
}

function normalizeMediaDeep(value) {
  if (Array.isArray(value)) {
    return value.map(normalizeMediaDeep);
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
      out[key] = normalizeMediaDeep(entry);
    }
  }
  return out;
}

export async function PUT(request) {
  const session = await getRequestSession(request);
  if (
    typeof session?.sub !== "string" ||
    !session.sub.trim() ||
    typeof session?.email !== "string" ||
    !session.email.trim()
  ) {
    return json({ error: "Institutional sign-in required." }, 401);
  }

  const actorCheck = verifyExpectedSessionActor(request, session);
  if (!actorCheck.ok) {
    return json(
      {
        error:
          "The active signed-in account changed in another tab. Refreshing your session—please review and try again.",
        code: "SESSION_MISMATCH",
      },
      409
    );
  }

  const contentType = request.headers.get("content-type")?.split(";")[0];
  if (contentType?.trim().toLowerCase() !== "application/json") {
    return json({ error: "Desk layout updates require a JSON request." }, 415);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid request body." }, 400);
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: "Invalid request body." }, 400);
  }

  const { laboratory, desks, room } = body;
  if (
    typeof laboratory !== "string" ||
    !laboratory.trim() ||
    !Array.isArray(desks)
  ) {
    return json(
      { error: "A laboratory slug and desks list are required." },
      400
    );
  }

  const payload = {
    laboratory: laboratory.trim(),
    desks,
  };
  if (room && typeof room === "object" && !Array.isArray(room)) {
    payload.room = room;
  }

  try {
    const result = await strapiRequest(STRAPI_LAYOUT_PATH, {
      method: "PUT",
      headers: buildStrapiUserHeaders(session),
      body: JSON.stringify(payload),
      redirect: "error",
    });

    if (!Array.isArray(result?.desks)) {
      throw new Error("Strapi returned an invalid desk layout");
    }

    const responseBody = {
      desks: result.desks.map(normalizeMediaDeep),
    };
    if (
      result.room &&
      typeof result.room === "object" &&
      !Array.isArray(result.room)
    ) {
      responseBody.room = normalizeMediaDeep(result.room);
    }
    if (typeof result.sig === "string") {
      responseBody.sig = result.sig;
    }

    return json(responseBody, 200);
  } catch (error) {
    if (
      [400, 403, 404, 409].includes(error?.status) &&
      typeof error.detail === "string"
    ) {
      return json({ error: error.detail }, error.status);
    }

    console.error("Desk layout update failed", error);
    return json(
      { error: "Desk layout configuration is temporarily unavailable." },
      502
    );
  }
}
