import { pageMetadata } from "@/lib/metadata";
import Link from "next/link";
import { notFound } from "next/navigation";
import FallbackDisclaimer from "@/components/FallbackDisclaimer";
import VisitPeriod from "@/components/shared/VisitPeriod";
import PersonAvatar from "@/components/shared/PersonAvatar";
import PersonRoleBadge from "@/components/PersonRoleBadge";
import { getPersonRoleLabel } from "@/lib/peopleRoles";
import {
  FaEnvelope,
  FaPhone,
  FaMapMarkerAlt,
  FaLink,
  FaCalendarAlt,
  FaExternalLinkAlt,
  FaFlask,
  FaChevronDown,
} from "react-icons/fa";
import {
  getStaff,
  getStaffMember,
  getPersonTeams,
  getPersonProjects,
  getPersonLaboratories,
  getPersonNews,
  transformStaffData,
  transformLaboratoryData,
  transformNewsData,
  transformPublicationData,
  isFormerResearcher,
} from "@/lib/strapi";
import { normalizePublicationSourceKind } from "@/lib/publication";
import { getPersonSubtypeLabel } from "@/lib/people";
import { getProjectPhase } from "@/lib/projectPhase";
import StaffDetailClient from "./StaffDetailClient";
import { JsonLd, personJsonLd } from "@/lib/jsonld";
import { getLocale } from "@/lib/locale";
import { getStaffProfileUi } from "@/lib/staffProfileUi";
import { formatMediumDate } from "@/lib/formatDate";
import { getPersonProfileLinks, groupProfileLinks } from "@/lib/profileLinks";

export async function generateStaticParams() {
  try {
    const staffRaw = await getStaff();
    const staff = transformStaffData(staffRaw);
    return staff
      .filter((p) => p.slug)
      .map((p) => ({ slug: p.slug }));
  } catch {
    return [];
  }
}

export async function generateMetadata({ params }) {
  const resolvedParams = await params;
  const slug = Array.isArray(resolvedParams?.slug) ? resolvedParams.slug[0] : resolvedParams?.slug;
  if (!slug) return { title: "Person Not Found" };
  const locale = await getLocale();
  try {
    const strapiPerson = await getStaffMember(slug, locale);
    if (!strapiPerson) return { title: "Person Not Found" };
    const [person] = transformStaffData([strapiPerson]);
    if (!person) return { title: "Person Not Found" };

    const description = person.title
      ? `${person.name} – ${person.title} at AIRi @ UTCN`
      : `${person.name} – Researcher at AIRi @ UTCN`;

    return pageMetadata({
      title: person.name,
      description,
      path: `/people/${encodeURIComponent(slug)}`,
      image: person.image,
      imageAlt: person.name,
      type: "profile",
      locale,
    });
  } catch {
    return pageMetadata({
      title: "Person",
      path: `/people/${encodeURIComponent(slug)}`,
    });
  }
}

