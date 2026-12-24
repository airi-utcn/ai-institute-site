'use client';

import { useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { motion, AnimatePresence } from 'framer-motion';
import {
  FaArrowLeft,
  FaMapMarkerAlt,
  FaNewspaper,
  FaUsers,
  FaCalendarAlt,
  FaEnvelope,
  FaExternalLinkAlt,
  FaFlask,
  FaCube,
  FaProjectDiagram,
  FaHistory,
  FaImages,
  FaInfoCircle,
  FaBook,
  FaCog,
  FaPaperclip,
  FaTags,
  FaBoxOpen,
  FaSitemap,
  FaChair,
} from 'react-icons/fa';
import VideoShowcase from '@/components/laboratory/VideoShowcase';
import SponsorPlaque from '@/components/laboratory/SponsorPlaque';
import LaboratoryEquipment from '@/components/laboratory/LaboratoryEquipment';
import LaboratorySchedule from '@/components/laboratory/LaboratorySchedule';
import LaboratoryDeskReservations from '@/components/laboratory/LaboratoryDeskReservations';
import SmartMediaImage from '@/components/shared/SmartMediaImage';
import HeroHeader from '@/components/shared/HeroHeader';
import { heroSizes } from '@/lib/media';
import GallerySlideshow from '@/components/shared/GallerySlideshow';
import DynamicZone from '@/components/shared/DynamicZone';
import PersonChip from '@/components/shared/PersonChip';
import ContentCard from '@/components/ContentCard';
import PeopleTeamsSection from '@/components/shared/PeopleTeamsSection';
import { getPeopleCount } from '@/lib/people';
import { useLaboratoryTab } from './useLaboratoryTab';
import { TabButton, TabList } from '@/components/shared/Tabs';
import { EmptyState, LoadingState } from '@/components/shared/States';
import PublicationCard from '@/components/publication/PublicationCard';
import BackLink from '@/components/BackLink';
import { useLocale } from '@/context/LocaleContext';
import {
  DATE_ONLY_TIME_ZONE,
  SITE_TIME_ZONE,
  formatDate,
  formatMediumDate,
  formatMonthYear,
} from '@/lib/formatDate';

const DEFAULT_TEXTS = {
  backToLaboratories: 'Back to Laboratories',
  notFound: 'Laboratory not found.',
  'tabs.overview': 'Overview',
  'tabs.people': 'People',
  'tabs.projects': 'Projects',
  'tabs.publications': 'Publications',
  'tabs.graph': 'Graph',
  'tabs.results': 'Results',
  'tabs.news': 'News',
  'tabs.schedule': 'Room schedule',
  'tabs.deskReservations': 'Desk reservations',
  'tabs.equipment': 'Equipment',
  'overview.about': 'About',
  'overview.coordinator': 'Coordinator',
  'overview.coCoordinator': 'Co-Coordinator',
  'overview.contact': 'Contact',
  'people.researchers': 'Researchers',
  'people.teams': 'Teams',
  'people.noPeople': 'No researchers found for this laboratory.',
  'projects.current': 'Current Projects',
  'projects.previous': 'Previous Projects',
  'projects.previousDescription':
    'Projects that have concluded but are still associated with this laboratory.',
  'projects.completed': 'Completed',
  'projects.noProjects': 'No projects found for this laboratory.',
  'equipment.noEquipment': 'No equipment is currently listed for this laboratory.',
  'schedule.description':
    'Current and upcoming bookings for this room, as published in the UTCN timetable.',
  'publications.noPublications': 'No publications found for this laboratory.',
  'graph.description':
    'Connections between this laboratory’s people, their publications, and the topics they work on. Papers linked directly to the laboratory and papers authored by its members are both included.',
  'results.noResults': 'No results have been published for this laboratory yet.',
  'results.attachments': 'Attachments',
  'news.noNews': 'No news has been published for this laboratory yet.',
  'news.events': 'Events',
  'news.upcomingEvents': 'Upcoming events',
  'news.pastEvents': 'Past events',
  'news.news': 'News',
  'themes.title': 'Research Themes',
};

const formatEventDate = (value, locale) => {
  if (!value) return '';
  const hasExplicitTime = typeof value === 'string' && /T\d{2}:\d{2}/.test(value);
  return formatDate(value, {
    locale,
    dateStyle: 'medium',
    ...(hasExplicitTime ? { timeStyle: 'short' } : {}),
    timeZone: hasExplicitTime ? SITE_TIME_ZONE : DATE_ONLY_TIME_ZONE,
  });
};

const formatEventDateRange = (event, locale) => {
  const start = formatEventDate(event.startDate, locale);
  const end = formatEventDate(event.endDate, locale);
  if (!start) return '';
  if (!end || start === end) return start;

  const hasExplicitTime = (value) => typeof value === 'string' && /T\d{2}:\d{2}/.test(value);
  const startDay = formatDate(event.startDate, {
    locale,
    dateStyle: 'medium',
    timeZone: SITE_TIME_ZONE,
  });
  const endDay = formatDate(event.endDate, {
    locale,
    dateStyle: 'medium',
    timeZone: SITE_TIME_ZONE,
  });

  if (startDay === endDay && hasExplicitTime(event.startDate) && hasExplicitTime(event.endDate)) {
    const endTime = formatDate(event.endDate, {
      locale,
      timeStyle: 'short',
      timeZone: SITE_TIME_ZONE,
    });
    return `${start} – ${endTime}`;
  }

  return `${start} – ${end}`;
};

const formatEventCategory = (category) =>
  category
    ? category.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
    : '';

const containerVariants = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: { staggerChildren: 0.06, delayChildren: 0.05 },
  },
};

