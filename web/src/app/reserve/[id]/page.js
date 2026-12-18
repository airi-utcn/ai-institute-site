export const metadata = {
  title: "Reserve Equipment",
  description: "Submit a reservation request for institute equipment at AIRi @ UTCN.",
  robots: { index: false, follow: false },
};

import { requireUser } from "@/lib/auth/session";
import ReserveClient from "./ReserveClient";
import { getLocale } from "@/lib/locale";

export default async function ReservePage({ params }) {
  const { id } = await params;
  const [user, locale] = await Promise.all([
    requireUser(`/reserve/${encodeURIComponent(id)}`),
    getLocale(),
  ]);

  return <ReserveClient user={user} locale={locale} />;
}
