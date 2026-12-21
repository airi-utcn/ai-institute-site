import { pageMetadata } from "@/lib/metadata";
import { getSingleType } from "@/lib/strapi";
import { resolveCalendarLinks } from "@/lib/calendar";
import OutlookCalendar from "@/components/calendar/OutlookCalendar";
import { getLocale } from "@/lib/locale";

const DEFAULT_INTRO =
  "Room availability and upcoming events at the Artificial Intelligence Research Institute.";

export async function generateMetadata() {
  const locale = await getLocale();
  const about = await getSingleType("about-page", locale);

  return pageMetadata({
    title: about?.roomsCalendarTitle || "Calendar",
    description: about?.roomsCalendarIntro || DEFAULT_INTRO,
    path: '/about/calendar',
    locale,
  });
}

export default async function Page() {
  const locale = await getLocale();
  const about = await getSingleType("about-page", locale);
  const { icsUrl, embedUrl } = resolveCalendarLinks(about?.roomsCalendarUrl);

  return (
    <OutlookCalendar
      title={about?.roomsCalendarTitle || "Calendar"}
      intro={about?.roomsCalendarIntro || DEFAULT_INTRO}
      icsUrl={icsUrl}
      embedUrl={embedUrl}
    />
  );
}
