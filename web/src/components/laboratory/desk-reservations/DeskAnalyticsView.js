'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  FaUsers,
  FaClock,
  FaCalendarCheck,
  FaChair,
  FaArrowRight,
  FaChevronDown,
  FaChevronUp,
  FaFileExcel,
  FaLayerGroup,
} from 'react-icons/fa';
import ResearcherAvatar from './ResearcherAvatar';
import { MinimalDoorGlyph } from './SpatialFloorPlan';
import { CalendarCancelIcon } from './SmartCancelModal';
import { downloadBestWindowsExcel } from './excelExport';
import {
  GRID_COLS,
  GRID_ROWS,
  OPENING_MIN,
  CLOSING_MIN,
  adaptServerAnalyticsPayload,
  buildPeopleDirectoryMap,
  collectAnalyticsPeopleList,
  computeDeskScheduleAnalytics,
  computeQuickDatePreset,
  computeRangeRecommendations,
  computeResearcherAnalytics,
  enumerateIsoDateRange,
  formatHumanDate,
  isIsoDateStr,
  normalizeEntrance,
  normalizeReservation,
} from './deskLogic';

const WINDOW_HOUR_OPTIONS = [1, 2, 3, 4, 5, 6, 8, 10, 12];

const QUICK_PRESETS = [
  { id: 'today', label: 'Today' },
  { id: 'next-7', label: 'Next 7 Days' },
  { id: 'this-month', label: 'This Month' },
];

/**
 * Loads analytics across [startDate, endDate] from GET /api/lab-desk-reservations/analytics
 * (with automatic fallback to batched per-day schedule queries if needed).
 */
async function loadRangeAnalyticsPayload({
  laboratory,
  startDate,
  endDate,
  windowHours,
  personKey,
  isAdmin,
  dates,
  signal,
}) {
  const analyticsParams = new URLSearchParams({
    laboratory,
    startDate,
    endDate,
    windowHours: String(windowHours),
  });
  if (isAdmin && personKey) {
    analyticsParams.set('personKey', personKey);
  }

  const res1 = await fetch(`/api/lab-desk-reservations/analytics?${analyticsParams}`, {
    cache: 'no-store',
    signal,
  });
  if (res1.status === 401) {
    const err = new Error('Unauthorized');
    err.status = 401;
    throw err;
  }
  if (res1.ok) {
    const data1 = await res1.json().catch(() => null);
    if (
      data1 &&
      typeof data1 === 'object' &&
      Array.isArray(data1.days) &&
      ('selectedPerson' in data1 ||
        'bestOverallDay' in data1 ||
        'canManageDesks' in data1 ||
        data1.days.some((d) => Array.isArray(d?.slotCounts) || 'uniqueColleagues' in (d || {})))
    ) {
      return { mode: 'server', serverPayload: data1 };
    }
    if (Array.isArray(data1?.reservations)) {
      return {
        mode: 'raw',
        rawReservations: data1.reservations,
        rawPeople: Array.isArray(data1?.people) ? data1.people : [],
      };
    }
  }

  const allRaw = [];
  const allPeople = [];
  const batchSize = 6;
  for (let i = 0; i < dates.length; i += batchSize) {
    const slice = dates.slice(i, i + batchSize);
    const batch = await Promise.all(
      slice.map(async (d) => {
        const q = new URLSearchParams({ laboratory, date: d });
        const r = await fetch(`/api/lab-desk-reservations?${q}`, {
          cache: 'no-store',
          signal,
        });
        if (r.status === 401) {
          const err = new Error('Unauthorized');
          err.status = 401;
          throw err;
        }
        if (!r.ok) return { date: d, reservations: [] };
        const json = await r.json().catch(() => null);
        if (Array.isArray(json?.people)) allPeople.push(...json.people);
        return {
          date: d,
          reservations: Array.isArray(json?.reservations) ? json.reservations : [],
        };
      }),
    );
    for (const entry of batch) {
      for (const r of entry.reservations) {
        allRaw.push({ ...r, date: r?.date || entry.date });
      }
    }
  }

  return { mode: 'raw', rawReservations: allRaw, rawPeople: allPeople };
}

function RankBadge({ rank }) {
  if (rank === 1) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-xs font-extrabold text-emerald-800 dark:border-emerald-400/50 dark:bg-[#174e3f] dark:text-emerald-100">
        #1 Best
      </span>
    );
  }
  if (rank === 2) {
    return (
      <span className="inline-flex shrink-0 items-center rounded-full border border-primary-200 bg-primary-50 px-2.5 py-0.5 text-xs font-bold text-primary-800 dark:border-sky-400/40 dark:bg-[#254073] dark:text-sky-100">
        #2 Option
      </span>
    );
  }
  return (
    <span className="inline-flex shrink-0 items-center rounded-full border border-gray-200 bg-gray-100 px-2.5 py-0.5 text-xs font-bold text-gray-700 dark:border-slate-600 dark:bg-[#27364f] dark:text-slate-200">
      #{rank} Option
    </span>
  );
}

