import CatalogNotice from "@/components/CatalogNotice";
import EventAgenda from "@/components/event/EventAgenda";
import PageHeader from "@/components/PageHeader";
import Link from "next/link";
import { FaCalendar, FaMapMarkerAlt, FaUsers } from "react-icons/fa";
import LegacySeminarList from "./LegacySeminarList";

const categoryLabels = {
  conference: ["Conference", "Conferință"],
  workshop: ["Workshop", "Atelier"],
  project_meeting: ["Project meeting", "Întâlnire de proiect"],
  airi_invited_lecture: ["Invited lecture", "Prelegere invitată"],
  seminar: ["Seminar", "Seminar"],
  research_presentation: ["Research presentation", "Prezentare de cercetare"],
};

function formatDateTime(value, formatter) {
  const timestamp = Date.parse(value);
  return Number.isNaN(timestamp) ? "" : formatter.format(timestamp);
}

export default function SeminarsClient({ events, seminars, pageData, labels, locale }) {
  const formatter = new Intl.DateTimeFormat(locale === "ro" ? "ro-RO" : "en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Europe/Bucharest",
  });

  return (
    <main className="page-container relative min-h-screen bg-gray-50 dark:bg-gray-950">
      <div className="content-wrapper content-padding py-12 md:py-16">
        <PageHeader title={labels.title} subtitle={labels.subtitle} />
        <CatalogNotice className="mb-6" />

        {events.length > 0 && (
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {events.map((event) => {
              const time = [event.startDate, event.endDate]
                .map((date) => formatDateTime(date, formatter))
                .filter(Boolean)
                .join(" – ");
              const speakers = event.speakerNames.join(", ");
              const place = event.location || event.format;
              return (
                <article
                  key={event.id || event.slug}
                  className="flex flex-col rounded-2xl border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-900"
                >
                  <p className="text-xs font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-400">
                    {categoryLabels[event.category]?.[locale === "ro" ? 1 : 0]}
                  </p>
                  <h2 className="mt-3 text-xl font-bold text-gray-900 dark:text-white">
                    {event.slug ? (
                      <Link
                        href={`/news&events/events/${encodeURIComponent(event.slug)}`}
                        className="hover:text-blue-600 dark:hover:text-blue-400"
                      >
                        {event.title}
                      </Link>
                    ) : event.title}
                  </h2>
                  {event.description && (
                    <p className="mt-3 line-clamp-3 text-sm text-gray-600 dark:text-gray-300">{event.description}</p>
                  )}

                  <div className="mt-5 space-y-2 text-sm text-gray-600 dark:text-gray-300">
                    {time && (
                      <p className="flex items-start gap-2">
                        <FaCalendar aria-hidden className="mt-1 shrink-0" />
                        {time}
                      </p>
                    )}
                    {place && (
                      <p className="flex items-start gap-2">
                        <FaMapMarkerAlt aria-hidden className="mt-1 shrink-0" />
                        {place}
                      </p>
                    )}
                    {speakers && (
                      <p className="flex items-start gap-2">
                        <FaUsers aria-hidden className="mt-1 shrink-0" />
                        {speakers}
                      </p>
                    )}
                  </div>

                  <ul className="mt-4 flex flex-wrap gap-2">
                    {event.projects.map((project) => (
                      <li
                        key={project.slug || project.id}
                        className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300"
                      >
                        {project.slug ? (
                          <Link
                            href={`/research/projects/${encodeURIComponent(project.slug)}`}
                            className="hover:underline"
                          >
                            {project.title}
                          </Link>
                        ) : project.title}
                      </li>
                    ))}
                  </ul>

                  {event.agenda.length > 0 && (
                    <details className="mt-5 space-y-3 border-t border-gray-100 pt-4 dark:border-gray-800">
                      <summary className="cursor-pointer text-sm font-semibold">{labels.agenda}</summary>
                      <EventAgenda agenda={event.agenda} />
                    </details>
                  )}
                </article>
              );
            })}
          </div>
        )}

        {seminars.length > 0 && (
          <section className="mt-10">
            <h2 className="mb-4 text-2xl font-bold">{pageData?.seminarsTitle || labels.seminars}</h2>
            {pageData?.seminarsSubtitle && <p className="mb-4">{pageData.seminarsSubtitle}</p>}
            <LegacySeminarList seminars={seminars} pageData={pageData} />
          </section>
        )}

        {events.length === 0 && seminars.length === 0 && <CatalogNotice isEmpty emptyMessage={labels.empty} />}
      </div>
    </main>
  );
}
