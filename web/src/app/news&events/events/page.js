import { pageMetadata } from "@/lib/metadata";
import EventsClient from "./eventsClient";
import { getEvents, transformEventData, getSingleType } from "@/lib/strapi";
import FallbackDisclaimer from "@/components/FallbackDisclaimer";
import { getLocale } from "@/lib/locale";

export async function generateMetadata() {
  const locale = await getLocale();
  const eventsPage = await getSingleType("events-page", locale);

  return pageMetadata({
    title: eventsPage?.eventsTitle || "Events",
    description: eventsPage?.eventsSubtitle || "Upcoming and past events organized by the Artificial Intelligence Research Institute at UTCN.",
    path: '/news&events/events',
    locale,
  });
}

export default async function EventsPage() {
  const locale = await getLocale();

  const [eventsData, pageData] = await Promise.all([
    getEvents({ locale }),
    getSingleType("events-page", locale),
  ]);

  const events = transformEventData(eventsData);
  return (
    <>
      <FallbackDisclaimer isFallback={pageData?._isFallback} />
      <EventsClient events={events} pageData={pageData} />
    </>
  );
}
