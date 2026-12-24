'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FaMapMarkedAlt,
  FaChartBar,
  FaCog,
  FaClock,
  FaTimes,
  FaSyncAlt,
  FaSearch,
  FaBuilding,
  FaCalendarAlt,
} from 'react-icons/fa';
import { isIsoDate, nowInTimetableTimeZone } from '@/lib/timetable';
import {
  performClientSignOut,
  subscribeToAuthSync,
  syncSessionFingerprint,
} from '@/lib/auth/clientSignOut';
import ResearcherAvatar from './desk-reservations/ResearcherAvatar';
import SpatialFloorPlan, {
  OccupancyTimelineBar,
} from './desk-reservations/SpatialFloorPlan';
import SmartCancelModal, {
  CalendarCancelIcon,
} from './desk-reservations/SmartCancelModal';
import FloorPlanEditor from './desk-reservations/FloorPlanEditor';
import DeskAnalyticsView from './desk-reservations/DeskAnalyticsView';
import ColleagueFinderView from './desk-reservations/ColleagueFinderView';
import InstituteOccupancyView from './desk-reservations/InstituteOccupancyView';
import {
  TIME_OPTIONS_30M,
  buildDefaultDesksForCount,
  buildPeopleDirectoryMap,
  canCancelOrReleaseReservation,
  computeDaySig,
  computeDeskDisplayModel,
  computeSmartBookingWindow,
  computeTimelineStats,
  findViewerWindowConflicts,
  formatHumanDate,
  isOngoingReservation,
  isValidTimeWindow,
  normalizeCrossRoomReservation,
  normalizeDesks,
  normalizeEntrance,
  normalizeReservation,
  normalizeViewer,
  parseTimeToMinutes,
  validateBookingRequest,
} from './desk-reservations/deskLogic';

const ENDPOINT = '/api/lab-desk-reservations';
const ACTIVE_POLL_MS = 4_000;
const IDLE_POLL_MS = 12_000;
const IDLE_AFTER_MS = 60_000;

function InstitutionalKeyIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-5 w-5 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="8" cy="15" r="4" />
      <path d="m10.85 12.15 7.4-7.4a2 2 0 0 1 2.83 2.83l-7.4 7.4" />
      <path d="m16 6 2 2" />
      <path d="m18 4 2 2" />
    </svg>
  );
}

async function requestDeskApi(query = '', options = {}) {
  const response = await fetch(`${ENDPOINT}${query}`, {
    ...options,
    cache: 'no-store',
  });
  const payload =
    response.status === 204 ? null : await response.json().catch(() => null);

  if (!response.ok) {
    const err = new Error(payload?.error || '');
    err.status = response.status;
    err.code = payload?.code || '';
    throw err;
  }
  return payload;
}

