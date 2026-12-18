'use client';

import { useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  FaBook,
  FaUsers,
  FaSearch,
  FaTimes,
  FaCalendarAlt,
  FaTag,
  FaGlobe,
  FaDatabase,
  FaUser,
  FaNewspaper,
} from 'react-icons/fa';
import {
  PUBLICATION_SOURCE_KIND,
  getPublicationSourceLabel,
  normalizePublicationSourceKind,
} from '@/lib/publication';
import { containerVariants, itemVariants } from '@/lib/animations';
import RichMarkdown from '@/components/shared/RichMarkdown';
import ExpandableMarkdown from '@/components/shared/ExpandableMarkdown';
import TeamCard from '@/components/TeamCard';
import ContentCard from '@/components/ContentCard';
import PublicationCard from '@/components/publication/PublicationCard';
import { EmptyState } from '@/components/shared/States';
import Pagination from '@/components/shared/Pagination';
import { paginateItems } from '@/lib/pagination';
import { getStaffProfileUi } from '@/lib/staffProfileUi';
import { formatUi } from '@/lib/peopleUi';
import { TabButton, TabList } from '@/components/shared/Tabs';
import { usePageState } from '@/lib/usePageState';
import { formatShortDate } from '@/lib/formatDate';

const PUB_PAGE_SIZE = 12;

