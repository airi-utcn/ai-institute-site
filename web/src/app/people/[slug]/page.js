import { canonical } from "@/lib/metadata";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import FallbackDisclaimer from "@/components/FallbackDisclaimer";
import VisitPeriod from "@/components/shared/VisitPeriod";
import {
  FaEnvelope,
  FaPhone,
  FaMapMarkerAlt,
  FaLink,
  FaCalendarAlt,
  FaExternalLinkAlt,
  FaFlask,
  FaUserTie,
  FaGraduationCap,
  FaGlobe,
  FaHandshake,
  FaTrophy,
  FaUserClock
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
import { getResearcherCategory } from "@/lib/people";
import { getProjectPhase } from "@/lib/projectPhase";
import StaffDetailClient from "./StaffDetailClient";
import { JsonLd, personJsonLd } from "@/lib/jsonld";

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

  const cookieStore = await cookies();
  const locale = cookieStore.get("NEXT_LOCALE")?.value || "en";
  try {
    const strapiPerson = await getStaffMember(slug, locale);
    if (!strapiPerson) return { title: "Person Not Found" };
    const [person] = transformStaffData([strapiPerson]);
    if (!person) return { title: "Person Not Found" };

    const description = person.title
      ? `${person.name} – ${person.title} at AIRi @ UTCN`
      : `${person.name} – Researcher at AIRi @ UTCN`;

    return {
      title: person.name,
      description,
      openGraph: {
        title: `${person.name} | AIRi @ UTCN`,
        description,
        ...(person.image ? { images: [{ url: person.image, alt: person.name }] } : {}),
      },
      alternates: canonical(`/people/${encodeURIComponent(slug)}`),
    };
  } catch {
    return { title: "Person", alternates: canonical(`/people/${encodeURIComponent(slug)}`) };
  }
}