export default function LaboratoryDeskReservations({
  laboratory,
  roomNumber = '',
  labTitle = '',
  defaultDeskCount = 12,
  labPeople = [],
  loginReturnTo = '/',
}) {
  const router = useRouter();
  const [now, setNow] = useState(null);
  const [selectedDate, setSelectedDate] = useState('');
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('17:00');
  const [selectedDeskId, setSelectedDeskId] = useState('');
  const [selectedReservationId, setSelectedReservationId] = useState('');
  const [mode, setMode] = useState('floorplan'); // 'floorplan' | 'analytics' | 'editor' | 'colleagues'

  const [desks, setDesks] = useState(() =>
    buildDefaultDesksForCount(defaultDeskCount),
  );
  const [entrance, setEntrance] = useState(() =>
    normalizeEntrance(null, buildDefaultDesksForCount(defaultDeskCount)),
  );
  const [reservations, setReservations] = useState([]);
  const [myOtherReservations, setMyOtherReservations] = useState([]);
  const [apiPeople, setApiPeople] = useState([]);
  const [viewer, setViewer] = useState(null);

  const [initialLoaded, setInitialLoaded] = useState(false);
  const [loadingDay, setLoadingDay] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [signInRequired, setSignInRequired] = useState(false);

  const [pendingAction, setPendingAction] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [confirmCancelTarget, setConfirmCancelTarget] = useState(null);
  const [colleagueQuery, setColleagueQuery] = useState('');
  const [submittedColleagueQuery, setSubmittedColleagueQuery] = useState('');
  const [colleagueSearchNonce, setColleagueSearchNonce] = useState(0);
  const [analyticsRefreshNonce, setAnalyticsRefreshNonce] = useState(0);
  const [sessionEpoch, setSessionEpoch] = useState(0);
  const [calendarInviteMode, setCalendarInviteMode] = useState('default_on');
  const [sendCalendarInvite, setSendCalendarInvite] = useState(true);
  const userToggledCalendarInviteRef = useRef(false);

  useEffect(() => {
    userToggledCalendarInviteRef.current = false;
  }, [laboratory]);
  const [analyticsViewState, setAnalyticsViewState] = useState({
    inspectorMode: 'person',
    selectedDeskId: '',
    selectedPersonKey: '',
    activePreset: 'next-7',
    startDate: '',
    endDate: '',
  });

  const handleRequireSignIn = useCallback(() => {
    setViewer(null);
    setSignInRequired(true);
  }, []);

  const promptCancelReservation = useCallback((reservation) => {
    if (!reservation?.id || mutationInFlightRef.current) return;
    setConfirmCancelTarget(reservation);
    setCancelModalOpen(true);
  }, []);

  const initializedClockRef = useRef(false);
  const lastSigRef = useRef('');
  const lastActivityRef = useRef(Date.now());
  const pollInFlightRef = useRef(false);
  const mutationInFlightRef = useRef(false);
  const activeDateRef = useRef('');
  const viewerRef = useRef(null);
  const signInRequiredRef = useRef(false);
  const apiPeopleRef = useRef(apiPeople);
  const desksRef = useRef(desks);
  const entranceRef = useRef(entrance);
  const myOtherReservationsRef = useRef(myOtherReservations);
  const dayFetchAbortRef = useRef(null);
  const pollAbortRef = useRef(null);
  const dayReqSeqRef = useRef(0);
  viewerRef.current = viewer;
  signInRequiredRef.current = signInRequired;
  apiPeopleRef.current = apiPeople;
  desksRef.current = desks;
  entranceRef.current = entrance;
  myOtherReservationsRef.current = myOtherReservations;

  // 1. Bucharest wall-clock & smart initial window
  useEffect(() => {
    const tick = () => {
      const current = nowInTimetableTimeZone();
      setNow(current);
      if (!initializedClockRef.current) {
        initializedClockRef.current = true;
        const smart = computeSmartBookingWindow(current, null);
        setSelectedDate(smart.date);
        setStartTime(smart.startTime);
        setEndTime(smart.endTime);
        if (smart.rolledToTomorrow) {
          setFeedback({
            error: false,
            message: `Showing tomorrow (${formatHumanDate(smart.date)}) since today's booking hours have ended.`,
          });
        }
      }
    };
    tick();
    const timer = setInterval(tick, 15_000);
    return () => clearInterval(timer);
  }, []);

  const date = selectedDate || now?.date || '';
  activeDateRef.current = date;

  // Directory lookup combining Strapi lab members + API people + viewer
  const directoryMap = useMemo(
    () =>
      buildPeopleDirectoryMap(
        labPeople,
        apiPeople,
        viewer ? [viewer] : [],
      ),
    [labPeople, apiPeople, viewer],
  );

  // Normalize payload from GET / POST
  const applyDayPayload = useCallback(
    (data, targetDate, { forceApply = false } = {}) => {
      if (!data || typeof data !== 'object') return;
      if (targetDate && activeDateRef.current && targetDate !== activeDateRef.current) {
        return;
      }

      const nextApiPeople = [
        ...(Array.isArray(data.people) ? data.people : []),
        ...(Array.isArray(data.colleagues) ? data.colleagues : []),
      ];
      if (nextApiPeople.length > 0) {
        setApiPeople(nextApiPeople);
      }

      const curViewer = viewerRef.current;
      const freshDir = buildPeopleDirectoryMap(
        labPeople,
        nextApiPeople.length > 0 ? nextApiPeople : apiPeopleRef.current,
        data.viewer ? [data.viewer] : curViewer ? [curViewer] : [],
      );

      if (data.viewer || data.user) {
        const normViewer = normalizeViewer(data.viewer || data.user, freshDir);
        if (normViewer) {
          const prevEmail = String(viewerRef.current?.email || '')
            .trim()
            .toLowerCase();
          const nextEmail = String(normViewer.email || '').trim().toLowerCase();
          if (prevEmail && nextEmail && prevEmail !== nextEmail) {
            setSelectedDeskId('');
            setSelectedReservationId('');
            setCancelModalOpen(false);
            setConfirmCancelTarget(null);
            setAnalyticsViewState({
              inspectorMode: 'person',
              selectedDeskId: '',
              selectedPersonKey: '',
              activePreset: 'next-7',
              startDate: '',
              endDate: '',
            });
            setSessionEpoch((e) => e + 1);
            setAnalyticsRefreshNonce((n) => n + 1);
          }
          setViewer(normViewer);
          if (nextEmail) {
            syncSessionFingerprint({
              authenticated: true,
              user: {
                name: normViewer.name,
                email: nextEmail,
                avatarUrl: normViewer.avatarUrl || null,
              },
            });
          }
        }
      } else {
        setViewer((prev) =>
          prev || {
            name: 'Authenticated Member',
            email: '',
            avatarUrl: '',
            personSlug: '',
            canManageDesks: false,
          },
        );
      }

      if (data.unchanged === true && !forceApply) {
        if (typeof data.sig === 'string' && data.sig) {
          lastSigRef.current = data.sig;
        }
        return;
      }

      const rawDesks = data.desks || data.layout?.desks || data.laboratory?.desks;
      const nextDesks = Array.isArray(rawDesks) && rawDesks.length > 0
        ? normalizeDesks(rawDesks, defaultDeskCount)
        : null;
      if (nextDesks) {
        setDesks(nextDesks);
      }

      const rawEntrance = data.room?.entrance || data.entrance || data.layout?.entrance;
      const rawInviteMode = data.room?.calendarInviteMode;
      if (
        rawInviteMode === 'disabled' ||
        rawInviteMode === 'opt_in' ||
        rawInviteMode === 'default_on' ||
        rawInviteMode === 'mandatory'
      ) {
        setCalendarInviteMode(rawInviteMode);
        if (rawInviteMode === 'mandatory') {
          setSendCalendarInvite(true);
        } else if (!userToggledCalendarInviteRef.current) {
          setSendCalendarInvite(rawInviteMode === 'default_on');
        }
      }
      const nextEntrance = rawEntrance
        ? normalizeEntrance(rawEntrance, nextDesks || desksRef.current)
        : null;
      if (nextEntrance) {
        setEntrance(nextEntrance);
      }

      const nextOtherReservations = Array.isArray(data.myOtherReservations)
        ? data.myOtherReservations
            .map((r) => normalizeCrossRoomReservation(r, targetDate))
            .filter(Boolean)
        : null;
      if (nextOtherReservations) {
        setMyOtherReservations(nextOtherReservations);
      }

      if (Array.isArray(data.reservations)) {
        const normRes = data.reservations
          .map((r) => normalizeReservation(r, freshDir, targetDate))
          .filter(Boolean);
        const computedSig =
          typeof data.sig === 'string' && data.sig
            ? data.sig
            : computeDaySig(
                normRes,
                nextDesks || desksRef.current,
                nextEntrance || entranceRef.current,
                nextOtherReservations || myOtherReservationsRef.current,
              );

        if (forceApply || computedSig !== lastSigRef.current) {
          lastSigRef.current = computedSig;
          setReservations(normRes);
        }
      }
    },
    [labPeople, defaultDeskCount],
  );

  // 2. Initial & Date-Change Fetch
  const fetchDaySchedule = useCallback(
    async (targetDate, { silent = false, useSig = false } = {}) => {
      if (!isIsoDate(targetDate) || !laboratory) return;
      if (silent && (pollInFlightRef.current || mutationInFlightRef.current)) return;

      let controller;
      let reqId = 0;
      if (silent) {
        pollInFlightRef.current = true;
        if (pollAbortRef.current) pollAbortRef.current.abort();
        controller = new AbortController();
        pollAbortRef.current = controller;
      } else {
        if (dayFetchAbortRef.current) dayFetchAbortRef.current.abort();
        if (pollAbortRef.current) {
          pollAbortRef.current.abort();
          pollAbortRef.current = null;
          pollInFlightRef.current = false;
        }
        controller = new AbortController();
        dayFetchAbortRef.current = controller;
        dayReqSeqRef.current += 1;
        reqId = dayReqSeqRef.current;
        setLoadingDay(true);
        setLoadError('');
      }

      const params = new URLSearchParams({
        laboratory,
        date: targetDate,
      });
      if (useSig && lastSigRef.current) {
        params.set('sig', lastSigRef.current);
      }

      try {
        const data = await requestDeskApi(`?${params.toString()}`, {
          signal: controller.signal,
        });
        if (controller.signal.aborted || targetDate !== activeDateRef.current) return;
        setSignInRequired(false);
        applyDayPayload(data, targetDate, { forceApply: !useSig });
        setInitialLoaded(true);
        setLoadError('');
      } catch (err) {
        if (
          controller.signal.aborted ||
          err?.name === 'AbortError' ||
          targetDate !== activeDateRef.current
        ) {
          return;
        }
        if (err?.status === 401) {
          setViewer(null);
          setSignInRequired(true);
          setInitialLoaded(true);
          syncSessionFingerprint({ authenticated: false, user: null });
          return;
        }
        if (!silent) {
          setLoadError(err?.message || 'Could not load the room schedule.');
          setInitialLoaded(true);
        }
      } finally {
        if (silent) {
          if (pollAbortRef.current === controller) {
            pollAbortRef.current = null;
            pollInFlightRef.current = false;
          }
        } else if (!controller.signal.aborted && reqId === dayReqSeqRef.current) {
          dayFetchAbortRef.current = null;
          setLoadingDay(false);
        }
      }
    },
    [laboratory, applyDayPayload],
  );

  useEffect(() => {
    return () => {
      if (dayFetchAbortRef.current) dayFetchAbortRef.current.abort();
      if (pollAbortRef.current) pollAbortRef.current.abort();
    };
  }, []);

  useEffect(() => {
    if (!isIsoDate(date)) return;
    lastSigRef.current = '';
    fetchDaySchedule(date, { silent: false, useSig: false });
  }, [date, laboratory, fetchDaySchedule]);

  // 2b. Site-Wide Cross-Tab & BFCache Sign-Out Synchronization
  const resetToSignedOut = useCallback(() => {
    lastSigRef.current = '';
    setViewer(null);
    setReservations([]);
    setMyOtherReservations([]);
    setSelectedDeskId('');
    setSelectedReservationId('');
    setCancelModalOpen(false);
    setConfirmCancelTarget(null);
    setAnalyticsViewState({
      inspectorMode: 'person',
      selectedDeskId: '',
      selectedPersonKey: '',
      activePreset: 'next-7',
      startDate: '',
      endDate: '',
    });
    setColleagueQuery('');
    setSubmittedColleagueQuery('');
    setMode('floorplan');
    setFeedback(null);
    setLoadError('');
    setSigningOut(false);
    setSignInRequired(true);
    setInitialLoaded(true);
    setLoadingDay(false);
  }, []);

  useEffect(() => {
    return subscribeToAuthSync({
      getCurrentEmail: () =>
        signInRequiredRef.current ? '' : viewerRef.current?.email || '',
      onSignedOut: () => {
        resetToSignedOut();
      },
      onSignedIn: () => {
        setSignInRequired(false);
        setAnalyticsRefreshNonce((n) => n + 1);
        if (isIsoDate(activeDateRef.current)) {
          lastSigRef.current = '';
          fetchDaySchedule(activeDateRef.current, { silent: false, useSig: false });
        }
      },
      onSessionChanged: () => {
        lastSigRef.current = '';
        setMyOtherReservations([]);
        setSelectedDeskId('');
        setSelectedReservationId('');
        setCancelModalOpen(false);
        setConfirmCancelTarget(null);
        setAnalyticsViewState({
          inspectorMode: 'person',
          selectedDeskId: '',
          selectedPersonKey: '',
          activePreset: 'next-7',
          startDate: '',
          endDate: '',
        });
        setFeedback(null);
        setSignInRequired(false);
        setSessionEpoch((e) => e + 1);
        setAnalyticsRefreshNonce((n) => n + 1);
        if (isIsoDate(activeDateRef.current)) {
          fetchDaySchedule(activeDateRef.current, { silent: false, useSig: false });
        }
        router.refresh();
      },
    });
  }, [resetToSignedOut, fetchDaySchedule, router]);

  const handleRoomSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    await performClientSignOut({ redirectTo: '/' });
  };

  // 3. Battery-Safe Adaptive Live Sync (4s active, 12s idle, paused when hidden or in editor/modal)
  useEffect(() => {
    if (signInRequired || !initialLoaded || mode !== 'floorplan' || !isIsoDate(date)) {
      return undefined;
    }

    const markActivity = () => {
      lastActivityRef.current = Date.now();
    };

    const onVisibilityOrFocus = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        markActivity();
        fetchDaySchedule(activeDateRef.current, { silent: true, useSig: true });
      }
    };

    const events = ['pointerdown', 'keydown', 'touchstart'];
    events.forEach((ev) => window.addEventListener(ev, markActivity, { passive: true }));
    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    window.addEventListener('focus', onVisibilityOrFocus);

    let timerId = null;
    const scheduleNextTick = () => {
      const idleMs = Date.now() - lastActivityRef.current;
      const isIdle = idleMs >= IDLE_AFTER_MS;
      const delay = isIdle ? IDLE_POLL_MS : ACTIVE_POLL_MS;

      timerId = setTimeout(async () => {
        if (
          typeof document !== 'undefined' &&
          !document.hidden &&
          !cancelModalOpen &&
          !mutationInFlightRef.current
        ) {
          await fetchDaySchedule(activeDateRef.current, { silent: true, useSig: true });
        }
        scheduleNextTick();
      }, delay);
    };

    scheduleNextTick();

    return () => {
      if (timerId) clearTimeout(timerId);
      events.forEach((ev) => window.removeEventListener(ev, markActivity));
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.removeEventListener('focus', onVisibilityOrFocus);
    };
  }, [signInRequired, initialLoaded, mode, date, cancelModalOpen, fetchDaySchedule]);

  // Ensure non-admins cannot stay in editor mode
  useEffect(() => {
    if (mode === 'editor' && !viewer?.canManageDesks) {
      setMode('floorplan');
    }
  }, [mode, viewer?.canManageDesks]);

  // 4. Computed Floor Plan Occupancy & 28-Slot Heatmap Models
  const validWindow = isValidTimeWindow(startTime, endTime);
  const winStartMin = parseTimeToMinutes(startTime);
  const winEndMin = parseTimeToMinutes(endTime);
  const bookingValidationMsg = useMemo(
    () => (now ? validateBookingRequest({ date, startTime, endTime, now }) : ''),
    [date, startTime, endTime, now],
  );

  const deskModels = useMemo(() => {
    const map = {};
    for (const d of desks) {
      map[d.deskId] = computeDeskDisplayModel(
        d,
        reservations,
        startTime,
        endTime,
        validWindow,
      );
    }
    return map;
  }, [desks, reservations, startTime, endTime, validWindow]);

  const counts = useMemo(() => {
    let activeTotal = 0;
    let available = 0;
    let occupied = 0;
    for (const d of desks) {
      const m = deskModels[d.deskId];
      if (!m || m.status === 'MAINTENANCE' || m.status === 'DISABLED') continue;
      activeTotal += 1;
      if (m.status === 'AVAILABLE') available += 1;
      else if (m.status.startsWith('OCCUPIED')) occupied += 1;
    }
    return { activeTotal, available, occupied };
  }, [desks, deskModels]);

  const timeline = useMemo(
    () => computeTimelineStats(reservations, counts.activeTotal || desks.length || 12),
    [reservations, counts.activeTotal, desks.length],
  );

  const selectedDesk = useMemo(
    () => desks.find((d) => d.deskId === selectedDeskId) || null,
    [desks, selectedDeskId],
  );
  const selectedDeskModel = selectedDesk ? deskModels[selectedDesk.deskId] : null;

  const viewerWindowConflicts = useMemo(
    () =>
      validWindow
        ? findViewerWindowConflicts({
            startTime,
            endTime,
            roomReservations: reservations,
            myOtherReservations,
            currentRoomNumber: roomNumber,
            currentLabTitle: labTitle,
          })
        : [],
    [validWindow, startTime, endTime, reservations, myOtherReservations, roomNumber, labTitle],
  );

  const canBookSelectedDesk = Boolean(
    selectedDesk &&
      selectedDeskModel?.bookable &&
      validWindow &&
      !bookingValidationMsg &&
      viewerWindowConflicts.length === 0 &&
      !pendingAction &&
      !loadingDay,
  );

  const sortedDailyReservations = useMemo(
    () =>
      [...reservations].sort(
        (a, b) =>
          a.startMin - b.startMin ||
          a.deskId.localeCompare(b.deskId, undefined, { numeric: true }),
      ),
    [reservations],
  );

  // Strictly sync the Desk Reservation card's Cancel Booking button & modal
  // with the currently displayed [Time In, Time Out) floor plan window.
  const windowReservations = useMemo(() => {
    if (!validWindow || winStartMin < 0 || winEndMin <= winStartMin) {
      return [];
    }
    return sortedDailyReservations.filter(
      (r) => r.startMin < winEndMin && r.endMin > winStartMin,
    );
  }, [sortedDailyReservations, validWindow, winStartMin, winEndMin]);

  const windowCancelableReservations = useMemo(
    () =>
      windowReservations.filter((r) =>
        canCancelOrReleaseReservation(r, date, now, Boolean(viewer?.canManageDesks)),
      ),
    [windowReservations, date, now, viewer?.canManageDesks],
  );

  const actionableCount = windowCancelableReservations.length;

  const selectedDeskCancelable = useMemo(
    () =>
      selectedDesk
        ? windowCancelableReservations.filter((r) => r.deskId === selectedDesk.deskId)
        : [],
    [selectedDesk, windowCancelableReservations],
  );

  const localColleagueMatches = useMemo(() => {
    const raw = colleagueQuery.trim().toLowerCase();
    if (!raw) return [];
    const fold = (s) =>
      String(s || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
    const qFolded = fold(raw);
    return sortedDailyReservations.filter((r) => fold(r.bookedBy).includes(qFolded));
  }, [colleagueQuery, sortedDailyReservations]);

  // 5. Handlers: Date Change, Reserve Desk, Cancel / Early Release, Jump From Analytics
  const handleDateChange = (nextDate) => {
    if (!nextDate || nextDate === date) return;
    setSelectedDate(nextDate);
    setMyOtherReservations([]);
    setSelectedReservationId('');
    setFeedback(null);
  };

  const handleReserveSelectedDesk = async (event) => {
    event.preventDefault();
    if (!canBookSelectedDesk || !selectedDesk || mutationInFlightRef.current) return;

    mutationInFlightRef.current = true;
    setPendingAction('create');
    setFeedback(null);

    try {
      const headers = { 'Content-Type': 'application/json' };
      if (viewer?.email) {
        headers['x-airi-expected-email'] = viewer.email;
      }
      const payload = await requestDeskApi('', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          laboratory,
          date,
          desk: selectedDesk.deskNumber,
          deskId: selectedDesk.deskId,
          startTime,
          endTime,
          ...(calendarInviteMode === 'mandatory' ||
          (calendarInviteMode !== 'disabled' && sendCalendarInvite)
            ? { sendCalendarInvite: true }
            : {}),
        }),
      });

      // Immediately reflect viewer's photo, name & time interval on the selected desk!
      const rawCreated = payload?.reservation || {
        id: `temp-${Date.now()}`,
        desk: selectedDesk.deskNumber,
        deskId: selectedDesk.deskId,
        date,
        startTime,
        endTime,
        bookedBy: viewer?.name || 'You',
        personSlug: viewer?.personSlug || '',
        avatarUrl: viewer?.avatarUrl || '',
        mine: true,
      };
      const enrichedCreated = normalizeReservation(
        {
          ...rawCreated,
          deskId: rawCreated.deskId || selectedDesk.deskId,
          avatarUrl: rawCreated.avatarUrl || viewer?.avatarUrl || '',
          personSlug: rawCreated.personSlug || viewer?.personSlug || '',
          mine: true,
        },
        directoryMap,
        date,
      );

      if (Array.isArray(payload?.reservations)) {
        applyDayPayload(payload, date, { forceApply: true });
      } else if (enrichedCreated) {
        setReservations((prev) => {
          const filtered = prev.filter((r) => r.id !== enrichedCreated.id);
          const next = [...filtered, enrichedCreated];
          lastSigRef.current = computeDaySig(next, desks);
          return next;
        });
      }

      setFeedback({
        error: false,
        message: payload?.calendarInviteSent
          ? `Reserved ${selectedDesk.label || selectedDesk.deskId} for ${startTime}–${endTime} • Outlook / Teams calendar invite sent.`
          : `Reserved ${selectedDesk.label || selectedDesk.deskId} for ${startTime}–${endTime}.`,
      });

      // Confirm canonical server state silently
      setAnalyticsRefreshNonce((n) => n + 1);
      mutationInFlightRef.current = false;
      fetchDaySchedule(date, { silent: true, useSig: false });
    } catch (err) {
      if (err?.status === 401) {
        setViewer(null);
        setSignInRequired(true);
        return;
      }
      if (err?.status === 409 && err?.code === 'SESSION_MISMATCH') {
        lastSigRef.current = '';
        setSelectedDeskId('');
        setSelectedReservationId('');
        setSessionEpoch((e) => e + 1);
        setAnalyticsRefreshNonce((n) => n + 1);
        setFeedback({
          error: true,
          message:
            err.message ||
            'Your active account changed in another tab. Refreshed your session—please review and reserve again.',
        });
        mutationInFlightRef.current = false;
        fetchDaySchedule(date, { silent: false, useSig: false });
        return;
      }
      setFeedback({
        error: true,
        message: err?.message || 'Could not reserve this desk. Please try again.',
      });
      if (err?.status === 404 || err?.status === 409) {
        mutationInFlightRef.current = false;
        fetchDaySchedule(date, { silent: true, useSig: false });
      }
    } finally {
      setPendingAction('');
      mutationInFlightRef.current = false;
    }
  };

  const handleCancelReservation = async (reservation) => {
    if (!reservation?.id || mutationInFlightRef.current) return;
    mutationInFlightRef.current = true;
    setPendingAction(reservation.id);
    setFeedback(null);

    const targetDate = reservation.date || date;
    const isSameFloorPlanDate = !reservation.date || reservation.date === date;
    const wasOngoing = isOngoingReservation(reservation, targetDate, now);

    try {
      const params = new URLSearchParams({
        id: reservation.id,
        laboratory,
        date: targetDate,
      });
      const headers = {};
      if (viewer?.email) {
        headers['x-airi-expected-email'] = viewer.email;
      }
      const payload = await requestDeskApi(`?${params.toString()}`, {
        method: 'DELETE',
        headers,
      });

      if (isSameFloorPlanDate) {
        if (payload?.reservation && payload?.releasedEarly) {
          const updated = normalizeReservation(payload.reservation, directoryMap, date);
          setReservations((prev) => {
            const next = prev.map((r) => (r.id === reservation.id && updated ? updated : r));
            lastSigRef.current = computeDaySig(next, desks);
            return next;
          });
        } else {
          setReservations((prev) => {
            const next = prev.filter((r) => r.id !== reservation.id);
            lastSigRef.current = computeDaySig(next, desks);
            return next;
          });
        }
      }

      setCancelModalOpen(false);
      setConfirmCancelTarget(null);
      setAnalyticsRefreshNonce((n) => n + 1);
      setFeedback({
        error: false,
        message: wasOngoing
          ? `Released ${reservation.deskId} early — desk is now free for teammates.`
          : `Canceled reservation on ${reservation.deskId} (${reservation.startTime}–${reservation.endTime}${
              !isSameFloorPlanDate ? ` on ${formatHumanDate(targetDate)}` : ''
            }).`,
      });

      mutationInFlightRef.current = false;
      if (isSameFloorPlanDate) {
        fetchDaySchedule(date, { silent: true, useSig: false });
      }
    } catch (err) {
      if (err?.status === 401) {
        setViewer(null);
        setSignInRequired(true);
        return;
      }
      if (err?.status === 409 && err?.code === 'SESSION_MISMATCH') {
        lastSigRef.current = '';
        setCancelModalOpen(false);
        setConfirmCancelTarget(null);
        setSelectedDeskId('');
        setSelectedReservationId('');
        setSessionEpoch((e) => e + 1);
        setAnalyticsRefreshNonce((n) => n + 1);
        setFeedback({
          error: true,
          message:
            err.message ||
            'Your active account changed in another tab. Refreshed your session—please review and try again.',
        });
        mutationInFlightRef.current = false;
        fetchDaySchedule(date, { silent: false, useSig: false });
        return;
      }
      setFeedback({
        error: true,
        message: err?.message || 'Could not cancel or release this booking.',
      });
      if (err?.status === 404 || err?.status === 409) {
        setAnalyticsRefreshNonce((n) => n + 1);
        mutationInFlightRef.current = false;
        if (isSameFloorPlanDate) {
          fetchDaySchedule(date, { silent: true, useSig: false });
        }
      }
    } finally {
      setPendingAction('');
      mutationInFlightRef.current = false;
    }
  };

  const handleJumpFromAnalytics = ({
    date: targetDate,
    startTime: targetStart,
    endTime: targetEnd,
    deskId: targetDeskId,
  }) => {
    if (targetDate) setSelectedDate(targetDate);
    if (targetStart) setStartTime(targetStart);
    if (targetEnd) setEndTime(targetEnd);
    setSelectedReservationId('');
    if (targetDeskId) setSelectedDeskId(targetDeskId);
    setMode('floorplan');
    if (targetDeskId) {
      setFeedback({
        error: false,
        message: `Highlighted Desk ${targetDeskId}${
          targetStart && targetEnd ? ` (${targetStart}–${targetEnd})` : ''
        } on ${formatHumanDate(targetDate || date)}.`,
      });
    } else if (targetStart && targetEnd) {
      setFeedback({
        error: false,
        message: `Loaded recommended window (${targetStart}–${targetEnd} on ${formatHumanDate(
          targetDate || date,
        )}). Tap any green desk on the map to reserve!`,
      });
    }
  };

  // ============================================================================
  // RENDER: 401 INSTITUTIONAL LOGIN GATE (AIRi @ UTCN Card)
  // ============================================================================
  if (signInRequired) {
    return (
      <section className="card content-padding mx-auto max-w-lg space-y-5">
        <div className="space-y-2">
          <p className="text-subtle text-xs font-semibold uppercase tracking-widest">
            AIRI @ UTCN
          </p>
          <h2 className="text-2xl font-semibold text-gray-900 dark:text-gray-100">
            Sign in to reserve a desk
          </h2>
          <p className="text-body text-sm">
            Reservations are available to authenticated members of the institute.
            Sign in with your institutional account to view the live room map,
            reserve a desk, or explore team occupancy analytics.
          </p>
        </div>

        <a
          href={`/api/auth/login?returnTo=${encodeURIComponent(loginReturnTo)}`}
          className="btn-primary flex w-full items-center justify-center gap-3"
        >
          <InstitutionalKeyIcon />
          <span>Continue to institutional sign-in</span>
        </a>

        <p className="text-muted text-xs leading-relaxed">
          You will be redirected to the institutional identity provider. Your
          password is never shared with this site.
        </p>
      </section>
    );
  }

  // Initial loading skeleton before auth check resolves
  if (!initialLoaded && loadingDay) {
    return (
      <section className="card p-10 text-center text-sm text-gray-500 dark:text-gray-400" role="status">
        Loading spatial floor plan and live desk schedule…
      </section>
    );
  }

  return (
    <section className="space-y-6" aria-label="Laboratory desk reservations">
      {/* ========================================================================
          TOP IDENTITY & MODE SWITCHER BAR
          ======================================================================== */}
      <div className="card p-3.5 sm:p-4 dark:bg-[#172338] dark:border-slate-700/80">
        <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
          {/* Left: Viewer Identity + Room & Admin Badges */}
          <div className="flex min-w-0 items-center justify-between gap-3 lg:justify-start">
            <div className="flex min-w-0 items-center gap-3">
              <ResearcherAvatar
                name={viewer?.name || 'Researcher'}
                avatarUrl={viewer?.avatarUrl}
                size="lg"
                mine
              />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm sm:text-base font-bold text-gray-900 dark:text-white">
                    Signed in as {viewer?.name || 'Researcher'}
                  </p>

                  {roomNumber && (
                    <span className="badge-primary text-xs font-bold">
                      Room {roomNumber}
                    </span>
                  )}

                  {viewer?.canManageDesks && (
                    <span className="inline-flex items-center rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-xs font-bold text-indigo-800 dark:border-indigo-700/60 dark:bg-indigo-950/70 dark:text-indigo-200">
                      Desk Admin
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Mobile quick Sign out button */}
            <button
              type="button"
              disabled={signingOut}
              onClick={handleRoomSignOut}
              className="btn-secondary btn-sm shrink-0 text-xs font-bold sm:hidden"
            >
              {signingOut ? 'Signing out…' : 'Sign out'}
            </button>
          </div>

          {/* Right: Row 1 = [ROOM options] + [Sign out]; Row 2 (below) = [AIRi | All Labs Occupancy] */}
          <div
            role="tablist"
            aria-label="Desk reservation view modes"
            className="flex w-full shrink-0 flex-col gap-2 sm:w-auto sm:items-center"
          >
            {/* Row 1: Room-Specific Options + Sign Out */}
            <div className="flex w-full items-center justify-end gap-2 sm:w-auto sm:flex-nowrap">
              <div
                role="group"
                aria-label="Current room views"
                className="flex w-full flex-wrap items-center gap-1 rounded-xl border border-gray-200/80 bg-gray-100 p-1 sm:w-auto sm:flex-nowrap dark:border-slate-700/80 dark:bg-slate-900/90"
              >
                <span className="select-none pl-2 pr-1 text-[10px] font-extrabold uppercase tracking-wider text-gray-400 dark:text-slate-400">
                  Room
                </span>

                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'floorplan'}
                  onClick={() => setMode('floorplan')}
                  className={`inline-flex flex-1 sm:flex-initial items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 sm:px-3 py-1.5 text-xs sm:text-[13px] font-bold transition-all ${
                    mode === 'floorplan'
                      ? 'bg-white text-primary-700 shadow-sm dark:bg-primary-600 dark:text-white'
                      : 'text-gray-600 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white'
                  }`}
                >
                  <FaMapMarkedAlt className="h-3.5 w-3.5 shrink-0" />
                  <span>Floor Plan & Booking</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'analytics'}
                  onClick={() => setMode('analytics')}
                  className={`inline-flex flex-1 sm:flex-initial items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 sm:px-3 py-1.5 text-xs sm:text-[13px] font-bold transition-all ${
                    mode === 'analytics'
                      ? 'bg-white text-primary-700 shadow-sm dark:bg-primary-600 dark:text-white'
                      : 'text-gray-600 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white'
                  }`}
                >
                  <FaChartBar className="h-3.5 w-3.5 shrink-0" />
                  <span>{viewer?.canManageDesks ? 'Room Analytics' : 'My Analytics'}</span>
                </button>

                {viewer?.canManageDesks === true && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'editor'}
                    onClick={() => setMode('editor')}
                    className={`inline-flex flex-1 sm:flex-initial items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 sm:px-3 py-1.5 text-xs sm:text-[13px] font-bold transition-all ${
                      mode === 'editor'
                        ? 'bg-white text-primary-700 shadow-sm dark:bg-primary-600 dark:text-white'
                        : 'text-gray-600 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white'
                    }`}
                  >
                    <FaCog className="h-3.5 w-3.5 shrink-0" />
                    <span>Edit Room Desks</span>
                  </button>
                )}
              </div>

              <button
                type="button"
                disabled={signingOut}
                onClick={handleRoomSignOut}
                className="hidden sm:inline-flex shrink-0 whitespace-nowrap btn-secondary btn-sm text-xs sm:text-[13px] font-bold"
              >
                {signingOut ? 'Signing out…' : 'Sign out'}
              </button>
            </div>

            {/* Row 2 (Below ROOM bar): AIRi Laboratories Occupancy (role-scoped) */}
            {(viewer?.canManageDesks === true || viewer?.canViewOccupancy === true) && (
              <div
                role="group"
                aria-label="AIRi laboratories views"
                className="flex w-full items-center gap-1 rounded-xl border border-indigo-200/80 bg-indigo-50/70 p-1 sm:w-auto sm:flex-nowrap dark:border-indigo-500/35 dark:bg-indigo-950/45"
              >
                <span className="select-none pl-2.5 pr-1 text-[10px] font-extrabold uppercase tracking-wider text-indigo-600 dark:text-indigo-300">
                  AIRi
                </span>

                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'occupancy'}
                  onClick={() => setMode('occupancy')}
                  className={`inline-flex flex-1 sm:flex-initial items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs sm:text-[13px] font-bold transition-all ${
                    mode === 'occupancy'
                      ? 'bg-indigo-600 text-white shadow-sm dark:bg-indigo-500 dark:text-white'
                      : 'text-indigo-800 hover:bg-indigo-100/80 hover:text-indigo-950 dark:text-indigo-200 dark:hover:bg-indigo-900/50 dark:hover:text-white'
                  }`}
                >
                  <FaBuilding className="h-3.5 w-3.5 shrink-0" />
                  <span>Labs Occupancy</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Colleague Search Bar (Switches panel in-place to Colleague Schedule — no page redirect) */}
        {viewer && !signInRequired && (
          <div className="mt-3.5 border-t border-gray-200/80 pt-3.5 dark:border-slate-700/80">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setSubmittedColleagueQuery(colleagueQuery.trim());
                setColleagueSearchNonce((n) => n + 1);
                setMode('colleagues');
              }}
              className="flex flex-col gap-2 sm:flex-row sm:items-center"
            >
              <div className="relative flex-1">
                <FaSearch
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400 dark:text-slate-400"
                />
                <input
                  type="text"
                  name="q"
                  value={colleagueQuery}
                  onChange={(e) => setColleagueQuery(e.target.value)}
                  placeholder="Search colleague by name or email — press Enter to view their desk schedule…"
                  aria-label="Search colleague by name or email"
                  className="input py-2 pl-9 pr-8 text-xs sm:text-sm font-semibold"
                />
                {colleagueQuery && (
                  <button
                    type="button"
                    aria-label="Clear colleague search"
                    onClick={() => {
                      setColleagueQuery('');
                      if (mode === 'colleagues') {
                        setSubmittedColleagueQuery('');
                        setColleagueSearchNonce((n) => n + 1);
                      }
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-gray-400 hover:text-gray-700 dark:hover:text-white"
                  >
                    <FaTimes className="h-3 w-3" />
                  </button>
                )}
              </div>

              <button
                type="submit"
                aria-pressed={mode === 'colleagues'}
                className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs sm:text-[13px] font-bold shadow-sm transition-all ${
                  mode === 'colleagues'
                    ? 'bg-primary-600 text-white ring-2 ring-primary-400/50 dark:bg-primary-600 dark:text-white'
                    : 'border border-primary-200 bg-primary-50 text-primary-800 hover:bg-primary-100 dark:border-sky-500/40 dark:bg-[#223352] dark:text-sky-100 dark:hover:bg-[#2b4066]'
                }`}
              >
                <FaSearch className="h-3 w-3" />
                <span>Find Colleague</span>
              </button>
            </form>

            {mode !== 'colleagues' &&
              colleagueQuery.trim().length > 0 &&
              localColleagueMatches.length > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="font-bold text-gray-500 dark:text-slate-300">
                    In {roomNumber ? `Room ${roomNumber}` : 'this room'} on{' '}
                    {formatHumanDate(date)}:
                  </span>
                  {localColleagueMatches.slice(0, 4).map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => {
                        setMode('floorplan');
                        setSelectedReservationId(r.id);
                        setSelectedDeskId(r.deskId);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 font-bold text-emerald-900 transition-colors hover:bg-emerald-100 dark:border-emerald-500/60 dark:bg-[#174e3f] dark:text-emerald-100"
                    >
                      <span>{r.bookedBy}</span>
                      <span className="rounded bg-emerald-700 px-1.5 py-px text-[10.5px] font-extrabold text-white dark:bg-emerald-900">
                        {r.deskId}
                      </span>
                      <span className="tabular-nums">
                        {r.startTime}–{r.endTime}
                      </span>
                    </button>
                  ))}
                </div>
              )}
          </div>
        )}
      </div>

      {/* ========================================================================
          MODE 2: DRAG-AND-DROP FLOOR PLAN EDITOR (Admins Only)
          ======================================================================== */}
      {mode === 'editor' && viewer?.canManageDesks === true && (
        <FloorPlanEditor
          key={`editor-${sessionEpoch}`}
          laboratory={laboratory}
          roomNumber={roomNumber}
          initialDesks={desks}
          initialEntrance={entrance}
          viewerEmail={viewer?.email || ''}
          onSaved={(savedDesks, savedEntrance) => {
            setDesks(savedDesks);
            const resolvedEntrance = savedEntrance
              ? normalizeEntrance(savedEntrance, savedDesks)
              : entrance;
            if (savedEntrance) {
              setEntrance(resolvedEntrance);
            }
            lastSigRef.current = computeDaySig(reservations, savedDesks, resolvedEntrance);
          }}
          onExit={() => setMode('floorplan')}
          onRequireSignIn={handleRequireSignIn}
          onSessionMismatch={() => {
            lastSigRef.current = '';
            setSessionEpoch((e) => e + 1);
            fetchDaySchedule(activeDateRef.current, { silent: false, useSig: false });
          }}
        />
      )}

      {/* ========================================================================
          MODE 3: ANALYTICS & OPTIMAL COLLEAGUE WINDOW RECOMMENDER
          ======================================================================== */}
      {mode === 'analytics' && (
        <DeskAnalyticsView
          key={`analytics-${sessionEpoch}`}
          laboratory={laboratory}
          roomNumber={roomNumber}
          todayDate={now?.date || date}
          viewer={viewer}
          desks={desks}
          entrance={entrance}
          labPeople={labPeople}
          refreshNonce={analyticsRefreshNonce}
          pendingCancelId={pendingAction}
          feedback={feedback}
          persistedState={analyticsViewState}
          onPersistedStateChange={setAnalyticsViewState}
          onCancelReservation={promptCancelReservation}
          onJumpToBooking={handleJumpFromAnalytics}
          onRequireSignIn={handleRequireSignIn}
        />
      )}

      {/* ========================================================================
          MODE 5: LIVE & TIME-WINDOW MULTI-LABORATORY OCCUPANCY (Admins / Director)
          ======================================================================== */}
      {mode === 'occupancy' &&
        (viewer?.canManageDesks === true || viewer?.canViewOccupancy === true) && (
          <InstituteOccupancyView
            key={`occupancy-${sessionEpoch}`}
            currentLaboratory={laboratory}
            currentRoomNumber={roomNumber}
            initialDate={date}
            onJumpToLocalFloorPlan={({
              date: nextDate,
              startTime: nextStart,
              endTime: nextEnd,
            }) => {
              if (nextDate && isIsoDate(nextDate)) {
                setSelectedDate(nextDate);
              }
              if (nextStart) setStartTime(nextStart);
              if (nextEnd) setEndTime(nextEnd);
              setMode('floorplan');
            }}
            onRequireSignIn={handleRequireSignIn}
          />
        )}

      {/* ========================================================================
          MODE 4: INLINE COLLEAGUE DESK & SCHEDULE FINDER (No Page Redirect)
          ======================================================================== */}
      {mode === 'colleagues' && (
        <ColleagueFinderView
          key={`colleagues-${sessionEpoch}`}
          currentLaboratory={laboratory}
          currentRoomNumber={roomNumber}
          todayDate={now?.date || date}
          query={submittedColleagueQuery}
          searchNonce={colleagueSearchNonce}
          onBackToFloorPlan={() => setMode('floorplan')}
          onSelectLocalBooking={(b) => {
            if (b.date) setSelectedDate(b.date);
            if (b.startTime) setStartTime(b.startTime);
            if (b.endTime) setEndTime(b.endTime);
            setSelectedReservationId(b.id || '');
            if (b.deskId) setSelectedDeskId(b.deskId);
            setMode('floorplan');
          }}
          onRequireSignIn={handleRequireSignIn}
        />
      )}

      {/* ========================================================================
          MODE 1: INTERACTIVE 14x40 SPATIAL FLOOR PLAN & CLICK-TO-RESERVE
          Mobile order: Control(1) -> Map(2) -> 30m Bar(3) -> Bookings(4) -> Summary(5)
          Desktop order: Left [Control, Bookings, Summary] | Right [Map, 30m Bar]
          ======================================================================== */}
      {mode === 'floorplan' && (
        <>
          {loadError && (
            <div
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-200"
              role="alert"
            >
              <span>{loadError}</span>
              <button
                type="button"
                onClick={() => fetchDaySchedule(date, { silent: false, useSig: false })}
                className="btn-secondary btn-sm inline-flex items-center gap-1.5"
              >
                <FaSyncAlt className="h-3 w-3" />
                <span>Retry</span>
              </button>
            </div>
          )}

          <div className="flex flex-col gap-4 sm:gap-5 lg:grid lg:grid-cols-[305px_minmax(0,1fr)] lg:items-start lg:gap-5">
            {/* LEFT COLUMN WRAPPER (display:contents on mobile for ergonomic ordering) */}
            <div className="contents lg:flex lg:flex-col lg:gap-5">
              {/* 1. DESK RESERVATION CONTROL CARD */}
              <form
                onSubmit={handleReserveSelectedDesk}
                className="card order-1 overflow-hidden lg:order-none dark:bg-[#172338] dark:border-slate-700/80"
              >
                <div className="flex items-center justify-between border-b border-gray-200 bg-gray-50/90 px-4 py-3 dark:border-slate-700/80 dark:bg-[#1d2c45]">
                  <h3 className="text-xs sm:text-[13px] font-extrabold uppercase tracking-wider text-gray-900 dark:text-white">
                    Desk Reservation
                  </h3>
                  <button
                    type="button"
                    onClick={() => fetchDaySchedule(date, { silent: false, useSig: false })}
                    title="Refresh live schedule"
                    className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold text-gray-600 hover:bg-gray-200/60 hover:text-gray-900 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
                  >
                    <FaSyncAlt className={`h-3 w-3 ${loadingDay ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                </div>

                <div className="space-y-3.5 p-3.5 sm:p-4">
                  {/* Date Picker */}
                  <label className="block">
                    <span className="mb-1 block text-xs sm:text-[13px] font-bold text-gray-700 dark:text-gray-200">
                      Date
                    </span>
                    <input
                      type="date"
                      value={date}
                      disabled={Boolean(pendingAction)}
                      onChange={(e) => handleDateChange(e.target.value)}
                      className="input py-2.5 text-base font-semibold"
                    />
                  </label>

                  {/* Time In & Time Out (16px text-base prevents iOS Safari auto-zoom) */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="block">
                      <span className="mb-1 block text-xs sm:text-[13px] font-bold text-gray-700 dark:text-gray-200">
                        Time In
                      </span>
                      <select
                        value={startTime}
                        disabled={Boolean(pendingAction)}
                        onChange={(e) => {
                          setStartTime(e.target.value);
                          setFeedback(null);
                        }}
                        className="select py-2.5 text-base font-semibold tabular-nums"
                      >
                        {TIME_OPTIONS_30M.slice(0, -1).map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="block">
                      <span className="mb-1 block text-xs sm:text-[13px] font-bold text-gray-700 dark:text-gray-200">
                        Time Out
                      </span>
                      <select
                        value={endTime}
                        disabled={Boolean(pendingAction)}
                        onChange={(e) => {
                          setEndTime(e.target.value);
                          setFeedback(null);
                        }}
                        className="select py-2.5 text-base font-semibold tabular-nums"
                      >
                        {TIME_OPTIONS_30M.slice(1).map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {bookingValidationMsg && (
                    <p
                      className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-200"
                      role="status"
                    >
                      {bookingValidationMsg}
                    </p>
                  )}

                  {/* Outlook / Microsoft Teams Auto-Accepted Calendar Invite Toggle */}
                  {calendarInviteMode !== 'disabled' && (
                    <label
                      className={`flex items-center gap-2.5 rounded-xl border border-gray-200/90 bg-gray-50/80 px-3 py-2.5 transition-colors dark:border-slate-700/80 dark:bg-[#131d2f] ${
                        calendarInviteMode === 'mandatory'
                          ? 'cursor-default opacity-90'
                          : 'cursor-pointer hover:border-primary-300 dark:hover:border-sky-500/50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={
                          calendarInviteMode === 'mandatory' ? true : sendCalendarInvite
                        }
                        disabled={
                          Boolean(pendingAction) || calendarInviteMode === 'mandatory'
                        }
                        onChange={(e) => {
                          if (calendarInviteMode === 'mandatory') return;
                          userToggledCalendarInviteRef.current = true;
                          setSendCalendarInvite(e.target.checked);
                        }}
                        className="h-4 w-4 shrink-0 rounded border-gray-300 text-primary-600 focus:ring-primary-500 disabled:cursor-not-allowed disabled:opacity-80 dark:border-slate-600 dark:bg-slate-800"
                      />
                      <span className="flex min-w-0 items-center gap-1.5 text-xs font-extrabold leading-snug text-gray-900 dark:text-white">
                        <FaCalendarAlt className="h-3 w-3 shrink-0 text-primary-500 dark:text-sky-400" />
                        <span>Sync to my Outlook / Teams calendar</span>
                      </span>
                    </label>
                  )}

                  {/* Primary Reserve & Secondary Smart Cancel Buttons */}
                  <div className="space-y-2.5 pt-1">
                    <button
                      type="submit"
                      disabled={!canBookSelectedDesk}
                      className={`btn-primary w-full shadow-sm ${
                        viewerWindowConflicts.length > 0
                          ? 'flex flex-col items-center justify-center gap-0.5 whitespace-normal break-words px-3 py-2.5 text-center text-xs sm:text-[13px] font-bold leading-snug'
                          : 'py-3 text-sm font-bold'
                      }`}
                    >
                      {pendingAction === 'create' ? (
                        `Reserving ${selectedDesk?.label || selectedDesk?.deskId}…`
                      ) : viewerWindowConflicts.length > 0 ? (
                        <>
                          <span className="font-extrabold">
                            {viewerWindowConflicts.length === 1
                              ? 'Overlaps Your Booking:'
                              : `Overlaps Your Bookings (${viewerWindowConflicts.length}):`}
                          </span>
                          {viewerWindowConflicts.map((c) => (
                            <span key={c.id} className="block font-semibold tabular-nums">
                              {c.summary}
                            </span>
                          ))}
                        </>
                      ) : selectedDesk && !selectedDeskModel?.bookable ? (
                        `Desk ${selectedDesk.label || selectedDesk.deskId} is Occupied`
                      ) : selectedDesk ? (
                        `Reserve Desk ${selectedDesk.label || selectedDesk.deskId}`
                      ) : (
                        'Select a Desk on Map to Reserve'
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={Boolean(pendingAction) || actionableCount === 0}
                      onClick={() => {
                        if (selectedDeskCancelable.length === 1) {
                          promptCancelReservation(selectedDeskCancelable[0]);
                        } else if (!selectedDesk && windowCancelableReservations.length === 1) {
                          promptCancelReservation(windowCancelableReservations[0]);
                        } else {
                          setConfirmCancelTarget(null);
                          setCancelModalOpen(true);
                        }
                      }}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-rose-400/75 bg-rose-500 px-3 py-2.5 text-xs sm:text-[13px] font-extrabold text-white shadow-sm transition-colors hover:bg-rose-600 focus:outline-none focus:ring-2 focus:ring-rose-300 disabled:cursor-not-allowed disabled:border-gray-200 disabled:bg-gray-100/70 disabled:text-gray-400 dark:border-rose-300/45 dark:bg-rose-500 dark:text-white dark:hover:bg-rose-400 dark:disabled:border-slate-700/60 dark:disabled:bg-slate-800/40 dark:disabled:text-slate-500"
                    >
                      <CalendarCancelIcon className="h-4 w-4 shrink-0" />
                      <span>
                        {selectedDeskCancelable.length === 1 &&
                        pendingAction === selectedDeskCancelable[0].id
                          ? `Canceling ${selectedDesk?.label || selectedDesk?.deskId}…`
                          : selectedDeskCancelable.length === 1
                          ? `Cancel Booking on ${selectedDesk?.label || selectedDesk?.deskId}`
                          : selectedDeskCancelable.length > 1
                          ? `Cancel Booking on ${selectedDesk?.label || selectedDesk?.deskId} (${selectedDeskCancelable.length})`
                          : `Cancel Booking${actionableCount > 0 ? ` (${actionableCount})` : ''}`}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Live Available / Occupied Pill Counter */}
                <div className="flex items-center justify-around border-t border-gray-200 bg-gray-50/90 px-3 py-2.5 text-xs sm:text-[13px] font-extrabold dark:border-slate-700/80 dark:bg-[#1d2c45]">
                  <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                    <span className="h-2 w-2 rounded-full bg-emerald-500" />
                    Available: {counts.available} / {counts.activeTotal}
                  </span>
                  <span className="text-gray-300 dark:text-gray-700">|</span>
                  <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-indigo-300">
                    <span className="h-2 w-2 rounded-full bg-slate-600 dark:bg-indigo-400" />
                    Occupied: {counts.occupied} / {counts.activeTotal}
                  </span>
                </div>

                {/* Semantic Feedback Banner */}
                {feedback && (
                  <div
                    role={feedback.error ? 'alert' : 'status'}
                    className={`border-t px-4 py-3 text-xs font-semibold leading-relaxed ${
                      feedback.error
                        ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-200'
                        : 'border-primary-200 bg-primary-50 text-primary-800 dark:border-sky-800/60 dark:bg-sky-950/50 dark:text-sky-200'
                    }`}
                  >
                    {feedback.message}
                  </div>
                )}
              </form>

              {/* 2. BOOKINGS ON SELECTED DATE CARD (order-3 on mobile: directly below Floor Plan!) */}
              <div className="card order-3 overflow-hidden lg:order-none dark:bg-[#172338] dark:border-slate-700/80">
                <div className="border-b border-gray-200 bg-gray-50/90 px-4 py-3 dark:border-slate-700/80 dark:bg-[#1d2c45]">
                  <h3 className="text-xs sm:text-[13px] font-extrabold uppercase tracking-wider text-gray-900 dark:text-white">
                    Bookings on Selected Date
                  </h3>
                </div>

                <div className="airi-scroll max-h-80 overflow-y-auto overflow-x-hidden p-2.5">
                  {sortedDailyReservations.length === 0 ? (
                    <p className="p-4 text-center text-xs sm:text-[13px] text-gray-500 dark:text-slate-300">
                      No reservations yet for {formatHumanDate(date)}.
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {sortedDailyReservations.map((r) => {
                        const isRowSelected = selectedReservationId === r.id;
                        const canAct = canCancelOrReleaseReservation(
                          r,
                          date,
                          now,
                          Boolean(viewer?.canManageDesks),
                        );
                        const ongoing = isOngoingReservation(r, date, now);
                        const durationHours =
                          typeof r.startMin === 'number' &&
                          typeof r.endMin === 'number' &&
                          r.endMin > r.startMin
                            ? Math.round(((r.endMin - r.startMin) / 60) * 10) / 10
                            : null;

                        return (
                          <li
                            key={r.id}
                            onClick={() => {
                              if (selectedReservationId === r.id) {
                                setSelectedReservationId('');
                                setSelectedDeskId('');
                              } else {
                                setSelectedReservationId(r.id);
                                setSelectedDeskId(r.deskId);
                              }
                            }}
                            className={`cursor-pointer rounded-xl border p-2.5 transition-all ${
                              isRowSelected
                                ? 'border-primary-400 bg-primary-50/90 shadow-sm dark:border-sky-400/75 dark:bg-[#254073]/85'
                                : 'border-gray-200/90 bg-gray-50/75 hover:border-gray-300 hover:bg-gray-100/80 dark:border-slate-700/80 dark:bg-[#1e2d47]/80 dark:hover:border-slate-500/80 dark:hover:bg-[#243656]'
                            }`}
                          >
                            {/* First row: Desk badge (left) + Time In – Time Out pill (right) */}
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center rounded-md bg-primary-700 px-2 py-0.5 text-xs font-extrabold text-white dark:bg-primary-600">
                                Desk {r.deskId}
                              </span>

                              <span className="inline-flex items-center gap-1.5 rounded-md border border-gray-200/90 bg-white px-2 py-0.5 text-xs font-extrabold tabular-nums text-gray-900 dark:border-slate-600/80 dark:bg-[#162238] dark:text-sky-100">
                                <FaClock
                                  className="h-2.5 w-2.5 text-primary-600 dark:text-sky-400"
                                  aria-hidden="true"
                                />
                                <span>
                                  {r.startTime} – {r.endTime}
                                </span>
                              </span>
                            </div>

                            {/* Second row: Researcher Picture + Full Name (left) + You badge & Cancel logo button (right) */}
                            <div className="mt-2 flex items-center justify-between gap-2 border-t border-gray-200/70 pt-2 dark:border-slate-600/50">
                              <div className="flex min-w-0 flex-1 items-center gap-2">
                                <ResearcherAvatar
                                  name={r.bookedBy}
                                  avatarUrl={r.avatarUrl}
                                  size="sm"
                                  mine={r.mine}
                                />
                                <span className="min-w-0 flex-1 break-words text-xs sm:text-[13px] font-bold leading-snug text-gray-900 dark:text-gray-100">
                                  {r.bookedBy}
                                </span>
                              </div>

                              <div className="flex shrink-0 items-center gap-1.5">
                                {durationHours !== null && (
                                  <span className="rounded-md bg-gray-100 px-2 py-0.5 text-[11px] font-bold tabular-nums text-gray-600 dark:bg-[#162238] dark:text-sky-200">
                                    {durationHours}h
                                  </span>
                                )}

                                {canAct && (
                                  <button
                                    type="button"
                                    disabled={Boolean(pendingAction)}
                                    title={
                                      ongoing
                                        ? `Release reservation on ${r.deskId} (${r.startTime}–${r.endTime})`
                                        : 'Cancel reservation'
                                    }
                                    aria-label={`Cancel reservation on ${r.deskId} (${r.startTime}–${r.endTime})`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      promptCancelReservation(r);
                                    }}
                                    className="group/rowcancel relative inline-flex h-7 w-7 items-center justify-center rounded-lg border border-rose-300/75 bg-rose-500 text-white shadow-sm transition-all duration-150 hover:scale-105 hover:border-rose-200 hover:bg-rose-400 focus:outline-none focus:ring-2 focus:ring-rose-300 disabled:opacity-40 dark:border-rose-300/55 dark:bg-rose-500 dark:text-white dark:hover:border-rose-200 dark:hover:bg-rose-400"
                                  >
                                    <CalendarCancelIcon className="h-3.5 w-3.5 shrink-0" />
                                    <span
                                      aria-hidden="true"
                                      className="pointer-events-none invisible absolute right-full top-1/2 z-20 mr-2 -translate-y-1/2 whitespace-nowrap rounded-md bg-slate-900/95 px-2 py-0.5 text-[10.5px] font-bold text-white opacity-0 shadow-md ring-1 ring-white/15 transition-opacity duration-150 group-hover/rowcancel:visible group-hover/rowcancel:opacity-100 group-focus-visible/rowcancel:visible group-focus-visible/rowcancel:opacity-100"
                                    >
                                      {pendingAction === r.id ? 'Canceling…' : 'Cancel reservation'}
                                    </span>
                                  </button>
                                )}
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                <div className="border-t border-gray-200 bg-gray-50/90 px-4 py-2 text-center text-xs font-semibold text-gray-500 dark:border-slate-700/80 dark:bg-[#1d2c45] dark:text-slate-300">
                  {sortedDailyReservations.length === 0
                    ? '0 bookings'
                    : `Showing 1–${sortedDailyReservations.length} of ${sortedDailyReservations.length} booking(s)`}
                </div>
              </div>

              {/* 3. 30-MIN OCCUPANCY SUMMARY CARD */}
              <div className="card order-5 overflow-hidden lg:order-none dark:bg-[#172338] dark:border-slate-700/80">
                <div className="border-b border-gray-200 bg-gray-50/90 px-4 py-3 dark:border-slate-700/80 dark:bg-[#1d2c45]">
                  <h3 className="text-xs sm:text-[13px] font-extrabold uppercase tracking-wider text-gray-900 dark:text-white">
                    30-Min Occupancy Summary
                  </h3>
                </div>
                <div className="space-y-3 p-4 text-xs sm:text-[13px]">
                  <div className="flex items-center justify-between font-bold">
                    <span className="text-gray-600 dark:text-slate-300">Peak Load</span>
                    <span className="tabular-nums text-gray-900 dark:text-white">
                      {timeline.peakLoad} / {timeline.capacity} desks
                    </span>
                  </div>
                  <div className="flex items-center justify-between font-bold">
                    <span className="text-gray-600 dark:text-slate-300">Desk-Hours</span>
                    <span className="tabular-nums text-gray-900 dark:text-white">
                      {timeline.deskHours} hrs booked
                    </span>
                  </div>

                  {/* 3-Stop Color Transition Legend */}
                  <div className="grid grid-cols-3 gap-1.5 pt-1 text-center text-xs font-extrabold">
                    <div
                      style={{ backgroundColor: '#0b9e56', color: '#ffffff' }}
                      className="rounded-lg py-1.5"
                    >
                      0 Free
                    </div>
                    <div
                      style={{ backgroundColor: '#d97706', color: '#ffffff' }}
                      className="rounded-lg py-1.5"
                    >
                      ~50% Mid
                    </div>
                    <div
                      style={{ backgroundColor: '#b91c1c', color: '#ffffff' }}
                      className="rounded-lg py-1.5"
                    >
                      100% Full
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* RIGHT COLUMN WRAPPER (display:contents on mobile for ergonomic ordering) */}
            <div className="contents lg:flex lg:flex-col lg:gap-5">
              {/* 4. SPATIAL ROOM FLOOR PLAN CANVAS (14 x 40 CSS Grid) */}
              <SpatialFloorPlan
                className="order-2 lg:order-none"
                roomNumber={roomNumber}
                labTitle={labTitle}
                desks={desks}
                entrance={entrance}
                deskModels={deskModels}
                selectedDeskId={selectedDeskId}
                onSelectDesk={(nextDeskId) => {
                  setSelectedReservationId('');
                  setSelectedDeskId(nextDeskId);
                }}
                startTime={startTime}
                endTime={endTime}
                date={date}
                now={now}
                canManageDesks={Boolean(viewer?.canManageDesks)}
                pendingId={pendingAction}
                onCancelReservation={promptCancelReservation}
              />

              {/* 5. 28-SLOT 30-MINUTE INTERVAL OCCUPANCY BAR (order-4 on mobile, paired above Summary order-5) */}
              <OccupancyTimelineBar
                className="order-4 lg:order-none"
                timeline={timeline}
                activeWindowStart={validWindow ? winStartMin : undefined}
                activeWindowEnd={validWindow ? winEndMin : undefined}
              />
            </div>
          </div>
        </>
      )}

      {/* Smart Cancel / Confirmation Modal */}
      <SmartCancelModal
        open={cancelModalOpen}
        onClose={() => {
          setCancelModalOpen(false);
          setConfirmCancelTarget(null);
        }}
        date={date}
        startTime={startTime}
        endTime={endTime}
        now={now}
        selectedDeskId={selectedDeskId}
        reservations={windowReservations}
        confirmTarget={confirmCancelTarget}
        canManageDesks={Boolean(viewer?.canManageDesks)}
        pendingId={pendingAction}
        onConfirmCancel={handleCancelReservation}
      />
    </section>
  );
}