export default async function PersonDetailPage({ params }) {
  const resolvedParams = await params;
  const slug = Array.isArray(resolvedParams?.slug) ? resolvedParams.slug[0] : resolvedParams?.slug;

  if (!slug) {
    notFound();
  }
  const locale = await getLocale();
  const [strapiPerson, personTeamsRaw, personLaboratoriesRaw, personNewsRaw, personProjectsRaw] = await Promise.all([
    getStaffMember(slug, locale),
    getPersonTeams(slug),
    getPersonLaboratories(slug, locale),
    getPersonNews(slug, locale),
    getPersonProjects(slug),
  ]);

  if (!strapiPerson) {
    notFound();
  }

  const [personEntry] = transformStaffData([strapiPerson]);

  if (!personEntry) {
    notFound();
  }

  const personData = strapiPerson.attributes ?? strapiPerson;

  const teamProjects = personTeamsRaw.flatMap((team) => {
    const t = team?.attributes ?? team ?? {};
    return t.projects?.data ?? t.projects ?? [];
  });
  const isFormer = isFormerResearcher(personEntry, [
    ...teamProjects,
    ...(personProjectsRaw || []),
  ]);

  const publicationsRaw = transformPublicationData(
    personData.publications?.data ?? personData.publications ?? []
  );

  // Teams with the latest project end date first, so ended projects fall to the bottom.
  const latestProjectEnd = (team) =>
    team.projects.reduce((latest, project) => {
      const time = Date.parse(project.endDate);
      return Number.isNaN(time) ? latest : Math.max(latest, time);
    }, 0);

  // Normalize teams from API response
  const teams = personTeamsRaw.map((team) => {
    const t = team?.attributes ?? team ?? {};
    const deptEntry = t.department?.data ?? t.department;
    const deptAttr = deptEntry?.attributes ?? deptEntry ?? {};
    // Find this person's membership within the team
    const memberships = Array.isArray(t.members) ? t.members : [];
    const myMembership = memberships.find((m) => {
      const p = m?.person?.data ?? m?.person;
      const pAttr = p?.attributes ?? p ?? {};
      return pAttr.slug === slug || (p?.id && pAttr.slug === slug);
    });
    const projects = Array.isArray(t.projects?.data ?? t.projects)
      ? (t.projects?.data ?? t.projects).map((proj) => {
          const pAttr = proj?.attributes ?? proj ?? {};
          const phase = getProjectPhase(pAttr.startDate, pAttr.endDate).status;
          return {
            slug: pAttr.slug || '',
            title: pAttr.title || '',
            phase: phase === 'unknown' ? '' : phase,
            endDate: pAttr.endDate || '',
          };
        })
      : [];
    return {
      id: team?.id ?? null,
      slug: t.slug || '',
      name: t.name || '',
      description: t.description || '',
      department: deptEntry ? { name: deptAttr.name || '', slug: deptAttr.slug || '' } : null,
      role: myMembership?.role || '',
      isLead: !!myMembership?.isLead,
      projects,
    };
  }).sort((a, b) => latestProjectEnd(b) - latestProjectEnd(a));

  const normalizePublication = (pub) => ({
    id: pub.id ?? null,
    slug: pub.slug || "",
    title: pub.title || "",
    year: pub.year ?? null,
    sourceKind: normalizePublicationSourceKind(pub.sourceKind, pub.openAlexId),
    openAlexId: pub.openAlexId || "",
    doi: pub.doi || "",
    domain: pub.domain || "",
    kind: pub.kind || "",
    description: pub.description || "",
    authors: Array.isArray(pub.authors)
      ? pub.authors.map((author) => author?.name).filter(Boolean)
      : [],
    pdfFile: pub.pdfFile || null,
  });

  const publications = publicationsRaw.map(normalizePublication);

  const laboratories = transformLaboratoryData(personLaboratoriesRaw)
    .filter((lab) => lab.slug)
    .map((lab) => ({
      slug: lab.slug,
      title: lab.title,
      roomNumber: lab.roomNumber,
    }));

  const news = transformNewsData(personNewsRaw)
    .filter((item) => item.slug || item.linkUrl)
    .map((item) => ({
      id: item.id,
      slug: item.slug,
      title: item.title,
      summary: item.summary,
      category: item.category,
      date: item.date,
      linkUrl: item.linkUrl,
      image: item.image,
      imageAlt: item.imageAlt,
      imageSrcSet: item.imageSrcSet,
    }));

  const person = {
    ...personEntry,
    department: personEntry.department || personEntry.departmentInfo?.name || "",
  };

  const ui = getStaffProfileUi(locale);
  const wosMetrics = [
    { label: ui.wosTotal, count: person.wosCitationCount },
    { label: ui.wosExcludingSelf, count: person.wosCitationCountExcludingSelf },
  ].filter(({ count }) => count != null);

  const iconMap = {
    mail: FaEnvelope,
    phone: FaPhone,
    location: FaMapMarkerAlt,
    link: FaLink,
    calendar: FaCalendarAlt,
    external: FaExternalLinkAlt,
  };

  const roleType = isFormer ? "former" : person.type || "researcher";
  const roleLabel = getPersonRoleLabel(roleType, locale, {
    singular: true,
    fallback: "researcher",
  });
  const badgeLabel = isFormer
    ? roleLabel
    : getPersonSubtypeLabel(person, locale) || roleLabel;

  const groupedLinks = groupProfileLinks(getPersonProfileLinks(person));
  const contactKeys = new Set(
    [
      person.email ? `mailto:${person.email}` : "",
      person.phone ? `tel:${person.phone}` : "",
    ]
      .filter(Boolean)
      .map((href) => href.toLowerCase())
  );
  const extraContactLinks = groupedLinks.contact.filter(
    (link) => !contactKeys.has(link.href.toLowerCase())
  );
  const secondaryLinkCount =
    groupedLinks.academic.length +
    groupedLinks.other.length +
    laboratories.length;
  const hasSecondaryLinks = secondaryLinkCount > 0;

  const renderContactLink = (key, href, label, Icon, external = false) => (
    <a
      key={key}
      href={href}
      {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      className="inline-flex min-h-[2.5rem] max-w-full items-center gap-2 rounded-full border border-white/20 bg-white/15 px-4 py-2 text-sm font-medium text-white backdrop-blur-sm transition-colors hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="truncate">{label}</span>
    </a>
  );

  const renderSecondaryLink = (link, index) => {
    const Icon = iconMap[link.icon] || FaLink;
    return (
      <li key={`${link.href}-${index}`}>
        <a
          href={link.href}
          {...(link.external
            ? { target: "_blank", rel: "noopener noreferrer" }
            : {})}
          className="inline-flex min-h-[2.25rem] max-w-full items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-sm text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
        >
          <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{link.label}</span>
          {link.external && (
            <FaExternalLinkAlt className="h-2.5 w-2.5 shrink-0 text-blue-100/80" aria-hidden="true" />
          )}
        </a>
      </li>
    );
  };

  return (
    <>
      <FallbackDisclaimer isFallback={strapiPerson?.attributes?._isFallback || strapiPerson?._isFallback} />
      <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
        <JsonLd data={personJsonLd(person)} />
        <section className="bg-gradient-to-r from-blue-600 to-blue-800 text-white">
          <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-10">
            <div className="flex flex-col items-center gap-4 text-center sm:gap-6 md:flex-row md:items-start md:gap-8 md:text-left">
              <PersonAvatar
                person={person}
                name={person.name}
                width={160}
                height={160}
                sizes="(min-width: 768px) 160px, 96px"
                loading="eager"
                className="relative h-24 w-24 shrink-0 rounded-full border-4 border-white/30 shadow-xl md:h-40 md:w-40"
                initialsClassName="text-2xl md:text-4xl"
              />
              <div className="min-w-0 w-full">
                <h1 className="mb-2 text-2xl font-bold leading-tight sm:text-3xl md:text-4xl">
                  {person.name}
                </h1>

                {(person.type || person.subtype) && (
                  <div className="mb-2 flex justify-center md:justify-start">
                    <PersonRoleBadge type={roleType} label={badgeLabel} locale={locale} />
                  </div>
                )}

                {person.title && (
                  <p className="text-base text-blue-100 sm:text-lg md:text-xl">{person.title}</p>
                )}
                {person.department && (
                  <p className="mt-1 text-sm text-blue-100/85">{person.department}</p>
                )}
                <VisitPeriod
                  startDate={person.visitStartDate}
                  endDate={person.visitEndDate}
                  locale={locale}
                  label={ui.visitPeriod}
                  className="mt-2 block text-sm text-blue-100"
                  showLabel
                />

                {wosMetrics.length > 0 && (
                  <section className="mt-4 border-t border-white/20 pt-3" aria-label={ui.wosCitations}>
                    <div className="flex flex-wrap items-baseline justify-center gap-x-3 gap-y-1 md:justify-start">
                      <h2 className="text-sm font-semibold">{ui.wosCitations}</h2>
                      {person.wosReportDate && (
                        <time className="text-xs text-blue-100" dateTime={person.wosReportDate}>
                          {ui.wosReportDate} · {formatMediumDate(person.wosReportDate, { locale })}
                        </time>
                      )}
                    </div>
                    <dl className="mt-2 flex flex-wrap justify-center gap-x-8 gap-y-2 md:justify-start">
                      {wosMetrics.map(({ label, count }) => (
                        <div key={label} className="flex flex-col-reverse">
                          <dt className="text-xs text-blue-100">{label}</dt>
                          <dd className="text-xl font-semibold tabular-nums">
                            {count.toLocaleString(locale === "ro" ? "ro-RO" : "en-US")}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </section>
                )}

                {(person.email || person.phone || extraContactLinks.length > 0) && (
                  <div className="mt-4 flex flex-wrap justify-center gap-2 md:justify-start">
                    {person.email &&
                      renderContactLink(
                        "email",
                        `mailto:${person.email}`,
                        person.email,
                        FaEnvelope
                      )}
                    {person.phone &&
                      renderContactLink(
                        "phone",
                        `tel:${person.phone}`,
                        person.phone,
                        FaPhone
                      )}
                    {extraContactLinks.map((link, index) =>
                      renderContactLink(
                        `contact-${link.href}-${index}`,
                        link.href,
                        link.label,
                        iconMap[link.icon] || FaLink,
                        link.external
                      )
                    )}
                  </div>
                )}

                {hasSecondaryLinks && (
                  <details className="group/links mt-4 text-left">
                    <summary className="inline-flex min-h-[2.5rem] cursor-pointer list-none items-center gap-2 rounded-full border border-white/25 bg-white/10 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 [&::-webkit-details-marker]:hidden">
                      <FaLink className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{ui.profilesAndLinks}</span>
                      <span className="rounded-full bg-white/20 px-2 py-0.5 text-xs font-semibold">
                        {secondaryLinkCount}
                      </span>
                      <FaChevronDown
                        className="h-3 w-3 transition-transform group-open/links:rotate-180"
                        aria-hidden="true"
                      />
                    </summary>

                    <div className="mt-3 space-y-4 rounded-2xl border border-white/15 bg-black/10 p-4">
                      {groupedLinks.academic.length > 0 && (
                        <div>
                          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-blue-100/85">
                            {ui.academicProfiles}
                          </h2>
                          <ul className="flex flex-wrap gap-2">
                            {groupedLinks.academic.map(renderSecondaryLink)}
                          </ul>
                        </div>
                      )}

                      {groupedLinks.other.length > 0 && (
                        <div>
                          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-blue-100/85">
                            {ui.otherLinks}
                          </h2>
                          <ul className="flex flex-wrap gap-2">
                            {groupedLinks.other.map(renderSecondaryLink)}
                          </ul>
                        </div>
                      )}

                      {laboratories.length > 0 && (
                        <div>
                          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-blue-100/85">
                            {ui.laboratories}
                          </h2>
                          <ul className="flex flex-wrap gap-2">
                            {laboratories.map((lab) => (
                              <li key={lab.slug}>
                                <Link
                                  href={`/research/laboratories/${encodeURIComponent(lab.slug)}`}
                                  className="inline-flex min-h-[2.25rem] max-w-full items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-sm text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                                >
                                  <FaFlask className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                  <span className="truncate">
                                    {lab.title}
                                    {lab.roomNumber ? ` (${lab.roomNumber})` : ""}
                                  </span>
                                </Link>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  </details>
                )}
              </div>
            </div>
          </div>
        </section>

        <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
          <StaffDetailClient
            person={person}
            publications={publications}
            teams={teams}
            news={news}
            slug={slug}
            locale={locale}
          />
        </div>
      </div>
    </>
  );
}
