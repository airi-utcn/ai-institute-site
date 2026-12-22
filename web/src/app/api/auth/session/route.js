import { NextResponse } from "next/server";
import {
  getRequestSession,
  getSessionDisplayName,
  normalizeAvatarUrl,
} from "@/lib/auth/session";
import { strapiRequest } from "@/lib/db";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
};

async function resolvePersonForEmail(email) {
  const targetEmail =
    typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!targetEmail) return null;

  try {
    const params = new URLSearchParams({
      "filters[email][$containsi]": targetEmail,
      "populate[portrait][fields][0]": "url",
      "populate[portrait][fields][1]": "formats",
      "fields[0]": "email",
      "fields[1]": "fullName",
      "fields[2]": "firstName",
      "fields[3]": "lastName",
      "fields[4]": "slug",
      "pagination[pageSize]": "20",
    });
    const res = await strapiRequest(`/api/people?${params.toString()}`);
    const rows = Array.isArray(res?.data) ? res.data : [];
    const matchedEntry =
      rows.find((row) => {
        const attrs = row?.attributes || row || {};
        return (
          typeof attrs.email === "string" &&
          attrs.email.trim().toLowerCase() === targetEmail
        );
      }) || null;

    if (!matchedEntry) return null;

    const attrs = matchedEntry?.attributes || matchedEntry || {};
    const firstName =
      typeof attrs.firstName === "string" ? attrs.firstName.trim() : "";
    const lastName =
      typeof attrs.lastName === "string" ? attrs.lastName.trim() : "";
    const fullName =
      (typeof attrs.fullName === "string" && attrs.fullName.trim()) ||
      [firstName, lastName].filter(Boolean).join(" ").trim() ||
      "";
    const portrait =
      attrs?.portrait?.data?.attributes || attrs?.portrait || null;
    const rawUrl =
      portrait?.formats?.small?.url ||
      portrait?.formats?.thumbnail?.url ||
      portrait?.url ||
      null;

    return {
      name: fullName || null,
      avatarUrl: normalizeAvatarUrl(rawUrl),
      personSlug:
        typeof attrs.slug === "string" && attrs.slug.trim()
          ? attrs.slug.trim()
          : null,
    };
  } catch {
    return null;
  }
}

export async function GET(request) {
  const session = await getRequestSession(request);
  if (typeof session?.sub !== "string" || !session.sub.trim()) {
    return NextResponse.json(
      { authenticated: false, user: null },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  const email =
    typeof session.email === "string" ? session.email.trim().toLowerCase() : "";
  const matchedPerson = await resolvePersonForEmail(email);
  const name = matchedPerson?.name || getSessionDisplayName(session);
  const avatarUrl = matchedPerson?.avatarUrl ?? null;

  return NextResponse.json(
    {
      authenticated: true,
      user: {
        name,
        email,
        avatarUrl,
        ...(matchedPerson?.personSlug
          ? { personSlug: matchedPerson.personSlug }
          : {}),
      },
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}
