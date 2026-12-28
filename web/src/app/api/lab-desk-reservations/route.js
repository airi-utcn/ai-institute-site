import { NextResponse } from "next/server";
import {
  buildStrapiUserHeaders,
  getRequestSession,
  getSessionDisplayName,
  normalizeAvatarUrl,
  verifyExpectedSessionActor,
} from "@/lib/auth/session";
import { strapiRequest } from "@/lib/db";

export const dynamic = "force-dynamic";

const STRAPI_PATH = "/api/lab-desk-reservations";
const PRIVATE_HEADERS = { "Cache-Control": "private, no-store" };
const RESERVATION_ID = /^[a-zA-Z0-9_-]{1,128}$/;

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

function sanitizeViewer(rawViewer, session) {
  const fallbackName = getSessionDisplayName(session);
  const sessionEmail =
    typeof session?.email === "string" ? session.email.trim().toLowerCase() : "";

  if (!rawViewer || typeof rawViewer !== "object" || Array.isArray(rawViewer)) {
    return {
      name: fallbackName,
      ...(sessionEmail ? { email: sessionEmail } : {}),
      isDeskAdmin: false,
      canManageDesks: false,
      canManageLayout: false,
      canViewOccupancy: false,
      isGlobalDeskAdmin: false,
      avatarUrl: null,
    };
  }

  const normalized = normalizeMediaDeep(rawViewer);
  const viewerEmail =
    sessionEmail ||
    (typeof rawViewer.email === "string"
      ? rawViewer.email.trim().toLowerCase()
      : "");
  const canManage = Boolean(
    normalized.isDeskAdmin === true ||
      normalized.canManageDesks === true ||
      normalized.canManageLayout === true
  );
  const canViewOccupancy = Boolean(
    canManage || normalized.canViewOccupancy === true
  );
  const isGlobalDeskAdmin = Boolean(normalized.isGlobalDeskAdmin === true);

  return {
    ...normalized,
    name:
      typeof normalized.name === "string" && normalized.name.trim()
        ? normalized.name.trim()
        : fallbackName,
    ...(viewerEmail ? { email: viewerEmail } : {}),
    isDeskAdmin: canManage,
    canManageDesks: canManage,
    canManageLayout: canManage,
    canViewOccupancy,
    isGlobalDeskAdmin,
    avatarUrl: "avatarUrl" in normalized ? normalized.avatarUrl : null,
  };
}

function publicReservation(reservation) {
  const { id, desk, deskId, startTime, endTime, bookedBy, mine } =
    reservation ?? {};
  const hasValidDeskNumber = Number.isInteger(desk);
  const hasValidDeskId =
    typeof deskId === "string" &&
    deskId.trim().length > 0 &&
    deskId.length <= 128;

  if (
    typeof id !== "string" ||
    !RESERVATION_ID.test(id) ||
    (!hasValidDeskNumber && !hasValidDeskId) ||
    typeof startTime !== "string" ||
    typeof endTime !== "string" ||
    typeof bookedBy !== "string" ||
    typeof mine !== "boolean"
  ) {
    throw new Error("Strapi returned an invalid desk reservation");
  }

  const sanitized = { id };
  if (hasValidDeskNumber) sanitized.desk = desk;
  if (Number.isInteger(reservation.deskNumber)) {
    sanitized.deskNumber = reservation.deskNumber;
  }
  if (hasValidDeskId) sanitized.deskId = deskId.trim();
  if (typeof reservation.deskLabel === "string") {
    sanitized.deskLabel = reservation.deskLabel;
  }
  if (typeof reservation.date === "string") {
    sanitized.date = reservation.date;
  }
  sanitized.startTime = startTime;
  sanitized.endTime = endTime;
  sanitized.bookedBy = bookedBy;
  sanitized.mine = mine;
  if (typeof reservation.canCancel === "boolean") {
    sanitized.canCancel = reservation.canCancel;
  }

  if ("avatarUrl" in reservation) {
    sanitized.avatarUrl = normalizeAvatarUrl(reservation.avatarUrl);
  }
  if (
    typeof reservation.personSlug === "string" ||
    reservation.personSlug === null
  ) {
    sanitized.personSlug = reservation.personSlug;
  }
  if (
    typeof reservation.personTitle === "string" ||
    reservation.personTitle === null
  ) {
    sanitized.personTitle = reservation.personTitle;
  }
  if (typeof reservation.title === "string" || reservation.title === null) {
    sanitized.title = reservation.title;
  }
  if (typeof reservation.initials === "string") {
    sanitized.initials = reservation.initials;
  }
  if (
    typeof reservation.personKey === "string" &&
    !reservation.personKey.includes("@") &&
    reservation.personKey !== reservation.userObjectId
  ) {
    sanitized.personKey = reservation.personKey;
  }

  return sanitized;
}

