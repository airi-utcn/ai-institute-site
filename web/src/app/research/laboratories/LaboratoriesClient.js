'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { FaSearch, FaTimes, FaFlask, FaBuilding } from 'react-icons/fa';
import { subscribeToAuthSync } from '@/lib/auth/clientSignOut';
import LaboratoryCard from '@/components/laboratory/LaboratoryCard';
import DynamicZone from '@/components/shared/DynamicZone';
import { EmptyState } from '@/components/shared/States';
import { useLocale } from '@/context/LocaleContext';
import { groupLaboratoriesByFloor } from '@/lib/laboratory-floors';
import { usePageState } from '@/lib/usePageState';
import { normalizeSearchText } from '@/lib/searchText';
import { resolveMediaUrl } from '@/lib/media';

const containerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.08,
      delayChildren: 0.1,
    },
  },
};

const itemVariants = {
  hidden: { opacity: 0, y: 20 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.4 },
  },
};

const FLOOR_LABELS = {
  en: ['Ground floor', 'First floor', 'Second floor', 'Third floor', 'Fourth floor', 'Fifth floor'],
  ro: ['Parter', 'Etajul 1', 'Etajul 2', 'Etajul 3', 'Etajul 4', 'Etajul 5'],
};



export default function LaboratoriesClient({ laboratories = [], pageData }) {
  const [query, setQuery] = usePageState('query', '');
  const [canViewOccupancy, setCanViewOccupancy] = useState(false);
  const locale = useLocale() === 'ro' ? 'ro' : 'en';

  useEffect(() => {
    let active = true;
    const checkAccess = () => {
      fetch('/api/lab-desk-reservations/occupancy?checkOnly=1', {
        method: 'GET',
        headers: { Accept: 'application/json' },
        cache: 'no-store',
        credentials: 'same-origin',
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (active) setCanViewOccupancy(Boolean(data?.allowed));
        })
        .catch(() => {
          if (active) setCanViewOccupancy(false);
        });
    };
    checkAccess();
    const unsub = subscribeToAuthSync({
      onSignedOut: () => {
        if (active) setCanViewOccupancy(false);
      },
      onSignedIn: () => checkAccess(),
      onSessionChanged: () => checkAccess(),
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  const title = pageData?.title || 'Laboratories & Spaces';
  const subtitle =
    pageData?.subtitle ||
    'State-of-the-art research environments sponsored by visionary industry leaders and dedicated to advancing AI innovation.';
  const searchPlaceholder = pageData?.searchPlaceholder || 'Search laboratories, sponsors, or rooms...';
  const emptyStateMessage = pageData?.emptyState || 'No laboratories match your search criteria.';
  const heroImageUrl = resolveMediaUrl(pageData?.heroImage);

  // Filter laboratories based on the search query
  const filteredLaboratories = useMemo(() => {
    const q = normalizeSearchText(query.trim());
    if (!q) return laboratories;

    return laboratories.filter((lab) => {
      const labTitle = normalizeSearchText(lab.title);
      const labSummary = normalizeSearchText(lab.summary);
      const room = normalizeSearchText(lab.roomNumber);
      const coordinator = normalizeSearchText(lab.coordinator?.name);
      const coCoordinator = normalizeSearchText(lab.coCoordinator?.name);
      const partners = (lab.partners || []).map((p) => normalizeSearchText(p.name)).join(' ');
      const themes = (lab.researchThemes || []).map((theme) => normalizeSearchText(theme.name)).join(' ');

      return (
        labTitle.includes(q) ||
        labSummary.includes(q) ||
        room.includes(q) ||
        coordinator.includes(q) ||
        coCoordinator.includes(q) ||
        partners.includes(q) ||
        themes.includes(q)
      );
    });
  }, [laboratories, query]);

  const floorGroups = useMemo(
    () => groupLaboratoriesByFloor(filteredLaboratories),
    [filteredLaboratories],
  );

  return (
    <div className="page-shell">
      {/* Header Section */}
      <section className="relative overflow-hidden pt-12 pb-10 md:pt-16 md:pb-14 border-b border-gray-100 dark:border-gray-900 bg-gradient-to-b from-primary-50/60 via-gray-50 to-gray-50 dark:from-gray-900/50 dark:via-gray-950 dark:to-gray-950">
        {heroImageUrl && (
          <>
            <img
              src={heroImageUrl}
              alt=""
              aria-hidden="true"
              loading="eager"
              fetchPriority="low"
              decoding="async"
              className="absolute inset-0 w-full h-full object-cover opacity-25 dark:opacity-30"
            />
            <div
              className="absolute inset-0 bg-gradient-to-b from-gray-50/25 via-gray-50/70 to-gray-50 dark:from-gray-950/30 dark:via-gray-950/75 dark:to-gray-950"
              aria-hidden="true"
            />
          </>
        )}
        <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-3xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300 mb-4">
              <FaFlask className="w-3 h-3" />
              <span>Research Infrastructure</span>
            </div>

            <h1 className="text-3xl sm:text-4xl md:text-5xl font-extrabold tracking-tight text-gray-900 dark:text-white mb-4">
              {title}
            </h1>

            <p className="text-base sm:text-lg text-gray-600 dark:text-gray-300 leading-relaxed">
              {subtitle}
            </p>
          </div>

          {/* Search Bar + Authorized Admin Live Occupancy Button */}
          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative max-w-md flex-1">
              <FaSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" aria-hidden="true" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label={searchPlaceholder || "Search laboratories"}
                placeholder={searchPlaceholder}
                className="w-full pl-10 pr-9 py-2.5 text-sm rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500 transition-colors shadow-sm"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear search"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                >
                  <FaTimes className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {canViewOccupancy && (
              <Link
                href="/research/desk-occupancy"
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-emerald-400/70 bg-emerald-600 px-4 py-2.5 text-sm font-extrabold text-white shadow-sm transition-all hover:bg-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-400"
              >
                <span className="h-2 w-2 rounded-full bg-white animate-pulse" />
                <FaBuilding className="h-3.5 w-3.5" />
                <span>Live Labs Occupancy</span>
              </Link>
            )}
          </div>
        </div>
      </section>

      {/* Laboratories Grid */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 md:py-14">
        {floorGroups.length === 0 ? (
          <EmptyState
            icon={FaFlask}
            title="No laboratories found"
            description={emptyStateMessage}
            action={
              query ? (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="btn-secondary"
                >
                  Reset filters
                </button>
              ) : null
            }
          />
        ) : (
          <div className="space-y-12">
            {floorGroups.map(({ floor, laboratories: labs }) => {
              const headingId = `laboratory-floor-${floor ?? 'unknown'}`;
              const label = floor === null
                ? (locale === 'ro' ? 'Etaj neconfirmat' : 'Floor to be confirmed')
                : FLOOR_LABELS[locale][floor];

              return (
                <section key={headingId} aria-labelledby={headingId}>
                  <h2 id={headingId} className="mb-5 text-2xl font-bold text-gray-900 dark:text-white">
                    {label}
                  </h2>
                  <motion.div
                    variants={containerVariants}
                    initial={false}
                    animate="visible"
                    className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8"
                  >
                    {labs.map((lab) => (
                      <motion.div key={lab.id || lab.slug} variants={itemVariants}>
                        <LaboratoryCard lab={lab} />
                      </motion.div>
                    ))}
                  </motion.div>
                </section>
              );
            })}
          </div>
        )}

        {/* Dynamic Zone Blocks if present in pageData */}
        {Array.isArray(pageData?.body) && pageData.body.length > 0 && (
          <div className="mt-16">
            <DynamicZone blocks={pageData.body} />
          </div>
        )}

      </section>
    </div>
  );
}
