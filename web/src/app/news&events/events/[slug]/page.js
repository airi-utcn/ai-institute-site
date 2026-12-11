import { canonical, SITE_ORIGIN, socialMetadata } from "@/lib/metadata";
import { getEventBySlug, transformEventData, getEvents, getSingleType } from "@/lib/strapi";
import { notFound } from "next/navigation";
import { cookies } from "next/headers";
import EventSlugClient from "./EventSlugClient";
import FallbackDisclaimer from "@/components/FallbackDisclaimer";

const eventPath = (slug) => `/news&events/events/${encodeURIComponent(slug)}`;

export async function generateMetadata({ params }, parent) {
  const { slug } = await params;
  const cookieStore = await cookies();
  const locale = cookieStore.get("NEXT_LOCALE")?.value || "en";

  const data = await getEventBySlug(slug, locale);
  if (!data) return {};

  const [event] = transformEventData([data]);
  const path = eventPath(slug);
  const description = event.description || "AIRi Event";

  return {
    title: `${event.title} | Events`,
    description,
    alternates: canonical(path),
    ...socialMetadata(new URL(path, SITE_ORIGIN).href, {
      title: event.title,
      description,
      image: event.image,
      imageAlt: event.imageAlt,
      type: "website",
    }, await parent),
  };
}

export async function generateStaticParams() {
  try {
    const events = await getEvents({ locale: "en" });
    if (!events || !events.length) return [];
    
    return events
      .filter((event) => event.slug)
      .map((event) => ({
        slug: event.slug,
      }));
  } catch {
    return [];
  }
}

export default async function EventSlugPage({ params }) {
  const resolvedParams = await params;
  const cookieStore = await cookies();
  const locale = cookieStore.get("NEXT_LOCALE")?.value || "en";

  const [data, pageData] = await Promise.all([
    getEventBySlug(resolvedParams.slug, locale),
    getSingleType("events-page", locale),
  ]);

  if (!data) notFound();

  const event = transformEventData([data])[0];

  return (
    <>
      <FallbackDisclaimer isFallback={event._isFallback} />
      <EventSlugClient
        event={event}
        pageData={pageData}
        shareUrl={new URL(eventPath(resolvedParams.slug), SITE_ORIGIN).href}
      />
    </>
  );
}