function publicCrossRoomReservation(entry) {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
    return null;
  }
  const { id, desk, deskId, startTime, endTime } = entry;
  const hasValidDeskNumber = Number.isInteger(desk);
  const hasValidDeskId =
    typeof deskId === "string" &&
    deskId.trim().length > 0 &&
    deskId.length <= 128;

  if (
    typeof id !== "string" ||
    !RESERVATION_ID.test(id) ||
    (!hasValidDeskNumber && !hasValidDeskId) ||
    typeof startTime !== "string" ||
    typeof endTime !== "string"
  ) {
    return null;
  }

  return {
    id,
    roomKey: typeof entry.roomKey === "string" ? entry.roomKey.slice(0, 128) : "",
    roomNumber:
      typeof entry.roomNumber === "string" ? entry.roomNumber.trim().slice(0, 64) : "",
    laboratorySlug:
      typeof entry.laboratorySlug === "string"
        ? entry.laboratorySlug.trim().slice(0, 255)
        : "",
    laboratoryTitle:
      typeof entry.laboratoryTitle === "string"
        ? entry.laboratoryTitle.trim().slice(0, 255)
        : "",
    ...(hasValidDeskNumber ? { desk } : {}),
    ...(Number.isInteger(entry.deskNumber) ? { deskNumber: entry.deskNumber } : {}),
    ...(hasValidDeskId ? { deskId: deskId.trim() } : {}),
    ...(typeof entry.date === "string" ? { date: entry.date.slice(0, 10) } : {}),
    startTime: startTime.slice(0, 5),
    endTime: endTime.slice(0, 5),
  };
}

async function handleRequest(request, handler) {
  const session = await getRequestSession(request);
  if (
    typeof session?.sub !== "string" ||
    !session.sub.trim() ||
    typeof session?.email !== "string" ||
    !session.email.trim()
  ) {
    return json({ error: "Institutional sign-in required." }, 401);
  }

  if (request.method !== "GET") {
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
  }

  const userHeaders = buildStrapiUserHeaders(session);
  const requestStrapi = (suffix, options) =>
    strapiRequest(`${STRAPI_PATH}${suffix}`, {
      ...options,
      headers: { ...options?.headers, ...userHeaders },
      redirect: "error",
    });

  try {
    return await handler(requestStrapi, session);
  } catch (error) {
    if (
      [400, 404, 409].includes(error?.status) &&
      typeof error.detail === "string"
    ) {
      return json({ error: error.detail }, error.status);
    }

    console.error("Desk reservation request failed", error);
    return json(
      { error: "Desk reservations are temporarily unavailable." },
      502
    );
  }
}

export async function GET(request) {
  return handleRequest(request, async (requestStrapi, session) => {
    const { searchParams } = new URL(request.url);
    const laboratory = searchParams.get("laboratory") || "";
    const date = searchParams.get("date") || "";
    const sig = searchParams.get("sig") || "";

    const params = new URLSearchParams({ laboratory, date });
    if (sig) {
      params.set("sig", sig);
    }

    const schedule = await requestStrapi(`?${params}`);
    if (schedule?.unchanged === true) {
      return json({
        unchanged: true,
        date: typeof schedule.date === "string" ? schedule.date : date,
        sig: typeof schedule.sig === "string" ? schedule.sig : sig,
      });
    }

    if (!Array.isArray(schedule?.reservations)) {
      throw new Error("Strapi returned an invalid desk schedule");
    }

    const reservations = schedule.reservations.map(publicReservation);
    const room =
      schedule.room &&
      typeof schedule.room === "object" &&
      !Array.isArray(schedule.room)
        ? normalizeMediaDeep(schedule.room)
        : null;
    const desks = Array.isArray(schedule.desks)
      ? schedule.desks.map(normalizeMediaDeep)
      : [];
    const myOtherReservations = Array.isArray(schedule.myOtherReservations)
      ? schedule.myOtherReservations.map(publicCrossRoomReservation).filter(Boolean)
      : null;

    return json({
      unchanged: false,
      date: typeof schedule.date === "string" ? schedule.date : date,
      sig: typeof schedule.sig === "string" ? schedule.sig : null,
      room,
      viewer: sanitizeViewer(schedule.viewer, session),
      desks,
      reservations,
      ...(myOtherReservations !== null ? { myOtherReservations } : {}),
    });
  });
}

export async function POST(request) {
  return handleRequest(request, async (requestStrapi, session) => {
    const contentType = request.headers.get("content-type")?.split(";")[0];
    if (contentType?.trim().toLowerCase() !== "application/json") {
      return json({ error: "Desk reservations require a JSON request." }, 415);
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

    const { laboratory, date, deskId, desk, startTime, endTime, sendCalendarInvite } = body;
    const requestPayload = {
      laboratory,
      date,
      deskId,
      desk,
      startTime,
      endTime,
      bookedBy: getSessionDisplayName(session),
      ...(sendCalendarInvite === true ? { sendCalendarInvite: true } : {}),
    };
    const result = await requestStrapi("", {
      method: "POST",
      body: JSON.stringify(requestPayload),
    });
    return json(
      {
        reservation: publicReservation(result?.reservation),
        ...(typeof result?.calendarInviteSent === "boolean"
          ? { calendarInviteSent: result.calendarInviteSent }
          : {}),
      },
      201
    );
  });
}

export async function DELETE(request) {
  return handleRequest(request, async (requestStrapi) => {
    const id = new URL(request.url).searchParams.get("id") || "";
    if (!RESERVATION_ID.test(id)) {
      return json({ error: "A valid reservation ID is required." }, 400);
    }

    await requestStrapi(`/${id}`, { method: "DELETE" });
    return new NextResponse(null, { status: 204, headers: PRIVATE_HEADERS });
  });
}
