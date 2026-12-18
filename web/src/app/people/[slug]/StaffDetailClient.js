'use client';

import { useMemo } from 'react';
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
import { getPublicationSourceLabel } from '@/lib/publication';
import { containerVariants, itemVariants } from '@/lib/animations';
import RichMarkdown from '@/components/shared/RichMarkdown';
import ExpandableMarkdown from '@/components/shared/ExpandableMarkdown';
import TeamCard from '@/components/TeamCard';
import ContentCard from '@/components/ContentCard';
import PublicationCard from '@/components/publication/PublicationCard';
import { EmptyState } from '@/components/shared/States';
import { TabButton, TabList } from '@/components/shared/Tabs';
import { usePageState } from '@/lib/usePageState';
import { formatShortDate } from '@/lib/formatDate';

const DEFAULT_TEXTS = {
  about: 'About',
  publications: 'Publications',
  teams: 'Teams',
  news: 'News',
  searchPubs: 'Search publications by title, year, domain...',
  allYears: 'All Years',
  allTypes: 'All Types',
  allDomains: 'All Domains',
  clear: 'Clear filters',
  noPubs: 'No publications available yet.',
  noPubsMatch: 'No publications found matching your filters.',
  noTeams: 'No research teams or projects found.',
  noNews: 'No news available yet.',
  viewDetails: 'View Details',
  pdf: 'PDF',
  lead: 'Team Lead',
  projects: 'Projects',
};

// Filter Dropdown Component
function FilterDropdown({ value, onChange, options, placeholder, icon: Icon }) {
  return (
    <div className="relative">
      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
        <Icon className="w-4 h-4 text-gray-400" />
      </div>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={placeholder}
        className="w-full pl-10 pr-4 py-2.5 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all appearance-none cursor-pointer"
      >
        <option value="">{placeholder}</option>
        {options.map((opt) => (
          <option key={opt} value={opt}>
            {opt}
          </option>
        ))}
      </select>
    </div>
  );
}

export default function StaffDetailClient({ person, publications, teams, news = [], slug, locale = 'en' }) {
  const t = (k) => DEFAULT_TEXTS[k] || k;
  const tr = (key, fallback) => DEFAULT_TEXTS[key] || fallback;
  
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

  // Publications processing
  const { yearOptions, kindOptions, pubDomainOptions, sourceOptions } = useMemo(() => {
    const years = [...new Set(publications.map((p) => p.year).filter((y) => y !== null))].sort((a, b) => b - a);
    const kinds = [...new Set(publications.map((p) => p.kind).filter(Boolean))];
    const domains = [...new Set(publications.map((p) => p.domain).filter(Boolean))];
    const sources = [...new Set(
      publications.map((p) => getPublicationSourceLabel(p.sourceKind, p.openAlexId))
    )];
    return { yearOptions: years, kindOptions: kinds, pubDomainOptions: domains, sourceOptions: sources };
  }, [publications]);

  const filteredPubs = useMemo(() => {
    const q = pubQuery.trim().toLowerCase();
    return publications.filter((p) => {
      const searchable = `${p.title || ''} ${p.year || ''} ${p.domain || ''} ${p.kind || ''} ${p.description || ''}`.toLowerCase();
      const matchesSearch = !q || searchable.includes(q);
      const matchesYear = !yearFilter || String(p.year) === String(yearFilter);
      const matchesKind = !kindFilter || p.kind === kindFilter;
      const matchesDomain = !domainFilter || p.domain === domainFilter;
      const pSourceLabel = getPublicationSourceLabel(p.sourceKind, p.openAlexId);
      const matchesSource = !sourceFilter || pSourceLabel === sourceFilter;
      return matchesSearch && matchesYear && matchesKind && matchesDomain && matchesSource;
    });
  }, [publications, pubQuery, yearFilter, kindFilter, domainFilter, sourceFilter]);

  const clearFilters = () => {
    setPubQuery('');
    setYearFilter('');
    setKindFilter('');
    setDomainFilter('');
    setSourceFilter('');
  };

  const hasActiveFilters = pubQuery || yearFilter || kindFilter || domainFilter || sourceFilter;

  return (
    <motion.div
      initial={false}
      animate="visible"
      variants={containerVariants}
    >
      {/* Tabs */}
      <motion.div variants={itemVariants}>
        <TabList
          label="Profile sections"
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
              label={tr('about', 'About')}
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
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-md p-6 md:p-8">
            <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-4">
              {tr('about', 'About')} {person?.name || ''}
            </h2>
            <RichMarkdown
              content={person.bioMarkdown}
              className="text-gray-700 dark:text-gray-300 leading-relaxed prose dark:prose-invert max-w-none"
            />
          </div>
        ) : activeTab === 'publications' ? (
          <div>
            {/* Publications Filters */}
            <div className="bg-white dark:bg-gray-800 rounded-xl shadow-md p-4 mb-6">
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
                    className="w-full pl-10 pr-4 py-2.5 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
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
                {sourceOptions.length > 1 && (
                  <FilterDropdown
                    value={sourceFilter}
                    onChange={setSourceFilter}
                    options={sourceOptions}
                    placeholder="All Sources"
                    icon={FaDatabase}
                  />
                )}
              </div>

              {/* Clear Filters */}
              {hasActiveFilters && (
                <div className="mt-3 pt-3 border-t border-gray-100 dark:border-gray-700 flex justify-between items-center text-xs">
                  <span className="text-gray-500 dark:text-gray-400">
                    Showing {filteredPubs.length} of {publications.length} publications
                  </span>
                  <button
                    onClick={clearFilters}
                    className="flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    <FaTimes className="w-3 h-3" />
                    <span>{t('clear')}</span>
                  </button>
                </div>
              )}
            </div>

            {/* Publications List */}
            {filteredPubs.length > 0 ? (
              <motion.div
                initial={false}
                animate="visible"
                variants={containerVariants}
                className="grid gap-4 md:grid-cols-2"
              >
                {filteredPubs.map((pub, i) => (
                  <PublicationCard
                    key={pub.slug || i}
                    publication={pub}
                    t={t}
                    headingLevel="h2"
                    showAuthors={false}
                  />
                ))}
              </motion.div>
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
