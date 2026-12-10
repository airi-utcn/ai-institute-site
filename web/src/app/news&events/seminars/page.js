import { canonical } from "@/lib/metadata";
import { cookies } from "next/headers";
import SeminarsClient from "./seminarsClient";
import {
  getScientificEvents,
  getSeminars,
  getSingleType,
  transformEventData,
  transformSeminarData,
} from "@/lib/strapi";

const labels = {
  en: {
    title: "Scientific Events",
    subtitle: "Seminars, workshops, conferences, invited lectures, and meetings organized within AIRi projects.",
    empty: "No scientific events available.",
    seminars: "Seminars",
    agenda: "Agenda",
  },
  ro: {
    title: "Evenimente științifice",
    subtitle: "Seminare, ateliere, conferințe, prelegeri și întâlniri organizate în cadrul proiectelor AIRi.",
    empty: "Nu sunt disponibile evenimente științifice.",
    seminars: "Seminare",
    agenda: "Program",
  },
};

function pageLabels(pageData, locale) {
  const fallback = labels[locale] || labels.en;
  return {
    ...fallback,
    title: pageData?.scientificEventsTitle || fallback.title,
    subtitle: pageData?.scientificEventsSubtitle || fallback.subtitle,
  };
}

export async function generateMetadata() {
  const locale = (await cookies()).get("NEXT_LOCALE")?.value || "en";
  const pageData = await getSingleType("seminars-page", locale);
  const { title, subtitle } = pageLabels(pageData, locale);
  return {
    title,
    description: subtitle,
    alternates: canonical("/news&events/seminars"),
  };
}

export default async function SeminarsPage() {
  const locale = (await cookies()).get("NEXT_LOCALE")?.value || "en";
  const [eventRows, seminarRows, pageData] = await Promise.all([
    getScientificEvents(locale),
    getSeminars({ locale }),
    getSingleType("seminars-page", locale),
  ]);

  const events = transformEventData(eventRows).filter((event) => event.projects.length);
  return (
    <SeminarsClient
      events={events}
      seminars={transformSeminarData(seminarRows)}
      pageData={pageData}
      labels={pageLabels(pageData, locale)}
      locale={locale}
    />
  );
}
