import { pageMetadata } from "@/lib/metadata";
import { getSingleType } from "@/lib/strapi";
import TimelineClient from "./TimelineClient";
import { getLocale } from "@/lib/locale";

export async function generateMetadata() {
  const locale = await getLocale();
  const timeline = await getSingleType("timeline-page", locale, "events");

  return pageMetadata({
    title: timeline?.title?.replace(/[^\w\s-]/g, "").trim() || "Timeline",
    description: "Explore the history and milestones of the Artificial Intelligence Research Institute at UTCN.",
    path: '/timeline',
    locale,
  });
}

export default async function TimelinePage() {
  const locale = await getLocale();
  const timeline = await getSingleType("timeline-page", locale, "events");

  return <TimelineClient timelineData={timeline} />;
}