const itemVariants = {
  hidden: { opacity: 0, y: 12 },
  show: { opacity: 1, y: 0 },
};

function GraphLoading() {
  const locale = useLocale();
  return (
    <LoadingState
      className="min-h-[560px] rounded-2xl border border-gray-200 bg-gray-50 dark:border-gray-800 dark:bg-slate-900"
      message={
        locale === 'ro'
          ? 'Se încarcă graful laboratorului…'
          : 'Loading the laboratory graph…'
      }
    />
  );
}

const KnowledgeGraphView = dynamic(
  () => import('@/components/knowledge-graph/KnowledgeGraphView'),
  {
    ssr: false,
    loading: () => <GraphLoading />,
  },
);

function collectLabDirectoryPeople(lab, allTeams) {
  const map = new Map();
  const add = (person) => {
    if (!person?.name) return;
    const key = person.slug ? `slug:${person.slug}` : `name:${person.name.trim().toLowerCase()}`;
    const existing = map.get(key);
    if (!existing || (!existing.avatarUrl && person.image)) {
      map.set(key, {
        name: person.name.trim(),
        personSlug: person.slug || '',
        avatarUrl: person.image || existing?.avatarUrl || '',
        title: person.title || existing?.title || '',
      });
    }
  };

  if (lab?.coordinator) add(lab.coordinator);
  if (lab?.coCoordinator) add(lab.coCoordinator);
  for (const r of Array.isArray(lab?.researchers) ? lab.researchers : []) {
    add(r);
  }
  for (const team of Array.isArray(allTeams) ? allTeams : []) {
    for (const member of Array.isArray(team?.members) ? team.members : []) {
      if (member?.person) add(member.person);
    }
  }
  return Array.from(map.values());
}

