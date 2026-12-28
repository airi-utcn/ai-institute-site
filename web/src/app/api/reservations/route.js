import { NextResponse } from "next/server";
import {
  getRequestSession,
  isGenericPlaceholderName,
  resolveSessionPersonProfile,
  verifyExpectedSessionActor,
} from "@/lib/auth/session";
import {
  createReservation,
  getReservationsForUser,
  hasOverlappingReservation,
} from "@/lib/db";
import { getEquipmentAssetById, SnipeitError } from "@/lib/snipeit";

export const dynamic = "force-dynamic";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const NUMERIC_ID = /^\d+$/;
const MAX_RESERVATION_DAYS = 365;
const PRIVATE_HEADERS = { "Cache-Control": "private, no-store" };

function json(data, status = 200) {
  return NextResponse.json(data, { status, headers: PRIVATE_HEADERS });
}

function hasValidIdentity(session) {
  return (
    typeof session?.sub === "string" &&
    session.sub.trim().length > 0 &&
    typeof session?.email === "string" &&
    session.email.trim().length > 0
  );
}

function sanitizeEquipmentReservation(entry) {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
    return entry;
  }
  const out = {};
  for (const [key, value] of Object.entries(entry)) {
    if (key === "userObjectId" || key === "snipeitUserId") {
      continue;
    }
    if (
      key === "attributes" &&
      value &&
      typeof value === "object" &&
      !Array.isArray(value)
    ) {
      out[key] = sanitizeEquipmentReservation(value);
    } else {
      out[key] = value;
    }
  }
  return out;
}

function isIsoDate(value) {
  if (typeof value !== "string" || !ISO_DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function daysBetween(startDate, endDate) {
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  return Math.round((end - start) / 86_400_000) + 1;
}

export async function GET(request) {
  const session = await getRequestSession(request);
  if (!hasValidIdentity(session)) {
    return json({ error: "Authentication required" }, 401);
  }

  try {
    const normalizedEmail = session.email.trim().toLowerCase();
    const reservations = await getReservationsForUser({
      email: normalizedEmail,
      objectId: session.sub.trim(),
    });

    return json(
      Array.isArray(reservations)
        ? reservations.map(sanitizeEquipmentReservation)
        : [],
      200
    );
  } catch (error) {
    console.error("Could not load reservations", error);
    return json({ error: "Could not load reservations" }, 502);
  }
}

export async function POST(request) {
  const session = await getRequestSession(request);
  if (!hasValidIdentity(session)) {
    return json({ error: "Authentication required" }, 401);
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

  const contentType = request.headers?.get?.("content-type")?.split(";")[0];
  if (contentType && contentType.trim().toLowerCase() !== "application/json") {
    return json({ error: "Equipment reservations require a JSON request." }, 415);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid request body" }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: "Invalid request body" }, 400);
  }

  const assetId =
    typeof body?.assetId === "string" || typeof body?.assetId === "number"
      ? String(body.assetId).trim()
      : "";
  const startDate = typeof body?.startDate === "string" ? body.startDate : "";
  const endDate = typeof body?.endDate === "string" ? body.endDate : "";

  if (
    !assetId ||
    !NUMERIC_ID.test(assetId) ||
    !isIsoDate(startDate) ||
    !isIsoDate(endDate)
  ) {
    return json({ error: "Missing or invalid required fields" }, 400);
  }

  if (endDate < startDate) {
    return json({ error: "End date must be after the start date" }, 400);
  }

  if (startDate < todayIso()) {
    return json(
      { error: "The reservation start date cannot be in the past" },
      400
    );
  }

  if (daysBetween(startDate, endDate) > MAX_RESERVATION_DAYS) {
    return json(
      { error: `A reservation can cover at most ${MAX_RESERVATION_DAYS} days` },
      400
    );
  }

  let asset;
  try {
    asset = await getEquipmentAssetById(assetId);
  } catch (error) {
    if (error instanceof SnipeitError) {
      if (error.status === 404) {
        return json({ error: "Equipment not found" }, 404);
      }
      if (error.status === 400) {
        return json({ error: "Invalid equipment" }, 400);
      }
    }

    console.error(`Could not verify equipment ${assetId}`, error);
    return json(
      { error: "Could not verify the selected equipment. Please try again." },
      502
    );
  }

  if (!asset?.id) {
    return json({ error: "Equipment not found" }, 404);
  }

  try {
    const isOverlapping = await hasOverlappingReservation(
      assetId,
      startDate,
      endDate
    );

    if (isOverlapping) {
      return json(
        {
          error: "This equipment is already reserved for the selected period",
        },
        409
      );
    }
  } catch (error) {
    console.error("Could not check reservation availability", error);
    return json(
      { error: "Could not check availability. Please try again." },
      502
    );
  }

  try {
    const profile = await resolveSessionPersonProfile(session);
    const combinedGivenFamily = [session.givenName, session.familyName]
      .filter((part) => typeof part === "string" && part.trim())
      .join(" ")
      .trim();
    const hasRealSessionGivenFamily =
      Boolean(combinedGivenFamily) &&
      !isGenericPlaceholderName(combinedGivenFamily);
    const resolvedTokens = profile.name.split(/\s+/).filter(Boolean);
    const userFirstName =
      profile.firstName ||
      (hasRealSessionGivenFamily ? session.givenName : "") ||
      resolvedTokens[0] ||
      profile.name;
    const userLastName =
      profile.lastName ||
      (hasRealSessionGivenFamily ? session.familyName || "" : "") ||
      resolvedTokens.slice(1).join(" ");

    const reservation = await createReservation({
      assetId,
      assetName: asset.name || "",
      assetTag: asset.tag || "",
      assetModel: asset.model || "",
      assetSerial: asset.serial || "",
      assetLocation: asset.roomNumber || "",
      assetImageUrl: asset.image || "",
      assetUrl: asset.url || "",
      userEmail: session.email.trim().toLowerCase(),
      userFirstName,
      userLastName,
      userObjectId: session.sub.trim(),
      startDate,
      endDate,
    });

    return json(sanitizeEquipmentReservation(reservation), 201);
  } catch (error) {
    if (
      String(error?.message || "")
        .toLowerCase()
        .includes("already reserved")
    ) {
      return json(
        {
          error: "This equipment is already reserved for the selected period",
        },
        409
      );
    }

    if (error?.status === 400) {
      return json(
        { error: "Could not create the reservation. Please check the details." },
        400
      );
    }

    console.error("Could not create reservation", error);
    return json(
      { error: "Could not create the reservation. Please try again." },
      502
    );
  }
}
