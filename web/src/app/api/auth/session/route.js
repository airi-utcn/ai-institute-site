import { NextResponse } from "next/server";
import {
  getRequestSession,
  resolveSessionPersonProfile,
} from "@/lib/auth/session";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
};

export async function GET(request) {
  const session = await getRequestSession(request);
  if (typeof session?.sub !== "string" || !session.sub.trim()) {
    return NextResponse.json(
      { authenticated: false, user: null },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  const profile = await resolveSessionPersonProfile(session);

  return NextResponse.json(
    {
      authenticated: true,
      user: {
        name: profile.name,
        email: profile.email,
        avatarUrl: profile.avatarUrl,
        ...(profile.personSlug ? { personSlug: profile.personSlug } : {}),
      },
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}