export default function LaboratoryDetailClient({
  lab,
  pageData,
  teams = [],
  publications = [],
  results = [],
  news = [],
  events = [],
  graphHelp = null,
  initialTab = 'overview',
}) {
  const [activeTab, setActiveTab] = useLaboratoryTab(initialTab);
  const activeTabRef = useRef(null);
  const locale = useLocale();

  // Keep the selected tab visible without scrolling the page vertically.
  useEffect(() => {
    const tabElement = activeTabRef.current;
    const container = tabElement?.parentElement;
    if (!tabElement || !container) return;

    const containerRect = container.getBoundingClientRect();
    const tabRect = tabElement.getBoundingClientRect();
    const padding = 8;

    if (tabRect.left < containerRect.left) {
      container.scrollBy({
        left: tabRect.left - containerRect.left - padding,
        behavior: 'smooth',
      });
    } else if (tabRect.right > containerRect.right) {
      container.scrollBy({
        left: tabRect.right - containerRect.right + padding,
        behavior: 'smooth',
      });
    }
  }, [activeTab]);

  const t = (key) => {
    let val = DEFAULT_TEXTS[key] ?? key;
    const pageDataKey = key
      .replace(/\.([a-z])/g, (match) => match[1].toUpperCase())
      .replace('.', '');
    if (pageData && pageData[pageDataKey]) {
      val = pageData[pageDataKey];
    }
    return val;
  };

  const allTeams = useMemo(() => (Array.isArray(teams) ? teams : []), [teams]);
  const labPeople = useMemo(
    () => (lab ? collectLabDirectoryPeople(lab, allTeams) : []),
    [lab, allTeams],
  );

  if (!lab) return null;

  const galleryImages = Array.isArray(lab.gallery) ? lab.gallery : [];
  const hasVideo = Boolean(lab.videoFile || lab.videoUrl);
  const heroSrc = lab.heroImage;
  const posterSrc = lab.videoPoster || lab.heroImage;
  const projects = Array.isArray(lab.projects) ? lab.projects : [];
  const activeProjects = projects.filter((project) => !project.isArchived);
  const previousProjects = projects.filter((project) => project.isArchived);
  const researchers = Array.isArray(lab.researchers) ? lab.researchers : [];
  const themes = Array.isArray(lab.researchThemes) ? lab.researchThemes : [];
  const hasContact = Boolean(lab.bookingUrl || lab.contactEmail || lab.virtualTour360Url);
  const deskReservationsEnabled = lab.deskReservationsEnabled !== false;

  const eventTime = (event, field = 'startDate') => {
    const value = event?.[field] || event?.startDate;
    const time = value ? new Date(value).getTime() : NaN;
    return Number.isNaN(time) ? 0 : time;
  };
  const eventEndTime = (event) => eventTime(event, 'endDate') || eventTime(event, 'startDate');
  const now = Date.now();
  const upcomingEvents = events
    .filter((event) => eventEndTime(event) >= now)
    .sort((a, b) => eventTime(a) - eventTime(b));
  const pastEvents = events
    .filter((event) => eventEndTime(event) < now)
    .sort((a, b) => eventTime(b) - eventTime(a));

  /* Mirror the department logic: a person covered by any team should not also
     show up as an independent researcher. */
  const peopleCount = getPeopleCount(researchers, allTeams);

  const TABS = [
    { id: 'overview', label: t('tabs.overview'), icon: FaInfoCircle },
    {
      id: 'people',
      label: t('tabs.people'),
      icon: FaUsers,
      count: peopleCount,
    },
    {
      id: 'projects',
      label: t('tabs.projects'),
      icon: FaProjectDiagram,
      count: projects.length,
    },
    {
      id: 'publications',
      label: t('tabs.publications'),
      icon: FaBook,
      count: publications.length,
    },
    {
      id: 'graph',
      label: t('tabs.graph'),
      icon: FaSitemap,
    },
    {
      id: 'results',
      label: t('tabs.results'),
      icon: FaCog,
      count: results.length,
    },
    {
      id: 'news',
      label: t('tabs.news'),
      icon: FaNewspaper,
      count: news.length + events.length,
    },
    {
      id: 'schedule',
      label: t('tabs.schedule'),
      icon: FaCalendarAlt,
    },
    ...(deskReservationsEnabled
      ? [
          {
            id: 'desk-reservations',
            label: t('tabs.deskReservations'),
            icon: FaChair,
          },
        ]
      : []),
    {
      id: 'equipment',
      label: t('tabs.equipment'),
      icon: FaBoxOpen,
    },
  ];

  const renderEventCard = (event, isPast) => {
    const eventDate = formatEventDateRange(event, locale);

    return (
      <ContentCard
        key={event.slug || event.id}
        href={event.slug ? `/news&events/events/${encodeURIComponent(event.slug)}` : undefined}
        title={event.title}
        image={event.image}
        imageSrcSet={event.imageSrcSet}
        imageAlt={event.imageAlt}
        focalPoint={event.focalPoint}
        badge={formatEventCategory(event.category) || t('news.events')}
        badgeVariant="primary"
        className="block h-full focus-visible:ring-2 focus-visible:ring-blue-500"
        animate
        animationVariants={itemVariants}
      >
        {eventDate && (
          <div
            className={`mt-3 flex items-start gap-3 rounded-xl border px-3.5 py-3 ${
              isPast
                ? 'border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-800/60'
                : 'border-blue-200 bg-blue-50 dark:border-blue-800/70 dark:bg-blue-950/40'
            }`}
          >
            <FaCalendarAlt
              aria-hidden="true"
              className={`mt-0.5 h-4 w-4 shrink-0 ${
                isPast ? 'text-gray-500 dark:text-gray-400' : 'text-blue-600 dark:text-blue-400'
              }`}
            />
            <div className="min-w-0">
              <time
                dateTime={event.startDate}
                className="block text-base font-bold leading-snug text-gray-900 dark:text-white"
              >
                {eventDate}
              </time>
              {event.location && (
                <span className="mt-1 flex items-center gap-1.5 text-xs text-gray-600 dark:text-gray-300">
                  <FaMapMarkerAlt aria-hidden="true" className="h-3 w-3 shrink-0" />
                  <span className="truncate">{event.location}</span>
                </span>
              )}
            </div>
          </div>
        )}
        {event.description && (
          <p className="mt-3 text-sm text-muted line-clamp-3">{event.description}</p>
        )}
      </ContentCard>
    );
  };

  const renderEventGroup = ({ title, events: groupEvents, isPast }) => (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <span
          aria-hidden="true"
          className={`h-2 w-2 rounded-full ${isPast ? 'bg-gray-400' : 'bg-blue-600 dark:bg-blue-400'}`}
        />
        <h3 className="text-base font-bold text-gray-900 dark:text-white">{title}</h3>
        <span
          className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
            isPast
              ? 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300'
              : 'bg-blue-100 text-blue-800 dark:bg-blue-900/50 dark:text-blue-300'
          }`}
        >
          {groupEvents.length}
        </span>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {groupEvents.map((event) => renderEventCard(event, isPast))}
      </div>
    </div>
  );

  const renderProjectCards = (items, { completed = false } = {}) => (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
      {items.map((project, index) => {
        const endYear = project.endDate ? new Date(project.endDate).getFullYear() : null;
        const completedBadge =
          endYear && !Number.isNaN(endYear)
            ? `${t('projects.completed')} · ${endYear}`
            : t('projects.completed');

        return (
          <motion.div key={project.slug || index} variants={itemVariants}>
            <ContentCard
              title={project.title}
              description={project.abstract}
              href={
                project.slug
                  ? `/research/projects/${encodeURIComponent(project.slug)}`
                  : undefined
              }
              image={project.heroImage}
              imageSrcSet={project.heroImageSrcSet}
              imageAlt={project.heroImageAlt}
              badge={completed ? completedBadge : undefined}
              className={completed ? 'opacity-90 transition-opacity hover:opacity-100' : ''}
            />
          </motion.div>
        );
      })}
    </div>
  );

  return (
    <div className="page-shell overflow-x-clip">
      <HeroHeader
        image={lab.heroImage || lab.videoPoster?.url}
        srcSet={lab.heroImageSrcSet || lab.videoPoster?.srcSet}
        focalPoint={lab.focalPoint}
        width={lab.heroImage ? lab.heroImageWidth : lab.videoPoster?.width}
        height={lab.heroImage ? lab.heroImageHeight : lab.videoPoster?.height}
        priority
        className="pt-8 pb-10 md:pt-12 md:pb-14"
        contentClassName="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8"
      >
        <BackLink
          href="/research/laboratories"
          className="inline-flex items-center gap-2 text-sm font-medium text-blue-600 dark:text-blue-400 hover:underline mb-6"
        >
          <FaArrowLeft className="w-3.5 h-3.5" />
          <span>{t('backToLaboratories')}</span>
        </BackLink>

        {/* Lab Title & Identity */}
        <header className="mb-2">
          <div className="flex flex-wrap items-center gap-3 mb-3">
            {lab.roomNumber && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-blue-100 dark:bg-blue-900/40 text-blue-800 dark:text-blue-300">
                <FaMapMarkerAlt className="w-3 h-3" />
                <span>{lab.roomNumber}</span>
              </span>
            )}

            {(lab.departments || []).map((dept) => (
              <Link
                key={dept.slug}
                href={`/research/departments/${dept.slug}`}
                className="inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
              >
                {dept.name}
              </Link>
            ))}

            {themes.map((theme) => (
              <span
                key={theme.slug}
                className="inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200/50 dark:border-indigo-800/40"
              >
                {theme.name}
              </span>
            ))}
          </div>

          <h1 className="text-3xl sm:text-4xl md:text-5xl font-extrabold tracking-tight text-gray-900 dark:text-white leading-tight mb-4">
            {lab.title}
          </h1>

          {lab.summary && (
            <p className="text-lg sm:text-xl text-gray-600 dark:text-gray-300 leading-relaxed max-w-4xl">
              {lab.summary}
            </p>
          )}
        </header>
      </HeroHeader>

      {/* Navigation tabs */}
      <div className="border-b border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-3">
          <TabList
            label="Laboratory sections"
            className="flex w-full flex-nowrap items-center justify-start gap-1 overflow-x-auto rounded-xl border border-gray-200 bg-gray-100/80 p-1.5 shadow-inner [scrollbar-width:none] dark:border-gray-800 dark:bg-gray-900/60 sm:flex-wrap sm:justify-center sm:gap-1.5 sm:overflow-visible lg:gap-1 [&::-webkit-scrollbar]:hidden"
          >
            {TABS.map((tab) => {
              const isActive = activeTab === tab.id;

              return (
                <TabButton
                  key={tab.id}
                  ref={isActive ? activeTabRef : undefined}
                  variant="segmented"
                  active={isActive}
                  onSelect={setActiveTab}
                  value={tab.id}
                  idPrefix="lab"
                  panelId="lab-tabpanel"
                  icon={tab.icon}
                  label={tab.label}
                  count={tab.count}
                  className="whitespace-nowrap sm:gap-1 sm:px-2.5 sm:py-1.5 sm:text-[13px] lg:px-2"
                />
              );
            })}
          </TabList>
        </div>
      </div>

      <div
        className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 md:py-10"
        role="tabpanel"
        id="lab-tabpanel"
        aria-labelledby={`lab-tab-${activeTab}`}
      >
        <AnimatePresence mode="wait">
          {activeTab === 'overview' && (
            <motion.div
              key="overview"
              variants={containerVariants}
              initial={false}
              animate="show"
              exit={{ opacity: 0 }}
              className="space-y-10"
            >
              {/* Video Theater Showcase (First-Class Feature) */}
              {hasVideo ? (
                <motion.section variants={itemVariants}>
                  <VideoShowcase
                    videoFile={lab.videoFile}
                    videoUrl={lab.videoUrl}
                    poster={posterSrc}
                    title={lab.videoTitle || `${lab.title} – Video Tour`}
                    description={lab.videoDescription}
                  />
                </motion.section>
              ) : heroSrc ? (
                <motion.section
                  variants={itemVariants}
                  className="rounded-2xl overflow-hidden shadow-lg border border-gray-100 dark:border-gray-800"
                >
                  <SmartMediaImage
                    src={heroSrc}
                    srcSet={lab.heroImageSrcSet}
                    sizes={heroSizes(1152)}
                    alt={lab.heroImageAlt || lab.title}
                    focalPoint={lab.focalPoint}
                    aspectRatio="aspect-video"
                    className="max-h-[500px]"
                    fallback={<FaFlask className="w-10 h-10 opacity-40" aria-hidden="true" />}
                    fallbackClassName="bg-gradient-to-br from-blue-50 to-indigo-100 dark:from-blue-950/30 dark:to-indigo-900/20 text-blue-400"
                  />
                </motion.section>
              ) : null}

              {/* Sponsor Recognition Plaque (Partners only) */}
              {Array.isArray(lab.partners) && lab.partners.length > 0 && (
                <motion.section variants={itemVariants}>
                  <SponsorPlaque partners={lab.partners} />
                </motion.section>
              )}

              {/* Quick Specs & Info Grid */}
              <motion.section
                variants={itemVariants}
                className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
              >
                {lab.coordinator?.name && (
                  <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-5 shadow-sm">
                    <span className="text-xs uppercase font-semibold text-gray-500 dark:text-gray-400 block mb-2">
                      {t('overview.coordinator')}
                    </span>
                    <PersonChip person={lab.coordinator} isLead={true} />
                  </div>
                )}

                {lab.coCoordinator?.name && (
                  <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-5 shadow-sm">
                    <span className="text-xs uppercase font-semibold text-gray-500 dark:text-gray-400 block mb-2">
                      {t('overview.coCoordinator')}
                    </span>
                    <PersonChip person={lab.coCoordinator} />
                  </div>
                )}

                {lab.capacity ? (
                  <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-5 shadow-sm flex flex-col justify-between">
                    <span className="text-xs uppercase font-semibold text-gray-500 dark:text-gray-400 block mb-1">
                      Capacity
                    </span>
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                        <FaUsers className="w-5 h-5" />
                      </div>
                      <div>
                        <span className="text-xl font-extrabold text-gray-900 dark:text-white">
                          {lab.capacity}
                        </span>
                        <span className="text-xs text-gray-500 dark:text-gray-400 block">
                          Workstations / Seats
                        </span>
                      </div>
                    </div>
                  </div>
                ) : null}

                {lab.openHours ? (
                  <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-5 shadow-sm flex flex-col justify-between">
                    <span className="text-xs uppercase font-semibold text-gray-500 dark:text-gray-400 block mb-1">
                      Access Hours
                    </span>
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                        <FaCalendarAlt className="w-5 h-5" />
                      </div>
                      <p className="text-sm font-semibold text-gray-900 dark:text-white">
                        {lab.openHours}
                      </p>
                    </div>
                  </div>
                ) : null}

                {hasContact ? (
                  <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-5 shadow-sm flex flex-col justify-between">
                    <span className="text-xs uppercase font-semibold text-gray-500 dark:text-gray-400 block mb-1">
                      {t('overview.contact')}
                    </span>
                    <div className="flex flex-col gap-2">
                      {lab.virtualTour360Url && (
                        <a
                          href={lab.virtualTour360Url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs text-purple-600 dark:text-purple-400 font-semibold hover:underline"
                        >
                          <FaCube className="w-3.5 h-3.5" />
                          <span>Launch 360° Tour</span>
                          <FaExternalLinkAlt className="w-2.5 h-2.5" />
                        </a>
                      )}
                      {lab.bookingUrl && (
                        <a
                          href={lab.bookingUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs text-blue-600 dark:text-blue-400 font-semibold hover:underline"
                        >
                          <FaCalendarAlt className="w-3.5 h-3.5" />
                          <span>Reserve Laboratory</span>
                          <FaExternalLinkAlt className="w-2.5 h-2.5" />
                        </a>
                      )}
                      {lab.contactEmail && (
                        <a
                          href={`mailto:${lab.contactEmail}`}
                          className="inline-flex items-center gap-1.5 text-xs text-gray-600 dark:text-gray-300 font-medium hover:underline truncate"
                        >
                          <FaEnvelope className="w-3.5 h-3.5" />
                          <span className="truncate">{lab.contactEmail}</span>
                        </a>
                      )}
                    </div>
                  </div>
                ) : null}
              </motion.section>

              {/* Flexible page content */}
              {Array.isArray(lab.body) && lab.body.length > 0 && (
                <motion.section variants={itemVariants}>
                  <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-4">
                    {t('overview.about')}
                  </h2>
                  <DynamicZone blocks={lab.body} />
                </motion.section>
              )}

              {/* Photo Gallery Slideshow */}
              {galleryImages.length > 0 && (
                <motion.section variants={itemVariants}>
                  <div className="flex items-center gap-2 mb-4">
                    <FaImages className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                    <h2 className="text-2xl font-bold text-gray-900 dark:text-white">
                      Laboratory Gallery
                    </h2>
                  </div>
                  <GallerySlideshow images={galleryImages} alt={lab.title} />
                </motion.section>
              )}

              {/* Research Themes */}
              {themes.length > 0 && (
                <motion.section variants={itemVariants}>
                  <div className="flex items-center gap-2.5 mb-4">
                    <div className="p-2 rounded-lg bg-indigo-50 dark:bg-indigo-900/20 text-indigo-600 dark:text-indigo-400">
                      <FaTags className="w-4 h-4" />
                    </div>
                    <h2 className="text-2xl font-bold text-gray-900 dark:text-white">
                      {t('themes.title')}
                    </h2>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {themes.map((theme, index) => (
                      <div
                        key={theme.slug || index}
                        className="rounded-xl border border-indigo-200/60 dark:border-indigo-800/40 bg-indigo-50/40 dark:bg-indigo-950/20 p-4"
                      >
                        <h3 className="font-semibold text-gray-900 dark:text-white mb-2">
                          {theme.name}
                        </h3>
                        <div className="flex flex-wrap gap-3 text-xs font-semibold">
                          <Link
                            href={`/research/projects?theme=${encodeURIComponent(theme.name)}`}
                            className="text-blue-600 dark:text-blue-400 hover:underline"
                          >
                            Projects
                          </Link>
                          <Link
                            href={`/research/publications?theme=${encodeURIComponent(theme.slug || theme.name)}`}
                            className="text-blue-600 dark:text-blue-400 hover:underline"
                          >
                            Publications
                          </Link>
                        </div>
                      </div>
                    ))}
                  </div>
                </motion.section>
              )}
            </motion.div>
          )}

          {activeTab === 'people' && (
            <motion.div
              key="people"
              variants={containerVariants}
              initial={false}
              animate="show"
              exit={{ opacity: 0 }}
              className="space-y-10"
            >
              <motion.section variants={itemVariants}>
                <PeopleTeamsSection
                  people={researchers}
                  teams={allTeams}
                  peopleLabel={t('people.researchers')}
                  teamsLabel={t('people.teams')}
                  emptyState={t('people.noPeople')}
                  t={t}
                />
              </motion.section>
            </motion.div>
          )}

          {activeTab === 'projects' && (
            <motion.div
              key="projects"
              variants={containerVariants}
              initial={false}
              animate="show"
              exit={{ opacity: 0 }}
            >
              {projects.length > 0 ? (
                <div className="space-y-12">
                  {activeProjects.length > 0 && (
                    <section>
                      <div className="flex items-center gap-2 mb-4">
                        <FaProjectDiagram className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        <h2 className="text-xl font-bold text-gray-900 dark:text-white">
                          {t('projects.current')}
                        </h2>
                        <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300">
                          {activeProjects.length}
                        </span>
                      </div>
                      {renderProjectCards(activeProjects)}
                    </section>
                  )}

                  {previousProjects.length > 0 && (
                    <section>
                      <div className="flex items-center gap-2 mb-1">
                        <FaHistory className="w-4 h-4 text-gray-500 dark:text-gray-400" />
                        <h2 className="text-xl font-bold text-gray-900 dark:text-white">
                          {t('projects.previous')}
                        </h2>
                        <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300">
                          {previousProjects.length}
                        </span>
                      </div>
                      <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
                        {t('projects.previousDescription')}
                      </p>
                      {renderProjectCards(previousProjects, { completed: true })}
                    </section>
                  )}
                </div>
              ) : (
                <EmptyState>{t('projects.noProjects')}</EmptyState>
              )}
            </motion.div>
          )}

          {activeTab === 'publications' && (
            <motion.div
              key="publications"
              variants={containerVariants}
              initial={false}
              animate="show"
              exit={{ opacity: 0 }}
              className="space-y-3"
            >
              {publications.length > 0 ? (
                publications.map((pub, index) => (
                  <PublicationCard
                    key={pub.slug || index}
                    publication={pub}
                    variant="compact"
                    headingLevel="h3"
                    showDescription={false}
                    showSource={false}
                  />
                ))
              ) : (
                <EmptyState>{t('publications.noPublications')}</EmptyState>
              )}
            </motion.div>
          )}

          {activeTab === 'graph' && (
            <motion.div
              key="graph"
              variants={containerVariants}
              initial={false}
              animate="show"
              exit={{ opacity: 0 }}
            >
              <p className="mb-4 text-sm text-gray-500 dark:text-gray-400">
                {t('graph.description')}
              </p>
              <KnowledgeGraphView
                fixedScope={`laboratory:${lab.slug}`}
                compact
                syncUrl={false}
                title={
                  locale === 'ro'
                    ? `Graful de cercetare al ${lab.title}`
                    : `${lab.title} research graph`
                }
                subtitle={
                  locale === 'ro'
                    ? 'Membrii laboratorului, publicațiile lor și temele care îi conectează.'
                    : 'Lab members, their publications, and the topics that connect them.'
                }
                help={graphHelp}
              />
            </motion.div>
          )}

          {activeTab === 'results' && (
            <motion.div
              key="results"
              variants={containerVariants}
              initial={false}
              animate="show"
              exit={{ opacity: 0 }}
            >
              {results.length > 0 ? (
                <div className="grid gap-4 md:grid-cols-2">
                  {results.map((result) => {
                    const attachmentCount = result.attachments.filter((file) => file.url).length;

                    return (
                      <ContentCard
                        key={result.slug}
                        href={`/research/results/${encodeURIComponent(result.slug)}`}
                        title={result.title}
                        description={result.description}
                        className="block h-full focus-visible:ring-2 focus-visible:ring-blue-500"
                        animate
                        animationVariants={itemVariants}
                      >
                        {(result.publishedDate || attachmentCount > 0) && (
                          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
                            {result.publishedDate && (
                              <time dateTime={result.publishedDate.slice(0, 10)}>
                                {formatMonthYear(result.publishedDate, { locale })}
                              </time>
                            )}
                            {attachmentCount > 0 && (
                              <span className="inline-flex items-center gap-1.5">
                                <FaPaperclip aria-hidden="true" />
                                {t('results.attachments')} ({attachmentCount})
                              </span>
                            )}
                          </div>
                        )}
                      </ContentCard>
                    );
                  })}
                </div>
              ) : (
                <EmptyState>{t('results.noResults')}</EmptyState>
              )}
            </motion.div>
          )}

          {activeTab === 'news' && (
            <motion.div
              key="news"
              variants={containerVariants}
              initial={false}
              animate="show"
              exit={{ opacity: 0 }}
            >
              {events.length > 0 || news.length > 0 ? (
                <div className="space-y-10">
                  {events.length > 0 && (
                    <section className="space-y-6">
                      <div className="flex items-center justify-between border-b border-gray-200 pb-3 dark:border-gray-800">
                        <h2 className="flex items-center gap-2.5 text-xl font-bold text-gray-900 dark:text-white">
                          <FaCalendarAlt className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                          <span>{t('news.events')}</span>
                        </h2>
                        <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-semibold text-blue-800 dark:bg-blue-900/50 dark:text-blue-300">
                          {events.length}
                        </span>
                      </div>
                      {upcomingEvents.length > 0 && renderEventGroup({
                        title: t('news.upcomingEvents'),
                        events: upcomingEvents,
                        isPast: false,
                      })}
                      {pastEvents.length > 0 && renderEventGroup({
                        title: t('news.pastEvents'),
                        events: pastEvents,
                        isPast: true,
                      })}
                    </section>
                  )}

                  {news.length > 0 && (
                    <section className="space-y-5">
                      {events.length > 0 && (
                        <div className="flex items-center justify-between border-b border-gray-200 pb-3 dark:border-gray-800">
                          <h2 className="flex items-center gap-2.5 text-xl font-bold text-gray-900 dark:text-white">
                            <FaNewspaper className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                            <span>{t('news.news')}</span>
                          </h2>
                          <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-semibold text-blue-800 dark:bg-blue-900/50 dark:text-blue-300">
                            {news.length}
                          </span>
                        </div>
                      )}
                      <div className="grid gap-4 md:grid-cols-2">
                        {news.map((article) => {
                          const section = article.category === 'award' ? 'awards' : 'news';

                          return (
                            <ContentCard
                              key={article.slug}
                              href={`/news&events/${section}/${encodeURIComponent(article.slug)}`}
                              title={article.title}
                              description={article.summary}
                              image={article.image}
                              imageSrcSet={article.imageSrcSet}
                              imageAlt={article.imageAlt}
                              focalPoint={article.focalPoint}
                              className="block h-full focus-visible:ring-2 focus-visible:ring-blue-500"
                              animate
                              animationVariants={itemVariants}
                            >
                              {article.date && (
                                <time dateTime={article.date.slice(0, 10)} className="mt-3 block text-sm text-muted">
                                  {formatMediumDate(article.date, { locale })}
                                </time>
                              )}
                            </ContentCard>
                          );
                        })}
                      </div>
                    </section>
                  )}
                </div>
              ) : (
                <EmptyState>{t('news.noNews')}</EmptyState>
              )}
            </motion.div>
          )}

          {activeTab === 'schedule' && (
            <motion.div
              key="schedule"
              variants={containerVariants}
              initial={false}
              animate="show"
              exit={{ opacity: 0 }}
            >
              <p className="mb-5 text-sm text-gray-500 dark:text-gray-400">
                {t('schedule.description')}
              </p>
              <LaboratorySchedule roomNumber={lab.roomNumber} />
            </motion.div>
          )}

          {deskReservationsEnabled && activeTab === 'desk-reservations' && (
            <motion.div
              key="desk-reservations"
              variants={containerVariants}
              initial={false}
              animate="show"
              exit={{ opacity: 0 }}
            >
              <LaboratoryDeskReservations
                key={lab.slug}
                laboratory={lab.slug}
                roomNumber={lab.roomNumber}
                labTitle={lab.title}
                defaultDeskCount={lab.defaultDeskCount || 12}
                labPeople={labPeople}
                loginReturnTo={`/research/laboratories/${encodeURIComponent(lab.slug)}?tab=desk-reservations`}
              />
            </motion.div>
          )}

          {activeTab === 'equipment' && (
            <motion.div
              key="equipment"
              variants={containerVariants}
              initial={false}
              animate="show"
              exit={{ opacity: 0 }}
            >
              <p className="text-sm text-gray-500 dark:text-gray-400 mb-5">
                Equipment available in this laboratory. Use the catalog cards to
                start a reservation.
              </p>
              <LaboratoryEquipment
                roomNumber={lab.roomNumber}
                emptyMessage={t('equipment.noEquipment')}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
