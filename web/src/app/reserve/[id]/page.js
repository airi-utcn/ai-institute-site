export const metadata = {
  title: "Reserve Equipment",
  description: "Submit a reservation request for institute equipment at AIRi @ UTCN.",
  robots: { index: false, follow: false },
};

import { requireUser, resolveSessionPersonProfile } from "@/lib/auth/session";
import ReserveClient from "./ReserveClient";
import { getLocale } from "@/lib/locale";

export default async function ReservePage({ params }) {
  const { id } = await params;
  const [session, locale] = await Promise.all([
    requireUser(`/reserve/${encodeURIComponent(id)}`),
    getLocale(),
  ]);
  const profile = await resolveSessionPersonProfile(session);
  const user = {
    ...session,
    resolvedName: profile.name,
  };

  return <ReserveClient user={user} locale={locale} />;
}