export default async function PersonDetailPage({ params }) {
  const resolvedParams = await params;
  const slug = Array.isArray(resolvedParams?.slug) ? resolvedParams.slug[0] : resolvedParams?.slug;

  if (!slug) {
    notFound();
  }

  const cookieStore = await cookies();
  const locale = cookieStore.get("NEXT_LOCALE")?.value || "en";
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

  const iconMap = {
    mail: FaEnvelope,
    phone: FaPhone,
    location: FaMapMarkerAlt,
    link: FaLink,
    calendar: FaCalendarAlt,
    external: FaExternalLinkAlt,
  };

  const normalizeSocialUrl = (link) => {
    const url = link?.url || "";
    if (!url) return "";

    if (link.icon === "mail" && !/^mailto:/i.test(url) && url.includes("@")) {
      return `mailto:${url}`;
    }

    if (link.icon === "phone" && !/^tel:/i.test(url)) {
      return `tel:${url}`;
    }

    return url;
  };

  const getSocialLabel = (link) => link?.label || link?.url || "Link";

  // Get role configuration for badge display (same as PeopleClient.js)
  const getRoleConfig = (type) => {
    const configs = {
      researcher: { 
        label: "Researcher", 
        icon: FaFlask, 
        color: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300"
      },
      staff: { 
        label: "Staff", 
        icon: FaUserTie, 
        color: "bg-gray-100 text-gray-700 dark:bg-gray-900/30 dark:text-gray-300"
      },
      student: { 
        label: "Student", 
        icon: FaGraduationCap, 
        color: "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300"
      },
      visiting: { 
        label: "Visiting", 
        icon: FaGlobe, 
        color: "bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300"
      },
      external: { 
        label: "External", 
        icon: FaHandshake, 
        color: "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300"
      },
      alumni: { 
        label: "Alumni", 
        icon: FaTrophy, 
        color: "bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300"
      },
      former: {
        label: "Former Researcher",
        icon: FaUserClock,
        color: "bg-slate-100 text-slate-700 dark:bg-slate-900/40 dark:text-slate-300"
      },
    };
    
    return configs[type] || configs.researcher;
  };

  // Format subtype labels for display (same as PeopleClient.js)
  const formatSubtypeLabel = (subtype) => {
    if (!subtype) return null;
    
    // Smart formatting: convert snake_case/camelCase to Title Case
    const formatted = subtype
      .replace(/_/g, ' ')
      .replace(/([A-Z])/g, ' $1')
      .trim()
      .split(' ')
      .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
      .join(' ');
    
    return formatted;
  };

  const subtypeLabel = formatSubtypeLabel(person.subtype);
  const roleConfig = getRoleConfig(isFormer ? "former" : person.type);
  const RoleIcon = roleConfig.icon;
  const badgeLabel = isFormer
    ? roleConfig.label
    : getResearcherCategory(person)?.label || [roleConfig.label, subtypeLabel].filter(Boolean).join(" • ");

  return (
    <>
      <FallbackDisclaimer isFallback={strapiPerson?.attributes?._isFallback || strapiPerson?._isFallback} />
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
      <JsonLd data={personJsonLd(person)} />
      <div className="bg-gradient-to-r from-blue-600 to-blue-800 text-white">
        <div className="max-w-5xl mx-auto px-6 py-12">
          <div className="flex flex-col md:flex-row items-center gap-8">
            <div className="relative w-40 h-40 flex-shrink-0">
              {(() => {
                const imageSrc = person.image || "/people/Basic_avatar_image.png";
                return (
                  <img
                    src={imageSrc}
                    srcSet={person.imageSrcSet || undefined}
                    sizes="160px"
                    alt={person.name}
                    width={160}
                    height={160}
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full rounded-full object-cover border-4 border-white/30 shadow-xl"
                  />
                );
              })()}
            </div>
            <div className="text-center md:text-left">
              <h1 className="text-3xl md:text-4xl font-bold mb-2">{person.name}</h1>
              
              {/* Role badge with type and subtype */}
              {(person.type || person.subtype) && (
                <div className="flex justify-center md:justify-start mb-3">
                  <span className={`inline-flex items-center gap-2 text-sm px-3 py-1 rounded-full font-medium whitespace-nowrap ${roleConfig.color}`}>
                    <RoleIcon className="w-3.5 h-3.5 flex-shrink-0" />
                    <span className="whitespace-nowrap">{badgeLabel}</span>
                  </span>
                </div>
              )}
              
              {person.title && (
                <p className="text-xl text-blue-100 mb-3">{person.title}</p>
              )}
              <VisitPeriod
                startDate={person.visitStartDate}
                endDate={person.visitEndDate}
                locale={locale}
                className="mb-3 block text-sm text-blue-100"
                showLabel
              />
              <div className="flex flex-wrap justify-center md:justify-start gap-4 text-sm">
                {person.email && (
                  <a
                    href={`mailto:${person.email}`}
                    className="inline-flex items-center gap-2 px-4 py-2 bg-white/20 backdrop-blur-sm rounded-lg hover:bg-white/30 transition-colors"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                    </svg>
                    {person.email}
                  </a>
                )}
                {person.phone && (
                  <a
                    href={`tel:${person.phone}`}
                    className="inline-flex items-center gap-2 px-4 py-2 bg-white/20 backdrop-blur-sm rounded-lg hover:bg-white/30 transition-colors"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
                    </svg>
                    {person.phone}
                  </a>
                )}
              </div>
              {person.socialLinks && person.socialLinks.length > 0 && (
                <div className="flex flex-wrap justify-center md:justify-start gap-3 mt-4">
                  {person.socialLinks.map((link, index) => {
                    const Icon = iconMap[link.icon] || FaLink;
                      const url = normalizeSocialUrl(link);
                    if (!url) return null;
                    const isExternal = /^https?:\/\//i.test(url);

                    return (
                      <a
                        key={`${link.label || link.url || index}-${index}`}
                        href={url}
                        {...(isExternal
                          ? { target: "_blank", rel: "noopener noreferrer" }
                          : {})}
                        className="inline-flex items-center gap-2 px-4 py-2 bg-white/15 backdrop-blur-sm rounded-full border border-white/20 text-sm hover:bg-white/25 transition-colors"
                      >
                        <Icon className="w-4 h-4" />
                        <span className="truncate max-w-[160px]">{getSocialLabel(link)}</span>
                      </a>
                    );
                  })}
                </div>
              )}
              {laboratories.length > 0 && (
                <div className="flex flex-wrap justify-center md:justify-start gap-3 mt-4">
                  {laboratories.map((lab) => (
                    <Link
                      key={lab.slug}
                      href={`/research/laboratories/${encodeURIComponent(lab.slug)}`}
                      className="inline-flex items-center gap-2 px-4 py-2 bg-white/15 backdrop-blur-sm rounded-full border border-white/20 text-sm hover:bg-white/25 transition-colors"
                    >
                      <FaFlask className="w-4 h-4" />
                      <span className="truncate max-w-[200px]">
                        {lab.title}
                        {lab.roomNumber ? ` (${lab.roomNumber})` : ""}
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-6 py-8">
        <StaffDetailClient person={person} publications={publications} teams={teams} news={news} slug={slug} />
      </div>
    </div>
    </>
  );
}