// Filter Dropdown Component
function FilterDropdown({ value, onChange, options, placeholder, icon: Icon }) {
  const normalizedOptions = options.map((opt) =>
    typeof opt === 'object' && opt !== null ? opt : { value: opt, label: opt }
  );

  return (
    <div className="relative">
      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
        <Icon className="w-4 h-4 text-gray-400" aria-hidden="true" />
      </div>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={placeholder}
        className="w-full pl-10 pr-4 py-2.5 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all appearance-none cursor-pointer"
      >
        <option value="">{placeholder}</option>
        {normalizedOptions.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export default function StaffDetailClient({ person, publications, teams, news = [], slug, locale = 'en' }) {
  const ui = useMemo(() => getStaffProfileUi(locale), [locale]);
  const t = (key) => ui[key] || key;
  
  const [activeTab, setActiveTab] = usePageState('tab', () => {
    if (person?.bioMarkdown) return 'about';
    if (publications?.length > 0) return 'publications';
    if (teams?.length > 0) return 'teams';
    if (news?.length > 0) return 'news';
    return 'publications'; // default fallback
  });

  const formatNewsDate = (value) => formatShortDate(value, { locale });

  const formatNewsCategory = (value) =>
    value ? value.charAt(0).toUpperCase() + value.slice(1) : '';

  // Publications filters
  const [pubQuery, setPubQuery] = usePageState('pubQuery', '');
  const [yearFilter, setYearFilter] = usePageState('pubYear', '');
  const [kindFilter, setKindFilter] = usePageState('pubKind', '');
  const [domainFilter, setDomainFilter] = usePageState('pubDomain', '');
  const [sourceFilter, setSourceFilter] = usePageState('pubSource', '');
  const [pubPageNumber, setPubPage] = usePageState('pubPage', 1);
  const pubTopRef = useRef(null);

  // Publications processing
  const { yearOptions, kindOptions, pubDomainOptions } = useMemo(() => {
    const years = [...new Set(publications.map((p) => p.year).filter((y) => y !== null))].sort((a, b) => b - a);
    const kinds = [...new Set(publications.map((p) => p.kind).filter(Boolean))];
    const domains = [...new Set(publications.map((p) => p.domain).filter(Boolean))];
    return { yearOptions: years, kindOptions: kinds, pubDomainOptions: domains };
  }, [publications]);

  const sourceOptions = useMemo(
    () =>
      [PUBLICATION_SOURCE_KIND.MANUAL, PUBLICATION_SOURCE_KIND.OPENALEX_AUTOMATED].map((sourceKind) => ({
        value: sourceKind,
        label: getPublicationSourceLabel(sourceKind, null, locale),
      })),
    [locale]
  );

  const filteredPubs = useMemo(() => {
    const q = pubQuery.trim().toLowerCase();
    return publications.filter((p) => {
      const searchable = `${p.title || ''} ${p.year || ''} ${p.domain || ''} ${p.kind || ''} ${p.description || ''}`.toLowerCase();
      const matchesSearch = !q || searchable.includes(q);
      const matchesYear = !yearFilter || String(p.year) === String(yearFilter);
      const matchesKind = !kindFilter || p.kind === kindFilter;
      const matchesDomain = !domainFilter || p.domain === domainFilter;
      const pSourceKind = normalizePublicationSourceKind(p.sourceKind, p.openAlexId);
      const matchesSource = !sourceFilter || pSourceKind === sourceFilter;
      return matchesSearch && matchesYear && matchesKind && matchesDomain && matchesSource;
    });
  }, [publications, pubQuery, yearFilter, kindFilter, domainFilter, sourceFilter]);

  const pubPageFilterKey = `${pubQuery}|${yearFilter}|${kindFilter}|${domainFilter}|${sourceFilter}`;
  const lastPubFilterKeyRef = useRef(pubPageFilterKey);
  useEffect(() => {
    if (lastPubFilterKeyRef.current === pubPageFilterKey) return;
    lastPubFilterKeyRef.current = pubPageFilterKey;
    setPubPage(1);
  }, [pubPageFilterKey, setPubPage]);

  const pubPage = useMemo(
    () => paginateItems(filteredPubs, pubPageNumber, PUB_PAGE_SIZE),
    [filteredPubs, pubPageNumber]
  );

  useEffect(() => {
    if (Number(pubPageNumber) !== pubPage.page) {
      setPubPage(pubPage.page);
    }
  }, [pubPageNumber, pubPage.page, setPubPage]);

  const clearFilters = () => {
    setPubQuery('');
    setYearFilter('');
    setKindFilter('');
    setDomainFilter('');
    setSourceFilter('');
  };

  const hasActiveFilters = pubQuery || yearFilter || kindFilter || domainFilter || sourceFilter;

  const handlePubPageChange = (nextPage) => {
    setPubPage(nextPage);
    requestAnimationFrame(() => {
      const target = pubTopRef.current;
      if (!target) return;
      const reduceMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      target.scrollIntoView({
        behavior: reduceMotion ? 'auto' : 'smooth',
        block: 'start',
      });
    });
  };

  return (
    <motion.div
      initial={false}
      animate="visible"
      variants={containerVariants}
    >
      {/* Tabs */}
      <motion.div variants={itemVariants}>
        <TabList
          label={ui.profileSections}
          className="flex flex-wrap justify-center gap-2 mb-8"
        >
          {person?.bioMarkdown && (
            <TabButton
              active={activeTab === 'about'}
              onSelect={setActiveTab}
              value="about"
              idPrefix="person"
              panelId="person-tabpanel"
              icon={FaUser}
              label={ui.about}
            />
          )}
          <TabButton
            active={activeTab === 'publications'}
            onSelect={setActiveTab}
            value="publications"
            idPrefix="person"
            panelId="person-tabpanel"
            icon={FaBook}
            label={t('publications')}
            count={publications.length}
          />
          <TabButton
            active={activeTab === 'teams'}
            onSelect={setActiveTab}
            value="teams"
            idPrefix="person"
            panelId="person-tabpanel"
            icon={FaUsers}
            label={t('teams')}
            count={teams.length}
          />
          <TabButton
            active={activeTab === 'news'}
            onSelect={setActiveTab}
            value="news"
            idPrefix="person"
            panelId="person-tabpanel"
            icon={FaNewspaper}
            label={t('news')}
            count={news.length}
          />
        </TabList>
      </motion.div>

      {/* Tab Content */}
      <motion.div
        variants={itemVariants}
        role="tabpanel"
        id="person-tabpanel"
        aria-labelledby={`person-tab-${activeTab}`}
      >
        {activeTab === 'about' ? (
          <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-900 md:p-8">
            <h2 className="mb-4 text-xl font-bold text-gray-900 dark:text-white">
              {ui.about} {person?.name || ''}
            </h2>
            <RichMarkdown
              content={person.bioMarkdown}
              className="text-gray-700 dark:text-gray-300 leading-relaxed prose dark:prose-invert max-w-none"
            />
          </div>
        ) : activeTab === 'publications' ? (
          <div>
            {/* Publications Filters */}
            <div className="mb-6 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-800 dark:bg-gray-900">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                {/* Search */}
                <div className="relative lg:col-span-1">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <FaSearch className="w-4 h-4 text-gray-400" />
                  </div>
                  <input
                    type="text"
                    value={pubQuery}
                    onChange={(e) => setPubQuery(e.target.value)}
                    aria-label={t('searchPubs')}
                    placeholder={t('searchPubs')}
                    className="w-full pl-10 pr-4 py-2.5 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                  />
                </div>

                {/* Year Filter */}
                <FilterDropdown
                  value={yearFilter}
                  onChange={setYearFilter}
                  options={yearOptions}
                  placeholder={t('allYears')}
                  icon={FaCalendarAlt}
                />

                {/* Type/Kind Filter */}
                <FilterDropdown
                  value={kindFilter}
                  onChange={setKindFilter}
                  options={kindOptions}
                  placeholder={t('allTypes')}
                  icon={FaTag}
                />

                {/* Domain Filter */}
                <FilterDropdown
                  value={domainFilter}
                  onChange={setDomainFilter}
                  options={pubDomainOptions}
                  placeholder={t('allDomains')}
                  icon={FaGlobe}
                />

                {/* Source Filter */}
                <FilterDropdown
                  value={sourceFilter}
                  onChange={setSourceFilter}
                  options={sourceOptions}
                  placeholder={ui.allSources}
                  icon={FaDatabase}
                />
              </div>

              {/* Clear Filters */}
              {hasActiveFilters && (
                <div className="mt-3 flex items-center justify-end border-t border-gray-100 pt-3 text-xs dark:border-gray-700">
                  <button
                    onClick={clearFilters}
                    className="flex min-h-[2rem] items-center gap-1 text-blue-600 hover:underline dark:text-blue-400"
                  >
                    <FaTimes className="h-3 w-3" aria-hidden="true" />
                    <span>{t('clear')}</span>
                  </button>
                </div>
              )}
            </div>

            <p ref={pubTopRef} className="mb-4 scroll-mt-24 text-sm text-muted" aria-live="polite">
              {hasActiveFilters
                ? formatUi(ui.showingPubsFiltered, {
                    shown: filteredPubs.length,
                    total: publications.length,
                  })
                : formatUi(ui.showingPubs, {
                    start: pubPage.start,
                    end: pubPage.end,
                    total: publications.length,
                  })}
            </p>

            {/* Publications List */}
            {filteredPubs.length > 0 ? (
              <>
                <motion.div
                  initial={false}
                  animate="visible"
                  variants={containerVariants}
                  className="grid gap-4 md:grid-cols-2"
                >
                  {pubPage.items.map((pub, i) => (
                    <PublicationCard
                      key={pub.slug || i}
                      publication={pub}
                      t={t}
                      locale={locale}
                      headingLevel="h2"
                      showAuthors={false}
                    />
                  ))}
                </motion.div>
                <Pagination
                  page={pubPage.page}
                  totalPages={pubPage.totalPages}
                  onChange={handlePubPageChange}
                  labels={{
                    navigation: ui.pagination,
                    previous: ui.previous,
                    next: ui.next,
                    page: ui.page,
                    currentPage: ui.currentPage,
                  }}
                  className="mt-6"
                />
              </>
            ) : (
              <EmptyState icon={FaBook}>
                {publications.length === 0 ? t('noPubs') : t('noPubsMatch')}
              </EmptyState>
            )}
          </div>
        ) : activeTab === 'teams' ? (
          <div>
            {teams.length > 0 ? (
              <motion.div
                initial={false}
                animate="visible"
                variants={containerVariants}
                className="grid gap-4 md:grid-cols-2"
              >
                {teams.map((team, i) => (
                  <TeamCard key={team.slug || i} team={team} t={t} />
                ))}
              </motion.div>
            ) : (
              <EmptyState icon={FaUsers}>{t('noTeams')}</EmptyState>
            )}
          </div>
        ) : (
          <div>
            {news.length > 0 ? (
              <motion.div
                initial={false}
                animate="visible"
                variants={containerVariants}
                className="grid gap-4 md:grid-cols-2"
              >
                {news.map((item) => (
                  <ContentCard
                    key={item.slug || item.linkUrl || item.id}
                    title={item.title}
                    description={item.summary}
                    href={item.slug ? `/news&events/news/${encodeURIComponent(item.slug)}` : item.linkUrl}
                    image={item.image}
                    imageSrcSet={item.imageSrcSet}
                    imageAlt={item.imageAlt}
                    badge={formatNewsCategory(item.category)}
                    badgeVariant="primary"
                    animate
                    animationVariants={itemVariants}
                  >
                    {item.date && (
                      <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">
                        {formatNewsDate(item.date)}
                      </p>
                    )}
                  </ContentCard>
                ))}
              </motion.div>
            ) : (
              <EmptyState icon={FaNewspaper}>{t('noNews')}</EmptyState>
            )}
          </div>
        )}
      </motion.div>
    </motion.div>
  );
}