function ExpandedWindowPeoplePanel({ persons = [], windowStartTime, windowEndTime }) {
  return (
    <div className="rounded-xl border border-gray-200/90 bg-gray-50/90 p-3 dark:border-slate-600/80 dark:bg-[#152034]">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-slate-300">
        <span>
          Researchers in {windowStartTime} – {windowEndTime} ({persons.length})
        </span>
        <span>Desk &amp; Exact Booking Time In – Time Out</span>
      </div>

      <div className="divide-y divide-gray-200/70 dark:divide-slate-700/70">
        {persons.map((person) => (
          <div
            key={person.key}
            className="flex flex-col gap-2 py-2.5 first:pt-1 last:pb-1 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <ResearcherAvatar
                name={person.name}
                avatarUrl={person.avatarUrl}
                size="sm"
                mine={person.mine}
              />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-bold text-gray-900 dark:text-white">
                    {person.name}
                  </span>
                  {person.mine && (
                    <span className="rounded-full bg-primary-100 px-1.5 py-px text-[10px] font-extrabold text-primary-800 dark:border dark:border-sky-400/40 dark:bg-sky-950/80 dark:text-sky-200">
                      You
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
              {person.slots.map((slot, idx) => (
                <span
                  key={`${person.key}-${idx}-${slot.startTime}`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs font-bold tabular-nums text-gray-800 shadow-sm dark:border-slate-600 dark:bg-[#223352] dark:text-slate-100"
                >
                  {slot.deskId && (
                    <span className="rounded bg-primary-700 px-1.5 py-0.5 text-[11px] font-extrabold text-white dark:bg-primary-600">
                      {slot.deskId}
                    </span>
                  )}
                  <span>
                    {slot.startTime} – {slot.endTime}
                  </span>
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function WindowOptionRow({
  dayDate,
  win,
  isPeopleExpanded,
  onTogglePeopleExpand,
  otherCount = 0,
  isOtherOptionsOpen = false,
  onToggleOtherOptions,
  onJumpToBooking,
}) {
  const persons = Array.isArray(win.persons) ? win.persons : [];

  return (
    <div
      className={`px-4 py-3 transition-colors ${
        win.rank === 1
          ? 'bg-emerald-50/30 dark:bg-[#1a2b46]'
          : 'bg-white dark:bg-[#16233a]'
      }`}
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        {/* Left: Rank + Time Window + Person Count + Avatars & Names */}
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <RankBadge rank={win.rank} />

          <span className="text-sm sm:text-[15px] font-extrabold tabular-nums text-gray-900 dark:text-white">
            {win.startTime} – {win.endTime}
          </span>

          <span className="inline-flex items-center gap-1.5 rounded-lg bg-primary-50 px-2.5 py-1 text-xs font-extrabold text-primary-800 dark:bg-[#254073] dark:text-sky-100">
            <FaUsers className="h-3 w-3 text-primary-600 dark:text-sky-300" />
            <span>
              {win.personsCount} {win.personsCount === 1 ? 'person' : 'persons'}
            </span>
            <span className="text-[11px] font-semibold opacity-80">
              ({win.overlapHours}h)
            </span>
          </span>

          {/* People avatars + names */}
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex shrink-0 items-center -space-x-1.5">
              {persons.slice(0, 5).map((p) => (
                <ResearcherAvatar
                  key={p.key}
                  name={p.name}
                  avatarUrl={p.avatarUrl}
                  size="xs"
                  mine={p.mine}
                />
              ))}
              {persons.length > 5 && (
                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-gray-200 text-[9.5px] font-extrabold text-gray-700 dark:bg-slate-700 dark:text-slate-200">
                  +{persons.length - 5}
                </span>
              )}
            </div>
            <p className="line-clamp-1 text-xs sm:text-[13px] font-semibold text-gray-800 dark:text-slate-100">
              {persons.map((p) => p.name).join(', ')}
            </p>
          </div>
        </div>

        {/* Right: Extend (per-option people/desk times), Other options (on #1 row), and Book */}
        <div className="flex flex-wrap items-center gap-2 lg:shrink-0 lg:justify-end">
          <button
            type="button"
            onClick={onTogglePeopleExpand}
            aria-expanded={isPeopleExpanded}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-bold text-gray-700 transition-colors hover:bg-gray-100 dark:border-slate-600 dark:bg-[#223352] dark:text-slate-100 dark:hover:bg-slate-700"
          >
            <span>{isPeopleExpanded ? 'Hide times' : 'Extend'}</span>
            {isPeopleExpanded ? (
              <FaChevronUp className="h-2.5 w-2.5" />
            ) : (
              <FaChevronDown className="h-2.5 w-2.5" />
            )}
          </button>

          {win.rank === 1 && otherCount > 0 && onToggleOtherOptions && (
            <button
              type="button"
              onClick={onToggleOtherOptions}
              aria-expanded={isOtherOptionsOpen}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition-colors ${
                isOtherOptionsOpen
                  ? 'border-primary-400 bg-primary-50 text-primary-800 dark:border-sky-400/70 dark:bg-[#254073] dark:text-sky-100'
                  : 'border-gray-300 bg-gray-50 text-gray-700 hover:bg-gray-100 dark:border-slate-600 dark:bg-[#1e2e4a] dark:text-sky-200 dark:hover:bg-slate-700'
              }`}
            >
              <span>
                {isOtherOptionsOpen ? 'Hide other options' : 'Other options'}
              </span>
              {isOtherOptionsOpen ? (
                <FaChevronUp className="h-2.5 w-2.5" />
              ) : (
                <FaChevronDown className="h-2.5 w-2.5" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              onJumpToBooking({
                date: dayDate,
                startTime: win.startTime,
                endTime: win.endTime,
              })
            }
            className="inline-flex items-center gap-1 rounded-lg bg-primary-600 px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-primary-700"
          >
            <span>Book</span>
            <FaArrowRight className="h-2.5 w-2.5" />
          </button>
        </div>
      </div>

      {isPeopleExpanded && (
        <div className="mt-3">
          <ExpandedWindowPeoplePanel
            persons={persons}
            windowStartTime={win.startTime}
            windowEndTime={win.endTime}
          />
        </div>
      )}
    </div>
  );
}

function BestPresenceWindowsBoard({
  days = [],
  bestOverall = null,
  windowHours,
  roomLabel = '',
  startDate = '',
  endDate = '',
  onJumpToBooking,
}) {
  const [expandedPeopleKeys, setExpandedPeopleKeys] = useState(() => new Set());
  const [expandedDayOtherKeys, setExpandedDayOtherKeys] = useState(() => new Set());
  const [activeDaysOnly, setActiveDaysOnly] = useState(false);

  const daysWithBookingsCount = useMemo(
    () => days.filter((d) => Array.isArray(d.topWindows) && d.topWindows.length > 0).length,
    [days],
  );

  const displayedDays = useMemo(() => {
    if (!activeDaysOnly) return days;
    return days.filter((d) => Array.isArray(d.topWindows) && d.topWindows.length > 0);
  }, [days, activeDaysOnly]);

  const togglePeopleExpand = (rowKey) => {
    setExpandedPeopleKeys((prev) => {
      const next = new Set(prev);
      if (next.has(rowKey)) next.delete(rowKey);
      else next.add(rowKey);
      return next;
    });
  };

  const toggleDayOtherOptions = (dayDate) => {
    setExpandedDayOtherKeys((prev) => {
      const next = new Set(prev);
      if (next.has(dayDate)) next.delete(dayDate);
      else next.add(dayDate);
      return next;
    });
  };

  return (
    <div className="space-y-4">
      {/* Compact Summary & Filter Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200/80 bg-gray-50/80 px-4 py-3 dark:border-slate-700/80 dark:bg-[#1d2c45]">
        <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm">
          {bestOverall && bestOverall.colleagueCount > 0 ? (
            <>
              <span className="rounded-md bg-primary-600 px-2 py-0.5 text-xs font-extrabold text-white">
                Top Day
              </span>
              <span className="font-bold text-gray-900 dark:text-white">
                {formatHumanDate(bestOverall.date)}
              </span>
              <span className="text-gray-400">•</span>
              <span className="font-extrabold tabular-nums text-primary-700 dark:text-sky-300">
                {bestOverall.startTime} – {bestOverall.endTime}
              </span>
              <span className="text-gray-600 dark:text-slate-300">
                ({bestOverall.colleagueCount}{' '}
                {bestOverall.colleagueCount === 1 ? 'person' : 'persons'})
              </span>
            </>
          ) : (
            <span className="font-medium text-gray-600 dark:text-slate-300">
              No desk reservations recorded in this date range yet.
            </span>
          )}
        </div>

        {days.length > daysWithBookingsCount && daysWithBookingsCount > 0 && (
          <button
            type="button"
            onClick={() => setActiveDaysOnly((v) => !v)}
            className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors ${
              activeDaysOnly
                ? 'border-primary-500 bg-primary-50 text-primary-800 dark:border-sky-400 dark:bg-[#254073] dark:text-sky-100'
                : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-100 dark:border-slate-600 dark:bg-[#223352] dark:text-slate-200'
            }`}
          >
            {activeDaysOnly
              ? `Showing ${daysWithBookingsCount} active day(s)`
              : `Hide empty days (${days.length - daysWithBookingsCount})`}
          </button>
        )}
      </div>

      {/* Day-by-Day Compact #1 Best + Expandable Other Options */}
      <div className="space-y-3">
        {displayedDays.map((day) => {
          const topWindows = Array.isArray(day.topWindows) ? day.topWindows : [];
          const bestWin = topWindows[0] || null;
          const otherWins = topWindows.slice(1);
          const isOtherOpen = expandedDayOtherKeys.has(day.date);

          return (
            <div
              key={day.date}
              className="overflow-hidden rounded-2xl border border-gray-200 bg-white dark:border-slate-700/80 dark:bg-[#172338]"
            >
              {/* Day Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200/80 bg-gray-50/90 px-4 py-2.5 dark:border-slate-700/80 dark:bg-[#1d2c45]">
                <div className="flex items-center gap-2.5">
                  <h5 className="text-sm sm:text-[15px] font-extrabold text-gray-900 dark:text-white">
                    {formatHumanDate(day.date)}
                  </h5>
                  <span className="text-xs font-semibold text-gray-500 dark:text-slate-300">
                    • {windowHours}h window
                  </span>
                </div>

                {topWindows.length === 0 && (
                  <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-bold text-gray-500 dark:bg-slate-800 dark:text-slate-400">
                    0 bookings
                  </span>
                )}
              </div>

              {!bestWin ? (
                <p className="px-4 py-3.5 text-xs sm:text-sm text-gray-500 dark:text-slate-400">
                  No reservations on this date — all desks are open from 08:00 to 22:00.
                </p>
              ) : (
                <div className="divide-y divide-gray-100 dark:divide-slate-700/60">
                  {/* Direct #1 Best Option */}
                  <WindowOptionRow
                    dayDate={day.date}
                    win={bestWin}
                    isPeopleExpanded={expandedPeopleKeys.has(`${day.date}#${bestWin.rank}`)}
                    onTogglePeopleExpand={() =>
                      togglePeopleExpand(`${day.date}#${bestWin.rank}`)
                    }
                    otherCount={otherWins.length}
                    isOtherOptionsOpen={isOtherOpen}
                    onToggleOtherOptions={() => toggleDayOtherOptions(day.date)}
                    onJumpToBooking={onJumpToBooking}
                  />

                  {/* Expandable #2 and #3 Alternative Options */}
                  {isOtherOpen &&
                    otherWins.map((win) => {
                      const rowKey = `${day.date}#${win.rank}`;
                      return (
                        <WindowOptionRow
                          key={rowKey}
                          dayDate={day.date}
                          win={win}
                          isPeopleExpanded={expandedPeopleKeys.has(rowKey)}
                          onTogglePeopleExpand={() => togglePeopleExpand(rowKey)}
                          onJumpToBooking={onJumpToBooking}
                        />
                      );
                    })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Bottom Export to Excel (.xlsx) Action Bar */}
      {displayedDays.length > 0 && (
        <div className="flex flex-col gap-2.5 rounded-xl border border-gray-200/80 bg-gray-50/80 px-4 py-3 sm:flex-row sm:items-center sm:justify-between dark:border-slate-700/80 dark:bg-[#1d2c45]">
          <p className="text-xs text-gray-600 dark:text-slate-300">
            Export each day’s best timeframe (<strong>Date</strong>, <strong>Time In</strong>,{' '}
            <strong>Time Out</strong>, and <strong>Participants</strong>) to Excel.
          </p>
          <button
            type="button"
            onClick={() =>
              downloadBestWindowsExcel({
                days: displayedDays,
                roomLabel,
                startDate,
                endDate,
                windowHours,
              })
            }
            className="inline-flex w-full shrink-0 items-center justify-center gap-2 rounded-xl border border-emerald-500/70 bg-emerald-600 px-4 py-2 text-xs sm:text-[13px] font-extrabold text-white shadow-sm transition-colors hover:bg-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-400 sm:w-auto dark:border-emerald-400/50 dark:bg-emerald-600 dark:hover:bg-emerald-500"
          >
            <FaFileExcel className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Export to Excel (.xlsx)</span>
          </button>
        </div>
      )}
    </div>
  );
}

function MiniDeskUsageMap({
  desks = [],
  entrance = null,
  deskBreakdown = [],
  highlightedDeskIds = [],
  highlightCaption = '',
  defaultCaption = 'Click or hover a sitting log row to locate desk',
  onHoverDesk,
  onSelectDesk,
}) {
  const hoursByDesk = new Map(deskBreakdown.map((d) => [d.deskId, d]));
  const maxHours = Math.max(0.1, ...deskBreakdown.map((d) => d.hours));
  const highlightedSet = new Set(highlightedDeskIds);
  const hasHighlight = highlightedSet.size > 0;
  const resolvedEntrance = useMemo(
    () => normalizeEntrance(entrance, desks),
    [entrance, desks],
  );

  return (
    <div className="rounded-xl border border-gray-200 bg-slate-50/80 p-3 dark:border-slate-700 dark:bg-[#1d2c45]">
      <p className="mb-2 text-center text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-slate-300">
        Room Footprint (14 × 40)
      </p>
      <div
        className="mx-auto grid max-w-[240px] gap-[2px] rounded-xl border border-gray-200 bg-white p-2 dark:border-slate-600 dark:bg-[#20314d]"
        style={{
          gridTemplateColumns: `repeat(${GRID_COLS}, minmax(0, 1fr))`,
          gridTemplateRows: `repeat(${GRID_ROWS}, 5px)`,
        }}
      >
        {desks.map((desk) => {
          const usage = hoursByDesk.get(desk.deskId);
          const ratio = usage ? Math.min(1, usage.hours / maxHours) : 0;
          const isHighlighted = highlightedSet.has(desk.deskId);

          let cellCls =
            'border-gray-200 bg-gray-100/80 text-gray-400 dark:border-slate-600/60 dark:bg-[#27364f]/70 dark:text-slate-400';

          if (isHighlighted) {
            cellCls =
              'border-emerald-300 bg-emerald-500 text-white ring-2 ring-emerald-300 shadow-md z-10 scale-[1.03] dark:border-emerald-200 dark:bg-emerald-500 dark:text-white dark:ring-emerald-300';
          } else if (usage) {
            cellCls =
              ratio >= 0.65
                ? `border-primary-600 bg-primary-600 text-white dark:border-sky-300 dark:bg-primary-600 dark:text-white ${
                    hasHighlight ? 'opacity-45' : ''
                  }`
                : `border-primary-400 bg-primary-100 text-primary-900 dark:border-sky-400/60 dark:bg-[#254073] dark:text-sky-100 ${
                    hasHighlight ? 'opacity-45' : ''
                  }`;
          } else if (hasHighlight) {
            cellCls += ' opacity-40';
          }

          return (
            <button
              key={desk.deskId}
              type="button"
              onMouseEnter={() => onHoverDesk?.(desk.deskId)}
              onMouseLeave={() => onHoverDesk?.(null)}
              onClick={() => onSelectDesk?.(desk.deskId)}
              title={
                usage
                  ? `${desk.label || desk.deskId}: ${usage.hours} hrs (${usage.percentage}%)`
                  : `${desk.label || desk.deskId}: 0 hrs`
              }
              style={{
                gridColumn: `${desk.colStart} / span ${desk.colSpan}`,
                gridRow: `${desk.rowStart} / span ${desk.rowSpan}`,
              }}
              className={`flex items-center justify-center rounded-[4px] border text-[9px] font-extrabold transition-all ${cellCls}`}
            >
              {desk.label || desk.deskId}
            </button>
          );
        })}

        {resolvedEntrance && (
          <div
            aria-label="Room entrance"
            title="Room Entrance"
            style={{
              gridColumn: `${resolvedEntrance.colStart} / span ${resolvedEntrance.colSpan}`,
              gridRow: `${resolvedEntrance.rowStart} / span ${resolvedEntrance.rowSpan}`,
            }}
            className="pointer-events-none flex items-center justify-center rounded-[3px] border border-amber-400/65 bg-amber-100/80 text-amber-800 dark:border-amber-300/45 dark:bg-amber-900/40 dark:text-amber-200"
          >
            <MinimalDoorGlyph className="h-2.5 w-2.5 shrink-0" />
          </div>
        )}
      </div>

      <p className="mt-2 min-h-[16px] text-center text-[11px] font-semibold text-primary-700 dark:text-sky-300">
        {highlightCaption || defaultCaption}
      </p>
    </div>
  );
}

export default function DeskAnalyticsView({
  laboratory,
  roomNumber,
  todayDate,
  viewer,
  desks = [],
  entrance = null,
  labPeople = [],
  refreshNonce = 0,
  pendingCancelId = '',
  feedback = null,
  persistedState = null,
  onPersistedStateChange,
  onCancelReservation,
  onJumpToBooking,
  onRequireSignIn,
}) {
  const isAdmin = Boolean(viewer?.canManageDesks);

  // Keep volatile parent references in refs so background parent re-renders NEVER trigger reload flashes
  const onRequireSignInRef = useRef(onRequireSignIn);
  const onPersistedStateChangeRef = useRef(onPersistedStateChange);
  const labPeopleRef = useRef(labPeople);
  const viewerRef = useRef(viewer);
  onRequireSignInRef.current = onRequireSignIn;
  onPersistedStateChangeRef.current = onPersistedStateChange;
  labPeopleRef.current = labPeople;
  viewerRef.current = viewer;

  const defaultRange = useMemo(
    () => computeQuickDatePreset('next-7', todayDate),
    [todayDate],
  );

  // Section 1 State: Researcher / Room Utilization Analytics (hydrated from parent persistedState so tab switches keep selection)
  const [activePreset, setActivePreset] = useState(() =>
    typeof persistedState?.activePreset === 'string'
      ? persistedState.activePreset
      : 'next-7',
  );
  const [startDate, setStartDate] = useState(() =>
    isIsoDateStr(persistedState?.startDate)
      ? persistedState.startDate
      : defaultRange.startDate,
  );
  const [endDate, setEndDate] = useState(() =>
    isIsoDateStr(persistedState?.endDate)
      ? persistedState.endDate
      : defaultRange.endDate,
  );
  const [loading, setLoading] = useState(true);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [personLoading, setPersonLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [serverPayload, setServerPayload] = useState(null);
  const [rangeReservations, setRangeReservations] = useState([]);
  const [apiPeople, setApiPeople] = useState([]);
  const [selectedPersonKey, setSelectedPersonKey] = useState(
    () => persistedState?.selectedPersonKey || '',
  );
  const selectedPersonKeyRef = useRef(selectedPersonKey);
  selectedPersonKeyRef.current = selectedPersonKey;

  // Admin Inspector Mode: defaults to 'person' ("By Person") and persists across Floor Plan <-> Room Analytics switches
  const [adminInspectorMode, setAdminInspectorMode] = useState(() =>
    persistedState?.inspectorMode === 'desk' ? 'desk' : 'person',
  );
  const [selectedAnalyticsDeskId, setSelectedAnalyticsDeskId] = useState(
    () => persistedState?.selectedDeskId || desks[0]?.deskId || 'D1',
  );

  useEffect(() => {
    onPersistedStateChangeRef.current?.((prev) => ({
      ...prev,
      inspectorMode: adminInspectorMode,
      selectedDeskId: selectedAnalyticsDeskId,
      selectedPersonKey,
      activePreset,
      startDate,
      endDate,
    }));
  }, [
    adminInspectorMode,
    selectedAnalyticsDeskId,
    selectedPersonKey,
    activePreset,
    startDate,
    endDate,
  ]);

  // Interactive highlight linking Daily Sitting Log <-> Desk Utilization & Room Footprint
  const [selectedFocus, setSelectedFocus] = useState(null); // { key, deskIds: string[], caption: string }
  const [hoveredFocus, setHoveredFocus] = useState(null); // { key, deskIds: string[], caption: string }
  const [hoveredDeskPersonKey, setHoveredDeskPersonKey] = useState('');

  // Section 2 State: Admin Best Presence Window Finder (independent Date In, Date Out, Hours dropdown, Show button)
  const [winStartDate, setWinStartDate] = useState(defaultRange.startDate);
  const [winEndDate, setWinEndDate] = useState(defaultRange.endDate);
  const [windowHours, setWindowHours] = useState(6);
  const [showBestWindows, setShowBestWindows] = useState(false);
  const [winLoading, setWinLoading] = useState(false);
  const [hasWinLoadedOnce, setHasWinLoadedOnce] = useState(false);
  const [winError, setWinError] = useState('');
  const [winServerPayload, setWinServerPayload] = useState(null);
  const [winRawReservations, setWinRawReservations] = useState([]);

  const activeDesksCount = useMemo(
    () => Math.max(1, desks.filter((d) => d.deskStatus === 'active').length || desks.length || 12),
    [desks],
  );

  const dates = useMemo(
    () => enumerateIsoDateRange(startDate, endDate, 62),
    [startDate, endDate],
  );
  const rangeInvalid = !isIsoDateStr(startDate) || !isIsoDateStr(endDate) || endDate < startDate;

  const winDates = useMemo(
    () => enumerateIsoDateRange(winStartDate, winEndDate, 62),
    [winStartDate, winEndDate],
  );
  const winRangeInvalid =
    !isIsoDateStr(winStartDate) || !isIsoDateStr(winEndDate) || winEndDate < winStartDate;

  // Reset sitting log selection when person or range changes
  useEffect(() => {
    setSelectedFocus(null);
    setHoveredFocus(null);
  }, [startDate, endDate, selectedPersonKey]);

  // 1. Fetch Utilization Analytics ONLY when [laboratory, startDate, endDate, isAdmin] change
  const personAbortRef = useRef(null);

  useEffect(() => {
    return () => {
      if (personAbortRef.current) {
        personAbortRef.current.abort();
      }
    };
  }, []);

  useEffect(() => {
    if (rangeInvalid || !dates.length) return undefined;
    if (personAbortRef.current) {
      personAbortRef.current.abort();
      personAbortRef.current = null;
    }
    const controller = new AbortController();
    setLoading(true);
    setPersonLoading(false);
    setLoadError('');

    loadRangeAnalyticsPayload({
      laboratory,
      startDate,
      endDate,
      windowHours: 6,
      personKey: isAdmin ? selectedPersonKeyRef.current : '',
      isAdmin,
      dates,
      signal: controller.signal,
    })
      .then((result) => {
        if (controller.signal.aborted) return;
        if (result.mode === 'server') {
          setServerPayload(result.serverPayload);
          if (result.serverPayload?.selectedPerson?.personKey) {
            setSelectedPersonKey(result.serverPayload.selectedPerson.personKey);
          }
          setRangeReservations([]);
          setApiPeople([]);
        } else {
          setServerPayload(null);
          const curViewer = viewerRef.current;
          const dirMap = buildPeopleDirectoryMap(
            labPeopleRef.current,
            result.rawPeople,
            curViewer ? [curViewer] : [],
          );
          const normalized = result.rawReservations
            .map((r) => normalizeReservation(r, dirMap))
            .filter((r) => r && isIsoDateStr(r.date))
            .filter((r) => (isAdmin ? true : Boolean(r.mine)));
          setRangeReservations(normalized);
          setApiPeople(result.rawPeople);
        }
        setHasLoadedOnce(true);
        setLoading(false);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        if (err?.status === 401) {
          onRequireSignInRef.current?.();
          return;
        }
        setLoadError('Could not load workspace analytics. Please try again.');
        setLoading(false);
      });

    return () => controller.abort();
  }, [laboratory, startDate, endDate, rangeInvalid, dates, isAdmin, refreshNonce]);

  // 2. Fetch Admin Best Presence Windows ONLY when showBestWindows is active and [laboratory, winStartDate, winEndDate, windowHours] change
  useEffect(() => {
    if (!isAdmin || !showBestWindows || winRangeInvalid || !winDates.length) {
      return undefined;
    }
    const controller = new AbortController();
    setWinLoading(true);
    setWinError('');

    loadRangeAnalyticsPayload({
      laboratory,
      startDate: winStartDate,
      endDate: winEndDate,
      windowHours,
      personKey: '',
      isAdmin: true,
      dates: winDates,
      signal: controller.signal,
    })
      .then((result) => {
        if (controller.signal.aborted) return;
        if (result.mode === 'server') {
          setWinServerPayload(result.serverPayload);
          setWinRawReservations([]);
        } else {
          setWinServerPayload(null);
          const curViewer = viewerRef.current;
          const dirMap = buildPeopleDirectoryMap(
            labPeopleRef.current,
            result.rawPeople,
            curViewer ? [curViewer] : [],
          );
          const normalized = result.rawReservations
            .map((r) => normalizeReservation(r, dirMap))
            .filter((r) => r && isIsoDateStr(r.date));
          setWinRawReservations(normalized);
        }
        setHasWinLoadedOnce(true);
        setWinLoading(false);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        if (err?.status === 401) {
          onRequireSignInRef.current?.();
          return;
        }
        setWinError('Could not calculate best presence windows. Please try again.');
        setWinLoading(false);
      });

    return () => controller.abort();
  }, [
    isAdmin,
    showBestWindows,
    laboratory,
    winStartDate,
    winEndDate,
    windowHours,
    winRangeInvalid,
    winDates,
    refreshNonce,
  ]);

  // Admin person-switcher refresh (smooth opacity transition without full-page loading flash)
  const handleSelectPerson = async (nextKey) => {
    if (!isAdmin) return;
    selectedPersonKeyRef.current = nextKey;
    setSelectedPersonKey(nextKey);
    if (!serverPayload || rangeInvalid || !nextKey) return;
    if (serverPayload?.selectedPerson?.personKey === nextKey && !personAbortRef.current) return;

    if (personAbortRef.current) {
      personAbortRef.current.abort();
    }
    const controller = new AbortController();
    personAbortRef.current = controller;

    setPersonLoading(true);
    setLoadError('');
    try {
      const params = new URLSearchParams({
        laboratory,
        startDate,
        endDate,
        windowHours: '6',
        personKey: nextKey,
      });
      const res = await fetch(`/api/lab-desk-reservations/analytics?${params}`, {
        cache: 'no-store',
        signal: controller.signal,
      });
      if (controller.signal.aborted || selectedPersonKeyRef.current !== nextKey) return;
      if (res.status === 401) {
        onRequireSignInRef.current?.();
        return;
      }
      if (!res.ok) {
        throw new Error('Could not load researcher analytics.');
      }
      const nextPayload = await res.json().catch(() => null);
      if (
        !controller.signal.aborted &&
        selectedPersonKeyRef.current === nextKey &&
        nextPayload &&
        typeof nextPayload === 'object' &&
        Array.isArray(nextPayload.days)
      ) {
        setServerPayload(nextPayload);
      }
    } catch (err) {
      if (controller.signal.aborted || err?.name === 'AbortError') return;
      setLoadError('Could not load researcher analytics. Please try again.');
    } finally {
      if (personAbortRef.current === controller) {
        personAbortRef.current = null;
        setPersonLoading(false);
      }
    }
  };

  const adaptedServer = useMemo(() => {
    if (!serverPayload) return null;
    const dirMap = buildPeopleDirectoryMap(labPeople, viewer ? [viewer] : []);
    return adaptServerAnalyticsPayload(
      serverPayload,
      dirMap,
      viewer,
      activeDesksCount,
      6,
    );
  }, [serverPayload, labPeople, viewer, activeDesksCount]);

  const adaptedWinServer = useMemo(() => {
    if (!winServerPayload) return null;
    const dirMap = buildPeopleDirectoryMap(labPeople, viewer ? [viewer] : []);
    return adaptServerAnalyticsPayload(
      winServerPayload,
      dirMap,
      viewer,
      activeDesksCount,
      windowHours,
    );
  }, [winServerPayload, labPeople, viewer, activeDesksCount, windowHours]);

  const winReservationsByDate = useMemo(() => {
    const map = {};
    for (const d of winDates) map[d] = [];
    for (const r of winRawReservations) {
      if (map[r.date]) map[r.date].push(r);
    }
    return map;
  }, [winDates, winRawReservations]);

  const fallbackWinRecommendations = useMemo(
    () =>
      isAdmin
        ? computeRangeRecommendations(
            winReservationsByDate,
            winDates,
            windowHours,
            activeDesksCount,
          )
        : { days: [], bestOverall: null },
    [isAdmin, winReservationsByDate, winDates, windowHours, activeDesksCount],
  );

  const fallbackPeopleOptions = useMemo(() => {
    const all = collectAnalyticsPeopleList(
      rangeReservations,
      isAdmin ? [...labPeople, ...apiPeople] : [],
      viewer,
    );
    return isAdmin ? all : all.filter((p) => p.isViewer);
  }, [rangeReservations, isAdmin, labPeople, apiPeople, viewer]);

  const recommendations = adaptedWinServer
    ? adaptedWinServer.recommendations
    : fallbackWinRecommendations;
  const peopleOptions = adaptedServer ? adaptedServer.peopleOptions : fallbackPeopleOptions;

  useEffect(() => {
    if ((loading && !hasLoadedOnce) || adaptedServer || !peopleOptions.length) return;
    if (!isAdmin) {
      const selfOpt = peopleOptions.find((p) => p.isViewer) || peopleOptions[0];
      if (selfOpt && selfOpt.key !== selectedPersonKey) {
        setSelectedPersonKey(selfOpt.key);
      }
      return;
    }
    if (!selectedPersonKey || !peopleOptions.some((p) => p.key === selectedPersonKey)) {
      const preferred =
        peopleOptions.find((p) => p.isViewer && p.hasBookings) ||
        peopleOptions.find((p) => p.hasBookings) ||
        peopleOptions[0];
      if (preferred) setSelectedPersonKey(preferred.key);
    }
  }, [loading, hasLoadedOnce, adaptedServer, isAdmin, peopleOptions, selectedPersonKey]);

  const fallbackResearcherStats = useMemo(
    () =>
      computeResearcherAnalytics(
        rangeReservations,
        selectedPersonKey,
        peopleOptions,
      ),
    [rangeReservations, selectedPersonKey, peopleOptions],
  );

  const researcherStats = adaptedServer ? adaptedServer.researcherStats : fallbackResearcherStats;

  const fallbackDeskAnalytics = useMemo(() => {
    if (!isAdmin) return [];
    const dirMap = buildPeopleDirectoryMap(
      labPeople,
      apiPeople,
      viewer ? [viewer] : [],
    );
    return computeDeskScheduleAnalytics(rangeReservations, desks, dirMap, viewer);
  }, [isAdmin, labPeople, apiPeople, viewer, rangeReservations, desks]);

  const deskAnalyticsList = useMemo(() => {
    if (!isAdmin) return [];
    if (adaptedServer && Array.isArray(adaptedServer.deskAnalytics) && adaptedServer.deskAnalytics.length > 0) {
      return adaptedServer.deskAnalytics;
    }
    return fallbackDeskAnalytics;
  }, [isAdmin, adaptedServer, fallbackDeskAnalytics]);

  useEffect(() => {
    if ((loading && !hasLoadedOnce) || !isAdmin || !deskAnalyticsList.length) return;
    if (!deskAnalyticsList.some((d) => d.deskId === selectedAnalyticsDeskId)) {
      const preferred =
        deskAnalyticsList.find((d) => d.bookingsCount > 0) || deskAnalyticsList[0];
      if (preferred) setSelectedAnalyticsDeskId(preferred.deskId);
    }
  }, [loading, hasLoadedOnce, isAdmin, deskAnalyticsList, selectedAnalyticsDeskId]);

  const selectedDeskStats = useMemo(
    () =>
      deskAnalyticsList.find((d) => d.deskId === selectedAnalyticsDeskId) ||
      deskAnalyticsList[0] ||
      null,
    [deskAnalyticsList, selectedAnalyticsDeskId],
  );

  const roomTotalBookedHours = useMemo(
    () =>
      Math.round(
        deskAnalyticsList.reduce((acc, d) => acc + (d.totalHours || 0), 0) * 100,
      ) / 100,
    [deskAnalyticsList],
  );

  const selectedDeskOccupantDaysMap = useMemo(() => {
    const map = new Map();
    if (!selectedDeskStats?.dailySchedule) return map;
    for (const day of selectedDeskStats.dailySchedule) {
      for (const slot of day.slots || []) {
        if (!slot?.personKey) continue;
        if (!map.has(slot.personKey)) {
          map.set(slot.personKey, new Set());
        }
        map.get(slot.personKey).add(day.date);
      }
    }
    return map;
  }, [selectedDeskStats]);

  const roomDeskMapBreakdown = useMemo(() => {
    return deskAnalyticsList
      .filter((d) => d.totalHours > 0)
      .map((d) => ({
        deskId: d.deskId,
        hours: d.totalHours,
        bookingCount: d.bookingsCount,
        percentage:
          roomTotalBookedHours > 0
            ? Math.round((d.totalHours / roomTotalBookedHours) * 1000) / 10
            : 0,
      }));
  }, [deskAnalyticsList, roomTotalBookedHours]);

  const activeRosterPeople = useMemo(
    () => peopleOptions.filter((p) => p.hasBookings),
    [peopleOptions],
  );

  const applyPreset = (presetId) => {
    const next = computeQuickDatePreset(presetId, todayDate);
    setActivePreset(presetId);
    setStartDate(next.startDate);
    setEndDate(next.endDate);
  };

  const activeFocus = hoveredFocus || selectedFocus;
  const highlightedDeskIds = useMemo(
    () => (Array.isArray(activeFocus?.deskIds) ? activeFocus.deskIds : []),
    [activeFocus?.deskIds],
  );
  const highlightedDeskSet = useMemo(
    () => new Set(highlightedDeskIds),
    [highlightedDeskIds],
  );

  const toggleSelectFocus = (focusObj) => {
    setSelectedFocus((prev) => (prev?.key === focusObj.key ? null : focusObj));
  };

  return (
    <div className="space-y-6">
      {/* ====================================================================
          1. UNIFIED GROUPED WORKSPACE UTILIZATION & SITTING LOG SECTION
             (Header + Presets + Date In/Out + Researcher + KPIs + Desk Map & Log)
          ==================================================================== */}
      <section className="card overflow-hidden dark:border-slate-700/80 dark:bg-[#172338]">
        {/* Top Header + Quick Presets (Today | Next 7 Days | This Month) + Date In/Out */}
        <div className="border-b border-gray-200/80 bg-gray-50/70 p-4 sm:p-5 dark:border-slate-700/80 dark:bg-[#1b2942]">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h3 className="text-base sm:text-lg font-extrabold tracking-tight text-gray-900 dark:text-white">
                {isAdmin
                  ? `Room ${roomNumber || laboratory} — Workspace Analytics`
                  : 'My Workspace Analytics'}
              </h3>
              <p className="text-xs sm:text-sm text-gray-500 dark:text-slate-300">
                {isAdmin
                  ? adminInspectorMode === 'desk'
                    ? 'Select any desk in the room to inspect its reservations and see who sits there.'
                    : 'Inspect individual researcher desk utilization and interactive daily sitting logs.'
                  : `Your personal desk utilization and sitting log in ${roomNumber ? `Room ${roomNumber}` : laboratory}.`}
              </p>
            </div>

            {/* Admin By Person / By Desk Toggle + Segmented Quick Period Pills */}
            <div className="flex flex-wrap items-center gap-2">
              {isAdmin && (
                <div
                  role="tablist"
                  aria-label="Admin analytics view mode"
                  className="inline-flex rounded-xl border border-gray-200 bg-white p-1 shadow-sm dark:border-slate-600 dark:bg-[#152034]"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={adminInspectorMode === 'person'}
                    onClick={() => setAdminInspectorMode('person')}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-extrabold transition-colors ${
                      adminInspectorMode === 'person'
                        ? 'bg-primary-600 text-white shadow-sm'
                        : 'text-gray-600 hover:text-gray-900 dark:text-slate-300 dark:hover:text-white'
                    }`}
                  >
                    <FaUsers className="h-3 w-3 shrink-0" />
                    <span>By Person</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={adminInspectorMode === 'desk'}
                    onClick={() => setAdminInspectorMode('desk')}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-extrabold transition-colors ${
                      adminInspectorMode === 'desk'
                        ? 'bg-primary-600 text-white shadow-sm'
                        : 'text-gray-600 hover:text-gray-900 dark:text-slate-300 dark:hover:text-white'
                    }`}
                  >
                    <FaChair className="h-3 w-3 shrink-0" />
                    <span>By Desk</span>
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-1.5">
                {QUICK_PRESETS.map((preset) => {
                  const isSelected = activePreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyPreset(preset.id)}
                      className={`rounded-lg border px-3.5 py-1.5 text-xs font-bold transition-colors ${
                        isSelected
                          ? 'border-primary-600 bg-primary-600 text-white dark:border-primary-500 dark:bg-primary-600 dark:text-white'
                          : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-100 dark:border-slate-600 dark:bg-[#20314d] dark:text-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Inline Date Range Inputs + Admin Researcher Dropdown in Same Cohesive Header */}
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

            {/* Admin Researcher or Desk Selector right inside the grouped utilization header */}
            {isAdmin && adminInspectorMode === 'person' && peopleOptions.length > 0 && (
              <label className="block sm:col-span-2 lg:col-span-1 lg:justify-self-end lg:w-full lg:max-w-xs">
                <span className="mb-1 block text-xs font-bold text-gray-600 dark:text-slate-300">
                  Selected Researcher
                </span>
                <select
                  aria-label="Select researcher for sitting analytics"
                  value={selectedPersonKey}
                  onChange={(e) => handleSelectPerson(e.target.value)}
                  className="select w-full py-2 text-sm sm:text-base font-semibold"
                >
                  {peopleOptions.map((person) => (
                    <option key={person.key} value={person.key}>
                      {person.name}
                      {person.isViewer ? ' (You)' : ''}
                      {person.totalHours > 0
                        ? ` — ${person.totalHours}h (${person.daysPresent || 1}d)`
                        : person.hasBookings
                        ? ''
                        : ' — 0h'}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {isAdmin && adminInspectorMode === 'desk' && deskAnalyticsList.length > 0 && (
              <label className="block sm:col-span-2 lg:col-span-1 lg:justify-self-end lg:w-full lg:max-w-xs">
                <span className="mb-1 block text-xs font-bold text-gray-600 dark:text-slate-300">
                  Selected Desk
                </span>
                <select
                  aria-label="Select desk to inspect reservations and occupants"
                  value={selectedDeskStats?.deskId || selectedAnalyticsDeskId}
                  onChange={(e) => setSelectedAnalyticsDeskId(e.target.value)}
                  className="select w-full py-2 text-sm sm:text-base font-semibold"
                >
                  {deskAnalyticsList.map((d) => (
                    <option key={d.deskId} value={d.deskId}>
                      Desk {d.label || d.deskId}
                      {d.bookingsCount > 0
                        ? ` — ${d.totalHours}h (${d.bookingsCount} ${
                            d.bookingsCount === 1 ? 'booking' : 'bookings'
                          }, ${d.uniquePeopleCount} ${
                            d.uniquePeopleCount === 1 ? 'person' : 'people'
                          })`
                        : d.deskStatus !== 'active'
                        ? ` — ${d.deskStatus}`
                        : ' — 0 bookings'}
                    </option>
                  ))}
                </select>
              </label>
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

        {/* Grouped Body: Researcher Banner + 4 KPIs + Interactive Footprint & Daily Sitting Log */}
        <div
          className={`space-y-5 p-4 sm:p-5 transition-opacity duration-150 ${
            personLoading || (loading && hasLoadedOnce) ? 'opacity-70' : 'opacity-100'
          }`}
        >
          {feedback && (
            <div
              role={feedback.error ? 'alert' : 'status'}
              className={`rounded-xl border px-4 py-3 text-xs sm:text-sm font-semibold ${
                feedback.error
                  ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-200'
                  : 'border-primary-200 bg-primary-50 text-primary-800 dark:border-sky-800/60 dark:bg-sky-950/50 dark:text-sky-200'
              }`}
            >
              {feedback.message}
            </div>
          )}

          {loadError && (
            <div
              className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-800 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-200"
              role="alert"
            >
              {loadError}
            </div>
          )}

          {loading && !hasLoadedOnce ? (
            <div
              className="py-10 text-center text-sm text-gray-500 dark:text-slate-300"
              role="status"
            >
              Loading workspace utilization…
            </div>
          ) : isAdmin && adminInspectorMode === 'desk' ? (
            <>
              {/* ==============================================================
                  ADMIN "BY DESK" VIEW: Select Desk -> Who Sits There & Schedule
                  ============================================================== */}
              <div className="rounded-2xl border border-gray-200/80 bg-gray-50/70 p-4 dark:border-slate-700/80 dark:bg-[#1d2c45]">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-3">
                    <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary-600 text-base font-extrabold text-white shadow-sm">
                      {selectedDeskStats?.label || selectedAnalyticsDeskId}
                    </span>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-base sm:text-lg font-extrabold text-gray-900 dark:text-white">
                          Desk {selectedDeskStats?.label || selectedAnalyticsDeskId}
                        </h4>
                        {selectedDeskStats?.deskStatus &&
                          selectedDeskStats.deskStatus !== 'active' && (
                            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[10.5px] font-extrabold uppercase tracking-wider text-amber-900 dark:bg-amber-950/70 dark:text-amber-200">
                              {selectedDeskStats.deskStatus}
                            </span>
                          )}
                      </div>
                      <p className="text-xs sm:text-sm text-gray-500 dark:text-slate-300">
                        {formatHumanDate(startDate)} – {formatHumanDate(endDate)}
                      </p>
                    </div>
                  </div>

                  {onJumpToBooking && selectedDeskStats && (
                    <button
                      type="button"
                      onClick={() =>
                        onJumpToBooking({
                          date: startDate,
                          deskId: selectedDeskStats.deskId,
                        })
                      }
                      className="inline-flex items-center justify-center gap-1.5 self-start rounded-xl border border-primary-300 bg-primary-50 px-3 py-1.5 text-xs font-bold text-primary-800 transition-colors hover:bg-primary-100 sm:self-center dark:border-sky-400/50 dark:bg-[#254073] dark:text-sky-100 dark:hover:bg-[#2d4e8a]"
                    >
                      <span>View on Floor Plan</span>
                      <FaArrowRight className="h-2.5 w-2.5" />
                    </button>
                  )}
                </div>

                {/* All Room Desks Quick Selector Pills */}
                {deskAnalyticsList.length > 0 && (
                  <div className="mt-3.5 border-t border-gray-200/70 pt-3 dark:border-slate-700/70">
                    <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-gray-400 dark:text-slate-400">
                      Desks in Room ({deskAnalyticsList.length}) — Tap a desk or map tile to inspect
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {deskAnalyticsList.map((d) => {
                        const active = d.deskId === selectedDeskStats?.deskId;
                        return (
                          <button
                            key={d.deskId}
                            type="button"
                            onClick={() => setSelectedAnalyticsDeskId(d.deskId)}
                            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-extrabold transition-colors ${
                              active
                                ? 'border-emerald-500 bg-emerald-600 text-white shadow-sm dark:border-emerald-400 dark:bg-emerald-600'
                                : d.bookingsCount > 0
                                ? 'border-primary-200 bg-white text-gray-900 hover:bg-primary-50 dark:border-sky-500/40 dark:bg-[#20314d] dark:text-white dark:hover:bg-[#273c5e]'
                                : 'border-gray-200 bg-white/80 text-gray-500 hover:bg-gray-100 dark:border-slate-700 dark:bg-[#19263d] dark:text-slate-400 dark:hover:bg-slate-800'
                            }`}
                          >
                            <span>{d.label || d.deskId}</span>
                            <span
                              className={`rounded-full px-1.5 py-px text-[10px] tabular-nums ${
                                active
                                  ? 'bg-white/20 text-white'
                                  : d.bookingsCount > 0
                                  ? 'bg-primary-100 text-primary-800 dark:bg-[#254073] dark:text-sky-200'
                                  : 'bg-gray-100 text-gray-500 dark:bg-slate-800 dark:text-slate-400'
                              }`}
                            >
                              {d.totalHours}h
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* 4 Desk KPI Tiles */}
              <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
                <div className="rounded-2xl border border-gray-200/80 bg-white p-4 dark:border-slate-700/80 dark:bg-[#1b2942]">
                  <div className="flex items-center gap-2 text-xs font-bold text-gray-500 dark:text-slate-300">
                    <FaClock className="h-3.5 w-3.5 text-primary-600 dark:text-sky-400" />
                    <span>Booked Time</span>
                  </div>
                  <p className="mt-2 text-2xl font-extrabold tabular-nums text-gray-900 dark:text-white">
                    {selectedDeskStats?.totalHours || 0}{' '}
                    <span className="text-sm font-semibold text-gray-500 dark:text-slate-400">
                      hrs
                    </span>
                  </p>
                </div>

                <div className="rounded-2xl border border-gray-200/80 bg-white p-4 dark:border-slate-700/80 dark:bg-[#1b2942]">
                  <div className="flex items-center gap-2 text-xs font-bold text-gray-500 dark:text-slate-300">
                    <FaCalendarCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span>Reservations</span>
                  </div>
                  <p className="mt-2 text-2xl font-extrabold tabular-nums text-gray-900 dark:text-white">
                    {selectedDeskStats?.bookingsCount || 0}{' '}
                    <span className="text-sm font-semibold text-gray-500 dark:text-slate-400">
                      booking{selectedDeskStats?.bookingsCount === 1 ? '' : 's'}
                    </span>
                  </p>
                </div>

                <div className="rounded-2xl border border-gray-200/80 bg-white p-4 dark:border-slate-700/80 dark:bg-[#1b2942]">
                  <div className="flex items-center gap-2 text-xs font-bold text-gray-500 dark:text-slate-300">
                    <FaUsers className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                    <span>People on Desk</span>
                  </div>
                  <p className="mt-2 text-2xl font-extrabold tabular-nums text-gray-900 dark:text-white">
                    {selectedDeskStats?.uniquePeopleCount || 0}{' '}
                    <span className="text-sm font-semibold text-gray-500 dark:text-slate-400">
                      person{selectedDeskStats?.uniquePeopleCount === 1 ? '' : 's'}
                    </span>
                  </p>
                </div>

                <div className="rounded-2xl border border-gray-200/80 bg-white p-4 dark:border-slate-700/80 dark:bg-[#1b2942]">
                  <div className="flex items-center gap-2 text-xs font-bold text-gray-500 dark:text-slate-300">
                    <FaChair className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                    <span>Top Occupant</span>
                  </div>
                  <p
                    className="mt-2 truncate text-base sm:text-lg font-extrabold text-gray-900 dark:text-white"
                    title={selectedDeskStats?.topOccupantName || 'None'}
                  >
                    {selectedDeskStats?.topOccupantName || '—'}
                  </p>
                </div>
              </div>

              {/* Balanced 3-Panel Dashboard on Desktop (lg+), 2-Col + Map on Tablet (md), Clean 1-Col Stack on Phone */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-[235px_minmax(0,1fr)_minmax(0,1.12fr)] lg:items-stretch">
                {/* Panel 1 (Left on lg+, Bottom on Phone/Tablet): Interactive Room Footprint & Desk Summary */}
                <div className="order-3 flex flex-col justify-between gap-3 rounded-2xl border border-gray-200/80 bg-white p-4 md:col-span-2 lg:order-1 lg:col-span-1 dark:border-slate-700/80 dark:bg-[#1b2942]">
                  <MiniDeskUsageMap
                    desks={desks}
                    entrance={entrance}
                    deskBreakdown={roomDeskMapBreakdown}
                    highlightedDeskIds={
                      selectedDeskStats ? [selectedDeskStats.deskId] : []
                    }
                    highlightCaption={
                      selectedDeskStats
                        ? `Desk ${selectedDeskStats.label} • ${selectedDeskStats.totalHours}h booked`
                        : ''
                    }
                    defaultCaption="Tap any desk to inspect"
                    onSelectDesk={(deskId) => setSelectedAnalyticsDeskId(deskId)}
                  />

                  <div className="space-y-2 rounded-xl border border-gray-200/80 bg-gray-50/80 p-3 text-xs dark:border-slate-700 dark:bg-[#152034]/80">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-gray-500 dark:text-slate-400">
                        Status
                      </span>
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10.5px] font-extrabold capitalize text-emerald-800 dark:bg-[#174e3f] dark:text-emerald-100">
                        {selectedDeskStats?.deskStatus || 'active'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-gray-500 dark:text-slate-400">
                        Active Days
                      </span>
                      <span className="font-extrabold tabular-nums text-gray-900 dark:text-white">
                        {selectedDeskStats?.activeDays || 0} / {dates.length}d
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-gray-500 dark:text-slate-400">
                        Share of Room
                      </span>
                      <span className="font-extrabold tabular-nums text-primary-700 dark:text-sky-300">
                        {roomTotalBookedHours > 0 && selectedDeskStats
                          ? `${Math.round((selectedDeskStats.totalHours / roomTotalBookedHours) * 1000) / 10}%`
                          : '0%'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Panel 2 (Center on lg+, First on Phone): Scrollable, Sleek Who Sits at This Desk */}
                <div className="order-1 flex flex-col overflow-hidden rounded-2xl border border-gray-200/80 bg-white p-4 sm:p-5 lg:order-2 dark:border-slate-700/80 dark:bg-[#1b2942]">
                  <div className="mb-3 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-gray-200/70 pb-2.5 dark:border-slate-700/70">
                    <h5 className="text-xs sm:text-[13px] font-extrabold uppercase tracking-wider text-gray-800 dark:text-gray-100">
                      Who Sits at Desk {selectedDeskStats?.label || selectedAnalyticsDeskId} (
                      {selectedDeskStats?.occupants?.length || 0})
                    </h5>
                    <span className="rounded-full bg-primary-50 px-2.5 py-0.5 text-[11px] font-extrabold tabular-nums text-primary-800 dark:bg-[#254073] dark:text-sky-200">
                      {selectedDeskStats?.totalHours || 0} hrs total
                    </span>
                  </div>

                  {!selectedDeskStats || selectedDeskStats.occupants.length === 0 ? (
                    <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-gray-200 p-6 text-center text-xs sm:text-sm text-gray-500 dark:border-slate-700 dark:bg-[#152034]/60 dark:text-slate-300">
                      <span>
                        No reservations recorded on{' '}
                        <strong className="text-gray-900 dark:text-white">
                          Desk {selectedDeskStats?.label || selectedAnalyticsDeskId}
                        </strong>{' '}
                        in this date range.
                      </span>
                    </div>
                  ) : (
                    <ul className="airi-scroll max-h-[340px] flex-1 space-y-2.5 overflow-y-auto pr-1.5 lg:max-h-[390px]">
                      {selectedDeskStats.occupants.map((occ) => {
                        const occDaysCount =
                          selectedDeskOccupantDaysMap.get(occ.personKey)?.size || 1;
                        const isHoveredPerson = hoveredDeskPersonKey === occ.personKey;

                        return (
                          <li
                            key={occ.personKey}
                            onMouseEnter={() => setHoveredDeskPersonKey(occ.personKey)}
                            onMouseLeave={() => setHoveredDeskPersonKey('')}
                            className={`space-y-2 rounded-xl border p-3 transition-all ${
                              isHoveredPerson
                                ? 'border-primary-400 bg-primary-50/50 shadow-sm dark:border-sky-400/70 dark:bg-[#24395c]'
                                : 'border-gray-200/90 bg-gray-50/80 dark:border-slate-700/90 dark:bg-[#20314d]'
                            }`}
                          >
                            {/* Top Row: Avatar + Single-Line Full Name (Left) | Hours & Share Pill (Right) */}
                            <div className="flex items-center justify-between gap-2.5">
                              <div className="flex min-w-0 items-center gap-2.5">
                                <ResearcherAvatar
                                  name={occ.name}
                                  avatarUrl={occ.avatarUrl}
                                  size="sm"
                                  mine={occ.isViewer}
                                />
                                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                  <span className="truncate text-sm font-extrabold text-gray-900 dark:text-white">
                                    {occ.name}
                                  </span>
                                  {occ.isViewer && (
                                    <span className="shrink-0 rounded-full bg-primary-100 px-1.5 py-px text-[10px] font-extrabold text-primary-800 dark:border dark:border-sky-400/40 dark:bg-sky-950/80 dark:text-sky-200">
                                      You
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="flex shrink-0 items-center gap-1.5">
                                <span className="text-xs sm:text-sm font-extrabold tabular-nums text-gray-900 dark:text-sky-200">
                                  {occ.hours}h
                                </span>
                                <span className="rounded-md bg-gray-200/80 px-1.5 py-0.5 text-[10.5px] font-extrabold tabular-nums text-gray-700 dark:bg-[#152034] dark:text-slate-200">
                                  {occ.sharePercent}%
                                </span>
                              </div>
                            </div>

                            {/* Middle Row: Slim Share Progress Bar */}
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-200/90 dark:bg-[#152034]">
                              <div
                                style={{ width: `${Math.max(5, occ.sharePercent)}%` }}
                                className="h-full rounded-full bg-gradient-to-r from-primary-600 to-sky-400"
                              />
                            </div>

                            {/* Bottom Row: Reservations & Active Days Summary (Left) | Clean Tonal Button (Right) */}
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                              <span className="text-[11.5px] font-semibold text-gray-600 dark:text-slate-300">
                                {occ.bookingsCount}{' '}
                                {occ.bookingsCount === 1 ? 'reservation' : 'reservations'} •{' '}
                                {occDaysCount} {occDaysCount === 1 ? 'day' : 'days'}
                              </span>

                              <button
                                type="button"
                                onClick={() => {
                                  setAdminInspectorMode('person');
                                  handleSelectPerson(occ.personKey);
                                }}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-primary-300/85 bg-white px-2.5 py-1 text-[11.5px] font-extrabold text-primary-800 shadow-sm transition-all hover:border-primary-600 hover:bg-primary-600 hover:text-white focus:outline-none focus:ring-2 focus:ring-primary-400 dark:border-sky-400/40 dark:bg-[#172640] dark:text-sky-100 dark:hover:border-sky-300 dark:hover:bg-primary-600 dark:hover:text-white"
                              >
                                <span>Person Analytics</span>
                                <FaArrowRight className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                {/* Panel 3 (Right on lg+, Second on Phone): Matched-Height Scrollable Reservations Schedule */}
                <div className="order-2 flex flex-col overflow-hidden rounded-2xl border border-gray-200/80 bg-white p-4 sm:p-5 lg:order-3 dark:border-slate-700/80 dark:bg-[#1b2942]">
                  <div className="mb-3 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-gray-200/70 pb-2.5 dark:border-slate-700/70">
                    <h5 className="text-xs sm:text-[13px] font-extrabold uppercase tracking-wider text-gray-800 dark:text-gray-100">
                      Reservations on Desk {selectedDeskStats?.label || selectedAnalyticsDeskId} (
                      {selectedDeskStats?.bookingsCount || 0})
                    </h5>
                    <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-800 dark:bg-[#174e3f] dark:text-emerald-100">
                      {selectedDeskStats?.activeDays || 0} active day
                      {selectedDeskStats?.activeDays === 1 ? '' : 's'}
                    </span>
                  </div>

                  {!selectedDeskStats || selectedDeskStats.dailySchedule.length === 0 ? (
                    <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-gray-200 p-8 text-center text-xs sm:text-sm text-gray-500 dark:border-slate-700 dark:bg-[#152034]/50 dark:text-slate-300">
                      Desk {selectedDeskStats?.label || selectedAnalyticsDeskId} is completely free
                      between {formatHumanDate(startDate)} and {formatHumanDate(endDate)}.
                    </div>
                  ) : (
                    <ul className="airi-scroll max-h-[360px] flex-1 space-y-2.5 overflow-y-auto pr-1.5 lg:max-h-[390px]">
                      {selectedDeskStats.dailySchedule.map((day) => {
                        const daySpanMin = CLOSING_MIN - OPENING_MIN;
                        const dayMatchesHovered =
                          Boolean(hoveredDeskPersonKey) &&
                          day.slots.some((s) => s.personKey === hoveredDeskPersonKey);

                        return (
                          <li
                            key={day.date}
                            className={`rounded-xl border p-3 transition-colors ${
                              dayMatchesHovered
                                ? 'border-primary-400 bg-primary-50/40 dark:border-sky-400/70 dark:bg-[#223659]'
                                : 'border-gray-200/80 bg-gray-50/70 dark:border-slate-700 dark:bg-[#1d2c45]'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200/70 pb-2 dark:border-slate-600/60">
                              <span className="text-xs sm:text-sm font-extrabold text-gray-900 dark:text-white">
                                {formatHumanDate(day.date)}
                              </span>
                              <span className="text-xs sm:text-sm font-extrabold tabular-nums text-primary-700 dark:text-sky-300">
                                {day.totalHours} hrs
                              </span>
                            </div>

                            <ul className="mt-2 space-y-2">
                              {day.slots.map((slot) => {
                                const slotReservationId = String(
                                  slot.reservationId || '',
                                ).trim();
                                const isCancelingThis =
                                  Boolean(slotReservationId) &&
                                  pendingCancelId === slotReservationId;
                                const isSlotHoveredPerson =
                                  Boolean(hoveredDeskPersonKey) &&
                                  slot.personKey === hoveredDeskPersonKey;

                                return (
                                  <li
                                    key={slot.id}
                                    className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 transition-colors ${
                                      isSlotHoveredPerson
                                        ? 'border-primary-400 bg-primary-50/70 ring-1 ring-primary-300 dark:border-sky-300 dark:bg-[#294472] dark:ring-sky-400/50'
                                        : 'border-gray-200/90 bg-white dark:border-slate-600/80 dark:bg-[#223352]'
                                    }`}
                                  >
                                    <div className="flex min-w-0 items-center gap-2.5">
                                      <ResearcherAvatar
                                        name={slot.name}
                                        avatarUrl={slot.avatarUrl}
                                        size="sm"
                                        mine={slot.mine}
                                      />
                                      <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <span className="truncate text-xs sm:text-sm font-bold text-gray-900 dark:text-white">
                                            {slot.name}
                                          </span>
                                          {slot.mine && (
                                            <span className="rounded-full bg-primary-100 px-1.5 py-px text-[10px] font-extrabold text-primary-800 dark:border dark:border-sky-400/40 dark:bg-sky-950/80 dark:text-sky-200">
                                              You
                                            </span>
                                          )}
                                        </div>
                                        <p className="text-xs font-extrabold tabular-nums text-primary-700 dark:text-sky-200">
                                          {slot.startTime} – {slot.endTime}{' '}
                                          <span className="font-semibold text-gray-500 dark:text-slate-300">
                                            ({slot.hours}h)
                                          </span>
                                        </p>
                                      </div>
                                    </div>

                                    <div className="flex shrink-0 items-center gap-1.5">
                                      {onJumpToBooking && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            onJumpToBooking({
                                              date: day.date,
                                              startTime: slot.startTime,
                                              endTime: slot.endTime,
                                              deskId: slot.deskId,
                                            })
                                          }
                                          className="rounded-lg border border-gray-200 bg-gray-50 px-2 py-1 text-[11px] font-bold text-gray-700 transition-colors hover:bg-gray-100 dark:border-slate-500 dark:bg-[#1a2841] dark:text-sky-200 dark:hover:bg-slate-700"
                                        >
                                          Map
                                        </button>
                                      )}

                                      {onCancelReservation && slotReservationId && (
                                        <button
                                          type="button"
                                          disabled={Boolean(pendingCancelId)}
                                          title={
                                            isCancelingThis
                                              ? 'Canceling…'
                                              : 'Cancel reservation'
                                          }
                                          aria-label={`Cancel ${slot.name}'s reservation on ${slot.deskId} (${slot.startTime}–${slot.endTime} on ${day.date})`}
                                          onClick={() =>
                                            onCancelReservation({
                                              id: slotReservationId,
                                              deskId: slot.deskId,
                                              date: day.date,
                                              startTime: slot.startTime,
                                              endTime: slot.endTime,
                                              bookedBy: slot.name,
                                              avatarUrl: slot.avatarUrl || '',
                                              mine: Boolean(slot.mine),
                                            })
                                          }
                                          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-rose-300/75 bg-rose-500 text-white shadow-sm transition-all hover:scale-105 hover:bg-rose-400 focus:outline-none focus:ring-2 focus:ring-rose-300 disabled:opacity-40"
                                        >
                                          <CalendarCancelIcon className="h-3.5 w-3.5 shrink-0" />
                                        </button>
                                      )}
                                    </div>
                                  </li>
                                );
                              })}
                            </ul>

                            {/* 08:00 - 22:00 Desk Day Occupancy Timeline Strip */}
                            <div className="mt-2.5">
                              <div className="relative h-2 w-full overflow-hidden rounded-full bg-gray-200/90 dark:bg-[#152034]">
                                {day.slots.map((slot) => {
                                  const leftPct = Math.max(
                                    0,
                                    Math.min(
                                      100,
                                      ((slot.startMin - OPENING_MIN) / daySpanMin) * 100,
                                    ),
                                  );
                                  const widthPct = Math.max(
                                    2,
                                    Math.min(
                                      100 - leftPct,
                                      ((slot.endMin - slot.startMin) / daySpanMin) * 100,
                                    ),
                                  );
                                  return (
                                    <div
                                      key={slot.id}
                                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                                      title={`${slot.name}: ${slot.startTime}–${slot.endTime} (${slot.hours}h)`}
                                      className="absolute top-0 bottom-0 rounded-full bg-emerald-500 dark:bg-emerald-400"
                                    />
                                  );
                                })}
                              </div>
                              <div className="mt-1 flex justify-between text-[10px] font-semibold text-gray-400 dark:text-slate-400">
                                <span>08:00</span>
                                <span>15:00</span>
                                <span>22:00</span>
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>
            </>
          ) : (
            <>
              {/* Researcher Identity Row + Active Roster Quick Pills */}
              <div className="rounded-2xl border border-gray-200/80 bg-gray-50/70 p-4 dark:border-slate-700/80 dark:bg-[#1d2c45]">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-3">
                    <ResearcherAvatar
                      name={researcherStats.person?.name || viewer?.name || 'Researcher'}
                      avatarUrl={researcherStats.person?.avatarUrl || viewer?.avatarUrl}
                      size="lg"
                      mine={Boolean(researcherStats.person?.isViewer ?? true)}
                    />
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-base sm:text-lg font-extrabold text-gray-900 dark:text-white">
                          {researcherStats.person?.name || viewer?.name || 'Researcher'}
                        </h4>
                        {(researcherStats.person?.isViewer || !isAdmin) && (
                          <span className="rounded-full bg-primary-100 px-2 py-0.5 text-[10.5px] font-extrabold text-primary-800 dark:border dark:border-sky-400/40 dark:bg-sky-950/80 dark:text-sky-200">
                            You
                          </span>
                        )}
                      </div>
                      <p className="text-xs sm:text-sm text-gray-500 dark:text-slate-300">
                        {formatHumanDate(startDate)} – {formatHumanDate(endDate)}
                      </p>
                    </div>
                  </div>

                  {selectedFocus && (
                    <button
                      type="button"
                      onClick={() => setSelectedFocus(null)}
                      className="self-start sm:self-center rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-500/60 dark:bg-[#174e3f] dark:text-emerald-100"
                    >
                      Pinned: {selectedFocus.caption} (Clear)
                    </button>
                  )}
                </div>

                {isAdmin && activeRosterPeople.length > 1 && (
                  <div className="mt-3.5 border-t border-gray-200/70 pt-3 dark:border-slate-700/70">
                    <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-gray-400 dark:text-slate-400">
                      Active Researchers in Period ({activeRosterPeople.length})
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {activeRosterPeople.map((person) => {
                        const active = person.key === selectedPersonKey;
                        return (
                          <button
                            key={person.key}
                            type="button"
                            onClick={() => handleSelectPerson(person.key)}
                            className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-bold transition-colors ${
                              active
                                ? 'border-primary-600 bg-primary-600 text-white dark:border-sky-400 dark:bg-primary-600 dark:text-white'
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
                            {person.totalHours > 0 && (
                              <span
                                className={`rounded-full px-1.5 py-px text-[10.5px] tabular-nums ${
                                  active
                                    ? 'bg-white/20 text-white'
                                    : 'bg-gray-200/80 text-gray-700 dark:bg-slate-800 dark:text-sky-200'
                                }`}
                              >
                                {person.totalHours}h
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* 4 KPI Tiles */}
              <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
                <div className="rounded-2xl border border-gray-200/80 bg-white p-4 dark:border-slate-700/80 dark:bg-[#1b2942]">
                  <div className="flex items-center gap-2 text-xs font-bold text-gray-500 dark:text-slate-300">
                    <FaClock className="h-3.5 w-3.5 text-primary-600 dark:text-sky-400" />
                    <span>Total Time</span>
                  </div>
                  <p className="mt-2 text-2xl font-extrabold tabular-nums text-gray-900 dark:text-white">
                    {researcherStats.totalHours}{' '}
                    <span className="text-sm font-semibold text-gray-500 dark:text-slate-400">hrs</span>
                  </p>
                </div>

                <div className="rounded-2xl border border-gray-200/80 bg-white p-4 dark:border-slate-700/80 dark:bg-[#1b2942]">
                  <div className="flex items-center gap-2 text-xs font-bold text-gray-500 dark:text-slate-300">
                    <FaCalendarCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span>Active Days</span>
                  </div>
                  <p className="mt-2 text-2xl font-extrabold tabular-nums text-gray-900 dark:text-white">
                    {researcherStats.activeDays}{' '}
                    <span className="text-sm font-semibold text-gray-500 dark:text-slate-400">
                      day{researcherStats.activeDays === 1 ? '' : 's'}
                    </span>
                  </p>
                </div>

                <div className="rounded-2xl border border-gray-200/80 bg-white p-4 dark:border-slate-700/80 dark:bg-[#1b2942]">
                  <div className="flex items-center gap-2 text-xs font-bold text-gray-500 dark:text-slate-300">
                    <FaUsers className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                    <span>Avg / Active Day</span>
                  </div>
                  <p className="mt-2 text-2xl font-extrabold tabular-nums text-gray-900 dark:text-white">
                    {researcherStats.avgHoursPerDay}{' '}
                    <span className="text-sm font-semibold text-gray-500 dark:text-slate-400">hrs</span>
                  </p>
                </div>

                <div className="rounded-2xl border border-gray-200/80 bg-white p-4 dark:border-slate-700/80 dark:bg-[#1b2942]">
                  <div className="flex items-center gap-2 text-xs font-bold text-gray-500 dark:text-slate-300">
                    <FaChair className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                    <span>Preferred Desk</span>
                  </div>
                  <p className="mt-2 text-2xl font-extrabold text-gray-900 dark:text-white">
                    {researcherStats.favoriteDesk || '—'}
                  </p>
                </div>
              </div>

              {researcherStats.totalBookings === 0 ? (
                <div className="rounded-2xl border border-dashed border-gray-200 p-8 text-center text-sm text-gray-500 dark:border-slate-700 dark:bg-[#1b2942] dark:text-slate-300">
                  No desk reservations recorded for{' '}
                  <strong className="text-gray-900 dark:text-white">
                    {researcherStats.person?.name || viewer?.name || 'this researcher'}
                  </strong>{' '}
                  between {formatHumanDate(startDate)} and {formatHumanDate(endDate)}.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
                  {/* Left: Desk Distribution & Interactive Room Footprint */}
                  <div className="space-y-4 rounded-2xl border border-gray-200/80 bg-white p-4 sm:p-5 dark:border-slate-700/80 dark:bg-[#1b2942]">
                    <h5 className="text-xs sm:text-[13px] font-extrabold uppercase tracking-wider text-gray-800 dark:text-gray-100">
                      Desk Utilization Breakdown
                    </h5>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_215px] sm:items-start">
                      <ul className="airi-scroll max-h-96 space-y-2.5 overflow-y-auto pr-1">
                        {researcherStats.deskBreakdown.map((item) => {
                          const isDeskActive = highlightedDeskSet.has(item.deskId);
                          const focusPayload = {
                            key: `desk:${item.deskId}`,
                            deskIds: [item.deskId],
                            caption: `Desk ${item.deskId} (${item.hours}h)`,
                          };

                          return (
                            <li key={item.deskId}>
                              <button
                                type="button"
                                onMouseEnter={() => setHoveredFocus(focusPayload)}
                                onMouseLeave={() => setHoveredFocus(null)}
                                onClick={() => toggleSelectFocus(focusPayload)}
                                className={`w-full space-y-1.5 rounded-xl border p-2.5 text-left transition-all ${
                                  isDeskActive
                                    ? 'border-emerald-400 bg-emerald-50/80 ring-1 ring-emerald-300 dark:border-emerald-400 dark:bg-[#174e3f]/75'
                                    : 'border-transparent hover:border-gray-200 hover:bg-gray-50 dark:hover:border-slate-600 dark:hover:bg-[#20314d]'
                                }`}
                              >
                                <div className="flex items-center justify-between text-xs sm:text-[13px]">
                                  <span className="inline-flex items-center gap-2 font-bold text-gray-900 dark:text-white">
                                    <span
                                      className={`rounded px-1.5 py-0.5 text-xs font-extrabold text-white ${
                                        isDeskActive
                                          ? 'bg-emerald-600 dark:bg-emerald-500'
                                          : 'bg-primary-700 dark:bg-primary-600'
                                      }`}
                                    >
                                      {item.deskId}
                                    </span>
                                    <span className="text-gray-600 dark:text-slate-300">
                                      {item.bookingCount} session{item.bookingCount === 1 ? '' : 's'}
                                    </span>
                                  </span>
                                  <span className="font-extrabold tabular-nums text-gray-800 dark:text-slate-100">
                                    {item.hours}h ({item.percentage}%)
                                  </span>
                                </div>
                                <div className="h-2 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-[#20314d]">
                                  <div
                                    style={{ width: `${Math.max(4, item.percentage)}%` }}
                                    className={`h-full rounded-full transition-colors ${
                                      isDeskActive
                                        ? 'bg-emerald-500 dark:bg-emerald-400'
                                        : 'bg-primary-600 dark:bg-sky-400'
                                    }`}
                                  />
                                </div>
                              </button>
                            </li>
                          );
                        })}
                      </ul>

                      <MiniDeskUsageMap
                        desks={desks}
                        entrance={entrance}
                        deskBreakdown={researcherStats.deskBreakdown}
                        highlightedDeskIds={highlightedDeskIds}
                        highlightCaption={activeFocus?.caption || ''}
                        onHoverDesk={(deskId) =>
                          setHoveredFocus(
                            deskId
                              ? {
                                  key: `map:${deskId}`,
                                  deskIds: [deskId],
                                  caption: `Desk ${deskId}`,
                                }
                              : null,
                          )
                        }
                        onSelectDesk={(deskId) =>
                          toggleSelectFocus({
                            key: `desk:${deskId}`,
                            deskIds: [deskId],
                            caption: `Desk ${deskId}`,
                          })
                        }
                      />
                    </div>
                  </div>

                  {/* Right: Interactive Daily Sitting Log (Select / Hover highlights desk on left!) */}
                  <div className="flex flex-col overflow-hidden rounded-2xl border border-gray-200/80 bg-white p-4 sm:p-5 dark:border-slate-700/80 dark:bg-[#1b2942]">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <h5 className="text-xs sm:text-[13px] font-extrabold uppercase tracking-wider text-gray-800 dark:text-gray-100">
                        Daily Sitting Log ({researcherStats.dailyLog.length} day
                        {researcherStats.dailyLog.length === 1 ? '' : 's'})
                      </h5>
                      <span className="text-[11px] font-semibold text-gray-500 dark:text-slate-300">
                        Hover or click to highlight desk
                      </span>
                    </div>

                    <ul className="airi-scroll max-h-96 space-y-2.5 overflow-y-auto pr-1.5">
                      {researcherStats.dailyLog.map((day) => {
                        const daySpanMin = CLOSING_MIN - OPENING_MIN;
                        const dayDeskIds = Array.from(
                          new Set(day.slots.map((s) => s.deskId).filter(Boolean)),
                        );
                        const dayFocusKey = `day:${day.date}`;
                        const dayFocusObj = {
                          key: dayFocusKey,
                          deskIds: dayDeskIds,
                          caption: `${formatHumanDate(day.date)} → ${dayDeskIds.join(', ')}`,
                        };
                        const isDayPinned = selectedFocus?.key === dayFocusKey;
                        const isDayActive =
                          activeFocus?.key === dayFocusKey ||
                          (activeFocus?.key?.startsWith('desk:') &&
                            dayDeskIds.some((id) => highlightedDeskSet.has(id)));

                        return (
                          <li
                            key={day.date}
                            role="button"
                            tabIndex={0}
                            aria-pressed={isDayPinned}
                            onMouseEnter={() => setHoveredFocus(dayFocusObj)}
                            onMouseLeave={() => setHoveredFocus(null)}
                            onClick={() => toggleSelectFocus(dayFocusObj)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                toggleSelectFocus(dayFocusObj);
                              }
                            }}
                            className={`cursor-pointer rounded-xl border p-3 transition-all ${
                              isDayPinned
                                ? 'border-emerald-400 bg-emerald-50/70 ring-2 ring-emerald-300 dark:border-emerald-400 dark:bg-[#174e3f]/65 dark:ring-emerald-400/70'
                                : isDayActive
                                ? 'border-primary-400 bg-primary-50/60 dark:border-sky-400/80 dark:bg-[#243b67]'
                                : 'border-gray-200/80 bg-gray-50/70 hover:border-primary-300 dark:border-slate-700 dark:bg-[#1d2c45] dark:hover:border-sky-500/60'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="text-xs sm:text-sm font-extrabold text-gray-900 dark:text-white">
                                  {formatHumanDate(day.date)}
                                </span>
                                {isDayPinned && (
                                  <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-extrabold text-white">
                                    Selected
                                  </span>
                                )}
                              </div>
                              <span className="text-xs sm:text-sm font-extrabold tabular-nums text-primary-700 dark:text-sky-300">
                                {day.totalHours} hrs
                              </span>
                            </div>

                            <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
                              {day.slots.map((slot) => {
                                const slotKey = `slot:${slot.id}`;
                                const slotFocusObj = {
                                  key: slotKey,
                                  deskIds: slot.deskId ? [slot.deskId] : [],
                                  caption: `${slot.deskId} (${slot.startTime}–${slot.endTime})`,
                                };
                                const isSlotPinned = selectedFocus?.key === slotKey;
                                const isSlotDeskHighlighted =
                                  slot.deskId && highlightedDeskSet.has(slot.deskId);
                                const slotReservationId = String(
                                  slot.reservationId || '',
                                ).trim();
                                const canCancelSlot = Boolean(
                                  onCancelReservation &&
                                    slotReservationId &&
                                    (isAdmin || researcherStats.person?.isViewer !== false),
                                );
                                const isCancelingThisSlot =
                                  Boolean(slotReservationId) &&
                                  pendingCancelId === slotReservationId;

                                return (
                                  <div
                                    key={slot.id}
                                    onMouseEnter={(e) => {
                                      e.stopPropagation();
                                      setHoveredFocus(slotFocusObj);
                                    }}
                                    onMouseLeave={() => setHoveredFocus(dayFocusObj)}
                                    className={`inline-flex items-center gap-1 rounded-lg border p-0.5 transition-all ${
                                      isSlotPinned
                                        ? 'border-emerald-400 bg-emerald-600 text-white ring-2 ring-emerald-300'
                                        : isSlotDeskHighlighted
                                        ? 'border-emerald-400 bg-emerald-50 text-emerald-950 dark:border-emerald-400/80 dark:bg-[#174e3f] dark:text-emerald-50'
                                        : 'border-gray-200 bg-white text-gray-800 hover:border-primary-400 dark:border-slate-600 dark:bg-[#223352] dark:text-slate-100'
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        toggleSelectFocus(slotFocusObj);
                                      }}
                                      className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 font-bold tabular-nums focus:outline-none"
                                    >
                                      <span
                                        className={`rounded px-1.5 py-0.5 text-[10.5px] font-extrabold text-white ${
                                          isSlotPinned || isSlotDeskHighlighted
                                            ? 'bg-emerald-700 dark:bg-emerald-500'
                                            : 'bg-primary-700 dark:bg-primary-600'
                                        }`}
                                      >
                                        {slot.deskId}
                                      </span>
                                      <span>
                                        {slot.startTime} – {slot.endTime}
                                      </span>
                                    </button>

                                    {canCancelSlot && (
                                      <button
                                        type="button"
                                        disabled={Boolean(pendingCancelId)}
                                        title="Cancel reservation"
                                        aria-label={`Cancel reservation on ${slot.deskId} (${slot.startTime}–${slot.endTime} on ${day.date})`}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          onCancelReservation({
                                            id: slotReservationId,
                                            deskId: slot.deskId,
                                            date: day.date,
                                            startTime: slot.startTime,
                                            endTime: slot.endTime,
                                            bookedBy:
                                              researcherStats.person?.name ||
                                              viewer?.name ||
                                              'Researcher',
                                            avatarUrl:
                                              researcherStats.person?.avatarUrl ||
                                              viewer?.avatarUrl ||
                                              '',
                                            mine: Boolean(
                                              researcherStats.person?.isViewer ?? !isAdmin,
                                            ),
                                          });
                                        }}
                                        className="group/logcancel relative mr-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-rose-300/75 bg-rose-500 text-white shadow-sm transition-all duration-150 hover:scale-105 hover:border-rose-200 hover:bg-rose-400 focus:outline-none focus:ring-2 focus:ring-rose-300 disabled:opacity-40 dark:border-rose-300/55 dark:bg-rose-500 dark:text-white dark:hover:border-rose-200 dark:hover:bg-rose-400"
                                      >
                                        <CalendarCancelIcon className="h-3 w-3 shrink-0" />
                                        <span
                                          aria-hidden="true"
                                          className="pointer-events-none invisible absolute bottom-full right-0 z-20 mb-1.5 whitespace-nowrap rounded-md bg-slate-900/95 px-2 py-0.5 text-[10.5px] font-bold text-white opacity-0 shadow-md ring-1 ring-white/15 transition-opacity duration-150 group-hover/logcancel:visible group-hover/logcancel:opacity-100 group-focus-visible/logcancel:visible group-focus-visible/logcancel:opacity-100"
                                        >
                                          {isCancelingThisSlot
                                            ? 'Canceling…'
                                            : 'Cancel reservation'}
                                        </span>
                                      </button>
                                    )}
                                  </div>
                                );
                              })}
                            </div>

                            {/* Minimal 08:00 - 22:00 Presence Strip */}
                            <div className="mt-2.5">
                              <div className="relative h-2 w-full overflow-hidden rounded-full bg-gray-200/90 dark:bg-[#152034]">
                                {day.slots.map((slot) => {
                                  const leftPct = Math.max(
                                    0,
                                    Math.min(100, ((slot.startMin - OPENING_MIN) / daySpanMin) * 100),
                                  );
                                  const widthPct = Math.max(
                                    2,
                                    Math.min(
                                      100 - leftPct,
                                      ((slot.endMin - slot.startMin) / daySpanMin) * 100,
                                    ),
                                  );
                                  return (
                                    <div
                                      key={slot.id}
                                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                                      title={`${slot.deskId}: ${slot.startTime}–${slot.endTime} (${slot.hours}h)`}
                                      className="absolute top-0 bottom-0 rounded-full bg-emerald-500 dark:bg-emerald-400"
                                    />
                                  );
                                })}
                              </div>
                              <div className="mt-1 flex justify-between text-[10px] font-semibold text-gray-400 dark:text-slate-400">
                                <span>08:00</span>
                                <span>15:00</span>
                                <span>22:00</span>
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {/* ====================================================================
          2. SEPARATE ADMIN-ONLY SECTION: BEST PRESENCE WINDOW FINDER
             (Dedicated Date In, Date Out, Hours Dropdown, and Show Windows Button)
          ==================================================================== */}
      {isAdmin && (
        <section className="card overflow-hidden dark:border-slate-700/80 dark:bg-[#172338]">
          <div className="space-y-4 p-4 sm:p-5">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary-50 text-primary-600 dark:bg-[#254073] dark:text-sky-300">
                <FaLayerGroup className="h-4 w-4" />
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="text-sm sm:text-base font-extrabold text-gray-900 dark:text-white">
                    Best Presence Window Finder
                  </h4>
                  <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2 py-px text-[10.5px] font-bold text-indigo-800 dark:border-indigo-500/40 dark:bg-indigo-950/70 dark:text-indigo-200">
                    Admin Tool
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-gray-500 dark:text-slate-300">
                  Select a date range and target window duration to see each day’s best presence timeframe (and expand alternative options).
                </p>
              </div>
            </div>

            {/* Dedicated Filter Controls: Date In + Date Out + Hours Dropdown + Show Best Windows Button */}
            <div className="grid grid-cols-1 gap-3 border-t border-gray-200/70 pt-4 sm:grid-cols-2 lg:grid-cols-[185px_185px_180px_auto] lg:items-end dark:border-slate-700/70">
              <label className="block">
                <span className="mb-1 block text-xs font-bold text-gray-600 dark:text-slate-300">
                  Date In
                </span>
                <input
                  type="date"
                  value={winStartDate}
                  onChange={(e) => setWinStartDate(e.target.value)}
                  className="input py-2 text-sm sm:text-base font-semibold"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-bold text-gray-600 dark:text-slate-300">
                  Date Out
                </span>
                <input
                  type="date"
                  value={winEndDate}
                  min={winStartDate}
                  onChange={(e) => setWinEndDate(e.target.value)}
                  className="input py-2 text-sm sm:text-base font-semibold"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-bold text-gray-600 dark:text-slate-300">
                  Window Duration
                </span>
                <select
                  aria-label="Target window duration in hours"
                  value={windowHours}
                  onChange={(e) => setWindowHours(Number(e.target.value))}
                  className="select w-full py-2 text-sm sm:text-base font-semibold"
                >
                  {WINDOW_HOUR_OPTIONS.map((hrs) => (
                    <option key={hrs} value={hrs}>
                      {hrs} {hrs === 1 ? 'hour' : 'hours'}
                    </option>
                  ))}
                </select>
              </label>

              <div className="sm:col-span-2 lg:col-span-1 lg:justify-self-end">
                <button
                  type="button"
                  disabled={winRangeInvalid}
                  onClick={() => setShowBestWindows((v) => !v)}
                  aria-expanded={showBestWindows}
                  className={`inline-flex min-h-[42px] w-full lg:w-auto items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-bold transition-colors disabled:opacity-50 ${
                    showBestWindows
                      ? 'border border-gray-300 bg-gray-100 text-gray-800 hover:bg-gray-200 dark:border-slate-600 dark:bg-[#223352] dark:text-slate-100'
                      : 'bg-primary-600 text-white shadow-sm hover:bg-primary-700'
                  }`}
                >
                  <span>
                    {showBestWindows ? 'Hide Best Windows' : 'Show Best Windows'}
                  </span>
                  {showBestWindows ? (
                    <FaChevronUp className="h-3 w-3" />
                  ) : (
                    <FaChevronDown className="h-3 w-3" />
                  )}
                </button>
              </div>
            </div>

            {winRangeInvalid && (
              <p
                className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-200"
                role="alert"
              >
                Date Out must be on or after Date In.
              </p>
            )}
          </div>

          {showBestWindows && !winRangeInvalid && (
            <div
              className={`border-t border-gray-200/80 p-4 sm:p-5 transition-opacity duration-150 dark:border-slate-700/80 ${
                winLoading && hasWinLoadedOnce ? 'opacity-70' : 'opacity-100'
              }`}
            >
              {winError ? (
                <div
                  className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-800 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-200"
                  role="alert"
                >
                  {winError}
                </div>
              ) : winLoading && !hasWinLoadedOnce ? (
                <p className="py-6 text-center text-sm text-gray-500 dark:text-slate-300">
                  Calculating best presence windows across {winDates.length} day(s)…
                </p>
              ) : (
                <BestPresenceWindowsBoard
                  days={recommendations.days}
                  bestOverall={recommendations.bestOverall}
                  windowHours={windowHours}
                  roomLabel={roomNumber ? `room-${roomNumber}` : laboratory}
                  startDate={winStartDate}
                  endDate={winEndDate}
                  onJumpToBooking={onJumpToBooking}
                />
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
