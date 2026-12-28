'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  FaCompressArrowsAlt,
  FaSearchPlus,
  FaTools,
  FaBan,
  FaTimes,
} from 'react-icons/fa';
import ResearcherAvatar from './ResearcherAvatar';
import { CalendarCancelIcon } from './SmartCancelModal';
import {
  GRID_COLS,
  canCancelOrReleaseReservation,
  isOngoingReservation,
  normalizeEntrance,
} from './deskLogic';

function OccupantPopover({
  desk,
  allOccupants,
  date,
  now,
  canManageDesks,
  pendingId,
  onCancelReservation,
  onClose,
}) {
  const deskEndRow = desk.rowStart + desk.rowSpan - 1;
  const openUpward = desk.rowStart > 18 || deskEndRow > 27;
  const horizontalAlignCls =
    desk.colStart <= 4
      ? 'sm:left-0'
      : desk.colStart >= 9
      ? 'sm:right-0'
      : 'sm:left-1/2 sm:-translate-x-1/2';

  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false,
  );

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const mq = window.matchMedia('(max-width: 639px)');
    const update = () => setIsMobileViewport(mq.matches);
    update();
    mq.addEventListener?.('change', update);
    return () => mq.removeEventListener?.('change', update);
  }, []);

  const cardContent = (
    <div
      data-desk-popover="true"
      role="dialog"
      aria-label={`All occupants for desk ${desk.label || desk.deskId}`}
      onClick={(e) => e.stopPropagation()}
      className="max-h-[72dvh] sm:max-h-64 w-full sm:w-80 overflow-y-auto rounded-2xl border border-gray-200 bg-white p-3.5 text-left shadow-2xl ring-1 ring-slate-900/10 dark:border-slate-500/80 dark:bg-[#1a2740] dark:ring-white/10"
    >
      <div className="mb-2.5 flex items-center justify-between border-b border-gray-100 pb-2 dark:border-slate-700">
        <div className="flex items-center gap-1.5">
          <span className="rounded bg-primary-700 px-2 py-0.5 text-xs font-extrabold text-white dark:bg-primary-600 dark:text-white">
            {desk.label || desk.deskId}
          </span>
          <span className="text-xs sm:text-sm font-bold text-gray-800 dark:text-gray-100">
            {allOccupants.length === 1
              ? 'Multiple bookings on desk'
              : `${allOccupants.length} researchers on desk`}
          </span>
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          aria-label="Close occupants popover"
          className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-slate-700 dark:hover:text-gray-200"
        >
          <FaTimes className="h-3.5 w-3.5" />
        </button>
      </div>

      <ul className="space-y-2">
        {allOccupants.map((occ) => {
          const occCancelable = (occ.reservations || []).filter((r) =>
            canCancelOrReleaseReservation(r, date, now, canManageDesks),
          );

          return (
            <li
              key={occ.key}
              className="rounded-xl border border-gray-100 bg-gray-50/90 p-2.5 dark:border-slate-700 dark:bg-[#223352]"
            >
              <div className="flex items-center justify-between gap-2.5">
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <ResearcherAvatar
                    name={occ.bookedBy}
                    avatarUrl={occ.avatarUrl}
                    size="md"
                    mine={occ.mine}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <p className="break-words text-sm font-bold text-gray-900 dark:text-white">
                        {occ.bookedBy}
                      </p>
                      {occ.mine && (
                        <span className="shrink-0 rounded-full bg-primary-100 px-1.5 py-px text-[10px] font-extrabold text-primary-800 dark:border dark:border-sky-400/40 dark:bg-sky-950/80 dark:text-sky-200">
                          You
                        </span>
                      )}
                    </div>
                    <p className="text-xs sm:text-[13px] font-semibold tabular-nums text-gray-600 dark:text-sky-200">
                      {occ.intervalsText}
                    </p>
                  </div>
                </div>

                {occCancelable.length === 1 && onCancelReservation && (
                  <button
                    type="button"
                    disabled={Boolean(pendingId)}
                    title={
                      isOngoingReservation(occCancelable[0], date, now)
                        ? `Release reservation (${occCancelable[0].startTime}–${occCancelable[0].endTime})`
                        : `Cancel reservation (${occCancelable[0].startTime}–${occCancelable[0].endTime})`
                    }
                    aria-label={`Cancel reservation for ${occ.bookedBy} (${occCancelable[0].startTime}–${occCancelable[0].endTime})`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onClose();
                      onCancelReservation(occCancelable[0]);
                    }}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-rose-300/75 bg-rose-500 text-white shadow-sm transition-all hover:bg-rose-400 focus:outline-none focus:ring-2 focus:ring-rose-300 disabled:opacity-50"
                  >
                    <CalendarCancelIcon className="h-4 w-4 shrink-0" />
                  </button>
                )}
              </div>

              {occCancelable.length > 1 && onCancelReservation && (
                <div className="mt-2 flex flex-wrap justify-end gap-1.5 border-t border-gray-200/70 pt-1.5 dark:border-slate-600/70">
                  {occCancelable.map((r) => {
                    const ongoing = isOngoingReservation(r, date, now);
                    return (
                      <button
                        key={r.id}
                        type="button"
                        disabled={Boolean(pendingId)}
                        onClick={(e) => {
                          e.stopPropagation();
                          onClose();
                          onCancelReservation(r);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300/75 bg-rose-500 px-2.5 py-1 text-xs font-extrabold text-white shadow-sm transition-colors hover:bg-rose-400 disabled:opacity-50"
                      >
                        <CalendarCancelIcon className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          {pendingId === r.id
                            ? 'Working…'
                            : ongoing
                            ? `Release (${r.startTime}–${r.endTime})`
                            : `Cancel (${r.startTime}–${r.endTime})`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );

  if (isMobileViewport && typeof document !== 'undefined') {
    return createPortal(
      <div
        data-desk-popover="true"
        className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-950/65 p-2.5 backdrop-blur-sm"
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        {cardContent}
      </div>,
      document.body,
    );
  }

  return (
    <div
      data-desk-popover="true"
      className={`absolute z-40 ${horizontalAlignCls} ${
        openUpward ? 'bottom-full pb-1.5' : 'top-full pt-1.5'
      }`}
    >
      {cardContent}
    </div>
  );
}

function SplitOccupantHalf({
  occupant,
  isHorizontalDesk,
  zoomedMobile,
}) {
  return (
    <div
      className={`flex min-h-0 min-w-0 items-center justify-center p-1 sm:p-1.5 ${
        isHorizontalDesk
          ? 'flex-col text-center gap-1'
          : 'flex-row text-left gap-2 px-1.5 sm:px-2'
      }`}
    >
      <ResearcherAvatar
        name={occupant.bookedBy}
        avatarUrl={occupant.avatarUrl}
        size={zoomedMobile ? 'md' : 'deskSplit'}
        mine={occupant.mine}
      />
      <div className="min-w-0 max-w-full overflow-hidden">
        <div
          className={`flex items-center gap-1 ${
            isHorizontalDesk ? 'justify-center' : 'justify-start'
          }`}
        >
          <p
            className={`line-clamp-2 break-words font-extrabold text-slate-900 dark:text-white ${
              zoomedMobile
                ? 'text-xs sm:text-[13px] leading-tight'
                : 'text-[9.5px] leading-tight sm:text-xs lg:text-[13px] sm:leading-tight'
            }`}
            title={occupant.bookedBy}
          >
            {occupant.bookedBy}
          </p>
        </div>
        <p
          className={`truncate font-bold tabular-nums text-primary-700 dark:text-sky-200 ${
            zoomedMobile
              ? 'text-[11.5px] leading-tight'
              : 'text-[8.5px] leading-tight sm:text-[11px] lg:text-xs'
          }`}
          title={occupant.intervalsText}
        >
          {occupant.intervalsText}
        </p>
      </div>
    </div>
  );
}

function DeskTile({
  desk,
  model,
  isSelected,
  fitMobile,
  popoverOpen,
  onSelectDesk,
  onOpenPopover,
  onClosePopover,
  date,
  now,
  canManageDesks,
  pendingId,
  onCancelReservation,
}) {
  const isHorizontalDesk = desk.orientation === 'horizontal' || desk.colSpan >= desk.rowSpan;
  const isCompactHeightDesk = desk.rowSpan <= 7 && desk.colSpan >= 4;
  const zoomedMobile = !fitMobile;
  const isAvailable = model.status === 'AVAILABLE';
  const isSingle = model.status === 'OCCUPIED_SINGLE';
  const isSplitTwo = model.status === 'OCCUPIED_SPLIT_TWO';
  const isMultiOverflow = model.status === 'OCCUPIED_MULTI_OVERFLOW';
  const isOccupied = isSingle || isSplitTwo || isMultiOverflow;
  const isNonActive = model.status === 'MAINTENANCE' || model.status === 'DISABLED';
  const hasMine = model.allOccupants?.some((o) => o.mine);

  // Collect all cancelable reservations on this desk inside the active window
  const deskCancelable = isOccupied
    ? (model.allOccupants || [])
        .flatMap((o) => o.reservations || [])
        .filter((r) => canCancelOrReleaseReservation(r, date, now, canManageDesks))
    : [];

  let surfaceCls =
    'border-slate-300 bg-slate-100/90 text-slate-700 dark:border-slate-500/70 dark:bg-[#27364f] dark:text-slate-100';
  let headerCls = 'bg-slate-600 text-white dark:bg-slate-600 dark:text-slate-100';

  if (isAvailable) {
    surfaceCls =
      'border-emerald-500/90 bg-emerald-50/95 text-emerald-950 hover:bg-emerald-100/90 dark:border-emerald-400/80 dark:bg-[#174e3f] dark:text-emerald-50 dark:hover:bg-[#1c5e4c] cursor-pointer';
    headerCls =
      'bg-emerald-600 text-white dark:bg-emerald-600 dark:text-white';
  } else if (isOccupied) {
    surfaceCls = hasMine
      ? 'border-primary-500/90 bg-primary-50/95 text-slate-900 hover:bg-primary-100/85 dark:border-sky-400/85 dark:bg-[#254073] dark:text-white dark:hover:bg-[#2b4a85] cursor-pointer'
      : 'border-indigo-300/95 bg-indigo-50/80 text-slate-900 hover:bg-indigo-100/80 dark:border-indigo-400/75 dark:bg-[#2b395e] dark:text-slate-50 dark:hover:bg-[#32436e] cursor-pointer';
    headerCls = hasMine
      ? 'bg-primary-600 text-white dark:bg-primary-600 dark:text-white'
      : 'bg-indigo-600 text-white dark:bg-indigo-600/95 dark:text-white';
  } else if (isNonActive) {
    surfaceCls =
      'border-dashed border-slate-300 bg-slate-100/75 text-slate-500 dark:border-slate-500/60 dark:bg-[#243247]/80 dark:text-slate-300 cursor-not-allowed opacity-85';
    headerCls =
      'bg-slate-200/90 text-slate-600 dark:bg-slate-700 dark:text-slate-300';
  }

  const selectionRingCls = isSelected
    ? 'ring-[3px] ring-primary-600 dark:ring-sky-300 ring-offset-2 ring-offset-white dark:ring-offset-[#20314d] shadow-xl z-20'
    : popoverOpen
    ? 'z-30 shadow-xl'
    : 'shadow-md';

  return (
    <div
      style={{
        gridColumn: `${desk.colStart} / span ${desk.colSpan}`,
        gridRow: `${desk.rowStart} / span ${desk.rowSpan}`,
      }}
      onMouseEnter={() => {
        if (isMultiOverflow && typeof window !== 'undefined' && window.innerWidth >= 640) {
          onOpenPopover(desk.deskId);
        }
      }}
      onMouseLeave={() => {
        if (
          isMultiOverflow &&
          popoverOpen &&
          typeof window !== 'undefined' &&
          window.innerWidth >= 640
        ) {
          onClosePopover();
        }
      }}
      className="relative min-h-0 min-w-0"
    >
      <div
        role="button"
        tabIndex={isNonActive ? -1 : 0}
        aria-pressed={isSelected}
        aria-disabled={isNonActive}
        title={
          isNonActive && model.notes
            ? `${desk.label || desk.deskId} (${model.status}): ${model.notes}`
            : `${desk.label || desk.deskId} — ${model.status.replace(/_/g, ' ')}`
        }
        onClick={() => {
          if (!isNonActive) {
            onSelectDesk(desk.deskId);
          }
        }}
        onKeyDown={(e) => {
          if (!isNonActive && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            onSelectDesk(desk.deskId);
          }
        }}
        className={`flex h-full w-full flex-col overflow-hidden rounded-xl border-2 transition-all select-none ${surfaceCls} ${selectionRingCls}`}
      >
        {/* Top Desk Header Bar: Desk Label on Left | FREE, +N / 2x, & CalendarCancelIcon on Right */}
        <div
          className={`flex shrink-0 items-center justify-between gap-1 px-1.5 py-0.5 sm:px-2 sm:py-1 ${headerCls}`}
        >
          <span
            className={`font-extrabold tracking-tight leading-none ${
              zoomedMobile
                ? 'text-xs sm:text-sm'
                : 'text-[10.5px] sm:text-sm lg:text-[15px]'
            }`}
          >
            {desk.label || desk.deskId}
          </span>

          <div className="flex items-center gap-1">
            {isAvailable && (
              <span
                className={`font-extrabold uppercase tracking-wider leading-none opacity-95 ${
                  zoomedMobile
                    ? 'text-[10.5px]'
                    : 'text-[8.5px] sm:text-[11px] lg:text-xs'
                }`}
              >
                FREE
              </span>
            )}

            {isSplitTwo && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (popoverOpen) onClosePopover();
                  else onOpenPopover(desk.deskId);
                }}
                title="View both researchers on this desk"
                aria-expanded={popoverOpen}
                className="inline-flex h-4 sm:h-5 items-center justify-center rounded-full bg-white/90 px-1.5 sm:px-2 text-[9px] sm:text-[11px] font-extrabold leading-none text-slate-900 shadow-sm transition-transform hover:scale-105"
              >
                2×
              </button>
            )}

            {isMultiOverflow && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (popoverOpen) onClosePopover();
                  else onOpenPopover(desk.deskId);
                }}
                aria-expanded={popoverOpen}
                title={`View all ${model.allOccupants.length} researchers on ${desk.label || desk.deskId}`}
                aria-label={`Show all ${model.allOccupants.length} occupants on ${desk.label || desk.deskId}`}
                className="inline-flex h-4 sm:h-5 items-center justify-center rounded-full bg-amber-300 px-1.5 sm:px-2 text-[9.5px] sm:text-[11px] font-extrabold leading-none text-slate-950 shadow-sm ring-1 ring-white/90 transition-transform hover:scale-105 hover:bg-amber-200"
              >
                +{model.extraCount}
              </button>
            )}

            {deskCancelable.length > 0 && onCancelReservation && (
              <button
                type="button"
                disabled={Boolean(pendingId)}
                title={
                  deskCancelable.length === 1
                    ? `Cancel reservation (${deskCancelable[0].startTime}–${deskCancelable[0].endTime})`
                    : `View & cancel reservations on ${desk.label || desk.deskId}`
                }
                aria-label={`Cancel reservation on ${desk.label || desk.deskId}`}
                onClick={(e) => {
                  e.stopPropagation();
                  if (deskCancelable.length === 1) {
                    onCancelReservation(deskCancelable[0]);
                  } else {
                    if (popoverOpen) onClosePopover();
                    else onOpenPopover(desk.deskId);
                  }
                }}
                className="inline-flex h-4 w-4 sm:h-[21px] sm:w-[21px] items-center justify-center rounded-md border border-rose-200/80 bg-rose-500 text-white shadow-sm transition-all hover:scale-110 hover:bg-rose-400 focus:outline-none focus:ring-2 focus:ring-white disabled:opacity-50"
              >
                <CalendarCancelIcon className="h-2.5 w-2.5 sm:h-3 sm:w-3 shrink-0" />
              </button>
            )}
          </div>
        </div>

        {/* Desk Body */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {isAvailable && (
            <div className="flex flex-1 flex-col items-center justify-center px-1.5 py-1 sm:px-2.5 text-center">
              <span
                className={`font-extrabold tracking-wide text-emerald-800 dark:text-emerald-100 ${
                  zoomedMobile
                    ? 'text-xs sm:text-sm'
                    : 'text-[10px] sm:text-sm lg:text-[15px]'
                }`}
              >
                AVAILABLE
              </span>
              {model.otherHint && (
                <span
                  className={`mt-1 line-clamp-2 font-semibold text-emerald-900/85 dark:text-emerald-100/90 ${
                    zoomedMobile
                      ? 'text-[11px] leading-snug'
                      : 'text-[8.5px] leading-tight sm:text-xs lg:text-[13px] sm:leading-snug'
                  }`}
                  title={model.otherHint}
                >
                  {model.otherHint}
                </span>
              )}
            </div>
          )}

          {isSingle && model.occupant && (
            <div
              className={`flex flex-1 items-center justify-center p-1 sm:p-2 ${
                isCompactHeightDesk
                  ? 'flex-col text-center gap-1 sm:flex-row sm:text-left sm:gap-2.5 lg:gap-3'
                  : 'flex-col text-center gap-1 sm:gap-1.5'
              }`}
            >
              <ResearcherAvatar
                name={model.occupant.bookedBy}
                avatarUrl={model.occupant.avatarUrl}
                size={
                  isCompactHeightDesk
                    ? zoomedMobile
                      ? 'lg'
                      : 'deskSingleHorizontal'
                    : zoomedMobile
                    ? 'xl'
                    : 'deskSingle'
                }
                mine={model.occupant.mine}
              />
              <div className="min-w-0 max-w-full">
                <p
                  className={`line-clamp-2 break-words px-0.5 font-extrabold text-slate-900 dark:text-white ${
                    zoomedMobile
                      ? 'text-xs sm:text-sm leading-tight'
                      : 'text-[10px] leading-tight sm:text-xs lg:text-[14.5px] sm:leading-tight'
                  }`}
                  title={model.occupant.bookedBy}
                >
                  {model.occupant.bookedBy}
                </p>
                <p
                  className={`mt-0.5 truncate px-0.5 font-bold tabular-nums text-primary-700 dark:text-sky-200 ${
                    zoomedMobile
                      ? 'text-[11.5px] leading-tight'
                      : 'text-[8.5px] leading-tight sm:text-[11.5px] lg:text-[13px]'
                  }`}
                  title={model.occupant.intervalsText}
                >
                  {model.occupant.intervalsText}
                </p>
              </div>
            </div>
          )}

          {(isSplitTwo || isMultiOverflow) && (
            <div
              className={`grid min-h-0 flex-1 ${
                isHorizontalDesk
                  ? 'grid-cols-2 divide-x divide-slate-300/80 dark:divide-slate-400/30'
                  : 'grid-rows-2 divide-y divide-slate-300/80 dark:divide-slate-400/30'
              }`}
            >
              {model.visibleOccupants.slice(0, 2).map((occ) => (
                <SplitOccupantHalf
                  key={occ.key}
                  occupant={occ}
                  isHorizontalDesk={isHorizontalDesk}
                  zoomedMobile={zoomedMobile}
                />
              ))}
            </div>
          )}

          {isNonActive && (
            <div className="flex flex-1 flex-col items-center justify-center gap-1.5 p-1.5 text-center">
              {model.status === 'MAINTENANCE' ? (
                <FaTools className="h-4 w-4 sm:h-5 sm:w-5 opacity-80" aria-hidden="true" />
              ) : (
                <FaBan className="h-4 w-4 sm:h-5 sm:w-5 opacity-80" aria-hidden="true" />
              )}
              <span
                className={`font-extrabold uppercase tracking-wider ${
                  zoomedMobile ? 'text-xs' : 'text-[9px] sm:text-xs lg:text-sm'
                }`}
              >
                {model.status}
              </span>
              {model.notes && (
                <span className="hidden sm:line-clamp-2 px-1.5 text-[11.5px] lg:text-xs opacity-90">
                  {model.notes}
                </span>
              )}
            </div>
          )}

          {model.status === 'CHECK_TIME' && (
            <div className="flex flex-1 items-center justify-center p-2 text-center text-xs sm:text-sm font-bold">
              Check Time Window
            </div>
          )}
        </div>
      </div>

      {/* Scrollable Hover / Tap Occupants Popover (3+ overflow, 2-split, or multi-slot same-user inspect) */}
      {popoverOpen && (model.allOccupants?.length >= 2 || deskCancelable.length >= 2) && (
        <OccupantPopover
          desk={desk}
          allOccupants={model.allOccupants}
          date={date}
          now={now}
          canManageDesks={canManageDesks}
          pendingId={pendingId}
          onCancelReservation={onCancelReservation}
          onClose={onClosePopover}
        />
      )}
    </div>
  );
}

export function OccupancyTimelineBar({ timeline, activeWindowStart, activeWindowEnd, className = '' }) {
  if (!timeline?.slots?.length) return null;

  return (
    <div className={`card overflow-hidden dark:bg-[#172338] dark:border-slate-700/80 ${className}`}>
      <div className="flex items-center justify-between border-b border-gray-200 bg-gray-50/80 px-4 py-3 dark:border-slate-700/80 dark:bg-[#1d2c45]">
        <h3 className="text-xs sm:text-sm lg:text-[15px] font-extrabold uppercase tracking-wider text-gray-800 dark:text-gray-100">
          Reserved Desks per 30-Minute Interval (08:00–22:00)
        </h3>
      </div>

      <div className="p-3 sm:p-4">
        {/* Desktop / Tablet (md+): 2 x 14 bands with larger, clearer text */}
        <div className="hidden space-y-3 md:block">
          {timeline.bands.map((band, bIdx) => (
            <div
              key={bIdx}
              className="grid overflow-hidden rounded-xl border border-gray-200 dark:border-slate-700"
              style={{ gridTemplateColumns: 'repeat(14, minmax(0, 1fr))' }}
            >
              {band.map((slot) => {
                const inSelectedWindow =
                  typeof activeWindowStart === 'number' &&
                  typeof activeWindowEnd === 'number' &&
                  slot.startMin >= activeWindowStart &&
                  slot.endMin <= activeWindowEnd;
                return (
                  <div
                    key={slot.index}
                    title={`${slot.startTime}–${slot.endTime}: ${slot.count} / ${timeline.capacity} desks occupied`}
                    className={`border-r border-gray-200/80 text-center last:border-r-0 dark:border-slate-700 ${
                      inSelectedWindow ? 'ring-1 ring-inset ring-primary-500/65 dark:ring-sky-400/80' : ''
                    }`}
                  >
                    <div
                      className={`border-b border-gray-200/80 py-1.5 text-xs lg:text-[13px] font-extrabold tabular-nums dark:border-slate-700 ${
                        inSelectedWindow
                          ? 'bg-primary-100/95 text-primary-900 dark:bg-sky-900/80 dark:text-sky-100'
                          : 'bg-gray-100/95 text-gray-800 dark:bg-[#223352] dark:text-slate-100'
                      }`}
                    >
                      {slot.label}
                    </div>
                    <div
                      style={{ backgroundColor: slot.color.bg, color: slot.color.fg }}
                      className="py-2 text-sm lg:text-base font-extrabold tabular-nums"
                    >
                      {slot.count}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        {/* Phone (< sm: 4 columns) & Small Tablet (sm..md: 7 columns) so text is large & zero horizontal overflow */}
        <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5 md:hidden">
          {timeline.slots.map((slot) => {
            const inSelectedWindow =
              typeof activeWindowStart === 'number' &&
              typeof activeWindowEnd === 'number' &&
              slot.startMin >= activeWindowStart &&
              slot.endMin <= activeWindowEnd;
            return (
              <div
                key={slot.index}
                className={`overflow-hidden rounded-lg border text-center ${
                  inSelectedWindow
                    ? 'border-primary-500 dark:border-sky-400 ring-1 ring-primary-500/40 dark:ring-sky-400/50'
                    : 'border-gray-200 dark:border-slate-700'
                }`}
              >
                <div
                  className={`py-1 text-xs font-extrabold tabular-nums ${
                    inSelectedWindow
                      ? 'bg-primary-100 text-primary-900 dark:bg-sky-900/80 dark:text-sky-100'
                      : 'bg-gray-100 text-gray-800 dark:bg-[#223352] dark:text-slate-100'
                  }`}
                >
                  {slot.label}
                </div>
                <div
                  style={{ backgroundColor: slot.color.bg, color: slot.color.fg }}
                  className="py-1.5 text-sm font-extrabold tabular-nums"
                >
                  {slot.count}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function MinimalDoorGlyph({ className = 'h-4 w-4 shrink-0' }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      {/* Minimalist architectural doorway frame + slightly ajar door leaf */}
      <path d="M4 17V3.25A1.25 1.25 0 0 1 5.25 2h9.5A1.25 1.25 0 0 1 16 3.25V17" />
      <path d="M2.25 17h15.5" />
      <path d="M5.5 2.75 11.75 4.75V17" />
      <circle cx="9.75" cy="10.5" r="0.85" fill="currentColor" stroke="none" />
    </svg>
  );
}

function MinimalEntranceMarker({ entrance, fitMobile }) {
  return (
    <div
      aria-label="Room entrance"
      title="Room Entrance"
      style={{
        gridColumn: `${entrance.colStart} / span ${entrance.colSpan}`,
        gridRow: `${entrance.rowStart} / span ${entrance.rowSpan}`,
      }}
      className="pointer-events-none relative z-10 min-h-0 min-w-0 select-none"
    >
      <div className="relative flex h-full w-full items-center justify-center gap-1 sm:gap-1.5 overflow-hidden rounded-lg border border-amber-500/45 bg-amber-50/75 px-1.5 py-0.5 text-slate-800 shadow-sm dark:border-amber-300/35 dark:bg-[#17243b]/95 dark:text-amber-100/95">
        <MinimalDoorGlyph
          className={`${
            fitMobile
              ? 'h-3.5 w-3.5 sm:h-5 sm:w-5'
              : 'h-4 w-4 sm:h-5 sm:w-5'
          } shrink-0 text-amber-700 dark:text-amber-300`}
        />
        <span
          className={`truncate font-extrabold uppercase leading-none ${
            fitMobile
              ? 'text-[7.5px] tracking-[0.11em] sm:text-[10.5px] sm:tracking-[0.18em]'
              : 'text-[9.5px] tracking-[0.16em] sm:text-[10.5px] sm:tracking-[0.18em]'
          }`}
        >
          ENTRANCE
        </span>
      </div>
    </div>
  );
}

export default function SpatialFloorPlan({
  roomNumber,
  labTitle,
  desks = [],
  entrance = null,
  deskModels = {},
  selectedDeskId = '',
  onSelectDesk,
  startTime,
  endTime,
  date,
  now,
  canManageDesks = false,
  pendingId = '',
  onCancelReservation,
  className = '',
}) {
  const [fitMobile, setFitMobile] = useState(true);
  const [openPopoverDeskId, setOpenPopoverDeskId] = useState('');
  const canvasRef = useRef(null);

  useEffect(() => {
    if (!openPopoverDeskId) return undefined;
    const handleOutside = (e) => {
      if (e.target?.closest?.('[data-desk-popover="true"]')) return;
      if (canvasRef.current && !canvasRef.current.contains(e.target)) {
        setOpenPopoverDeskId('');
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    return () => document.removeEventListener('pointerdown', handleOutside);
  }, [openPopoverDeskId]);

  const roomHeading = roomNumber
    ? `Room ${roomNumber} — Spatial Floor Plan`
    : `${labTitle || 'Laboratory'} — Spatial Floor Plan`;

  const resolvedEntrance = useMemo(
    () => normalizeEntrance(entrance, desks),
    [entrance, desks],
  );

  return (
    <div
      ref={canvasRef}
      className={`card overflow-visible dark:bg-[#172338] dark:border-slate-700/80 ${className}`}
    >
      {/* Floor Plan Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-t-2xl border-b border-gray-200 bg-gray-50/90 px-3.5 py-3 sm:px-4 dark:border-slate-700/80 dark:bg-[#1d2c45]">
        <div>
          <h3 className="text-sm sm:text-base font-extrabold tracking-tight text-gray-900 dark:text-white">
            {roomHeading}
          </h3>
          <p className="text-xs sm:text-sm text-gray-500 dark:text-slate-300">
            Showing occupancy for{' '}
            <span className="font-bold text-gray-800 dark:text-white">
              {startTime}–{endTime}
            </span>{' '}
            • Tap any desk to select
          </p>
        </div>

        <div className="flex w-full flex-wrap items-center justify-between gap-2 sm:w-auto sm:justify-end">
          {/* Legend Pills */}
          <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] sm:text-xs font-bold">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-emerald-800 dark:border-emerald-400/50 dark:bg-[#174e3f] dark:text-emerald-100">
              <span className="h-2 w-2 rounded-full bg-emerald-500 dark:bg-emerald-400" />
              Available
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-300 bg-indigo-50 px-2.5 py-0.5 text-indigo-900 dark:border-indigo-400/50 dark:bg-[#2b395e] dark:text-indigo-100">
              <span className="h-2 w-2 rounded-full bg-indigo-500 dark:bg-indigo-300" />
              Occupied
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-primary-300 bg-primary-50 px-2.5 py-0.5 text-primary-800 dark:border-sky-400/60 dark:bg-[#254073] dark:text-sky-100">
              <span className="h-2 w-2 rounded-full bg-primary-600 dark:bg-sky-300" />
              Selected
            </span>
          </div>

          {/* Phone / Tablet Fit Screen <-> Zoom Detail toggle */}
          <button
            type="button"
            onClick={() => setFitMobile((v) => !v)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-gray-300 bg-white px-3 py-1.5 text-xs font-extrabold text-gray-800 shadow-sm transition-colors hover:bg-gray-100 lg:hidden dark:border-slate-600 dark:bg-slate-800 dark:text-gray-100 dark:hover:bg-slate-700"
          >
            {fitMobile ? (
              <>
                <FaSearchPlus className="h-3.5 w-3.5 text-primary-600 dark:text-sky-400" />
                <span>Zoom Detail</span>
              </>
            ) : (
              <>
                <FaCompressArrowsAlt className="h-3.5 w-3.5 text-primary-600 dark:text-sky-400" />
                <span>Fit Screen</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* 14 x 40 Spatial Room Canvas — Lighter Architectural Steel-Blue Surface in Dark Mode */}
      <div
        className={`${
          fitMobile ? 'overflow-visible' : 'overflow-x-auto lg:overflow-visible'
        } rounded-b-2xl bg-slate-100/90 p-2 sm:p-3 dark:bg-[#18263d]`}
      >
        <div
          className={`relative mx-auto rounded-2xl border border-slate-200/95 bg-white/95 p-2 sm:p-3 shadow-inner dark:border-slate-600/75 dark:bg-[#20314d] ${
            fitMobile ? 'min-w-0' : 'min-w-[620px]'
          } lg:min-w-0`}
        >
          {/* Phone Fit Screen: 13px rows; Phone Zoom Detail: 16px rows; Desktop: 17px rows */}
          <div
            className={`grid ${
              fitMobile
                ? 'gap-[3px] [grid-template-rows:repeat(40,13px)] sm:gap-1 sm:[grid-template-rows:repeat(40,15px)] lg:gap-1.5 lg:[grid-template-rows:repeat(40,17px)]'
                : 'gap-1.5 [grid-template-rows:repeat(40,16px)] lg:[grid-template-rows:repeat(40,17px)]'
            }`}
            style={{
              gridTemplateColumns: `repeat(${GRID_COLS}, minmax(0, 1fr))`,
            }}
          >
            {desks.map((desk) => {
              const model = deskModels[desk.deskId] || { status: 'AVAILABLE', bookable: true };
              return (
                <DeskTile
                  key={desk.deskId}
                  desk={desk}
                  model={model}
                  isSelected={selectedDeskId === desk.deskId}
                  fitMobile={fitMobile}
                  popoverOpen={openPopoverDeskId === desk.deskId}
                  onSelectDesk={(id) => {
                    onSelectDesk(selectedDeskId === id ? '' : id);
                  }}
                  onOpenPopover={(id) => setOpenPopoverDeskId(id)}
                  onClosePopover={() => setOpenPopoverDeskId('')}
                  date={date}
                  now={now}
                  canManageDesks={canManageDesks}
                  pendingId={pendingId}
                  onCancelReservation={onCancelReservation}
                />
              );
            })}

            {resolvedEntrance && (
              <MinimalEntranceMarker
                entrance={resolvedEntrance}
                fitMobile={fitMobile}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
