import { requireUser, resolveSessionPersonProfile } from "@/lib/auth/session";
import ColleagueFinderClient from "./ColleagueFinderClient";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Colleague Desk Schedule & Presence Finder | AIRi @ UTCN",
  description:
    "Search colleagues by name or email to see which laboratory, room, desk, and hours they reserved.",
  robots: { index: false, follow: false },
};

export default async function ColleagueDeskFinderPage({ searchParams }) {
  const params = (await searchParams) || {};
  const q = typeof params.q === "string" ? params.q.trim() : "";
  const startDate =
    typeof params.startDate === "string" ? params.startDate.trim() : "";
  const endDate =
    typeof params.endDate === "string" ? params.endDate.trim() : "";
  const fromLab =
    typeof params.fromLab === "string" ? params.fromLab.trim() : "";
  const personKey =
    typeof params.personKey === "string" ? params.personKey.trim() : "";

  const returnParams = new URLSearchParams();
  if (q) returnParams.set("q", q);
  if (startDate) returnParams.set("startDate", startDate);
  if (endDate) returnParams.set("endDate", endDate);
  if (fromLab) returnParams.set("fromLab", fromLab);
  if (personKey) returnParams.set("personKey", personKey);
  const returnTo = returnParams.toString()
    ? `/research/desk-finder?${returnParams.toString()}`
    : "/research/desk-finder";

  const session = await requireUser(returnTo);
  const profile = await resolveSessionPersonProfile(session);

  return (
    <ColleagueFinderClient
      initialQuery={q}
      initialStartDate={startDate}
      initialEndDate={endDate}
      initialPersonKey={personKey}
      fromLab={fromLab}
      viewerName={profile.name}
      viewerEmail={typeof session.email === "string" ? session.email : ""}
    />
  );
}
