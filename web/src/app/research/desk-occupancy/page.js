import { requireUser, resolveSessionPersonProfile } from "@/lib/auth/session";
import OccupancyPageClient from "./OccupancyPageClient";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Live Laboratories Desk Occupancy",
  description:
    "Live and time-window desk availability and colleague occupancy across AIRi research laboratories.",
  robots: { index: false, follow: false },
};

export default async function DeskOccupancyOverviewPage() {
  const session = await requireUser("/research/desk-occupancy");
  const profile = await resolveSessionPersonProfile(session);

  return (
    <OccupancyPageClient
      viewerName={profile.name}
      viewerEmail={typeof session.email === "string" ? session.email : ""}
    />
  );
}
