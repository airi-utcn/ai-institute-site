'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FaCalendarAlt,
  FaChevronDown,
  FaClock,
  FaExternalLinkAlt,
  FaSearch,
  FaSyncAlt,
  FaTimes,
  FaUsers,
} from 'react-icons/fa';
import { isIsoDate, nowInTimetableTimeZone } from '@/lib/timetable';
import ResearcherAvatar from './ResearcherAvatar';
import {
  TIME_OPTIONS_30M,
  formatHumanDate,
  parseTimeToMinutes,
  resolveHeatmapColor,
} from './deskLogic';

const OCCUPANCY_ENDPOINT = '/api/lab-desk-reservations/occupancy';

export default function InstituteOccupancyView({
  currentLaboratory = '',
  currentRoomNumber = '',
  initialDate = '',
  onJumpToLocalFloorPlan = null,
  onRequireSignIn = null,
}) {
  const bucharestNow = useMemo(() => nowInTimetableTimeZone(), []);
  const fallbackToday = useMemo(() => {
    if (isIsoDate(initialDate)) return initialDate;
    if (isIsoDate(bucharestNow?.date)) return bucharestNow.date;
    return new Date().toISOString().slice(0, 10);
  }, [initialDate, bucharestNow?.date]);

  // Default mode is strictly LIVE as requested
  const [queryMode, setQueryMode] = useState('live'); // 'live' | 'window'
  const [date, setDate] = useState(fallbackToday);
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('17:00');
  const [filterQuery, setFilterQuery] = useState('');
  const [expandedRooms, setExpandedRooms] = useState({});
  const [expandedTimelines, setExpandedTimelines] = useState({});

  const toggleRoomExpanded = useCallback((key) => {
    setExpandedRooms((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  }, []);

  const toggleTimelineExpanded = useCallback((key) => {
    setExpandedTimelines((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  }, []);

  const [payload, setPayload] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const abortRef = useRef(null);
  const hasPayloadRef = useRef(false);
  const onRequireSignInRef = useRef(onRequireSignIn);
  hasPayloadRef.current = Boolean(payload);
  onRequireSignInRef.current = onRequireSignIn;

  const winDate = queryMode === 'window' ? date : '';
  const winStart = queryMode === 'window' ? startTime : '';
  const winEnd = queryMode === 'window' ? endTime : '';

  const timeWindowInvalid = useMemo(() => {
    if (queryMode !== 'window') return false;
    const s = parseTimeToMinutes(winStart);
    const e = parseTimeToMinutes(winEnd);
    return !isIsoDate(winDate) || s < 0 || e <= s;
  }, [queryMode, winDate, winStart, winEnd]);

  const fetchOccupancy = useCallback(
    async ({ silent = false } = {}) => {
      if (queryMode === 'window' && timeWindowInvalid) return;

      if (abortRef.current) {
        abortRef.current.abort();
      }
      const controller = new AbortController();
      abortRef.current = controller;

      if (silent && hasPayloadRef.current) {
        setRefreshing(true);
      } else if (!hasPayloadRef.current) {
        setLoading(true);
      } else {
        setRefreshing(true);
      }
      setError('');

      const params = new URLSearchParams();
      if (queryMode === 'live') {
        params.set('mode', 'live');
      } else {
        params.set('mode', 'window');
        params.set('date', winDate);
        params.set('startTime', winStart);
        params.set('endTime', winEnd);
      }

      try {
        const res = await fetch(`${OCCUPANCY_ENDPOINT}?${params.toString()}`, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          cache: 'no-store',
          credentials: 'same-origin',
          signal: controller.signal,
        });

        if (res.status === 401) {
          onRequireSignInRef.current?.();
          return;
        }

        const data = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(
            data?.error || 'Could not load multi-laboratory occupancy.',
          );
        }

        setPayload(data);
        if (
          queryMode === 'live' &&
          typeof data?.summary?.serverNowDate === 'string' &&
          isIsoDate(data.summary.serverNowDate)
        ) {
          setDate(data.summary.serverNowDate);
        }
      } catch (err) {
        if (err?.name === 'AbortError') return;
        setError(err?.message || 'Could not load multi-laboratory occupancy.');
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [queryMode, winDate, winStart, winEnd, timeWindowInvalid],
  );

  useEffect(() => {
    fetchOccupancy({ silent: false });
    return () => {
      if (abortRef.current) abortRef.current.abort();
    };
  }, [fetchOccupancy]);

  // Auto-refresh Live Now every 30s when tab is visible
  useEffect(() => {
    if (queryMode !== 'live') return undefined;
    const interval = setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) {
        fetchOccupancy({ silent: true });
      }
    }, 30_000);
    return () => clearInterval(interval);
  }, [queryMode, fetchOccupancy]);

  const summary = payload?.summary || null;
  const laboratories = useMemo(
    () => (Array.isArray(payload?.laboratories) ? payload.laboratories : []),
    [payload?.laboratories],
  );

  const filteredLabs = useMemo(() => {
    const raw = filterQuery.trim();
    if (!raw) return laboratories;
    const fold = (s) =>
      String(s || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
    const q = fold(raw);

    return laboratories.filter((lab) => {
      if (
        fold(lab.laboratoryTitle).includes(q) ||
        fold(lab.roomNumber).includes(q) ||
        fold(`room ${lab.roomNumber}`).includes(q)
      ) {
        return true;
      }
      return (lab.occupants || []).some(
        (occ) =>
          fold(occ.bookedBy).includes(q) || fold(occ.deskLabel).includes(q),
      );
    });
  }, [laboratories, filterQuery]);

  const totalScheduledToday = useMemo(
    () =>
      laboratories.reduce(
        (acc, lab) => acc + Number(lab.dayTotalBookings || 0),
        0,
      ),
    [laboratories],
  );

  const handleSwitchToLive = () => {
    if (summary?.serverNowDate && isIsoDate(summary.serverNowDate)) {
      setDate(summary.serverNowDate);
    }
    setQueryMode('live');
  };

  const handleSwitchToTodayWorkday = () => {
    const todayStr =
      (summary?.serverNowDate && isIsoDate(summary.serverNowDate)
        ? summary.serverNowDate
        : null) || fallbackToday;
    setDate(todayStr);
    setStartTime('09:00');
    setEndTime('17:00');
    setQueryMode('window');
  };

  return (
    <div className="space-y-3.5 sm:space-y-5">
      {/* =====================================================================
          TOP CONTROLS CARD: LIVE DEFAULT + DATE / TIME IN / TIME OUT SELECTOR
          ===================================================================== */}
      <div className="card overflow-hidden dark:bg-[#172338] dark:border-slate-700/80">
        <div className="flex flex-col gap-2.5 border-b border-gray-200 bg-gray-50/90 px-3.5 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3 sm:px-4 sm:py-3.5 dark:border-slate-700/80 dark:bg-[#1d2c45]">
          <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-start sm:gap-2.5">
            <h3 className="text-sm sm:text-base font-extrabold tracking-tight text-gray-900 dark:text-white">
              Laboratories Desk Occupancy
            </h3>

            {queryMode === 'live' ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-[11px] sm:text-xs font-extrabold text-emerald-800 dark:border-emerald-500/50 dark:bg-emerald-950/70 dark:text-emerald-200">
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                <span>
                  LIVE NOW
                  {summary?.serverNowTime
                    ? ` · ${summary.serverNowTime}`
                    : ''}
                </span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-300 bg-indigo-50 px-2.5 py-0.5 text-[11px] sm:text-xs font-extrabold text-indigo-800 dark:border-indigo-500/50 dark:bg-indigo-950/70 dark:text-indigo-200">
                <FaClock className="h-3 w-3 shrink-0" />
                <span>
                  {formatHumanDate(date)} · {startTime}–{endTime}
                </span>
              </span>
            )}
          </div>

          <div className="flex w-full items-center gap-1.5 sm:w-auto sm:flex-wrap sm:gap-2">
            <button
              type="button"
              onClick={handleSwitchToLive}
              aria-pressed={queryMode === 'live'}
              className={`inline-flex min-h-[38px] flex-1 sm:min-h-0 sm:flex-initial items-center justify-center gap-1.5 rounded-xl px-2.5 sm:px-3 py-1.5 text-xs font-extrabold transition-all ${
                queryMode === 'live'
                  ? 'bg-emerald-600 text-white shadow-sm ring-2 ring-emerald-400/40'
                  : 'border border-gray-300 bg-white text-gray-700 hover:bg-gray-100 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  queryMode === 'live' ? 'bg-white animate-pulse' : 'bg-emerald-400'
                }`}
              />
              <span className="whitespace-nowrap">Live Now</span>
            </button>

            <button
              type="button"
              onClick={handleSwitchToTodayWorkday}
              aria-pressed={
                queryMode === 'window' &&
                startTime === '09:00' &&
                endTime === '17:00'
              }
              className={`inline-flex min-h-[38px] flex-1 sm:min-h-0 sm:flex-initial items-center justify-center gap-1.5 rounded-xl px-2.5 sm:px-3 py-1.5 text-xs font-extrabold transition-all ${
                queryMode === 'window' &&
                startTime === '09:00' &&
                endTime === '17:00'
                  ? 'bg-primary-600 text-white shadow-sm ring-2 ring-primary-400/40'
                  : 'border border-gray-300 bg-white text-gray-700 hover:bg-gray-100 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <FaCalendarAlt className="h-3 w-3 shrink-0" />
              <span className="whitespace-nowrap">Today 09–17</span>
            </button>

            <button
              type="button"
              onClick={() => fetchOccupancy({ silent: true })}
              title="Refresh occupancy"
              aria-label="Refresh occupancy"
              className="inline-flex min-h-[38px] shrink-0 sm:min-h-0 items-center justify-center gap-1.5 rounded-xl border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-bold text-gray-700 hover:bg-gray-100 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <FaSyncAlt
                className={`h-3 w-3 ${refreshing || loading ? 'animate-spin' : ''}`}
              />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        </div>

        {/* Date + Time In + Time Out + Quick Filter Grid (ergonomic 2-col Time In/Out on phone) */}
        <div className="grid grid-cols-2 gap-2.5 p-3.5 sm:grid-cols-3 sm:gap-3 sm:p-4 lg:grid-cols-[185px_130px_130px_minmax(0,1fr)] lg:items-end">
          <label className="col-span-2 block sm:col-span-1">
            <span className="mb-1 block text-xs font-bold text-gray-700 dark:text-gray-200">
              Date
            </span>
            <input
              type="date"
              value={date}
              onChange={(e) => {
                if (e.target.value) {
                  setDate(e.target.value);
                  setQueryMode('window');
                }
              }}
              className="input py-2 text-base font-semibold"
            />
          </label>

          <label className="col-span-1 block">
            <span className="mb-1 block text-xs font-bold text-gray-700 dark:text-gray-200">
              Time In
            </span>
            <select
              value={startTime}
              onChange={(e) => {
                const nextStart = e.target.value;
                setStartTime(nextStart);
                if (parseTimeToMinutes(endTime) <= parseTimeToMinutes(nextStart)) {
                  const idx = TIME_OPTIONS_30M.indexOf(nextStart);
                  if (idx >= 0 && idx + 1 < TIME_OPTIONS_30M.length) {
                    setEndTime(TIME_OPTIONS_30M[idx + 1]);
                  }
                }
                setQueryMode('window');
              }}
              className="select py-2 text-base font-semibold tabular-nums"
            >
              {TIME_OPTIONS_30M.slice(0, -1).map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>

          <label className="col-span-1 block">
            <span className="mb-1 block text-xs font-bold text-gray-700 dark:text-gray-200">
              Time Out
            </span>
            <select
              value={endTime}
              onChange={(e) => {
                setEndTime(e.target.value);
                setQueryMode('window');
              }}
              className="select py-2 text-base font-semibold tabular-nums"
            >
              {TIME_OPTIONS_30M.slice(1).map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>

          <label className="col-span-2 block sm:col-span-3 lg:col-span-1">
            <span className="mb-1 block text-xs font-bold text-gray-700 dark:text-gray-200">
              Filter Rooms or Colleagues
            </span>
            <div className="relative">
              <FaSearch
                aria-hidden="true"
                className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400"
              />
              <input
                type="text"
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
                placeholder="Search room, lab, or colleague…"
                className="input py-2 pl-9 pr-8 text-base sm:text-sm font-semibold"
              />
              {filterQuery && (
                <button
                  type="button"
                  aria-label="Clear filter"
                  onClick={() => setFilterQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-gray-400 hover:text-gray-700 dark:hover:text-white"
                >
                  <FaTimes className="h-3 w-3" />
                </button>
              )}
            </div>
          </label>
        </div>

        {timeWindowInvalid && (
          <div className="border-t border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-800 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-200">
            Time Out must be later than Time In (08:00–22:00).
          </div>
        )}

        {queryMode === 'live' &&
          summary &&
          summary.withinOperatingHours === false && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-sky-200/80 bg-sky-50/80 px-4 py-2.5 text-xs font-semibold text-sky-900 dark:border-sky-800/50 dark:bg-[#162944] dark:text-sky-200">
              <span>
                Current Bucharest clock ({summary.serverNowTime}) is outside
                08:00–22:00 desk hours
                {totalScheduledToday > 0
                  ? ` (${totalScheduledToday} booking${
                      totalScheduledToday === 1 ? '' : 's'
                    } scheduled today across rooms).`
                  : '.'}
              </span>
              <button
                type="button"
                onClick={handleSwitchToTodayWorkday}
                className="underline font-extrabold hover:text-primary-600 dark:hover:text-white"
              >
                Inspect Today 09:00–17:00 →
              </button>
            </div>
          )}
      </div>

      {/* =====================================================================
          INSTITUTE SUMMARY KPI STRIP
          ===================================================================== */}
      {summary && (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
          <div className="card p-3 sm:p-4 dark:bg-[#172338] dark:border-slate-700/80">
            <span className="block text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              Available Desks
            </span>
            <p className="mt-1 text-lg sm:text-2xl font-extrabold tabular-nums text-gray-900 dark:text-white">
              {summary.totalAvailableDesks}{' '}
              <span className="text-xs sm:text-sm font-bold text-gray-500 dark:text-slate-400">
                / {summary.totalBookableDesks}
              </span>
            </p>
          </div>

          <div className="card p-3 sm:p-4 dark:bg-[#172338] dark:border-slate-700/80">
            <span className="block text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
              Occupied Desks
            </span>
            <p className="mt-1 text-lg sm:text-2xl font-extrabold tabular-nums text-gray-900 dark:text-white">
              {summary.totalOccupiedDesks}{' '}
              <span className="text-xs sm:text-sm font-bold text-gray-500 dark:text-slate-400">
                / {summary.totalBookableDesks} ({summary.occupancyPercent}%)
              </span>
            </p>
          </div>

          <div className="card p-3 sm:p-4 dark:bg-[#172338] dark:border-slate-700/80">
            <span className="block text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wider text-gray-500 dark:text-slate-300">
              Colleagues Present
            </span>
            <p className="mt-1 text-lg sm:text-2xl font-extrabold tabular-nums text-gray-900 dark:text-white">
              {summary.totalUniquePeople}
            </p>
          </div>

          <div className="card p-3 sm:p-4 dark:bg-[#172338] dark:border-slate-700/80">
            <span className="block text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wider text-gray-500 dark:text-slate-300">
              Laboratories
            </span>
            <p className="mt-1 text-lg sm:text-2xl font-extrabold tabular-nums text-gray-900 dark:text-white">
              {summary.totalLaboratories}
            </p>
          </div>
        </div>
      )}

      {/* =====================================================================
          LOADING / ERROR / PER-LABORATORY OCCUPANCY CARDS
          ===================================================================== */}
      {error && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-800 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-200"
          role="alert"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => fetchOccupancy({ silent: false })}
            className="btn-secondary btn-sm inline-flex items-center gap-1.5"
          >
            <FaSyncAlt className="h-3 w-3" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {loading && !payload ? (
        <div className="card p-10 text-center text-sm font-semibold text-gray-500 dark:bg-[#172338] dark:border-slate-700/80 dark:text-slate-300">
          Loading multi-laboratory desk occupancy…
        </div>
      ) : filteredLabs.length === 0 ? (
        <div className="card p-8 text-center text-sm font-semibold text-gray-500 dark:bg-[#172338] dark:border-slate-700/80 dark:text-slate-300">
          {filterQuery
            ? 'No laboratories or colleagues match your filter.'
            : 'No desk-enabled laboratories found.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 sm:gap-4 lg:grid-cols-2 lg:items-start">
          {filteredLabs.map((lab) => {
            const cardKey = lab.roomKey || lab.laboratorySlug;
            const isExpanded = Boolean(expandedRooms[cardKey]);
            const isTimelineExpanded = Boolean(expandedTimelines[cardKey]);
            const normCurRoom = String(currentRoomNumber || '').trim().toLowerCase();
            const normLabRoom = String(lab.roomNumber || '').trim().toLowerCase();
            const isCurrentLab = Boolean(
              (currentLaboratory && lab.laboratorySlug === currentLaboratory) ||
                (normCurRoom && normLabRoom && normCurRoom === normLabRoom),
            );
            const occupants = Array.isArray(lab.occupants) ? lab.occupants : [];
            const slots = Array.isArray(lab.halfHourSlots)
              ? lab.halfHourSlots
              : [];
            const totalDeskHours =
              Math.round(
                slots.reduce((acc, cnt) => acc + Number(cnt || 0) * 0.5, 0) * 10,
              ) / 10;
            const highlightStartMin =
              queryMode === 'window'
                ? parseTimeToMinutes(startTime)
                : parseTimeToMinutes(summary?.serverNowTime || '');
            const highlightEndMin =
              queryMode === 'window'
                ? parseTimeToMinutes(endTime)
                : highlightStartMin >= 0
                ? highlightStartMin + 1
                : -1;

            return (
              <article
                key={cardKey}
                className={`card overflow-hidden dark:bg-[#172338] ${
                  isCurrentLab
                    ? 'ring-2 ring-primary-500/60 dark:border-primary-500/70'
                    : 'dark:border-slate-700/80'
                }`}
              >
                {/* Card Header */}
                <div>
                  <div className="flex items-start justify-between gap-2.5 border-b border-gray-200 bg-gray-50/90 px-3.5 py-3 sm:px-4 sm:py-3.5 dark:border-slate-700/80 dark:bg-[#1d2c45]">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                        {lab.roomNumber && (
                          <span className="badge-primary text-[11px] sm:text-xs font-extrabold">
                            Room {lab.roomNumber}
                          </span>
                        )}
                        {isCurrentLab && (
                          <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-extrabold text-sky-800 dark:bg-sky-950 dark:text-sky-200">
                            Current Room
                          </span>
                        )}
                      </div>
                      <h4 className="mt-1 truncate text-base sm:text-lg font-extrabold text-gray-900 dark:text-white">
                        {lab.laboratoryTitle}
                      </h4>
                    </div>

                    {isCurrentLab && onJumpToLocalFloorPlan ? (
                      <button
                        type="button"
                        onClick={() =>
                          onJumpToLocalFloorPlan({
                            date,
                            startTime:
                              queryMode === 'window' ? startTime : undefined,
                            endTime:
                              queryMode === 'window' ? endTime : undefined,
                          })
                        }
                        className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-xl bg-primary-600 px-2.5 sm:px-3 py-1.5 text-xs font-extrabold text-white shadow-sm transition-colors hover:bg-primary-500"
                      >
                        <span>Floor Plan</span>
                      </button>
                    ) : (
                      <Link
                        href={`/research/laboratories/${encodeURIComponent(
                          lab.laboratorySlug,
                        )}?tab=desk-reservations`}
                        className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-xl border border-primary-300 bg-primary-50 px-2.5 sm:px-3 py-1.5 text-xs font-extrabold text-primary-800 transition-colors hover:bg-primary-100 dark:border-sky-500/40 dark:bg-[#243757] dark:text-sky-100 dark:hover:bg-[#2d456d]"
                      >
                        <span>Open Room</span>
                        <FaExternalLinkAlt className="h-2.5 w-2.5" />
                      </Link>
                    )}
                  </div>

                  {/* Available / Occupied Status Row (matching Desk Reservation Card) */}
                  <div className="space-y-3 p-3.5 sm:p-4">
                    <div className="flex flex-wrap items-center justify-between gap-x-2.5 gap-y-1 text-xs sm:text-sm font-extrabold tabular-nums">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                          <span className="h-2 w-2 sm:h-2.5 sm:w-2.5 shrink-0 rounded-full bg-emerald-500" />
                          <span>
                            Available: {lab.availableDesks} / {lab.bookableDesks}
                          </span>
                        </span>
                        <span className="text-gray-300 dark:text-slate-600">|</span>
                        <span className="inline-flex items-center gap-1.5 text-indigo-700 dark:text-indigo-300">
                          <span className="h-2 w-2 sm:h-2.5 sm:w-2.5 shrink-0 rounded-full bg-indigo-400" />
                          <span>
                            Occupied: {lab.occupiedDesks} / {lab.bookableDesks}
                          </span>
                        </span>
                      </div>
                      <span className="text-xs font-bold text-gray-500 dark:text-slate-300">
                        {lab.occupancyPercent}% full
                      </span>
                    </div>

                    {/* Visual Progress Bar */}
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-emerald-500/20 dark:bg-emerald-950/70">
                      <div
                        className="h-full rounded-full bg-indigo-500 transition-all duration-300"
                        style={{
                          width: `${Math.min(100, Math.max(0, lab.occupancyPercent || 0))}%`,
                        }}
                      />
                    </div>

                    {/* Collapsible 30-Min-to-30-Min Intervals & Color Legend (Hidden by default) */}
                    {slots.length === 28 && (
                      <div className="border-t border-gray-200/80 pt-2.5 dark:border-slate-700/70">
                        <div>
                          <button
                            type="button"
                            aria-expanded={isTimelineExpanded}
                            onClick={() => toggleTimelineExpanded(cardKey)}
                            className="flex min-h-[42px] w-full items-center justify-between gap-2 rounded-xl border border-gray-200/80 bg-gray-50/80 px-3 py-2 text-left transition-colors hover:border-primary-300 hover:bg-gray-100/80 dark:border-slate-700/80 dark:bg-[#131d2f] dark:hover:border-sky-500/40 dark:hover:bg-[#1a2840]"
                          >
                            <span className="flex min-w-0 flex-wrap items-center gap-2">
                              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-gray-700 dark:text-slate-200">
                                <FaClock className="h-3.5 w-3.5 shrink-0 text-primary-500 dark:text-sky-400" />
                                <span>30-Min Intervals &amp; Legend</span>
                              </span>
                              <span className="rounded-full bg-gray-200/80 px-2 py-0.5 text-[11px] font-bold tabular-nums text-gray-700 dark:bg-slate-800 dark:text-slate-300">
                                {totalDeskHours} hrs
                              </span>
                            </span>

                            <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-bold text-primary-600 dark:text-sky-400">
                              <span>{isTimelineExpanded ? 'Hide' : 'Details'}</span>
                              <FaChevronDown
                                className={`h-3 w-3 transition-transform duration-200 ${
                                  isTimelineExpanded ? 'rotate-180' : ''
                                }`}
                              />
                            </span>
                          </button>

                          {isTimelineExpanded && (
                            <div className="mt-2.5 space-y-2.5 rounded-xl border border-gray-200/80 bg-gray-50/60 p-2.5 sm:p-3 dark:border-slate-700/80 dark:bg-[#131d2f]/90">
                              {/* Summary Stats + 3-Stop Color Legend */}
                              <div className="space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] sm:text-xs font-bold">
                                  <span className="text-gray-600 dark:text-slate-300">
                                    Peak Load:{' '}
                                    <strong className="tabular-nums text-gray-900 dark:text-white">
                                      {lab.dayPeakOccupiedDesks} / {lab.bookableDesks} desks
                                    </strong>
                                  </span>
                                  <span className="text-gray-600 dark:text-slate-300">
                                    Desk-Hours:{' '}
                                    <strong className="tabular-nums text-gray-900 dark:text-white">
                                      {totalDeskHours} hrs booked
                                    </strong>
                                  </span>
                                </div>

                                <div className="grid grid-cols-3 gap-1.5 text-center text-[11px] font-extrabold">
                                  <div
                                    style={{ backgroundColor: '#0b9e56', color: '#ffffff' }}
                                    className="rounded-lg py-1"
                                  >
                                    0 Free
                                  </div>
                                  <div
                                    style={{ backgroundColor: '#d97706', color: '#ffffff' }}
                                    className="rounded-lg py-1"
                                  >
                                    ~50% Mid
                                  </div>
                                  <div
                                    style={{ backgroundColor: '#b91c1c', color: '#ffffff' }}
                                    className="rounded-lg py-1"
                                  >
                                    100% Full
                                  </div>
                                </div>
                              </div>

                              {/* 28 Half-Hour Intervals (08:00 to 21:30): 4 cols on phone, 7 cols on sm+ */}
                              <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-7">
                                {slots.map((cnt, idx) => {
                                  const palette = resolveHeatmapColor(
                                    cnt,
                                    lab.bookableDesks || 12,
                                  );
                                  const slotStartMin = 8 * 60 + idx * 30;
                                  const slotEndMin = slotStartMin + 30;
                                  const slotStartStr = `${String(
                                    Math.floor(slotStartMin / 60),
                                  ).padStart(2, '0')}:${String(
                                    slotStartMin % 60,
                                  ).padStart(2, '0')}`;
                                  const slotEndStr = `${String(
                                    Math.floor(slotEndMin / 60),
                                  ).padStart(2, '0')}:${String(
                                    slotEndMin % 60,
                                  ).padStart(2, '0')}`;
                                  const isHighlighted =
                                    highlightStartMin >= 0 &&
                                    highlightEndMin > highlightStartMin &&
                                    slotStartMin < highlightEndMin &&
                                    slotEndMin > highlightStartMin;

                                  return (
                                    <button
                                      key={idx}
                                      type="button"
                                      onClick={() => {
                                        setStartTime(slotStartStr);
                                        setEndTime(slotEndStr);
                                        setQueryMode('window');
                                      }}
                                      title={`Inspect ${slotStartStr}–${slotEndStr} (${cnt} / ${lab.bookableDesks} desks occupied)`}
                                      className={`overflow-hidden rounded-lg border text-center transition-transform hover:scale-[1.03] ${
                                        isHighlighted
                                          ? 'border-primary-500 ring-1 ring-primary-500/50 dark:border-sky-400 dark:ring-sky-400/60'
                                          : 'border-gray-200 dark:border-slate-700'
                                      }`}
                                    >
                                      <div
                                        className={`py-0.5 text-[10.5px] sm:text-[11px] font-extrabold tabular-nums ${
                                          isHighlighted
                                            ? 'bg-primary-100 text-primary-900 dark:bg-sky-900/80 dark:text-sky-100'
                                            : 'bg-gray-100 text-gray-800 dark:bg-[#223352] dark:text-slate-100'
                                        }`}
                                      >
                                        {slotStartStr}
                                      </div>
                                      <div
                                        style={{
                                          backgroundColor: palette.bg,
                                          color: palette.fg,
                                        }}
                                        className="py-1 text-xs sm:text-sm font-extrabold tabular-nums"
                                      >
                                        {cnt}
                                      </div>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Collapsible Occupants Section (Hidden by default; click to expand) */}
                    <div className="border-t border-gray-200/80 pt-2.5 dark:border-slate-700/70">
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        onClick={() => toggleRoomExpanded(cardKey)}
                        className="flex min-h-[42px] w-full items-center justify-between gap-2 rounded-xl border border-gray-200/80 bg-gray-50/80 px-3 py-2 text-left transition-colors hover:border-primary-300 hover:bg-gray-100/80 dark:border-slate-700/80 dark:bg-[#131d2f] dark:hover:border-sky-500/40 dark:hover:bg-[#1a2840]"
                      >
                        <span className="flex min-w-0 flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-gray-700 dark:text-slate-200">
                            <FaUsers className="h-3.5 w-3.5 shrink-0 text-primary-500 dark:text-sky-400" />
                            <span>
                              {queryMode === 'live'
                                ? `In Room Now (${occupants.length})`
                                : `Reserved in Window (${occupants.length})`}
                            </span>
                          </span>

                          {lab.maintenanceDesks > 0 && (
                            <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                              {lab.maintenanceDesks} maintenance
                            </span>
                          )}
                        </span>

                        <span className="flex shrink-0 items-center gap-2">
                          {!isExpanded && occupants.length > 0 && (
                            <span className="hidden sm:flex items-center -space-x-1.5">
                              {occupants.slice(0, 3).map((occ) => (
                                <span
                                  key={occ.id}
                                  className="inline-flex rounded-full ring-2 ring-white dark:ring-[#131d2f]"
                                >
                                  <ResearcherAvatar
                                    name={occ.bookedBy}
                                    avatarUrl={occ.avatarUrl}
                                    size="xs"
                                  />
                                </span>
                              ))}
                              {occupants.length > 3 && (
                                <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-slate-200 px-1 text-[10px] font-extrabold text-slate-700 ring-2 ring-white dark:bg-slate-700 dark:text-slate-100 dark:ring-[#131d2f]">
                                  +{occupants.length - 3}
                                </span>
                              )}
                            </span>
                          )}

                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-primary-600 dark:text-sky-400">
                            <span>{isExpanded ? 'Hide' : 'Details'}</span>
                            <FaChevronDown
                              className={`h-3 w-3 transition-transform duration-200 ${
                                isExpanded ? 'rotate-180' : ''
                              }`}
                            />
                          </span>
                        </span>
                      </button>

                      {isExpanded && (
                        <div className="mt-2.5">
                          {occupants.length === 0 ? (
                            <p className="rounded-xl border border-dashed border-gray-200 px-3 py-3 text-center text-xs font-semibold text-gray-500 dark:border-slate-700 dark:text-slate-400">
                              {queryMode === 'live'
                                ? lab.dayTotalBookings > 0
                                  ? `No active desks at this exact minute (${lab.dayTotalBookings} booking${
                                      lab.dayTotalBookings === 1 ? '' : 's'
                                    } scheduled today).`
                                  : 'All desks are currently free.'
                                : 'All desks are available in this time window.'}
                            </p>
                          ) : (
                            <div className="max-h-60 space-y-1.5 overflow-y-auto overscroll-contain pr-0.5 sm:pr-1">
                              {occupants.map((occ) => (
                                <div
                                  key={occ.id}
                                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-200/80 bg-gray-50/80 px-2.5 py-2 text-xs sm:flex-nowrap dark:border-slate-700/80 dark:bg-[#131d2f]"
                                >
                                  <div className="flex min-w-0 flex-1 items-center gap-2">
                                    <ResearcherAvatar
                                      name={occ.bookedBy}
                                      avatarUrl={occ.avatarUrl}
                                      size="sm"
                                    />
                                    <span className="truncate font-bold text-gray-900 dark:text-white">
                                      {occ.bookedBy}
                                    </span>
                                  </div>

                                  <div className="flex shrink-0 items-center gap-1.5">
                                    <span className="rounded-md bg-primary-600 px-2 py-0.5 text-[11px] font-extrabold text-white">
                                      <span className="hidden sm:inline">Desk </span>
                                      {occ.deskLabel || occ.deskId}
                                    </span>
                                    <span className="rounded-md bg-gray-200/80 px-2 py-0.5 text-[11px] sm:text-xs font-bold tabular-nums text-gray-800 dark:bg-slate-800 dark:text-slate-200">
                                      {occ.startTime}–{occ.endTime}
                                    </span>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
