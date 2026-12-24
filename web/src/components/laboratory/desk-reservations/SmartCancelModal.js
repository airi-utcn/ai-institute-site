'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  FaExclamationTriangle,
  FaTimes,
  FaDoorOpen,
} from 'react-icons/fa';
import { useFocusTrap } from '@/lib/useFocusTrap';
import ResearcherAvatar from './ResearcherAvatar';
import {
  canCancelOrReleaseReservation,
  formatHumanDate,
  isOngoingReservation,
} from './deskLogic';

export function CalendarCancelIcon({ className = 'h-3.5 w-3.5' }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="3" y="4" width="18" height="18" rx="3" />
      <line x1="16" y1="2" x2="16" y2="6" />
      <line x1="8" y1="2" x2="8" y2="6" />
      <line x1="3" y1="9.5" x2="21" y2="9.5" />
      <line x1="9.5" y1="13" x2="14.5" y2="18" />
      <line x1="14.5" y1="13" x2="9.5" y2="18" />
    </svg>
  );
}

export default function SmartCancelModal({
  open,
  onClose,
  date,
  startTime = '',
  endTime = '',
  now,
  selectedDeskId,
  reservations = [],
  confirmTarget = null,
  canManageDesks = false,
  pendingId = '',
  onConfirmCancel,
}) {
  const [mounted, setMounted] = useState(false);
  const dialogCardRef = useRef(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useFocusTrap({
    active: Boolean(open && mounted),
    containerRef: dialogCardRef,
    onEscape: () => {
      if (!pendingId) onClose();
    },
    lockScroll: true,
    restoreFocus: true,
  });

  if (!open || !mounted) return null;

  const actionable = reservations.filter((r) =>
    canCancelOrReleaseReservation(r, date, now, canManageDesks),
  );

  const onSelectedDesk = selectedDeskId
    ? actionable.filter((r) => r.deskId === selectedDeskId)
    : [];
  const otherBookings = selectedDeskId
    ? actionable.filter((r) => r.deskId !== selectedDeskId)
    : actionable;

  // Direct 1-booking cancel shows confirmation popup; multi-booking list cancels immediately upon selection (no double popup).
  const activeConfirm = confirmTarget || null;

  const renderRow = (r, highlighted = false) => {
    const ongoing = isOngoingReservation(r, date, now);
    const isBusy = pendingId === r.id;

    return (
      <li
        key={r.id}
        className={`flex flex-col gap-2.5 rounded-xl border p-3 transition-colors sm:flex-row sm:items-center sm:justify-between sm:gap-3 ${
          highlighted
            ? 'border-primary-300 bg-primary-50/70 dark:border-sky-500/45 dark:bg-[#20314d]'
            : 'border-gray-200 bg-gray-50/80 dark:border-slate-700/80 dark:bg-[#1d2c45]/80'
        }`}
      >
        <div className="flex min-w-0 items-center gap-3">
          <ResearcherAvatar
            name={r.bookedBy}
            avatarUrl={r.avatarUrl}
            size="md"
            mine={r.mine}
          />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center rounded-md bg-primary-700 px-2 py-0.5 text-xs font-extrabold text-white dark:bg-primary-600 dark:text-white">
                {r.deskId}
              </span>
              <span className="text-sm font-bold tabular-nums text-gray-900 dark:text-white">
                {r.startTime}–{r.endTime}
              </span>
              {ongoing && (
                <span className="inline-flex items-center rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-800 dark:bg-sky-950/70 dark:text-sky-200">
                  Ongoing now
                </span>
              )}
            </div>
            <p className="mt-0.5 truncate text-xs text-gray-600 dark:text-slate-300">
              {r.bookedBy}
              {r.mine ? ' (You)' : ''}
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={Boolean(pendingId)}
          onClick={() => onConfirmCancel(r)}
          className="inline-flex min-h-[38px] w-full shrink-0 items-center justify-center gap-1.5 rounded-xl border border-rose-400/70 bg-rose-500 px-3.5 py-2 text-xs font-extrabold text-white shadow-sm transition-colors hover:bg-rose-600 focus:outline-none focus:ring-2 focus:ring-rose-300 disabled:opacity-50 sm:min-h-0 sm:w-auto sm:py-1.5 dark:border-rose-300/45 dark:bg-rose-500 dark:text-white dark:hover:bg-rose-400"
        >
          {ongoing ? (
            <FaDoorOpen className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <CalendarCancelIcon className="h-3.5 w-3.5 shrink-0" />
          )}
          <span>
            {isBusy
              ? ongoing
                ? 'Releasing…'
                : 'Canceling…'
              : ongoing
              ? 'Release'
              : 'Cancel'}
          </span>
        </button>
      </li>
    );
  };

  const confirmDate = activeConfirm?.date || date;
  const isConfirmBusy = Boolean(activeConfirm && pendingId === activeConfirm.id);
  const isConfirmOngoing = Boolean(
    activeConfirm && isOngoingReservation(activeConfirm, confirmDate, now),
  );

  const modalContent = (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-950/70 p-2.5 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="smart-cancel-modal-title"
      onClick={(event) => {
        if (event.target === event.currentTarget && !pendingId) onClose();
      }}
    >
      <div
        ref={dialogCardRef}
        tabIndex={-1}
        className="card flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl shadow-2xl focus:outline-none dark:border-slate-700 dark:bg-[#172338]"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-gray-200 bg-gray-50 px-4 py-3.5 sm:px-5 sm:py-4 dark:border-slate-700/80 dark:bg-[#1d2c45]">
          <div className="flex min-w-0 items-center gap-2.5">
            {activeConfirm && (
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-600 dark:border-rose-400/40 dark:bg-rose-500/20 dark:text-rose-300">
                <FaExclamationTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            )}
            <div className="min-w-0">
              <h3
                id="smart-cancel-modal-title"
                className="truncate text-sm sm:text-base font-bold text-gray-900 dark:text-white"
              >
                {activeConfirm
                  ? 'Confirm Booking Cancellation'
                  : 'Select Booking to Cancel'}
              </h3>
              <p className="truncate text-xs text-gray-500 dark:text-slate-300">
                {formatHumanDate(confirmDate)}
                {!activeConfirm && startTime && endTime ? ` · ${startTime}–${endTime}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={Boolean(pendingId)}
            onClick={onClose}
            aria-label="Close modal"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-200/70 hover:text-gray-800 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
          >
            <FaTimes className="h-4 w-4" />
          </button>
        </div>

        {/* Body: Single-Booking Confirmation Popup vs Immediate Multi-Booking List */}
        {activeConfirm ? (
          <>
            <div className="space-y-3.5 overflow-y-auto p-4 sm:space-y-4 sm:p-5">
              <p className="text-sm leading-relaxed text-gray-700 dark:text-slate-200">
                {activeConfirm.mine ? (
                  <>
                    Are you sure you want to cancel your booking on desk{' '}
                    <strong className="font-extrabold text-gray-900 dark:text-white">
                      {activeConfirm.deskId}
                    </strong>
                    ?
                  </>
                ) : (
                  <>
                    Are you sure you want to cancel{' '}
                    <strong className="font-extrabold text-gray-900 dark:text-white">
                      {activeConfirm.bookedBy}
                    </strong>
                    ’s booking on desk{' '}
                    <strong className="font-extrabold text-gray-900 dark:text-white">
                      {activeConfirm.deskId}
                    </strong>
                    ?
                  </>
                )}
              </p>

              {/* Selected Booking Details Card */}
              <div className="rounded-xl border border-gray-200 bg-gray-50/90 p-3 sm:p-3.5 dark:border-slate-600/80 dark:bg-[#20314d]">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200/80 pb-2.5 dark:border-slate-600/70">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center rounded-md bg-primary-700 px-2.5 py-0.5 text-xs font-extrabold text-white dark:bg-primary-600">
                      Desk {activeConfirm.deskId}
                    </span>
                    {confirmDate && (
                      <span className="text-xs font-bold text-gray-600 dark:text-slate-300">
                        {formatHumanDate(confirmDate)}
                      </span>
                    )}
                  </div>
                  <span className="text-xs sm:text-sm font-extrabold tabular-nums text-gray-900 dark:text-sky-200">
                    {activeConfirm.startTime} – {activeConfirm.endTime}
                  </span>
                </div>

                <div className="mt-2.5 flex items-center justify-between gap-2.5">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <ResearcherAvatar
                      name={activeConfirm.bookedBy}
                      avatarUrl={activeConfirm.avatarUrl}
                      size="sm"
                      mine={activeConfirm.mine}
                    />
                    <span className="break-words text-sm font-bold text-gray-900 dark:text-white">
                      {activeConfirm.bookedBy}
                    </span>
                  </div>
                </div>
              </div>

              <p className="text-xs leading-relaxed text-gray-500 dark:text-slate-300">
                Once canceled, this time slot on{' '}
                <strong className="text-gray-700 dark:text-white">
                  {activeConfirm.deskId}
                </strong>{' '}
                immediately becomes available for other colleagues.
              </p>
            </div>

            <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-gray-200 bg-gray-50 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5 dark:border-slate-700/80 dark:bg-[#1d2c45]">
              <button
                type="button"
                disabled={Boolean(pendingId)}
                onClick={onClose}
                className="inline-flex min-h-[42px] w-full items-center justify-center rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-xs sm:min-h-0 sm:w-auto sm:py-2 sm:text-[13px] font-bold text-gray-700 transition-colors hover:bg-gray-100 disabled:opacity-50 dark:border-slate-600 dark:bg-[#223352] dark:text-slate-100 dark:hover:bg-slate-700"
              >
                Keep Booking
              </button>

              <button
                type="button"
                disabled={Boolean(pendingId)}
                onClick={() => onConfirmCancel(activeConfirm)}
                className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl border border-rose-400/70 bg-rose-500 px-4 py-2.5 text-xs sm:min-h-0 sm:w-auto sm:py-2 sm:text-[13px] font-extrabold text-white shadow-sm transition-colors hover:bg-rose-600 focus:outline-none focus:ring-2 focus:ring-rose-300 disabled:opacity-50 dark:border-rose-300/50 dark:bg-rose-500 dark:text-white dark:hover:bg-rose-400"
              >
                <CalendarCancelIcon className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {isConfirmBusy
                    ? isConfirmOngoing
                      ? 'Releasing…'
                      : 'Canceling…'
                    : 'Yes, Cancel Booking'}
                </span>
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="space-y-3.5 overflow-y-auto p-4 sm:space-y-4 sm:p-5">
              {actionable.length === 0 ? (
                <div className="rounded-xl border border-dashed border-gray-200 p-6 text-center text-sm text-gray-500 dark:border-slate-700 dark:text-slate-300">
                  You have no desk bookings to cancel on{' '}
                  <strong className="text-gray-700 dark:text-white">
                    {formatHumanDate(date)}
                  </strong>
                  .
                </div>
              ) : (
                <>
                  <p className="text-xs leading-relaxed text-gray-600 dark:text-slate-300">
                    Tap <strong>Cancel</strong> next to the reservation you want to remove.
                  </p>

                  {selectedDeskId && onSelectedDesk.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-primary-600 dark:text-sky-400">
                        Selected Desk ({selectedDeskId})
                      </p>
                      <ul className="space-y-2">
                        {onSelectedDesk.map((r) => renderRow(r, true))}
                      </ul>
                    </div>
                  )}

                  {selectedDeskId && onSelectedDesk.length === 0 && (
                    <p className="rounded-lg bg-gray-100 px-3 py-2 text-xs text-gray-600 dark:bg-[#20314d] dark:text-slate-200">
                      No active booking on <strong>{selectedDeskId}</strong>
                      {startTime && endTime ? ` during ${startTime}–${endTime}` : ''}. Showing bookings in this time window:
                    </p>
                  )}

                  {otherBookings.length > 0 && (
                    <div className="space-y-2">
                      {selectedDeskId && onSelectedDesk.length > 0 && (
                        <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400">
                          {canManageDesks ? 'Other Active Bookings Today' : 'Your Other Bookings Today'}
                        </p>
                      )}
                      <ul className="space-y-2">
                        {otherBookings.map((r) => renderRow(r, false))}
                      </ul>
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="flex shrink-0 justify-end border-t border-gray-200 bg-gray-50 px-4 py-3 sm:px-5 dark:border-slate-700/80 dark:bg-[#1d2c45]">
              <button
                type="button"
                onClick={onClose}
                className="btn-secondary btn-sm min-h-[40px] w-full sm:min-h-0 sm:w-auto"
              >
                Close
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
}
