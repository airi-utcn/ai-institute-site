'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  FaArrowLeft,
  FaArrowRight,
  FaCalendarAlt,
  FaChair,
  FaClock,
  FaMapMarkerAlt,
  FaUsers,
} from 'react-icons/fa';
import ResearcherAvatar from './ResearcherAvatar';
import {
  computeQuickDatePreset,
  formatHumanDate,
  isIsoDateStr,
} from './deskLogic';

const PRESET_OPTIONS = [
  { id: 'today', label: 'Today' },
  { id: 'next-7', label: 'Next 7 Days' },
  { id: 'this-month', label: 'This Month' },
];

export default function ColleagueFinderView({
  currentLaboratory = '',
  currentRoomNumber = '',
  todayDate = '',
  query = '',
  searchNonce = 0,
  onBackToFloorPlan,
  onSelectLocalBooking,
  onRequireSignIn,
}) {
  const todayIso = useMemo(
    () =>
      isIsoDateStr(todayDate)
        ? todayDate
        : new Date().toISOString().slice(0, 10),
    [todayDate],
  );

  const defaultRange = useMemo(
    () => computeQuickDatePreset('next-7', todayIso),
    [todayIso],
  );

  const [activePreset, setActivePreset] = useState('next-7');
  const [startDate, setStartDate] = useState(defaultRange.startDate);
  const [endDate, setEndDate] = useState(defaultRange.endDate);
  const [selectedPersonKey, setSelectedPersonKey] = useState('');

  const [loading, setLoading] = useState(true);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [error, setError] = useState('');
  const [payload, setPayload] = useState(null);

  const onRequireSignInRef = useRef(onRequireSignIn);
  onRequireSignInRef.current = onRequireSignIn;

  // Reset explicit person pill selection whenever the user submits a new text query
  useEffect(() => {
    setSelectedPersonKey('');
  }, [query, searchNonce]);

  const rangeInvalid =
    !isIsoDateStr(startDate) || !isIsoDateStr(endDate) || endDate < startDate;

  useEffect(() => {
    if (rangeInvalid) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setError('');

    const params = new URLSearchParams({
      startDate,
      endDate,
    });
    if (currentLaboratory) params.set('laboratory', currentLaboratory);
    if (query) params.set('q', query);
    if (selectedPersonKey) params.set('personKey', selectedPersonKey);

    fetch(`/api/lab-desk-reservations/colleague-search?${params.toString()}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (res) => {
        if (res.status === 401) {
          onRequireSignInRef.current?.();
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
        setHasLoadedOnce(true);
        setLoading(false);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(err?.message || 'Could not load colleague schedule.');
        setLoading(false);
      });

    return () => controller.abort();
  }, [currentLaboratory, query, searchNonce, startDate, endDate, selectedPersonKey, rangeInvalid]);

  const handleApplyPreset = (presetId) => {
    const next = computeQuickDatePreset(presetId, todayIso);
    setActivePreset(presetId);
    setStartDate(next.startDate);
    setEndDate(next.endDate);
  };

  const matches = Array.isArray(payload?.matches) ? payload.matches : [];
  const selectedColleague = payload?.selectedColleague || null;
  const days = Array.isArray(payload?.days) ? payload.days : [];

  const isSameLabOrRoom = (booking) => {
    if (!booking) return false;
    if (
      currentLaboratory &&
      booking.laboratorySlug &&
      booking.laboratorySlug === currentLaboratory
    ) {
      return true;
    }
    if (
      currentRoomNumber &&
      booking.roomNumber &&
      booking.roomNumber.trim().toLowerCase() ===
        currentRoomNumber.trim().toLowerCase()
    ) {
      return true;
    }
    return false;
  };

  return (
    <section className="card overflow-hidden dark:border-slate-700/80 dark:bg-[#172338]">
      {/* Header + Quick Date Presets + Date In / Date Out */}
      <div className="border-b border-gray-200/80 bg-gray-50/70 p-4 sm:p-5 dark:border-slate-700/80 dark:bg-[#1b2942]">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h3 className="text-base sm:text-lg font-extrabold tracking-tight text-gray-900 dark:text-white">
                Colleague Desk &amp; Presence Schedule
              </h3>
              {onBackToFloorPlan && (
                <button
                  type="button"
                  onClick={onBackToFloorPlan}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-2.5 py-1 text-xs font-bold text-gray-700 transition-colors hover:bg-gray-100 dark:border-slate-600 dark:bg-[#223352] dark:text-sky-200 dark:hover:bg-slate-700"
                >
                  <FaArrowLeft className="h-2.5 w-2.5" />
                  <span>Back to Floor Plan</span>
                </button>
              )}
            </div>
            <p className="mt-0.5 text-xs sm:text-sm text-gray-500 dark:text-slate-300">
              See which days, desk, and hours your colleague reserved in{' '}
              {currentRoomNumber ? `Room ${currentRoomNumber}` : 'this room'}.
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
                  className={`rounded-lg border px-3.5 py-1.5 text-xs font-bold transition-colors ${
                    active
                      ? 'border-primary-600 bg-primary-600 text-white dark:border-primary-500 dark:bg-primary-600'
                      : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-100 dark:border-slate-600 dark:bg-[#20314d] dark:text-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Date In & Date Out Pickers */}
        <div className="mt-4 grid grid-cols-1 gap-3 border-t border-gray-200/70 pt-4 sm:grid-cols-2 lg:grid-cols-[190px_190px_minmax(0,1fr)] lg:items-end dark:border-slate-700/70">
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
              className="input py-2 text-sm sm:text-base font-semibold"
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
              className="input py-2 text-sm sm:text-base font-semibold"
            />
          </label>

          {/* Matching Colleagues Pills */}
          {matches.length > 0 && (
            <div className="sm:col-span-2 lg:col-span-1">
              <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400">
                {query
                  ? `Matching Colleagues in ${currentRoomNumber ? `Room ${currentRoomNumber}` : 'This Room'} (${matches.length})`
                  : `Colleagues Booked in ${currentRoomNumber ? `Room ${currentRoomNumber}` : 'This Room'} (${matches.length})`}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {matches.map((person) => {
                  const isSelected =
                    selectedColleague?.personKey === person.personKey;
                  return (
                    <button
                      key={person.personKey}
                      type="button"
                      onClick={() => setSelectedPersonKey(person.personKey)}
                      className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-bold transition-colors ${
                        isSelected
                          ? 'border-primary-600 bg-primary-600 text-white shadow-sm dark:border-sky-400 dark:bg-primary-600'
                          : 'border-gray-200 bg-white text-gray-800 hover:bg-gray-100 dark:border-slate-600 dark:bg-[#20314d] dark:text-slate-100 dark:hover:bg-slate-700'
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
        </div>

        {rangeInvalid && (
          <p
            className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-200"
            role="alert"
          >
            Date Out must be on or after Date In.
          </p>
        )}
      </div>

      {/* Body (Stale-while-revalidate opacity transition prevents panel flash when changing dates) */}
      <div
        className={`space-y-4 p-4 sm:p-5 transition-opacity duration-150 ${
          loading && hasLoadedOnce ? 'opacity-70' : 'opacity-100'
        }`}
      >
        {error && (
          <div
            className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-800 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-200"
            role="alert"
          >
            {error}
          </div>
        )}

        {loading && !hasLoadedOnce ? (
          <div
            className="py-10 text-center text-sm font-medium text-gray-500 dark:text-slate-300"
            role="status"
          >
            Searching colleague desk schedules…
          </div>
        ) : !query && !selectedColleague ? (
          <div className="rounded-2xl border border-dashed border-gray-200 p-8 text-center dark:border-slate-700 dark:bg-[#1b2942]/50">
            <FaUsers className="mx-auto mb-3 h-7 w-7 text-primary-500 dark:text-sky-400" />
            <h4 className="text-sm sm:text-base font-extrabold text-gray-900 dark:text-white">
              {matches.length > 0
                ? 'Select a colleague above or type a name / email in the search bar'
                : `No desk reservations recorded in ${
                    currentRoomNumber ? `Room ${currentRoomNumber}` : 'this room'
                  } for this date range`}
            </h4>
            <p className="mt-1 text-xs sm:text-sm text-gray-500 dark:text-slate-300">
              Showing bookings strictly in{' '}
              {currentRoomNumber ? `Room ${currentRoomNumber}` : 'this room'} from{' '}
              {formatHumanDate(startDate)} to {formatHumanDate(endDate)}.
            </p>
          </div>
        ) : !selectedColleague ? (
          <div className="rounded-2xl border border-dashed border-gray-200 p-8 text-center dark:border-slate-700 dark:bg-[#1b2942]/50">
            <h4 className="text-sm sm:text-base font-extrabold text-gray-900 dark:text-white">
              No reservations found for “{query}” in{' '}
              {currentRoomNumber ? `Room ${currentRoomNumber}` : 'this room'}
            </h4>
            <p className="mt-1 text-xs sm:text-sm text-gray-500 dark:text-slate-300">
              No matching colleague has a desk booked in{' '}
              {currentRoomNumber ? `Room ${currentRoomNumber}` : 'this room'} between{' '}
              {formatHumanDate(startDate)} and {formatHumanDate(endDate)}.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Selected Colleague Banner */}
            <div className="rounded-2xl border border-gray-200/80 bg-gray-50/80 p-4 dark:border-slate-700/80 dark:bg-[#1d2c45]">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3.5">
                  <ResearcherAvatar
                    name={selectedColleague.name}
                    avatarUrl={selectedColleague.avatarUrl}
                    size="lg"
                    mine={selectedColleague.isViewer}
                  />
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-base sm:text-lg font-extrabold text-gray-900 dark:text-white">
                        {selectedColleague.name}
                      </h4>
                      {selectedColleague.title && (
                        <span className="rounded-full bg-gray-200/80 px-2.5 py-0.5 text-xs font-semibold text-gray-700 dark:bg-[#243656] dark:text-slate-200">
                          {selectedColleague.title}
                        </span>
                      )}
                    </div>
                    <p className="text-xs sm:text-sm text-gray-500 dark:text-slate-300">
                      {formatHumanDate(startDate)} – {formatHumanDate(endDate)}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 text-xs sm:text-sm">
                  <div className="rounded-xl border border-gray-200 bg-white px-3.5 py-2 dark:border-slate-600 dark:bg-[#20314d]">
                    <span className="block text-[11px] font-bold uppercase text-gray-500 dark:text-slate-400">
                      Active Days
                    </span>
                    <span className="text-base font-extrabold tabular-nums text-gray-900 dark:text-white">
                      {selectedColleague.activeDays} day
                      {selectedColleague.activeDays === 1 ? '' : 's'}
                    </span>
                  </div>
                  <div className="rounded-xl border border-gray-200 bg-white px-3.5 py-2 dark:border-slate-600 dark:bg-[#20314d]">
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

            {/* Day-by-Day Schedule List */}
            {days.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-gray-200 p-8 text-center text-sm text-gray-500 dark:border-slate-700 dark:bg-[#1b2942]/40 dark:text-slate-300">
                <strong className="text-gray-900 dark:text-white">
                  {selectedColleague.name}
                </strong>{' '}
                has no desk reservations recorded between{' '}
                {formatHumanDate(startDate)} and {formatHumanDate(endDate)}.
              </div>
            ) : (
              <div className="space-y-3">
                {days.map((day) => (
                  <div
                    key={day.date}
                    className="overflow-hidden rounded-2xl border border-gray-200 bg-white dark:border-slate-700/80 dark:bg-[#1b2942]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200/80 bg-gray-50/90 px-4 py-2.5 dark:border-slate-700/80 dark:bg-[#1d2c45]">
                      <div className="flex items-center gap-2">
                        <FaCalendarAlt className="h-3.5 w-3.5 text-primary-600 dark:text-sky-400" />
                        <h5 className="text-sm sm:text-[15px] font-extrabold text-gray-900 dark:text-white">
                          {formatHumanDate(day.date)}
                        </h5>
                        {day.date === todayIso && (
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-extrabold text-emerald-800 dark:bg-[#174e3f] dark:text-emerald-100">
                            Today
                          </span>
                        )}
                      </div>
                      <span className="text-xs sm:text-sm font-extrabold tabular-nums text-primary-700 dark:text-sky-300">
                        {day.totalHours} hrs
                      </span>
                    </div>

                    <ul className="divide-y divide-gray-100 dark:divide-slate-700/60">
                      {day.bookings.map((b) => {
                        const localRoom = isSameLabOrRoom(b);
                        return (
                          <li
                            key={b.id}
                            className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="flex flex-wrap items-center gap-2.5">
                              <span className="inline-flex items-center gap-1.5 rounded-xl bg-primary-600 px-3 py-1.5 text-xs sm:text-sm font-extrabold text-white shadow-sm">
                                <FaChair className="h-3 w-3" />
                                <span>Desk {b.deskId}</span>
                              </span>

                              <span className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-gray-50 px-3 py-1.5 text-xs sm:text-sm font-extrabold tabular-nums text-gray-900 dark:border-slate-600 dark:bg-[#20314d] dark:text-white">
                                <FaClock className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                                <span>
                                  {b.startTime} – {b.endTime}
                                </span>
                                <span className="text-xs font-semibold text-gray-500 dark:text-slate-300">
                                  ({b.hours}h)
                                </span>
                              </span>

                              <div className="flex items-center gap-1.5 text-xs sm:text-sm font-bold text-gray-800 dark:text-slate-100">
                                <FaMapMarkerAlt className="h-3.5 w-3.5 shrink-0 text-primary-600 dark:text-sky-400" />
                                <span>{b.laboratoryTitle}</span>
                                {b.roomNumber && (
                                  <span className="rounded-md bg-blue-100 px-2 py-0.5 text-xs font-extrabold text-blue-800 dark:bg-blue-950/70 dark:text-sky-200">
                                    Room {b.roomNumber}
                                  </span>
                                )}
                              </div>
                            </div>

                            {localRoom && onSelectLocalBooking ? (
                              <button
                                type="button"
                                onClick={() => onSelectLocalBooking(b)}
                                className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-xl border border-primary-300 bg-primary-50 px-3 py-1.5 text-xs font-bold text-primary-800 transition-colors hover:bg-primary-100 sm:self-center dark:border-sky-500/45 dark:bg-[#254073] dark:text-sky-100 dark:hover:bg-[#2d4e8a]"
                              >
                                <span>View on Floor Plan</span>
                                <FaArrowRight className="h-2.5 w-2.5" />
                              </button>
                            ) : (
                              b.laboratorySlug && (
                                <Link
                                  href={`/research/laboratories/${encodeURIComponent(b.laboratorySlug)}?tab=desk-reservations`}
                                  className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-xl border border-gray-300 bg-white px-3 py-1.5 text-xs font-bold text-gray-800 transition-colors hover:bg-gray-100 sm:self-center dark:border-slate-600 dark:bg-[#223352] dark:text-sky-200 dark:hover:bg-[#2b4066]"
                                >
                                  <span>
                                    Go to{' '}
                                    {b.roomNumber
                                      ? `Room ${b.roomNumber}`
                                      : b.laboratoryTitle}
                                  </span>
                                  <FaArrowRight className="h-2.5 w-2.5" />
                                </Link>
                              )
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
