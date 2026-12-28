'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  FaArrowLeft,
  FaCalendarAlt,
  FaChair,
  FaClock,
  FaExternalLinkAlt,
  FaMapMarkerAlt,
  FaSearch,
  FaTimes,
  FaUsers,
} from 'react-icons/fa';
import { nowInTimetableTimeZone } from '@/lib/timetable';
import {
  performClientSignOut,
  subscribeToAuthSync,
} from '@/lib/auth/clientSignOut';
import ResearcherAvatar from '@/components/laboratory/desk-reservations/ResearcherAvatar';
import {
  computeQuickDatePreset,
  formatHumanDate,
  isIsoDateStr,
} from '@/components/laboratory/desk-reservations/deskLogic';

const PRESET_OPTIONS = [
  { id: 'today', label: 'Today' },
  { id: 'next-7', label: 'Next 7 Days' },
  { id: 'this-month', label: 'This Month' },
];

export default function ColleagueFinderClient({
  initialQuery = '',
  initialStartDate = '',
  initialEndDate = '',
  initialPersonKey = '',
  fromLab = '',
  viewerName = 'Authenticated Member',
  viewerEmail = '',
}) {
  const todayIso = useMemo(() => {
    const now = nowInTimetableTimeZone();
    return isIsoDateStr(now?.date) ? now.date : new Date().toISOString().slice(0, 10);
  }, []);

  const defaultRange = useMemo(
    () => computeQuickDatePreset('next-7', todayIso),
    [todayIso],
  );

  const [inputValue, setInputValue] = useState(initialQuery);
  const [submittedQuery, setSubmittedQuery] = useState(initialQuery);
  const [selectedPersonKey, setSelectedPersonKey] = useState(initialPersonKey);

  const hasValidInitRange =
    isIsoDateStr(initialStartDate) &&
    isIsoDateStr(initialEndDate) &&
    initialStartDate <= initialEndDate;

  const [activePreset, setActivePreset] = useState(() => {
    if (!hasValidInitRange) return 'next-7';
    if (initialStartDate === todayIso && initialEndDate === todayIso) return 'today';
    if (
      initialStartDate === defaultRange.startDate &&
      initialEndDate === defaultRange.endDate
    ) {
      return 'next-7';
    }
    return '';
  });

  const [startDate, setStartDate] = useState(
    hasValidInitRange ? initialStartDate : defaultRange.startDate,
  );
  const [endDate, setEndDate] = useState(
    hasValidInitRange ? initialEndDate : defaultRange.endDate,
  );

  const [loading, setLoading] = useState(true);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState('');
  const [payload, setPayload] = useState(null);
  const inputRef = useRef(null);

  // Immediately lock & redirect on sign-out, or reload cleanly if signed-in account switches in another tab
  useEffect(() => {
    return subscribeToAuthSync({
      getCurrentEmail: () => viewerEmail,
      onSignedOut: () => {
        if (typeof window !== 'undefined') {
          window.location.replace('/');
        }
      },
      onSessionChanged: () => {
        if (typeof window !== 'undefined') {
          window.location.reload();
        }
      },
    });
  }, [viewerEmail]);

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    await performClientSignOut({ redirectTo: '/' });
  };

  const rangeInvalid =
    !isIsoDateStr(startDate) || !isIsoDateStr(endDate) || endDate < startDate;

  // Keep URL query params synced cleanly so bookmarking / sharing works
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams();
    if (submittedQuery) params.set('q', submittedQuery);
    if (startDate) params.set('startDate', startDate);
    if (endDate) params.set('endDate', endDate);
    if (selectedPersonKey) params.set('personKey', selectedPersonKey);
    if (fromLab) params.set('fromLab', fromLab);
    const nextUrl = `${window.location.pathname}${params.toString() ? `?${params}` : ''}`;
    window.history.replaceState(null, '', nextUrl);
  }, [submittedQuery, startDate, endDate, selectedPersonKey, fromLab]);

  useEffect(() => {
    if (rangeInvalid) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setError('');

    const params = new URLSearchParams({
      startDate,
      endDate,
    });
    if (fromLab) params.set('laboratory', fromLab);
    if (submittedQuery) params.set('q', submittedQuery);
    if (selectedPersonKey) params.set('personKey', selectedPersonKey);

    fetch(`/api/lab-desk-reservations/colleague-search?${params.toString()}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (res) => {
        if (res.status === 401) {
          window.location.replace(
            `/login?returnTo=${encodeURIComponent(window.location.pathname + window.location.search)}`,
          );
          return null;
        }
        const json = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(json?.error || 'Could not search colleague schedules.');
        }
        return json;
      })
      .then((data) => {
        if (controller.signal.aborted || !data) return;
        setPayload(data);
        setLoading(false);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(err?.message || 'Could not load colleague schedule.');
        setLoading(false);
      });

    return () => controller.abort();
  }, [submittedQuery, startDate, endDate, selectedPersonKey, fromLab, rangeInvalid]);

  const handleSearchSubmit = (event) => {
    event.preventDefault();
    const trimmed = inputValue.trim();
    setSelectedPersonKey('');
    setSubmittedQuery(trimmed);
  };

  const handleApplyPreset = (presetId) => {
    const next = computeQuickDatePreset(presetId, todayIso);
    setActivePreset(presetId);
    setStartDate(next.startDate);
    setEndDate(next.endDate);
  };

  const matches = Array.isArray(payload?.matches) ? payload.matches : [];
  const selectedColleague = payload?.selectedColleague || null;
  const days = Array.isArray(payload?.days) ? payload.days : [];

  return (
    <div className="page-shell min-h-screen py-8 sm:py-10">
      <div className="mx-auto max-w-5xl space-y-6 px-4 sm:px-6 lg:px-8">
        {/* Top Back Navigation & Authenticated Institutional Session Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          {fromLab ? (
            <Link
              href={`/research/laboratories/${encodeURIComponent(fromLab)}?tab=desk-reservations`}
              className="inline-flex items-center gap-2 text-sm font-bold text-primary-600 hover:underline dark:text-sky-400"
            >
              <FaArrowLeft className="h-3.5 w-3.5" />
              <span>Back to Laboratory Floor Plan</span>
            </Link>
          ) : (
            <Link
              href="/research/laboratories"
              className="inline-flex items-center gap-2 text-sm font-bold text-primary-600 hover:underline dark:text-sky-400"
            >
              <FaArrowLeft className="h-3.5 w-3.5" />
              <span>Back to Laboratories</span>
            </Link>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <span
              title={viewerEmail || viewerName}
              className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-900 dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-200"
            >
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              <span>Signed in as {viewerName}</span>
            </span>
            <button
              type="button"
              disabled={signingOut}
              onClick={handleSignOut}
              className="btn-secondary btn-sm text-xs font-bold"
            >
              {signingOut ? 'Signing out…' : 'Sign out'}
            </button>
          </div>
        </div>

        {/* Search & Date Controls Card */}
        <section className="card space-y-5 p-5 sm:p-6 dark:border-slate-700/80 dark:bg-[#172338]">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-gray-900 dark:text-white">
                Find a Colleague’s Desk &amp; Schedule
              </h1>
              <p className="mt-0.5 text-xs sm:text-sm text-gray-500 dark:text-slate-300">
                Search by colleague name or institutional email across all AIRi laboratories.
              </p>
            </div>

            {/* Quick Presets: Today | Next 7 Days | This Month */}
            <div className="flex flex-wrap items-center gap-1.5">
              {PRESET_OPTIONS.map((preset) => {
                const active = activePreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleApplyPreset(preset.id)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors ${
                      active
                        ? 'border-primary-600 bg-primary-600 text-white dark:border-primary-500 dark:bg-primary-600'
                        : 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100 dark:border-slate-600 dark:bg-[#20314d] dark:text-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Search Form + Date In / Date Out */}
          <form
            onSubmit={handleSearchSubmit}
            className="grid grid-cols-1 gap-3 border-t border-gray-100 pt-4 md:grid-cols-[minmax(0,1fr)_165px_165px_auto] md:items-end dark:border-slate-700/70"
          >
            <label className="block">
              <span className="mb-1 block text-xs font-bold text-gray-600 dark:text-slate-300">
                Colleague Name or Email
              </span>
              <div className="relative">
                <FaSearch className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
                <input
                  ref={inputRef}
                  type="text"
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  placeholder="e.g., Adrian Petru Groza or adrian.groza@cs.utcluj.ro"
                  className="input py-2.5 pl-9 pr-9 text-sm sm:text-base font-semibold"
                />
                {inputValue && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => {
                      setInputValue('');
                      setSubmittedQuery('');
                      setSelectedPersonKey('');
                      inputRef.current?.focus();
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-gray-400 hover:text-gray-700 dark:hover:text-white"
                  >
                    <FaTimes className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </label>

            <label className="block">
              <span className="mb-1 block text-xs font-bold text-gray-600 dark:text-slate-300">
                Date In
              </span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  setActivePreset('');
                  setStartDate(e.target.value);
                }}
                className="input py-2.5 text-sm sm:text-base font-semibold"
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-xs font-bold text-gray-600 dark:text-slate-300">
                Date Out
              </span>
              <input
                type="date"
                value={endDate}
                min={startDate}
                onChange={(e) => {
                  setActivePreset('');
                  setEndDate(e.target.value);
                }}
                className="input py-2.5 text-sm sm:text-base font-semibold"
              />
            </label>

            <button
              type="submit"
              className="btn-primary inline-flex h-[44px] items-center justify-center gap-2 px-5 text-sm font-bold"
            >
              <FaSearch className="h-3.5 w-3.5" />
              <span>Search</span>
            </button>
          </form>

          {rangeInvalid && (
            <p
              className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-200"
              role="alert"
            >
              Date Out must be on or after Date In.
            </p>
          )}

          {/* Matching Colleagues Selector Pills */}
          {matches.length > 0 && (
            <div className="border-t border-gray-100 pt-4 dark:border-slate-700/70">
              <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400">
                {submittedQuery
                  ? `Matching Colleagues (${matches.length})`
                  : `Colleagues with Desk Bookings in Period (${matches.length})`}
              </p>
              <div className="flex flex-wrap gap-2">
                {matches.map((person) => {
                  const isSelected = selectedColleague?.personKey === person.personKey;
                  return (
                    <button
                      key={person.personKey}
                      type="button"
                      onClick={() => setSelectedPersonKey(person.personKey)}
                      className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs sm:text-[13px] font-bold transition-colors ${
                        isSelected
                          ? 'border-primary-600 bg-primary-600 text-white shadow-sm dark:border-sky-400 dark:bg-primary-600'
                          : 'border-gray-200 bg-gray-50 text-gray-800 hover:bg-gray-100 dark:border-slate-600 dark:bg-[#20314d] dark:text-slate-100 dark:hover:bg-slate-700'
                      }`}
                    >
                      <ResearcherAvatar
                        name={person.name}
                        avatarUrl={person.avatarUrl}
                        size="xs"
                        mine={person.isViewer}
                      />
                      <span>{person.name}</span>
                      <span
                        className={`rounded-full px-1.5 py-px text-[10.5px] tabular-nums ${
                          isSelected
                            ? 'bg-white/20 text-white'
                            : person.bookingCount > 0
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-[#174e3f] dark:text-emerald-100'
                            : 'bg-gray-200 text-gray-600 dark:bg-slate-800 dark:text-slate-400'
                        }`}
                      >
                        {person.bookingCount > 0
                          ? `${person.totalHours}h (${person.activeDays}d)`
                          : '0h'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {error && (
          <div
            className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-800 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-200"
            role="alert"
          >
            {error}
          </div>
        )}

        {/* Results Section */}
        {loading ? (
          <div className="card p-10 text-center text-sm font-medium text-gray-500 dark:border-slate-700/80 dark:bg-[#172338] dark:text-slate-300">
            Searching colleague desk schedules…
          </div>
        ) : !submittedQuery && !selectedColleague ? (
          <div className="card border-dashed p-10 text-center dark:border-slate-700 dark:bg-[#172338]">
            <FaUsers className="mx-auto mb-3 h-8 w-8 text-primary-500 dark:text-sky-400" />
            <h2 className="text-base font-extrabold text-gray-900 dark:text-white">
              {matches.length > 0
                ? 'Select a colleague above or type a name / email to inspect their schedule'
                : 'Type a colleague’s name or email above and press Enter'}
            </h2>
            <p className="mt-1 text-xs sm:text-sm text-gray-500 dark:text-slate-300">
              See exact days, laboratory rooms, desk numbers, and hours between{' '}
              {formatHumanDate(startDate)} and {formatHumanDate(endDate)}.
            </p>
          </div>
        ) : !selectedColleague ? (
          <div className="card border-dashed p-10 text-center dark:border-slate-700 dark:bg-[#172338]">
            <h2 className="text-base font-extrabold text-gray-900 dark:text-white">
              No colleague matched “{submittedQuery}”
            </h2>
            <p className="mt-1 text-xs sm:text-sm text-gray-500 dark:text-slate-300">
              Try searching by first name, last name, or institutional email address.
            </p>
          </div>
        ) : (
          <section className="space-y-4">
            {/* Selected Colleague Summary Banner */}
            <div className="card p-5 dark:border-slate-700/80 dark:bg-[#172338]">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3.5">
                  <ResearcherAvatar
                    name={selectedColleague.name}
                    avatarUrl={selectedColleague.avatarUrl}
                    size="xl"
                    mine={selectedColleague.isViewer}
                  />
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg sm:text-xl font-extrabold text-gray-900 dark:text-white">
                        {selectedColleague.name}
                      </h2>
                      {selectedColleague.isViewer && (
                        <span className="rounded-full bg-primary-100 px-2 py-0.5 text-[11px] font-extrabold text-primary-800 dark:border dark:border-sky-400/40 dark:bg-sky-950/80 dark:text-sky-200">
                          You
                        </span>
                      )}
                      {selectedColleague.title && (
                        <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-semibold text-gray-700 dark:bg-[#20314d] dark:text-slate-200">
                          {selectedColleague.title}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs sm:text-sm text-gray-500 dark:text-slate-300">
                      Schedule for {formatHumanDate(startDate)} – {formatHumanDate(endDate)}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 text-xs sm:text-sm">
                  <div className="rounded-xl border border-gray-200 bg-gray-50 px-3.5 py-2 dark:border-slate-600 dark:bg-[#20314d]">
                    <span className="block text-[11px] font-bold uppercase text-gray-500 dark:text-slate-400">
                      Active Days
                    </span>
                    <span className="text-base font-extrabold tabular-nums text-gray-900 dark:text-white">
                      {selectedColleague.activeDays} day{selectedColleague.activeDays === 1 ? '' : 's'}
                    </span>
                  </div>
                  <div className="rounded-xl border border-gray-200 bg-gray-50 px-3.5 py-2 dark:border-slate-600 dark:bg-[#20314d]">
                    <span className="block text-[11px] font-bold uppercase text-gray-500 dark:text-slate-400">
                      Booked Hours
                    </span>
                    <span className="text-base font-extrabold tabular-nums text-gray-900 dark:text-white">
                      {selectedColleague.totalHours} hrs
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Day-by-Day Laboratory, Room, Desk & Hours List */}
            {days.length === 0 ? (
              <div className="card border-dashed p-8 text-center text-sm text-gray-500 dark:border-slate-700 dark:bg-[#172338] dark:text-slate-300">
                <strong className="text-gray-900 dark:text-white">{selectedColleague.name}</strong>{' '}
                has no desk reservations recorded between {formatHumanDate(startDate)} and{' '}
                {formatHumanDate(endDate)}.
              </div>
            ) : (
              <div className="space-y-3">
                {days.map((day) => (
                  <div
                    key={day.date}
                    className="card overflow-hidden dark:border-slate-700/80 dark:bg-[#172338]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200/80 bg-gray-50/90 px-4 py-3 dark:border-slate-700/80 dark:bg-[#1d2c45]">
                      <div className="flex items-center gap-2">
                        <FaCalendarAlt className="h-3.5 w-3.5 text-primary-600 dark:text-sky-400" />
                        <h3 className="text-sm sm:text-base font-extrabold text-gray-900 dark:text-white">
                          {formatHumanDate(day.date)}
                        </h3>
                        {day.date === todayIso && (
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-extrabold text-emerald-800 dark:bg-[#174e3f] dark:text-emerald-100">
                            Today
                          </span>
                        )}
                      </div>
                      <span className="text-xs sm:text-sm font-extrabold tabular-nums text-primary-700 dark:text-sky-300">
                        {day.totalHours} hrs total
                      </span>
                    </div>

                    <ul className="divide-y divide-gray-100 dark:divide-slate-700/60">
                      {day.bookings.map((b) => (
                        <li
                          key={b.id}
                          className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="flex flex-wrap items-center gap-3">
                            {/* Desk Badge */}
                            <span className="inline-flex items-center gap-1.5 rounded-xl bg-primary-600 px-3 py-1.5 text-sm font-extrabold text-white shadow-sm">
                              <FaChair className="h-3.5 w-3.5" />
                              <span>Desk {b.deskId}</span>
                            </span>

                            {/* Hours Pill */}
                            <span className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-gray-50 px-3 py-1.5 text-sm font-extrabold tabular-nums text-gray-900 dark:border-slate-600 dark:bg-[#20314d] dark:text-white">
                              <FaClock className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                              <span>
                                {b.startTime} – {b.endTime}
                              </span>
                              <span className="text-xs font-semibold text-gray-500 dark:text-slate-300">
                                ({b.hours}h)
                              </span>
                            </span>

                            {/* Laboratory & Room */}
                            <div className="flex items-center gap-1.5 text-sm font-bold text-gray-800 dark:text-slate-100">
                              <FaMapMarkerAlt className="h-3.5 w-3.5 shrink-0 text-primary-600 dark:text-sky-400" />
                              <span>{b.laboratoryTitle}</span>
                              {b.roomNumber && (
                                <span className="rounded-md bg-blue-100 px-2 py-0.5 text-xs font-extrabold text-blue-800 dark:bg-blue-950/70 dark:text-sky-200">
                                  Room {b.roomNumber}
                                </span>
                              )}
                            </div>
                          </div>

                          {b.laboratorySlug && (
                            <Link
                              href={`/research/laboratories/${encodeURIComponent(b.laboratorySlug)}?tab=desk-reservations`}
                              className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-xl border border-primary-200 bg-primary-50 px-3 py-1.5 text-xs font-bold text-primary-800 transition-colors hover:bg-primary-100 sm:self-center dark:border-sky-500/40 dark:bg-[#223352] dark:text-sky-200 dark:hover:bg-[#2b4066]"
                            >
                              <span>Open Room Map</span>
                              <FaExternalLinkAlt className="h-2.5 w-2.5" />
                            </Link>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
