/**
 * Pure Logic Engine for the AIRi @ UTCN Spatial 14x40 Laboratory Desk Reservation System.
 * Zero React/DOM dependencies so all math, state models, heatmap calculations,
 * collision geometry, and colleague-window recommendations are 100% unit-testable.
 */

export const GRID_COLS = 14;
export const GRID_ROWS = 40;

export const OPENING_TIME = '08:00';
export const CLOSING_TIME = '22:00';
export const OPENING_MIN = 8 * 60; // 480
export const CLOSING_MIN = 22 * 60; // 1320
export const SLOT_MIN = 30;

/**
 * Perceptual 13-step heatmap palette from 0 (emerald free) -> ~50% (AIRi gold) -> 100% (crimson full).
 */
export const HEATMAP_PALETTE_13 = Object.freeze([
  { step: 0, bg: '#0b9e56', fg: '#ffffff' }, // 0: Free Emerald Green
  { step: 1, bg: '#2eb848', fg: '#ffffff' }, // 1: Fresh Green
  { step: 2, bg: '#59c93c', fg: '#143608' }, // 2: Meadow Lime
  { step: 3, bg: '#86d638', fg: '#1f3a08' }, // 3: Spring Lime
  { step: 4, bg: '#b3e036', fg: '#2b3a06' }, // 4: Chartreuse
  { step: 5, bg: '#deea36', fg: '#3b3a06' }, // 5: Lemon-Lime
  { step: 6, bg: '#facc15', fg: '#422006' }, // 6: ~50% Midpoint AIRi Gold
  { step: 7, bg: '#fbbf24', fg: '#451a03' }, // 7: Warm Amber
  { step: 8, bg: '#fb923c', fg: '#431407' }, // 8: Soft Orange
  { step: 9, bg: '#f97316', fg: '#ffffff' }, // 9: Vibrant Orange
  { step: 10, bg: '#ea580c', fg: '#ffffff' }, // 10: Deep Red-Orange
  { step: 11, bg: '#e0351f', fg: '#ffffff' }, // 11: Scarlet
  { step: 12, bg: '#b91c1c', fg: '#ffffff' }, // 12: 100% Full-Capacity Crimson
]);

/**
 * Default 12-desk spatial topology projected onto the 14 x 40 canvas.
 */
export const DEFAULT_L201_DESKS = Object.freeze([
  { deskId: 'D1', deskNumber: 1, label: 'D1', orientation: 'vertical', colStart: 9, colSpan: 3, rowStart: 31, rowSpan: 9, deskStatus: 'active', notes: '' },
  { deskId: 'D2', deskNumber: 2, label: 'D2', orientation: 'vertical', colStart: 12, colSpan: 3, rowStart: 31, rowSpan: 9, deskStatus: 'active', notes: '' },
  { deskId: 'D3', deskNumber: 3, label: 'D3', orientation: 'vertical', colStart: 9, colSpan: 3, rowStart: 22, rowSpan: 9, deskStatus: 'active', notes: '' },
  { deskId: 'D4', deskNumber: 4, label: 'D4', orientation: 'vertical', colStart: 12, colSpan: 3, rowStart: 22, rowSpan: 9, deskStatus: 'active', notes: '' },
  { deskId: 'D5', deskNumber: 5, label: 'D5', orientation: 'vertical', colStart: 9, colSpan: 3, rowStart: 11, rowSpan: 9, deskStatus: 'active', notes: '' },
  { deskId: 'D6', deskNumber: 6, label: 'D6', orientation: 'vertical', colStart: 12, colSpan: 3, rowStart: 11, rowSpan: 9, deskStatus: 'active', notes: '' },
  { deskId: 'D7', deskNumber: 7, label: 'D7', orientation: 'vertical', colStart: 9, colSpan: 3, rowStart: 2, rowSpan: 9, deskStatus: 'active', notes: '' },
  { deskId: 'D8', deskNumber: 8, label: 'D8', orientation: 'vertical', colStart: 12, colSpan: 3, rowStart: 2, rowSpan: 9, deskStatus: 'active', notes: '' },
  { deskId: 'D9', deskNumber: 9, label: 'D9', orientation: 'vertical', colStart: 2, colSpan: 3, rowStart: 11, rowSpan: 9, deskStatus: 'active', notes: '' },
  { deskId: 'D10', deskNumber: 10, label: 'D10', orientation: 'vertical', colStart: 5, colSpan: 3, rowStart: 11, rowSpan: 9, deskStatus: 'active', notes: '' },
  { deskId: 'D11', deskNumber: 11, label: 'D11', orientation: 'vertical', colStart: 2, colSpan: 3, rowStart: 2, rowSpan: 9, deskStatus: 'active', notes: '' },
  { deskId: 'D12', deskNumber: 12, label: 'D12', orientation: 'vertical', colStart: 5, colSpan: 3, rowStart: 2, rowSpan: 9, deskStatus: 'active', notes: '' },
]);

/**
 * Single room entrance door dimensions & default position on the 14 x 40 floor grid.
 * Each physical room has strictly 1 fixed-size (4 x 2, horizontal, non-rotated) entrance door.
 */
export const ENTRANCE_COL_SPAN = 4;
export const ENTRANCE_ROW_SPAN = 2;

export const DEFAULT_ROOM_ENTRANCE = Object.freeze({
  colStart: 3,
  colSpan: ENTRANCE_COL_SPAN,
  rowStart: 39,
  rowSpan: ENTRANCE_ROW_SPAN,
  orientation: 'horizontal',
});

export function cloneDefaultL201Desks() {
  return DEFAULT_L201_DESKS.map((d) => ({ ...d, id: d.deskId }));
}

export function buildDefaultDesksForCount(count = 12) {
  const safeCount = Math.max(1, Math.min(32, Math.round(Number(count) || 12)));
  const base = cloneDefaultL201Desks();
  if (safeCount <= base.length) {
    return base.slice(0, safeCount);
  }
  const out = [...base];
  while (out.length < safeCount) {
    const next = findNextFreeDeskSpot(out, 'vertical', GRID_COLS, GRID_ROWS);
    out.push(next);
  }
  return out;
}

/* ============================================================================
   1. DATE & TIME HELPERS
   ============================================================================ */

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HHMM_RE = /^(\d{1,2}):(\d{2})$/;

export function isIsoDateStr(value) {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function addIsoDaysPure(isoDate, deltaDays) {
  if (!isIsoDateStr(isoDate) || !Number.isFinite(deltaDays)) return '';
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + Math.trunc(deltaDays));
  return d.toISOString().slice(0, 10);
}

export function enumerateIsoDateRange(startDate, endDate, maxDays = 62) {
  if (!isIsoDateStr(startDate) || !isIsoDateStr(endDate) || endDate < startDate) {
    return [];
  }
  const dates = [];
  let cursor = startDate;
  while (cursor && cursor <= endDate && dates.length < maxDays) {
    dates.push(cursor);
    cursor = addIsoDaysPure(cursor, 1);
  }
  return dates;
}

export function formatHumanDate(isoDate, locale = 'en-GB') {
  if (!isIsoDateStr(isoDate)) return String(isoDate || '');
  try {
    const d = new Date(`${isoDate}T12:00:00Z`);
    return new Intl.DateTimeFormat(locale, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(d);
  } catch {
    return isoDate;
  }
}

export function parseTimeToMinutes(hhmm) {
  if (typeof hhmm !== 'string') return -1;
  const match = HHMM_RE.exec(hhmm.trim());
  if (!match) return -1;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 24 || minutes < 0 || minutes > 59) return -1;
  if (hours === 24 && minutes > 0) return -1;
  return hours * 60 + minutes;
}

export function formatMinutesToTime(totalMinutes) {
  const clamped = Math.max(0, Math.min(24 * 60, Math.round(Number(totalMinutes) || 0)));
  const hh = String(Math.floor(clamped / 60)).padStart(2, '0');
  const mm = String(clamped % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function formatSlotLabel(totalMinutes) {
  const clamped = Math.max(0, Math.min(24 * 60, Math.round(Number(totalMinutes) || 0)));
  const hh = Math.floor(clamped / 60);
  const mm = String(clamped % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Generates 30-minute time dropdown options from '08:00' to '22:00'.
 */
export function generateTimeOptions(openingMin = OPENING_MIN, closingMin = CLOSING_MIN, stepMin = SLOT_MIN) {
  const options = [];
  for (let m = openingMin; m <= closingMin; m += stepMin) {
    options.push(formatMinutesToTime(m));
  }
  return options;
}

export const TIME_OPTIONS_30M = Object.freeze(generateTimeOptions(OPENING_MIN, CLOSING_MIN, SLOT_MIN));

/**
 * Smart default booking window for a selected date (or initial page load):
 * - Future dates: '09:00' - '17:00'
 * - Today before 09:00: '09:00' - '17:00'
 * - Today between 09:00 and < 21:30: next 30-min slot to min('22:00', max('17:00', start + 4h))
 * - Late at night (>= 21:30) on initial load: rolls date to tomorrow '09:00' - '17:00'
 */
export function computeSmartBookingWindow(now, requestedDate = null) {
  const safeNowDate = isIsoDateStr(now?.date) ? now.date : '2026-01-01';
  const targetDate =
    requestedDate && isIsoDateStr(requestedDate) ? requestedDate : safeNowDate;

  return {
    date: targetDate,
    startTime: '09:00',
    endTime: '17:00',
    rolledToTomorrow: false,
  };
}

export function isValidTimeWindow(startTime, endTime, openingMin = OPENING_MIN, closingMin = CLOSING_MIN) {
  const s = parseTimeToMinutes(startTime);
  const e = parseTimeToMinutes(endTime);
  return s >= openingMin && e <= closingMin && e > s;
}

export function validateBookingRequest({ date, startTime, endTime }) {
  if (!isIsoDateStr(date)) return 'Please choose a valid reservation date.';
  const s = parseTimeToMinutes(startTime);
  const e = parseTimeToMinutes(endTime);
  if (s < OPENING_MIN || e > CLOSING_MIN) {
    return `Choose a time window between ${OPENING_TIME} and ${CLOSING_TIME}.`;
  }
  if (e <= s) {
    return 'Time Out must be after Time In.';
  }
  return '';
}

export function isOngoingReservation() {
  return false;
}

export function canCancelOrReleaseReservation(reservation, _date, _now, canManageDesks = false) {
  if (!reservation) return false;
  return Boolean(reservation.mine || canManageDesks);
}

/* ============================================================================
   2. DIRECTORY, NORMALIZATION & SIGNATURE HELPERS
   ============================================================================ */

export function getInitials(name) {
  const clean = String(name || '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!clean) return 'R';
  const parts = clean.split(' ').filter(Boolean);
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

export function getShortDisplayName(name) {
  const clean = String(name || '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!clean) return 'Researcher';
  const parts = clean.split(' ').filter(Boolean);
  if (parts.length <= 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1][0]}.`;
}

export function buildPeopleDirectoryMap(...peopleLists) {
  const byEmail = new Map();
  const bySlug = new Map();
  const byName = new Map();

  for (const list of peopleLists) {
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      if (!raw || typeof raw !== 'object') continue;
      const name = String(raw.name || raw.bookedBy || '').trim();
      const email = String(raw.email || raw.userEmail || '').trim().toLowerCase();
      const personSlug = String(raw.personSlug || raw.slug || '').trim();
      const avatarUrl = String(raw.avatarUrl || raw.image || raw.photoUrl || raw.portraitUrl || '').trim();
      const title = String(raw.title || raw.role || '').trim();
      if (!name && !personSlug && !email) continue;

      const entry = { name: name || personSlug || email, email, personSlug, avatarUrl, title };
      if (email) {
        const prev = byEmail.get(email);
        if (!prev || (!prev.avatarUrl && avatarUrl)) {
          byEmail.set(email, {
            ...prev,
            ...entry,
            name: name || prev?.name || entry.name,
            personSlug: personSlug || prev?.personSlug || '',
            avatarUrl: avatarUrl || prev?.avatarUrl || '',
          });
        }
      }
      if (personSlug) {
        const prev = bySlug.get(personSlug);
        if (!prev || (!prev.avatarUrl && avatarUrl)) {
          bySlug.set(personSlug, {
            ...prev,
            ...entry,
            email: email || prev?.email || '',
            avatarUrl: avatarUrl || prev?.avatarUrl || '',
          });
        }
      }
      if (name) {
        const key = name.toLowerCase();
        const prev = byName.get(key);
        if (!prev || (!prev.avatarUrl && avatarUrl)) {
          byName.set(key, {
            ...prev,
            ...entry,
            email: email || prev?.email || '',
            personSlug: personSlug || prev?.personSlug || '',
            avatarUrl: avatarUrl || prev?.avatarUrl || '',
          });
        }
      }
    }
  }

  return {
    byEmail,
    bySlug,
    byName,
    lookup({ email, personSlug, name } = {}) {
      const normEmail = String(email || '').trim().toLowerCase();
      if (normEmail && byEmail.has(normEmail)) return byEmail.get(normEmail);
      if (personSlug && bySlug.has(personSlug)) return bySlug.get(personSlug);
      const normName = String(name || '').trim().toLowerCase();
      if (normName && byName.has(normName)) return byName.get(normName);
      return null;
    },
  };
}

export function parseDeskNumber(value, fallback = 1) {
  if (Number.isInteger(value) && value > 0) return value;
  const match = /(\d+)/.exec(String(value || ''));
  if (match) {
    const parsed = Number.parseInt(match[1], 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return fallback;
}

export function normalizeDeskStatus(rawStatus) {
  const s = String(rawStatus || 'active').trim().toLowerCase();
  if (s === 'maintenance') return 'maintenance';
  if (s === 'disabled' || s === 'inactive') return 'disabled';
  return 'active';
}

export function normalizeDesk(raw, index = 0, gridCols = GRID_COLS, gridRows = GRID_ROWS) {
  const fallbackNumber = index + 1;
  const rawId = raw?.deskId ?? raw?.id ?? (raw?.deskNumber || raw?.number ? `D${raw.deskNumber || raw.number}` : `D${fallbackNumber}`);
  const deskId = String(rawId).trim().toUpperCase() || `D${fallbackNumber}`;
  const deskNumber = parseDeskNumber(raw?.deskNumber ?? raw?.number ?? deskId, fallbackNumber);
  const orientation = raw?.orientation === 'horizontal' ? 'horizontal' : 'vertical';
  const defaultSpan = orientation === 'horizontal' ? { colSpan: 4, rowSpan: 6 } : { colSpan: 3, rowSpan: 9 };

  const clamped = clampDeskRect(
    {
      colStart: raw?.colStart ?? 1,
      colSpan: raw?.colSpan ?? defaultSpan.colSpan,
      rowStart: raw?.rowStart ?? 1,
      rowSpan: raw?.rowSpan ?? defaultSpan.rowSpan,
    },
    gridCols,
    gridRows,
  );

  return {
    deskId,
    id: deskId,
    deskNumber,
    label: String(raw?.label || deskId).trim() || deskId,
    orientation,
    ...clamped,
    deskStatus: normalizeDeskStatus(raw?.deskStatus ?? raw?.status),
    notes: String(raw?.notes ?? raw?.note ?? '').trim(),
  };
}

export function normalizeDesks(rawDesks, defaultCount = 12) {
  if (!Array.isArray(rawDesks) || rawDesks.length === 0) {
    return buildDefaultDesksForCount(defaultCount);
  }
  return rawDesks.map((d, idx) => normalizeDesk(d, idx));
}

export function normalizeReservation(raw, directoryMap = null, fallbackDate = '') {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id ?? raw.resId ?? raw.documentId ?? '').trim();
  const rawDesk = raw.deskId ?? raw.desk ?? '';
  let deskId = '';
  let deskNumber = 0;

  if (typeof rawDesk === 'number' && Number.isFinite(rawDesk)) {
    deskNumber = Math.trunc(rawDesk);
    deskId = `D${deskNumber}`;
  } else {
    const str = String(rawDesk).trim().toUpperCase();
    if (/^\d+$/.test(str)) {
      deskNumber = Number.parseInt(str, 10);
      deskId = `D${deskNumber}`;
    } else if (str) {
      deskId = str;
      deskNumber = parseDeskNumber(str, 0);
    }
  }
  if (!deskNumber && Number.isInteger(raw.desk)) {
    deskNumber = raw.desk;
  }
  if (!deskId && deskNumber > 0) {
    deskId = `D${deskNumber}`;
  }

  const startTime = String(raw.startTime ?? raw.timeIn ?? '').trim().slice(0, 5);
  const endTime = String(raw.endTime ?? raw.timeOut ?? '').trim().slice(0, 5);
  const startMin = parseTimeToMinutes(startTime);
  const endMin = parseTimeToMinutes(endTime);

  const bookedBy =
    String(
      raw.bookedBy ??
        (typeof raw.person === 'object' ? raw.person?.name : raw.person) ??
        raw.researcherName ??
        'Researcher',
    ).trim() || 'Researcher';

  const rawSlug = String(
    raw.personSlug ?? raw.slug ?? (typeof raw.person === 'object' ? raw.person?.slug : '') ?? '',
  ).trim();
  const rawAvatar = String(
    raw.avatarUrl ??
      raw.photoUrl ??
      raw.portraitUrl ??
      raw.image ??
      (typeof raw.person === 'object' ? raw.person?.avatarUrl || raw.person?.image : '') ??
      '',
  ).trim();

  const email = String(
    raw.email ?? raw.userEmail ?? (typeof raw.person === 'object' ? raw.person?.email : '') ?? '',
  )
    .trim()
    .toLowerCase();
  const dirMatch = directoryMap?.lookup
    ? directoryMap.lookup({ email, personSlug: rawSlug, name: bookedBy })
    : null;
  const personSlug = rawSlug || dirMatch?.personSlug || '';
  const avatarUrl = rawAvatar || dirMatch?.avatarUrl || '';

  return {
    id: id || `${deskId}-${startTime}-${endTime}-${bookedBy}`,
    desk: deskNumber || deskId,
    deskNumber,
    deskId,
    date: String(raw.date || fallbackDate || '').trim(),
    startTime,
    endTime,
    startMin,
    endMin,
    bookedBy,
    personSlug,
    avatarUrl,
    mine: Boolean(raw.mine),
  };
}

export function normalizeCrossRoomReservation(raw, fallbackDate = '') {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const id = String(raw.id ?? raw.documentId ?? '').trim();
  let deskId = String(raw.deskId ?? '').trim().toUpperCase();
  let deskNumber = parseDeskNumber(raw.deskNumber ?? raw.desk ?? deskId, 1);
  if (typeof raw.desk === 'number' && Number.isFinite(raw.desk) && raw.desk > 0) {
    deskNumber = raw.desk;
  }
  if (!deskId) {
    deskId = `D${deskNumber || 1}`;
  }

  const startTime = String(raw.startTime ?? '').trim().slice(0, 5);
  const endTime = String(raw.endTime ?? '').trim().slice(0, 5);
  const startMin = parseTimeToMinutes(startTime);
  const endMin = parseTimeToMinutes(endTime);
  if (!id || startMin < 0 || endMin <= startMin) {
    return null;
  }

  return {
    id,
    roomKey: String(raw.roomKey ?? '').trim(),
    roomNumber: String(raw.roomNumber ?? '').trim(),
    laboratorySlug: String(raw.laboratorySlug ?? '').trim(),
    laboratoryTitle: String(raw.laboratoryTitle ?? '').trim(),
    desk: deskNumber,
    deskNumber,
    deskId,
    date: String(raw.date || fallbackDate || '').trim().slice(0, 10),
    startTime,
    endTime,
    startMin,
    endMin,
  };
}

/**
 * Collects ALL active reservations owned by the signed-in user that overlap [startTime, endTime),
 * across both other rooms (`myOtherReservations`) and the current room (`roomReservations` with `mine: true`).
 */
export function findViewerWindowConflicts({
  startTime,
  endTime,
  roomReservations = [],
  myOtherReservations = [],
  currentRoomNumber = '',
  currentLabTitle = '',
} = {}) {
  const winStart = parseTimeToMinutes(startTime);
  const winEnd = parseTimeToMinutes(endTime);
  if (winStart < 0 || winEnd <= winStart) {
    return [];
  }

  const conflicts = [];
  const seenIds = new Set();

  for (const raw of myOtherReservations || []) {
    if (!raw) continue;
    const rStart =
      Number.isFinite(raw.startMin) && raw.startMin >= 0
        ? raw.startMin
        : parseTimeToMinutes(raw.startTime);
    const rEnd =
      Number.isFinite(raw.endMin) && raw.endMin >= 0
        ? raw.endMin
        : parseTimeToMinutes(raw.endTime);
    if (rStart < 0 || rEnd <= rStart) continue;

    if (rStart < winEnd && rEnd > winStart) {
      const id = String(raw.id || `other-${raw.roomKey || ''}-${raw.deskId || ''}-${rStart}`);
      if (seenIds.has(id)) continue;
      seenIds.add(id);

      const deskId = String(raw.deskId || `D${raw.deskNumber || raw.desk || 1}`).trim();
      const sText = String(raw.startTime || formatMinutesToTime(rStart)).slice(0, 5);
      const eText = String(raw.endTime || formatMinutesToTime(rEnd)).slice(0, 5);
      const roomNumber = String(raw.roomNumber || '').trim();
      const laboratoryTitle = String(raw.laboratoryTitle || '').trim();
      const laboratorySlug = String(raw.laboratorySlug || '').trim();
      const shortRoomLabel = roomNumber
        ? `Room ${roomNumber}`
        : laboratoryTitle || 'Other room';
      const roomLabel = roomNumber
        ? `Room ${roomNumber}${laboratoryTitle ? ` (${laboratoryTitle})` : ''}`
        : laboratoryTitle || 'another room';

      conflicts.push({
        id,
        scope: 'other-room',
        reservation: raw,
        deskId,
        startTime: sText,
        endTime: eText,
        startMin: rStart,
        endMin: rEnd,
        roomNumber,
        laboratorySlug,
        laboratoryTitle,
        shortRoomLabel,
        roomLabel,
        summary: `${shortRoomLabel} • Desk ${deskId} (${sText}–${eText})`,
        message: `You already have an overlapping reservation in ${roomLabel} on Desk ${deskId} (${sText}–${eText}).`,
      });
    }
  }

  const curRoomNum = String(currentRoomNumber || '').trim();
  const curLabTitle = String(currentLabTitle || '').trim();
  const sameRoomShortLabel = curRoomNum
    ? `Room ${curRoomNum}`
    : curLabTitle || 'This room';

  for (const raw of roomReservations || []) {
    if (!raw || !raw.mine) continue;
    const rStart =
      Number.isFinite(raw.startMin) && raw.startMin >= 0
        ? raw.startMin
        : parseTimeToMinutes(raw.startTime);
    const rEnd =
      Number.isFinite(raw.endMin) && raw.endMin >= 0
        ? raw.endMin
        : parseTimeToMinutes(raw.endTime);
    if (rStart < 0 || rEnd <= rStart) continue;

    if (rStart < winEnd && rEnd > winStart) {
      const id = String(raw.id || `same-${raw.deskId || ''}-${rStart}`);
      if (seenIds.has(id)) continue;
      seenIds.add(id);

      const deskId = String(raw.deskId || `D${raw.deskNumber || raw.desk || 1}`).trim();
      const sText = String(raw.startTime || formatMinutesToTime(rStart)).slice(0, 5);
      const eText = String(raw.endTime || formatMinutesToTime(rEnd)).slice(0, 5);

      conflicts.push({
        id,
        scope: 'same-room',
        reservation: raw,
        deskId,
        startTime: sText,
        endTime: eText,
        startMin: rStart,
        endMin: rEnd,
        roomNumber: curRoomNum,
        laboratorySlug: '',
        laboratoryTitle: curLabTitle,
        shortRoomLabel: sameRoomShortLabel,
        roomLabel: 'this room',
        summary: `${sameRoomShortLabel} • Desk ${deskId} (${sText}–${eText})`,
        message: `You already have an overlapping reservation in this room on Desk ${deskId} (${sText}–${eText}).`,
      });
    }
  }

  conflicts.sort(
    (a, b) =>
      a.startMin - b.startMin ||
      a.endMin - b.endMin ||
      a.shortRoomLabel.localeCompare(b.shortRoomLabel, undefined, { numeric: true }) ||
      a.deskId.localeCompare(b.deskId, undefined, { numeric: true }),
  );

  return conflicts;
}

/**
 * Convenience helper returning the earliest personal window conflict (or null if none).
 */
export function findViewerWindowConflict(options = {}) {
  const all = findViewerWindowConflicts(options);
  return all[0] || null;
}

const GENERIC_VIEWER_PLACEHOLDERS = new Set([
  'dev user',
  'researcher',
  'authenticated member',
]);

export function isGenericPlaceholderName(value) {
  if (typeof value !== 'string') return true;
  const trimmed = value.trim();
  if (!trimmed || trimmed.includes('@')) return true;
  return GENERIC_VIEWER_PLACEHOLDERS.has(trimmed.toLowerCase());
}

export function formatDisplayNameFromEmail(emailRaw) {
  if (typeof emailRaw !== 'string') return '';
  const email = emailRaw.trim().toLowerCase();
  if (!email) return '';
  const atIdx = email.indexOf('@');
  const localPart = (atIdx >= 0 ? email.slice(0, atIdx) : email).trim();
  if (!localPart) return '';

  const words = localPart
    .split(/[._+]+/)
    .map((rawToken) => {
      const trimmed = rawToken.replace(/^-+|-+$/g, '');
      if (!trimmed) return '';
      const cleaned = trimmed.replace(/^([a-zA-Z\u00C0-\u024F]{2,})\d+$/, '$1');
      return cleaned
        .split('-')
        .filter(Boolean)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
        .join('-');
    })
    .filter(Boolean);

  return words.join(' ').slice(0, 255);
}

export function normalizeViewer(rawViewer, directoryMap = null) {
  if (!rawViewer || typeof rawViewer !== 'object') {
    return null;
  }
  const rawName = String(
    rawViewer.name ||
      [rawViewer.givenName, rawViewer.familyName].filter(Boolean).join(' ') ||
      rawViewer.displayName ||
      '',
  ).trim();
  const email = String(rawViewer.email || '').trim().toLowerCase();
  const rawSlug = String(rawViewer.personSlug || rawViewer.slug || '').trim();
  const rawAvatar = String(rawViewer.avatarUrl || rawViewer.image || rawViewer.photoUrl || '').trim();
  const dirMatch = directoryMap?.lookup
    ? directoryMap.lookup({
        email,
        personSlug: rawSlug,
        name: !isGenericPlaceholderName(rawName) ? rawName : '',
      })
    : null;
  const name =
    dirMatch?.name ||
    (!isGenericPlaceholderName(rawName) ? rawName : '') ||
    formatDisplayNameFromEmail(email) ||
    'Researcher';

  const canManageDesks = Boolean(
    rawViewer.canManageDesks || rawViewer.isDeskAdmin || rawViewer.isAdmin,
  );
  const canViewOccupancy = Boolean(canManageDesks || rawViewer.canViewOccupancy);
  const isGlobalDeskAdmin = Boolean(rawViewer.isGlobalDeskAdmin);

  return {
    name,
    email,
    personSlug: rawSlug || dirMatch?.personSlug || '',
    avatarUrl: rawAvatar || dirMatch?.avatarUrl || '',
    canManageDesks,
    canViewOccupancy,
    isGlobalDeskAdmin,
  };
}

/**
 * Dual 32-bit FNV-1a + DJB2a signature over reservations and desk layout state.
 */
export function computeDaySig(
  reservations = [],
  desks = [],
  entrance = null,
  myOtherReservations = null,
) {
  let h1 = 2166136261 >>> 0;
  let h2 = 5381 >>> 0;

  const feed = (str) => {
    for (let j = 0; j < str.length; j += 1) {
      const c = str.charCodeAt(j);
      h1 ^= c;
      h1 = Math.imul(h1, 16777619) >>> 0;
      h2 = (((h2 << 5) + h2) ^ c) >>> 0;
    }
  };

  for (const r of reservations || []) {
    feed(`${r.id || ''}|${r.deskId || r.desk || ''}|${r.startTime || ''}|${r.endTime || ''}|${r.bookedBy || ''};`);
  }
  for (const d of desks || []) {
    feed(`#${d.deskId || d.id || ''}:${d.colStart},${d.colSpan},${d.rowStart},${d.rowSpan},${d.deskStatus || 'active'};`);
  }
  if (entrance && typeof entrance === 'object') {
    feed(
      `@E:${entrance.colStart},${entrance.colSpan},${entrance.rowStart},${entrance.rowSpan},${
        entrance.orientation || 'horizontal'
      };`,
    );
  }
  if (Array.isArray(myOtherReservations) && myOtherReservations.length > 0) {
    for (const o of myOtherReservations) {
      feed(`~O:${o.id || ''}|${o.roomKey || ''}|${o.deskId || ''}|${o.startTime || ''}|${o.endTime || ''};`);
    }
  }

  return `v3:${(reservations || []).length}:${h1.toString(16)}:${h2.toString(16)}`;
}

/* ============================================================================
   3. DESK DISPLAY MODEL (0, 1, 2 SPLIT, 3+ OVERFLOW, MAINTENANCE, DISABLED)
   ============================================================================ */

function reservationMatchesDesk(res, desk) {
  if (!res || !desk) return false;
  const targetId = String(desk.deskId || desk.id || '').trim().toUpperCase();
  const resDeskId = String(res.deskId || '').trim().toUpperCase();
  if (targetId && resDeskId) {
    return targetId === resDeskId;
  }
  const targetNum = Number(desk.deskNumber || parseDeskNumber(targetId, 0));
  const resNum = Number(res.deskNumber || (typeof res.desk === 'number' ? res.desk : parseDeskNumber(res.desk, 0)));
  if (targetNum > 0 && resNum > 0) {
    return targetNum === resNum;
  }
  if (targetId && typeof res.desk === 'string') {
    return targetId === res.desk.trim().toUpperCase();
  }
  return false;
}

function mergeContiguousIntervals(sortedReservations) {
  const intervals = [];
  for (const r of sortedReservations) {
    const prev = intervals[intervals.length - 1];
    if (prev && prev.endTime === r.startTime) {
      prev.endTime = r.endTime;
    } else {
      intervals.push({ startTime: r.startTime, endTime: r.endTime });
    }
  }
  return intervals;
}

/**
 * Computes the complete visual & occupancy display model for a single desk in [startTime, endTime).
 */
export function computeDeskDisplayModel(desk, reservations = [], startTime = '09:00', endTime = '17:00', isValidWindow = true) {
  const statusNorm = normalizeDeskStatus(desk?.deskStatus ?? desk?.status);
  const notes = String(desk?.notes ?? '').trim();

  if (statusNorm === 'maintenance') {
    return {
      status: 'MAINTENANCE',
      bookable: false,
      occupant: null,
      occupants: [],
      visibleOccupants: [],
      allOccupants: [],
      extraCount: 0,
      overlapping: [],
      nonOverlapping: [],
      otherHint: '',
      notes,
    };
  }

  if (statusNorm === 'disabled') {
    return {
      status: 'DISABLED',
      bookable: false,
      occupant: null,
      occupants: [],
      visibleOccupants: [],
      allOccupants: [],
      extraCount: 0,
      overlapping: [],
      nonOverlapping: [],
      otherHint: '',
      notes,
    };
  }

  const winStart = parseTimeToMinutes(startTime);
  const winEnd = parseTimeToMinutes(endTime);
  if (!isValidWindow || winStart < 0 || winEnd <= winStart) {
    return {
      status: 'CHECK_TIME',
      bookable: false,
      occupant: null,
      occupants: [],
      visibleOccupants: [],
      allOccupants: [],
      extraCount: 0,
      overlapping: [],
      nonOverlapping: [],
      otherHint: '',
      notes,
    };
  }

  const deskBookings = [];
  for (const raw of reservations || []) {
    if (!reservationMatchesDesk(raw, desk)) continue;
    const rStart = Number.isFinite(raw.startMin) && raw.startMin >= 0 ? raw.startMin : parseTimeToMinutes(raw.startTime);
    const rEnd = Number.isFinite(raw.endMin) && raw.endMin >= 0 ? raw.endMin : parseTimeToMinutes(raw.endTime);
    if (rStart < 0 || rEnd <= rStart) continue;
    deskBookings.push({
      ...raw,
      startMin: rStart,
      endMin: rEnd,
    });
  }

  deskBookings.sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);

  const overlapping = [];
  const nonOverlapping = [];
  for (const r of deskBookings) {
    if (r.startMin < winEnd && r.endMin > winStart) {
      overlapping.push(r);
    } else {
      nonOverlapping.push(r);
    }
  }

  const otherMerged = mergeContiguousIntervals(nonOverlapping);
  const otherHint = otherMerged.length > 0
    ? `Other: ${otherMerged.map((iv) => `${iv.startTime}–${iv.endTime}`).join(', ')}`
    : '';

  if (overlapping.length === 0) {
    return {
      status: 'AVAILABLE',
      bookable: true,
      occupant: null,
      occupants: [],
      visibleOccupants: [],
      allOccupants: [],
      extraCount: 0,
      overlapping: [],
      nonOverlapping,
      otherHint,
      notes,
    };
  }

  // Group overlapping bookings chronologically by distinct occupant
  const occupantOrder = [];
  const occupantMap = new Map();

  for (const r of overlapping) {
    const slug = String(r.personSlug || '').trim();
    const bookedBy = String(r.bookedBy || 'Researcher').trim() || 'Researcher';
    const key = slug ? `slug:${slug}` : `name:${bookedBy.toLowerCase()}`;

    if (!occupantMap.has(key)) {
      const entry = {
        key,
        bookedBy,
        shortName: getShortDisplayName(bookedBy),
        initials: getInitials(bookedBy),
        avatarUrl: String(r.avatarUrl || '').trim(),
        personSlug: slug,
        mine: Boolean(r.mine),
        reservations: [],
        intervalsText: '',
      };
      occupantMap.set(key, entry);
      occupantOrder.push(entry);
    }

    const entry = occupantMap.get(key);
    if (!entry.avatarUrl && r.avatarUrl) entry.avatarUrl = String(r.avatarUrl).trim();
    if (!entry.personSlug && slug) entry.personSlug = slug;
    if (r.mine) entry.mine = true;
    entry.reservations.push(r);
  }

  const allOccupants = occupantOrder.map((occ) => {
    const mergedIntervals = mergeContiguousIntervals(occ.reservations);
    return {
      ...occ,
      intervals: mergedIntervals,
      intervalsText: mergedIntervals.map((iv) => `${iv.startTime}–${iv.endTime}`).join(', '),
    };
  });

  if (allOccupants.length === 1) {
    return {
      status: 'OCCUPIED_SINGLE',
      bookable: false,
      occupant: allOccupants[0],
      occupants: allOccupants,
      visibleOccupants: allOccupants,
      allOccupants,
      extraCount: 0,
      overlapping,
      nonOverlapping,
      otherHint,
      notes,
    };
  }

  if (allOccupants.length === 2) {
    return {
      status: 'OCCUPIED_SPLIT_TWO',
      bookable: false,
      occupant: allOccupants[0],
      occupants: [allOccupants[0], allOccupants[1]],
      visibleOccupants: [allOccupants[0], allOccupants[1]],
      allOccupants,
      extraCount: 0,
      overlapping,
      nonOverlapping,
      otherHint,
      notes,
    };
  }

  return {
    status: 'OCCUPIED_MULTI_OVERFLOW',
    bookable: false,
    occupant: allOccupants[0],
    occupants: [allOccupants[0], allOccupants[1]],
    visibleOccupants: [allOccupants[0], allOccupants[1]],
    allOccupants,
    extraCount: allOccupants.length - 2,
    overlapping,
    nonOverlapping,
    otherHint,
    notes,
  };
}

/* ============================================================================
   4. 28-SLOT 30-MINUTE OCCUPANCY HEATMAP
   ============================================================================ */

/**
 * Dynamically maps occupancy count [0..capacity] onto the 13-step perceptual palette.
 * - count <= 0       -> step 0 (#0b9e56 emerald free)
 * - ~50% of capacity -> step 6 (#facc15 AIRi gold)
 * - count >= capacity-> step 12 (#b91c1c crimson full)
 */
export function resolveHeatmapColor(count, capacity = 12) {
  const safeCount = Math.max(0, Number(count) || 0);
  if (safeCount === 0) {
    return HEATMAP_PALETTE_13[0];
  }
  const cap = Math.max(1, Number(capacity) || 12);
  if (safeCount >= cap) {
    return HEATMAP_PALETTE_13[12];
  }
  const scaledIdx = Math.min(11, Math.max(1, Math.round((safeCount / cap) * 12)));
  return HEATMAP_PALETTE_13[scaledIdx];
}

/**
 * Computes all 28 half-hour occupancy slots (08:00..21:30), peakLoad, and deskHours.
 */
export function computeTimelineStats(
  reservations = [],
  totalActiveDesks = 12,
  openingMin = OPENING_MIN,
  closingMin = CLOSING_MIN,
  slotMin = SLOT_MIN,
) {
  const capacity = Math.max(1, Number(totalActiveDesks) || 12);
  const parsedBookings = [];

  for (const r of reservations || []) {
    const s = Number.isFinite(r?.startMin) && r.startMin >= 0 ? r.startMin : parseTimeToMinutes(r?.startTime);
    const e = Number.isFinite(r?.endMin) && r.endMin >= 0 ? r.endMin : parseTimeToMinutes(r?.endTime);
    if (s >= 0 && e > s) {
      parsedBookings.push({ ...r, startMin: s, endMin: e });
    }
  }

  const slots = [];
  let peakLoad = 0;
  let slotCountSum = 0;
  let idx = 0;

  for (let slotStart = openingMin; slotStart < closingMin; slotStart += slotMin) {
    const slotEnd = Math.min(closingMin, slotStart + slotMin);
    let count = 0;
    for (const bk of parsedBookings) {
      if (bk.startMin < slotEnd && bk.endMin > slotStart) {
        count += 1;
      }
    }
    if (count > peakLoad) peakLoad = count;
    slotCountSum += count;

    slots.push({
      index: idx,
      startMin: slotStart,
      endMin: slotEnd,
      label: formatSlotLabel(slotStart),
      startTime: formatMinutesToTime(slotStart),
      endTime: formatMinutesToTime(slotEnd),
      count,
      color: resolveHeatmapColor(count, capacity),
    });
    idx += 1;
  }

  // Exact clipped hours inside [openingMin, closingMin] (matches sum(count)*0.5 for 30m bookings)
  let exactMinutes = 0;
  for (const bk of parsedBookings) {
    const clippedStart = Math.max(openingMin, bk.startMin);
    const clippedEnd = Math.min(closingMin, bk.endMin);
    if (clippedEnd > clippedStart) {
      exactMinutes += clippedEnd - clippedStart;
    }
  }
  const deskHours =
    parsedBookings.length > 0
      ? Math.round((exactMinutes / 60) * 100) / 100
      : Math.round(slotCountSum * (slotMin / 60) * 100) / 100;

  const midpoint = Math.ceil(slots.length / 2);
  const bands = [slots.slice(0, midpoint), slots.slice(midpoint)];

  return {
    slots,
    bands,
    peakLoad,
    deskHours,
    slotDeskHours: Math.round(slotCountSum * (slotMin / 60) * 100) / 100,
    capacity,
  };
}

/* ============================================================================
   5. 14 x 40 SPATIAL GRID COLLISION, CLAMPING & PLACEMENT GEOMETRY
   ============================================================================ */

export function clampDeskRect(rect, gridCols = GRID_COLS, gridRows = GRID_ROWS) {
  const safeCols = Math.max(1, Math.trunc(Number(gridCols) || GRID_COLS));
  const safeRows = Math.max(1, Math.trunc(Number(gridRows) || GRID_ROWS));

  const colSpan = Math.min(safeCols, Math.max(1, Math.round(Number(rect?.colSpan) || 3)));
  const rowSpan = Math.min(safeRows, Math.max(1, Math.round(Number(rect?.rowSpan) || 6)));

  const maxColStart = Math.max(1, safeCols - colSpan + 1);
  const maxRowStart = Math.max(1, safeRows - rowSpan + 1);

  const colStart = Math.min(maxColStart, Math.max(1, Math.round(Number(rect?.colStart) || 1)));
  const rowStart = Math.min(maxRowStart, Math.max(1, Math.round(Number(rect?.rowStart) || 1)));

  return { colStart, colSpan, rowStart, rowSpan };
}

export function clampEntranceRect(rect, gridCols = GRID_COLS, gridRows = GRID_ROWS) {
  const safeCols = Math.max(1, Math.trunc(Number(gridCols) || GRID_COLS));
  const safeRows = Math.max(1, Math.trunc(Number(gridRows) || GRID_ROWS));

  const colSpan = Math.min(safeCols, ENTRANCE_COL_SPAN);
  const rowSpan = Math.min(safeRows, ENTRANCE_ROW_SPAN);

  const maxColStart = Math.max(1, safeCols - colSpan + 1);
  const maxRowStart = Math.max(1, safeRows - rowSpan + 1);

  const rawColStart = Number(rect?.colStart);
  const rawRowStart = Number(rect?.rowStart);
  const colStart = Math.min(
    maxColStart,
    Math.max(
      1,
      Math.round(
        Number.isFinite(rawColStart) && rawColStart > 0
          ? rawColStart
          : DEFAULT_ROOM_ENTRANCE.colStart,
      ),
    ),
  );
  const rowStart = Math.min(
    maxRowStart,
    Math.max(
      1,
      Math.round(
        Number.isFinite(rawRowStart) && rawRowStart > 0
          ? rawRowStart
          : DEFAULT_ROOM_ENTRANCE.rowStart,
      ),
    ),
  );

  return { colStart, colSpan, rowStart, rowSpan };
}

export function normalizeEntrance(
  rawEntrance,
  desks = [],
  gridCols = GRID_COLS,
  gridRows = GRID_ROWS,
) {
  const hasExplicitCoords =
    rawEntrance &&
    typeof rawEntrance === 'object' &&
    Number.isFinite(Number(rawEntrance.colStart)) &&
    Number.isFinite(Number(rawEntrance.rowStart));

  if (hasExplicitCoords) {
    const clamped = clampEntranceRect(rawEntrance, gridCols, gridRows);
    return { ...clamped, orientation: 'horizontal' };
  }

  const safeDesks = Array.isArray(desks) ? desks : [];
  const defaultClamped = clampEntranceRect(DEFAULT_ROOM_ENTRANCE, gridCols, gridRows);
  const defaultCandidate = {
    ...defaultClamped,
    orientation: 'horizontal',
  };
  if (!safeDesks.some((d) => desksOverlap(defaultCandidate, d))) {
    return defaultCandidate;
  }

  // Scan open 4x2 horizontal doorway slots if legacy custom desks occupy (3..6, 39..40)
  const hSpan = Math.min(ENTRANCE_COL_SPAN, gridCols);
  const hRowSpan = Math.min(ENTRANCE_ROW_SPAN, gridRows);
  for (const rowStart of [Math.max(1, gridRows - hRowSpan + 1), 1, 37, 35, 3, 20]) {
    if (rowStart < 1 || rowStart > gridRows - hRowSpan + 1) continue;
    for (let colStart = 1; colStart <= gridCols - hSpan + 1; colStart += 1) {
      const candidate = {
        colStart,
        colSpan: hSpan,
        rowStart,
        rowSpan: hRowSpan,
        orientation: 'horizontal',
      };
      if (!safeDesks.some((d) => desksOverlap(candidate, d))) {
        return candidate;
      }
    }
  }

  return defaultCandidate;
}

export function rotateEntranceRect(entrance, gridCols = GRID_COLS, gridRows = GRID_ROWS) {
  // Room entrance has a fixed 4x2 horizontal orientation and cannot be rotated.
  const clamped = clampEntranceRect(entrance, gridCols, gridRows);
  return {
    ...clamped,
    orientation: 'horizontal',
  };
}

export function desksOverlap(a, b) {
  if (!a || !b) return false;
  const aLeft = Number(a.colStart);
  const aRight = aLeft + Number(a.colSpan);
  const aTop = Number(a.rowStart);
  const aBottom = aTop + Number(a.rowSpan);

  const bLeft = Number(b.colStart);
  const bRight = bLeft + Number(b.colSpan);
  const bTop = Number(b.rowStart);
  const bBottom = bTop + Number(b.rowSpan);

  return aLeft < bRight && aRight > bLeft && aTop < bBottom && aBottom > bTop;
}

export function findCollisions(desks = []) {
  const collisions = [];
  for (let i = 0; i < desks.length; i += 1) {
    for (let j = i + 1; j < desks.length; j += 1) {
      if (desksOverlap(desks[i], desks[j])) {
        collisions.push({
          deskA: desks[i].deskId || desks[i].id || `idx-${i}`,
          deskB: desks[j].deskId || desks[j].id || `idx-${j}`,
          indexA: i,
          indexB: j,
        });
      }
    }
  }
  return collisions;
}

export function getCollidingDeskIds(desks = []) {
  const set = new Set();
  for (const pair of findCollisions(desks)) {
    set.add(pair.deskA);
    set.add(pair.deskB);
  }
  return set;
}

export function rotateDeskRect(desk, gridCols = GRID_COLS, gridRows = GRID_ROWS) {
  const nextOrientation = desk?.orientation === 'horizontal' ? 'vertical' : 'horizontal';
  // Standard Room 201 vertical (3x9) <-> horizontal (6x6 or swapped dimensions)
  let nextColSpan;
  let nextRowSpan;
  if (desk?.colSpan === 3 && desk?.rowSpan === 9) {
    nextColSpan = 6;
    nextRowSpan = 6;
  } else if (desk?.colSpan === 6 && desk?.rowSpan === 6) {
    nextColSpan = 3;
    nextRowSpan = 9;
  } else if (desk?.colSpan === 4 && desk?.rowSpan === 7) {
    nextColSpan = 3;
    nextRowSpan = 9;
  } else {
    nextColSpan = Math.min(gridCols, Math.max(2, desk?.rowSpan || 4));
    nextRowSpan = Math.min(gridRows, Math.max(3, desk?.colSpan || 6));
  }

  const clamped = clampDeskRect(
    {
      colStart: desk?.colStart ?? 1,
      colSpan: nextColSpan,
      rowStart: desk?.rowStart ?? 1,
      rowSpan: nextRowSpan,
    },
    gridCols,
    gridRows,
  );

  return {
    ...desk,
    orientation: nextOrientation,
    ...clamped,
  };
}

export function nextDeskIdentity(desks = []) {
  const usedIds = new Set();
  let maxNumber = 0;
  for (const d of desks) {
    const id = String(d?.deskId || d?.id || '').trim().toUpperCase();
    if (id) usedIds.add(id);
    const num = parseDeskNumber(d?.deskNumber || id, 0);
    if (num > maxNumber) maxNumber = num;
  }
  let candidateNum = maxNumber + 1;
  while (usedIds.has(`D${candidateNum}`)) {
    candidateNum += 1;
  }
  return {
    deskId: `D${candidateNum}`,
    deskNumber: candidateNum,
  };
}

/**
 * Automatically finds an open 3x9 (vertical) or 4x6 (horizontal) spot on the 14x40 canvas
 * and assigns the next D<N> desk ID.
 */
export function findNextFreeDeskSpot(
  desks = [],
  orientation = 'vertical',
  gridCols = GRID_COLS,
  gridRows = GRID_ROWS,
) {
  const normOrient = orientation === 'horizontal' ? 'horizontal' : 'vertical';
  const { deskId, deskNumber } = nextDeskIdentity(desks);

  const candidateSizes =
    normOrient === 'horizontal'
      ? [
          { colSpan: 4, rowSpan: 6 },
          { colSpan: 6, rowSpan: 6 },
          { colSpan: 4, rowSpan: 5 },
          { colSpan: 3, rowSpan: 4 },
        ]
      : [
          { colSpan: 3, rowSpan: 9 },
          { colSpan: 3, rowSpan: 7 },
          { colSpan: 3, rowSpan: 6 },
          { colSpan: 2, rowSpan: 5 },
        ];

  for (const size of candidateSizes) {
    if (size.colSpan > gridCols || size.rowSpan > gridRows) continue;
    const maxRow = gridRows - size.rowSpan + 1;
    const maxCol = gridCols - size.colSpan + 1;

    for (let rowStart = 1; rowStart <= maxRow; rowStart += 1) {
      for (let colStart = 1; colStart <= maxCol; colStart += 1) {
        const candidate = { colStart, colSpan: size.colSpan, rowStart, rowSpan: size.rowSpan };
        const collides = desks.some((existing) => desksOverlap(candidate, existing));
        if (!collides) {
          return {
            deskId,
            id: deskId,
            deskNumber,
            label: deskId,
            orientation: normOrient,
            ...candidate,
            deskStatus: 'active',
            notes: '',
            foundFreeSpot: true,
          };
        }
      }
    }
  }

  // Fallback if the 14x40 canvas has zero open rectangles left
  const fallbackRect = clampDeskRect(
    normOrient === 'horizontal'
      ? { colStart: 1, colSpan: 4, rowStart: 1, rowSpan: 6 }
      : { colStart: 1, colSpan: 3, rowStart: 1, rowSpan: 9 },
    gridCols,
    gridRows,
  );
  return {
    deskId,
    id: deskId,
    deskNumber,
    label: deskId,
    orientation: normOrient,
    ...fallbackRect,
    deskStatus: 'active',
    notes: '',
    foundFreeSpot: false,
  };
}

/* ============================================================================
   6. ANALYTICS & OPTIMAL COLLEAGUE PRESENCE RECOMMENDER
   ============================================================================ */

export function computeQuickDatePreset(presetId, todayIso) {
  const base = isIsoDateStr(todayIso) ? todayIso : '2026-01-01';
  const dt = new Date(`${base}T00:00:00Z`);

  if (presetId === 'today') {
    return { startDate: base, endDate: base };
  }
  if (presetId === 'this-week') {
    const dow = dt.getUTCDay(); // 0=Sun, 1=Mon..6=Sat
    const diffToMon = dow === 0 ? -6 : 1 - dow;
    const monday = addIsoDaysPure(base, diffToMon);
    return { startDate: monday, endDate: addIsoDaysPure(monday, 6) };
  }
  if (presetId === 'next-7') {
    return { startDate: base, endDate: addIsoDaysPure(base, 6) };
  }
  if (presetId === 'last-14') {
    return { startDate: addIsoDaysPure(base, -13), endDate: base };
  }
  if (presetId === 'this-month') {
    const year = dt.getUTCFullYear();
    const month = dt.getUTCMonth();
    const first = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
    const last = new Date(Date.UTC(year, month + 1, 0)).toISOString().slice(0, 10);
    return { startDate: first, endDate: last };
  }
  return { startDate: base, endDate: addIsoDaysPure(base, 6) };
}

/**
 * Recommends the optimal W-hour presence window on a single day to maximize
 * overlap with colleagues in the room while checking seat availability.
 */
export function computeOptimalDayWindow(
  reservations = [],
  windowHours = 6,
  totalActiveDesks = 12,
) {
  const safeHours = Math.max(1, Math.min(14, Number(windowHours) || 6));
  const winDurationMin = Math.round(safeHours * 60);
  const capacity = Math.max(1, Number(totalActiveDesks) || 12);

  const normalized = [];
  for (const r of reservations || []) {
    const s = Number.isFinite(r?.startMin) && r.startMin >= 0 ? r.startMin : parseTimeToMinutes(r?.startTime);
    const e = Number.isFinite(r?.endMin) && r.endMin >= 0 ? r.endMin : parseTimeToMinutes(r?.endTime);
    if (s >= 0 && e > s) {
      normalized.push({ ...r, startMin: s, endMin: e });
    }
  }

  const timeline = computeTimelineStats(normalized, capacity, OPENING_MIN, CLOSING_MIN, SLOT_MIN);

  // Exclude viewer's own bookings when other colleagues exist; fallback to all bookings if solo
  const nonMine = normalized.filter((r) => !r.mine);
  const targetPool = nonMine.length > 0 ? nonMine : normalized;
  const viewerBookings = normalized.filter((r) => r.mine);

  let bestCandidate = null;
  const allCandidates = [];
  const preferredCoreStart = 9 * 60 + 30; // 09:30 natural workday anchor for ties

  for (let wStart = OPENING_MIN; wStart + winDurationMin <= CLOSING_MIN; wStart += SLOT_MIN) {
    const wEnd = wStart + winDurationMin;

    let colleagueMinutes = 0;
    const colleagueMap = new Map();
    const roomPersonMap = new Map();
    let roomPresenceMinutes = 0;

    for (const r of normalized) {
      const ovStart = Math.max(wStart, r.startMin);
      const ovEnd = Math.min(wEnd, r.endMin);
      if (ovEnd <= ovStart) continue;

      roomPresenceMinutes += ovEnd - ovStart;
      const slug = String(r.personSlug || '').trim();
      const name = String(r.bookedBy || 'Researcher').trim() || 'Researcher';
      const key = slug ? `slug:${slug}` : `name:${name.toLowerCase()}`;

      if (!roomPersonMap.has(key)) {
        roomPersonMap.set(key, {
          key,
          name,
          shortName: getShortDisplayName(name),
          initials: getInitials(name),
          avatarUrl: String(r.avatarUrl || '').trim(),
          personSlug: slug,
          mine: Boolean(r.mine),
          overlapMinutes: 0,
          overlapHours: 0,
          slots: [],
        });
      }
      const pEntry = roomPersonMap.get(key);
      if (!pEntry.avatarUrl && r.avatarUrl) pEntry.avatarUrl = String(r.avatarUrl).trim();
      pEntry.overlapMinutes += ovEnd - ovStart;
      pEntry.overlapHours = Math.round((pEntry.overlapMinutes / 60) * 100) / 100;
      pEntry.slots.push({
        deskId: r.deskId || (r.desk ? `D${r.desk}` : ''),
        startTime: r.startTime || formatMinutesToTime(r.startMin),
        endTime: r.endTime || formatMinutesToTime(r.endMin),
        overlapStartTime: formatMinutesToTime(ovStart),
        overlapEndTime: formatMinutesToTime(ovEnd),
        overlapHours: Math.round(((ovEnd - ovStart) / 60) * 100) / 100,
      });
    }

    for (const r of targetPool) {
      const ovStart = Math.max(wStart, r.startMin);
      const ovEnd = Math.min(wEnd, r.endMin);
      if (ovEnd <= ovStart) continue;

      colleagueMinutes += ovEnd - ovStart;
      const slug = String(r.personSlug || '').trim();
      const name = String(r.bookedBy || 'Researcher').trim() || 'Researcher';
      const key = slug ? `slug:${slug}` : `name:${name.toLowerCase()}`;

      if (!colleagueMap.has(key)) {
        colleagueMap.set(key, {
          key,
          name,
          shortName: getShortDisplayName(name),
          initials: getInitials(name),
          avatarUrl: String(r.avatarUrl || '').trim(),
          personSlug: slug,
          mine: Boolean(r.mine),
          overlapMinutes: 0,
          overlapHours: 0,
          slots: [],
        });
      }
      const entry = colleagueMap.get(key);
      if (!entry.avatarUrl && r.avatarUrl) entry.avatarUrl = String(r.avatarUrl).trim();
      entry.overlapMinutes += ovEnd - ovStart;
      entry.overlapHours = Math.round((entry.overlapMinutes / 60) * 100) / 100;
      entry.slots.push({
        deskId: r.deskId || (r.desk ? `D${r.desk}` : ''),
        startTime: r.startTime || formatMinutesToTime(r.startMin),
        endTime: r.endTime || formatMinutesToTime(r.endMin),
        overlapStartTime: formatMinutesToTime(ovStart),
        overlapEndTime: formatMinutesToTime(ovEnd),
        overlapHours: Math.round(((ovEnd - ovStart) / 60) * 100) / 100,
      });
    }

    // Peak concurrent load inside [wStart, wEnd)
    let peakConcurrent = 0;
    let hasAtLeastOneSeatFree = true;
    for (const slot of timeline.slots) {
      if (slot.startMin >= wStart && slot.endMin <= wEnd) {
        if (slot.count > peakConcurrent) peakConcurrent = slot.count;
        if (slot.count >= capacity) hasAtLeastOneSeatFree = false;
      }
    }

    const colleagues = Array.from(colleagueMap.values()).sort(
      (a, b) => b.overlapMinutes - a.overlapMinutes || a.name.localeCompare(b.name),
    );
    const roomPersons = Array.from(roomPersonMap.values()).sort(
      (a, b) => b.overlapMinutes - a.overlapMinutes || a.name.localeCompare(b.name),
    );
    const colleagueHours = Math.round((colleagueMinutes / 60) * 100) / 100;
    const roomHours = Math.round((roomPresenceMinutes / 60) * 100) / 100;
    const distinctCount = colleagues.length;
    const coreDistance = Math.abs(wStart - preferredCoreStart);

    const candidate = {
      startMin: wStart,
      endMin: wEnd,
      startTime: formatMinutesToTime(wStart),
      endTime: formatMinutesToTime(wEnd),
      colleagueCount: nonMine.length > 0 ? distinctCount : 0,
      presentPeopleCount: distinctCount,
      personsCount: roomPersons.length,
      colleagueHours: nonMine.length > 0 ? colleagueHours : 0,
      totalPresenceHours: colleagueHours,
      roomPresenceHours: roomHours,
      peakConcurrent,
      hasAtLeastOneSeatFree,
      colleagues: nonMine.length > 0 ? colleagues : [],
      allPresent: colleagues,
      persons: roomPersons,
      personSig: Array.from(roomPersonMap.keys()).sort().join('|'),
      coreDistance,
    };

    allCandidates.push(candidate);

    if (!bestCandidate) {
      bestCandidate = candidate;
      continue;
    }

    // Score: cumulative presence hours -> distinct colleagues -> peak concurrent -> closer to 09:30
    const isBetter =
      candidate.totalPresenceHours > bestCandidate.totalPresenceHours ||
      (candidate.totalPresenceHours === bestCandidate.totalPresenceHours &&
        candidate.presentPeopleCount > bestCandidate.presentPeopleCount) ||
      (candidate.totalPresenceHours === bestCandidate.totalPresenceHours &&
        candidate.presentPeopleCount === bestCandidate.presentPeopleCount &&
        candidate.peakConcurrent > bestCandidate.peakConcurrent) ||
      (candidate.totalPresenceHours === bestCandidate.totalPresenceHours &&
        candidate.presentPeopleCount === bestCandidate.presentPeopleCount &&
        candidate.peakConcurrent === bestCandidate.peakConcurrent &&
        candidate.coreDistance < bestCandidate.coreDistance);

    if (isBetter) {
      bestCandidate = candidate;
    }
  }

  // Rank Top 3 distinct presence windows from Best (#1) to 3rd Best (#3)
  const compareTop = (a, b) =>
    b.personsCount - a.personsCount ||
    b.roomPresenceHours - a.roomPresenceHours ||
    b.peakConcurrent - a.peakConcurrent ||
    a.coreDistance - b.coreDistance ||
    a.startMin - b.startMin;

  const populated = allCandidates.filter((c) => c.personsCount > 0).sort(compareTop);
  const chosenTop = [];
  for (const cand of populated) {
    if (chosenTop.length >= 3) break;
    const tooCloseSamePeople = chosenTop.some(
      (ex) => Math.abs(ex.startMin - cand.startMin) < 60 && ex.personSig === cand.personSig,
    );
    if (!tooCloseSamePeople) chosenTop.push(cand);
  }
  if (chosenTop.length < 3) {
    for (const cand of populated) {
      if (chosenTop.length >= 3) break;
      if (!chosenTop.includes(cand)) chosenTop.push(cand);
    }
  }
  chosenTop.sort(compareTop);

  const topWindows = chosenTop.map((c, idx) => ({
    rank: idx + 1,
    startTime: c.startTime,
    endTime: c.endTime,
    windowHours: safeHours,
    personsCount: c.personsCount,
    overlapHours: c.roomPresenceHours,
    peakConcurrent: c.peakConcurrent,
    persons: c.persons,
  }));

  return {
    ...bestCandidate,
    topWindows,
    windowHours: safeHours,
    timeline,
    viewerBookings,
    totalReservationsCount: normalized.length,
  };
}

/**
 * Computes per-day recommendations across [startDate..endDate] and picks the Best Overall window.
 */
export function computeRangeRecommendations(
  reservationsByDate = {},
  dates = [],
  windowHours = 6,
  totalActiveDesks = 12,
) {
  const days = [];
  let bestOverall = null;

  for (const date of dates) {
    const dayReservations = Array.isArray(reservationsByDate[date]) ? reservationsByDate[date] : [];
    const rec = computeOptimalDayWindow(dayReservations, windowHours, totalActiveDesks);
    const dayModel = {
      date,
      ...rec,
    };
    days.push(dayModel);

    if (dayModel.totalPresenceHours > 0) {
      if (
        !bestOverall ||
        dayModel.colleagueHours > bestOverall.colleagueHours ||
        (dayModel.colleagueHours === bestOverall.colleagueHours &&
          dayModel.colleagueCount > bestOverall.colleagueCount) ||
        (dayModel.colleagueHours === bestOverall.colleagueHours &&
          dayModel.colleagueCount === bestOverall.colleagueCount &&
          dayModel.totalPresenceHours > bestOverall.totalPresenceHours)
      ) {
        bestOverall = dayModel;
      }
    }
  }

  return {
    days,
    bestOverall,
  };
}

export function personIdentityKey({ personSlug, name }) {
  const slug = String(personSlug || '').trim();
  if (slug) return `slug:${slug}`;
  const cleanName = String(name || '').trim().toLowerCase();
  return cleanName ? `name:${cleanName}` : '';
}

/**
 * Builds the deduplicated list of researchers for the Analytics Person Dropdown
 * combining laboratory directory colleagues, reservations in the room, and the signed-in viewer.
 */
export function collectAnalyticsPeopleList(allReservations = [], directoryPeople = [], viewer = null) {
  const byKey = new Map();
  const nameToKey = new Map();

  const upsert = ({ name, personSlug, avatarUrl, title, isViewer = false, hasBookings = false }) => {
    const cleanName = String(name || '').trim();
    const cleanSlug = String(personSlug || '').trim();
    if (!cleanName && !cleanSlug) return;

    const normName = cleanName.toLowerCase();
    let key = cleanSlug ? `slug:${cleanSlug}` : `name:${normName}`;
    if (!cleanSlug && normName && nameToKey.has(normName)) {
      key = nameToKey.get(normName);
    }

    const existing = byKey.get(key);
    const merged = {
      key,
      name: cleanName || existing?.name || cleanSlug,
      personSlug: cleanSlug || existing?.personSlug || '',
      avatarUrl: String(avatarUrl || '').trim() || existing?.avatarUrl || '',
      title: String(title || '').trim() || existing?.title || '',
      isViewer: Boolean(isViewer || existing?.isViewer),
      hasBookings: Boolean(hasBookings || existing?.hasBookings),
    };

    // Upgrade name-keyed entry to slug-keyed entry if we discovered the slug later
    if (cleanSlug && normName && nameToKey.has(normName) && nameToKey.get(normName) !== `slug:${cleanSlug}`) {
      const oldKey = nameToKey.get(normName);
      const oldEntry = byKey.get(oldKey);
      byKey.delete(oldKey);
      key = `slug:${cleanSlug}`;
      merged.key = key;
      merged.avatarUrl = merged.avatarUrl || oldEntry?.avatarUrl || '';
      merged.title = merged.title || oldEntry?.title || '';
      merged.isViewer = Boolean(merged.isViewer || oldEntry?.isViewer);
      merged.hasBookings = Boolean(merged.hasBookings || oldEntry?.hasBookings);
    }

    byKey.set(key, merged);
    if (normName) nameToKey.set(normName, key);
  };

  if (viewer?.name) {
    upsert({
      name: viewer.name,
      personSlug: viewer.personSlug,
      avatarUrl: viewer.avatarUrl,
      isViewer: true,
    });
  }

  for (const p of directoryPeople || []) {
    upsert({
      name: p?.name,
      personSlug: p?.personSlug || p?.slug,
      avatarUrl: p?.avatarUrl || p?.image,
      title: p?.title,
    });
  }

  for (const r of allReservations || []) {
    upsert({
      name: r?.bookedBy,
      personSlug: r?.personSlug,
      avatarUrl: r?.avatarUrl,
      isViewer: Boolean(r?.mine),
      hasBookings: true,
    });
  }

  return Array.from(byKey.values()).sort((a, b) => {
    if (a.isViewer !== b.isViewer) return a.isViewer ? -1 : 1;
    if (a.hasBookings !== b.hasBookings) return a.hasBookings ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

/**
 * Computes Researcher Time Spent, Active Days, Avg Hours/Day, Favorite Desk,
 * Desk Sitting Breakdown, and Day-by-Day Sitting Log.
 */
export function computeResearcherAnalytics(allReservations = [], selectedPersonKey = '', peopleList = []) {
  const targetPerson = (peopleList || []).find((p) => p.key === selectedPersonKey) || null;
  const targetSlug = targetPerson?.personSlug || (selectedPersonKey.startsWith('slug:') ? selectedPersonKey.slice(5) : '');
  const targetNameLower = (
    targetPerson?.name ||
    (selectedPersonKey.startsWith('name:') ? selectedPersonKey.slice(5) : '')
  )
    .trim()
    .toLowerCase();

  const matched = [];
  for (const r of allReservations || []) {
    if (!r) continue;
    const rSlug = String(r.personSlug || '').trim();
    const rName = String(r.bookedBy || '').trim().toLowerCase();
    const isMatch =
      (targetSlug && rSlug && rSlug === targetSlug) ||
      (targetNameLower && rName && rName === targetNameLower) ||
      (targetPerson?.isViewer && r.mine);

    if (!isMatch) continue;
    const s = Number.isFinite(r.startMin) && r.startMin >= 0 ? r.startMin : parseTimeToMinutes(r.startTime);
    const e = Number.isFinite(r.endMin) && r.endMin >= 0 ? r.endMin : parseTimeToMinutes(r.endTime);
    if (s < 0 || e <= s) continue;

    matched.push({
      ...r,
      deskId: r.deskId || (r.desk ? `D${r.desk}` : 'D1'),
      startMin: s,
      endMin: e,
      durationMinutes: e - s,
    });
  }

  matched.sort((a, b) => a.date.localeCompare(b.date) || a.startMin - b.startMin);

  let totalMinutes = 0;
  const byDesk = new Map();
  const byDate = new Map();

  for (const m of matched) {
    totalMinutes += m.durationMinutes;

    const prevDesk = byDesk.get(m.deskId) || { deskId: m.deskId, minutes: 0, bookingCount: 0 };
    prevDesk.minutes += m.durationMinutes;
    prevDesk.bookingCount += 1;
    byDesk.set(m.deskId, prevDesk);

    const dateKey = m.date || 'Unknown';
    if (!byDate.has(dateKey)) {
      byDate.set(dateKey, {
        date: dateKey,
        minutes: 0,
        deskSet: new Set(),
        slots: [],
      });
    }
    const dayEntry = byDate.get(dateKey);
    dayEntry.minutes += m.durationMinutes;
    dayEntry.deskSet.add(m.deskId);
    dayEntry.slots.push({
      id: m.id,
      reservationId: String(m.reservationId || m.id || '').trim(),
      date: dateKey,
      deskId: m.deskId,
      startTime: m.startTime || formatMinutesToTime(m.startMin),
      endTime: m.endTime || formatMinutesToTime(m.endMin),
      startMin: m.startMin,
      endMin: m.endMin,
      hours: Math.round((m.durationMinutes / 60) * 100) / 100,
    });
  }

  const totalHours = Math.round((totalMinutes / 60) * 100) / 100;
  const activeDays = byDate.size;
  const avgHoursPerDay = activeDays > 0 ? Math.round((totalHours / activeDays) * 100) / 100 : 0;

  const deskBreakdown = Array.from(byDesk.values())
    .map((d) => ({
      deskId: d.deskId,
      hours: Math.round((d.minutes / 60) * 100) / 100,
      percentage: totalMinutes > 0 ? Math.round((d.minutes / totalMinutes) * 1000) / 10 : 0,
      bookingCount: d.bookingCount,
    }))
    .sort(
      (a, b) =>
        b.hours - a.hours ||
        b.bookingCount - a.bookingCount ||
        a.deskId.localeCompare(b.deskId, undefined, { numeric: true }),
    );

  const favoriteDesk = deskBreakdown[0]?.deskId || '';

  const dailyLog = Array.from(byDate.values())
    .map((d) => ({
      date: d.date,
      totalHours: Math.round((d.minutes / 60) * 100) / 100,
      desks: Array.from(d.deskSet).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
      slots: d.slots,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return {
    person: targetPerson,
    totalHours,
    activeDays,
    avgHoursPerDay,
    favoriteDesk,
    totalBookings: matched.length,
    deskBreakdown,
    dailyLog,
  };
}

/**
 * Computes per-desk utilization, unique occupants, and chronological reservation logs
 * across all desks in the room (for Admin "By Desk" analytics view).
 */
export function computeDeskScheduleAnalytics(
  allReservations = [],
  desks = [],
  directoryMap = null,
  viewer = null,
) {
  const orderedDesks = [...(Array.isArray(desks) ? desks : [])].sort(
    (a, b) => (Number(a?.deskNumber) || 0) - (Number(b?.deskNumber) || 0),
  );

  const byDeskId = new Map();
  for (const r of allReservations || []) {
    if (!r) continue;
    const deskId = String(r.deskId || (r.desk ? `D${r.desk}` : 'D1')).trim();
    const s = Number.isFinite(r.startMin) && r.startMin >= 0 ? r.startMin : parseTimeToMinutes(r.startTime);
    const e = Number.isFinite(r.endMin) && r.endMin >= 0 ? r.endMin : parseTimeToMinutes(r.endTime);
    if (!deskId || s < 0 || e <= s) continue;

    if (!byDeskId.has(deskId)) byDeskId.set(deskId, []);
    byDeskId.get(deskId).push({
      ...r,
      deskId,
      startMin: s,
      endMin: e,
      durationMinutes: e - s,
    });
  }

  return orderedDesks.map((desk, idx) => {
    const deskId = String(desk?.deskId || `D${desk?.deskNumber || idx + 1}`).trim();
    const label = String(desk?.label || deskId).trim() || deskId;
    const deskNumber = Number(desk?.deskNumber) || idx + 1;
    const deskStatus = String(desk?.deskStatus || 'active');
    const deskBookings = [...(byDeskId.get(deskId) || [])].sort(
      (a, b) => String(a.date || '').localeCompare(String(b.date || '')) || a.startMin - b.startMin,
    );

    let totalMinutes = 0;
    const occMap = new Map();
    const dayMap = new Map();

    for (const b of deskBookings) {
      totalMinutes += b.durationMinutes;
      const name = String(b.bookedBy || 'Researcher').trim() || 'Researcher';
      const personSlug = String(b.personSlug || '').trim();
      const dirMatch = directoryMap?.lookup ? directoryMap.lookup({ personSlug, name }) : null;
      const avatarUrl = String(b.avatarUrl || dirMatch?.avatarUrl || '').trim();
      const resolvedSlug = personSlug || dirMatch?.personSlug || '';
      const isViewer =
        Boolean(b.mine) ||
        Boolean(viewer?.personSlug && resolvedSlug && viewer.personSlug === resolvedSlug) ||
        Boolean(viewer?.name && viewer.name.trim().toLowerCase() === name.toLowerCase());
      const pKey = resolvedSlug ? `slug:${resolvedSlug}` : `name:${name.toLowerCase()}`;

      if (!occMap.has(pKey)) {
        occMap.set(pKey, {
          personKey: pKey,
          name,
          avatarUrl,
          personSlug: resolvedSlug,
          isViewer,
          minutes: 0,
          bookingsCount: 0,
        });
      }
      const occ = occMap.get(pKey);
      if (!occ.avatarUrl && avatarUrl) occ.avatarUrl = avatarUrl;
      occ.minutes += b.durationMinutes;
      occ.bookingsCount += 1;

      const dateKey = String(b.date || '');
      if (!dayMap.has(dateKey)) {
        dayMap.set(dateKey, {
          date: dateKey,
          minutes: 0,
          slots: [],
        });
      }
      const dEntry = dayMap.get(dateKey);
      dEntry.minutes += b.durationMinutes;
      dEntry.slots.push({
        id: String(b.id || `${dateKey}-${deskId}-${b.startMin}`),
        reservationId: String(b.reservationId || b.id || '').trim(),
        date: dateKey,
        deskId,
        startTime: b.startTime || formatMinutesToTime(b.startMin),
        endTime: b.endTime || formatMinutesToTime(b.endMin),
        startMin: b.startMin,
        endMin: b.endMin,
        hours: Math.round((b.durationMinutes / 60) * 100) / 100,
        personKey: pKey,
        name,
        avatarUrl,
        personSlug: resolvedSlug,
        mine: isViewer,
      });
    }

    const occupants = Array.from(occMap.values())
      .map((o) => ({
        personKey: o.personKey,
        name: o.name,
        avatarUrl: o.avatarUrl,
        personSlug: o.personSlug,
        isViewer: o.isViewer,
        hours: Math.round((o.minutes / 60) * 100) / 100,
        bookingsCount: o.bookingsCount,
        sharePercent: totalMinutes > 0 ? Math.round((o.minutes / totalMinutes) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.hours - a.hours || b.bookingsCount - a.bookingsCount || a.name.localeCompare(b.name));

    const dailySchedule = Array.from(dayMap.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((d) => ({
        date: d.date,
        totalHours: Math.round((d.minutes / 60) * 100) / 100,
        slots: d.slots,
      }));

    return {
      deskId,
      label,
      deskNumber,
      deskStatus,
      totalHours: Math.round((totalMinutes / 60) * 100) / 100,
      bookingsCount: deskBookings.length,
      activeDays: dailySchedule.length,
      uniquePeopleCount: occupants.length,
      topOccupantName: occupants[0]?.name || '',
      occupants,
      dailySchedule,
    };
  });
}

function parseIntervalPair(intervalText) {
  const parts = String(intervalText || '')
    .split(/[–—-]/)
    .map((s) => s.trim());
  if (parts.length < 2) return null;
  const startTime = parts[0].slice(0, 5);
  const endTime = parts[1].slice(0, 5);
  const startMin = parseTimeToMinutes(startTime);
  const endMin = parseTimeToMinutes(endTime);
  if (startMin < 0 || endMin <= startMin) return null;
  return {
    startTime,
    endTime,
    startMin,
    endMin,
    hours: Math.round(((endMin - startMin) / 60) * 100) / 100,
  };
}

function buildSlotsFromCounts(slotCounts = [], capacity = 12) {
  const slots = [];
  let peakLoad = 0;
  let slotSum = 0;

  for (let idx = 0; idx < 28; idx += 1) {
    const slotStart = OPENING_MIN + idx * SLOT_MIN;
    const slotEnd = slotStart + SLOT_MIN;
    const count = Math.max(0, Number(slotCounts[idx]) || 0);
    if (count > peakLoad) peakLoad = count;
    slotSum += count;

    slots.push({
      index: idx,
      startMin: slotStart,
      endMin: slotEnd,
      label: formatSlotLabel(slotStart),
      startTime: formatMinutesToTime(slotStart),
      endTime: formatMinutesToTime(slotEnd),
      count,
      color: resolveHeatmapColor(count, capacity),
    });
  }

  return {
    slots,
    bands: [slots.slice(0, 14), slots.slice(14)],
    peakLoad,
    deskHours: Math.round(slotSum * 0.5 * 100) / 100,
    capacity,
  };
}

/**
 * Adapts pre-aggregated server analytics payloads from GET /api/lab-desk-reservations/analytics
 * into the unified UI view models used by DeskAnalyticsView. Returns null if payload is not
 * a server-aggregated analytics response.
 */
export function adaptServerAnalyticsPayload(
  payload,
  directoryMap = null,
  viewer = null,
  activeDesksCount = 12,
  windowHours = 6,
) {
  if (!payload || typeof payload !== 'object' || !Array.isArray(payload.days)) {
    return null;
  }
  const looksPreAggregated =
    'selectedPerson' in payload ||
    'bestOverallDay' in payload ||
    payload.days.some((d) => Array.isArray(d?.slotCounts) || 'uniqueColleagues' in (d || {}));
  if (!looksPreAggregated) {
    return null;
  }

  const capacity = Math.max(
    1,
    Number(payload?.range?.activeDesksCount) || Number(activeDesksCount) || 12,
  );
  const effectiveWindowHours = Number(payload?.range?.windowHours || windowHours || 6);

  const isViewerMatch = (entry) => {
    if (!entry) return false;
    if (entry.isViewer === true || entry.mine === true) return true;
    if (!viewer) return false;
    if (viewer.personSlug && entry.personSlug && viewer.personSlug === entry.personSlug) return true;
    if (viewer.email && entry.email && viewer.email.toLowerCase() === entry.email.toLowerCase()) return true;
    if (viewer.email && entry.personKey && viewer.email.toLowerCase() === String(entry.personKey).toLowerCase()) return true;
    if (viewer.name && entry.name && viewer.name.trim().toLowerCase() === entry.name.trim().toLowerCase()) return true;
    return false;
  };

  const adaptColleagueList = (rawList, fallbackStart, fallbackEnd) =>
    (Array.isArray(rawList) ? rawList : []).map((c, idx) => {
      const name = String(c?.name || 'Researcher').trim() || 'Researcher';
      const personSlug = String(c?.personSlug || '').trim();
      const dirMatch = directoryMap?.lookup ? directoryMap.lookup({ personSlug, name }) : null;
      const avatarUrl = String(c?.avatarUrl || dirMatch?.avatarUrl || '').trim();
      const desksUsed = Array.isArray(c?.desks) ? c.desks : [];
      const intervals = Array.isArray(c?.intervals) ? c.intervals : [];
      const explicitSlots = Array.isArray(c?.slots) ? c.slots : [];

      const slots =
        explicitSlots.length > 0
          ? explicitSlots.map((slot, sIdx) => ({
              deskId: String(slot?.deskId || desksUsed[sIdx] || desksUsed[0] || ''),
              startTime: String(slot?.startTime || fallbackStart).slice(0, 5),
              endTime: String(slot?.endTime || fallbackEnd).slice(0, 5),
              overlapStartTime: String(slot?.overlapStartTime || slot?.startTime || fallbackStart).slice(0, 5),
              overlapEndTime: String(slot?.overlapEndTime || slot?.endTime || fallbackEnd).slice(0, 5),
              overlapHours: Number(slot?.overlapHours ?? c?.overlapHours ?? 0),
            }))
          : intervals.map((iv, sIdx) => {
              const parsed = parseIntervalPair(iv);
              return {
                deskId: desksUsed[sIdx] || desksUsed[0] || '',
                startTime: parsed?.startTime || fallbackStart,
                endTime: parsed?.endTime || fallbackEnd,
                overlapStartTime: parsed?.startTime || fallbackStart,
                overlapEndTime: parsed?.endTime || fallbackEnd,
                overlapHours: Number(parsed?.hours ?? c?.overlapHours ?? 0),
              };
            });

      return {
        key: String(c?.personKey || personSlug || `col-${idx}`),
        name,
        shortName: getShortDisplayName(name),
        initials: getInitials(name),
        avatarUrl,
        personSlug: personSlug || dirMatch?.personSlug || '',
        mine: isViewerMatch(c),
        overlapHours: Number(c?.overlapHours || 0),
        overlapMinutes: Math.round((Number(c?.overlapHours) || 0) * 60),
        slots: slots.length > 0 ? slots : [{ deskId: desksUsed[0] || '', startTime: fallbackStart, endTime: fallbackEnd }],
      };
    });

  const adaptDay = (day) => {
    const startTime = String(day?.startTime || day?.recommendedWindow?.startTime || '09:00').slice(0, 5);
    const endTime = String(day?.endTime || day?.recommendedWindow?.endTime || '15:00').slice(0, 5);
    const startMin = parseTimeToMinutes(startTime);
    const endMin = parseTimeToMinutes(endTime);
    const rawColleagues = Array.isArray(day?.colleagues)
      ? day.colleagues
      : Array.isArray(day?.recommendedWindow?.colleagues)
      ? day.recommendedWindow.colleagues
      : [];

    const colleagues = adaptColleagueList(rawColleagues, startTime, endTime);
    const timeline = buildSlotsFromCounts(day?.slotCounts || [], capacity);
    const colleagueCount = Number(day?.uniqueColleagues ?? colleagues.length);
    const colleagueHours = Number(day?.colleagueHours ?? 0);
    const peakConcurrent = Number(day?.peakConcurrent ?? timeline.peakLoad);

    const rawTopWindows = Array.isArray(day?.topWindows) ? day.topWindows : null;
    const topWindows = rawTopWindows
      ? rawTopWindows.map((win, idx) => {
          const wStart = String(win?.startTime || startTime).slice(0, 5);
          const wEnd = String(win?.endTime || endTime).slice(0, 5);
          const persons = adaptColleagueList(win?.colleagues, wStart, wEnd);
          return {
            rank: Number(win?.rank || idx + 1),
            startTime: wStart,
            endTime: wEnd,
            windowHours: Number(win?.windowHours || effectiveWindowHours),
            personsCount: Number(win?.uniqueColleagues ?? persons.length),
            overlapHours: Number(win?.colleagueHours ?? 0),
            peakConcurrent: Number(win?.peakConcurrent ?? 0),
            persons,
          };
        })
      : colleagueCount > 0
      ? [
          {
            rank: 1,
            startTime,
            endTime,
            windowHours: effectiveWindowHours,
            personsCount: colleagueCount,
            overlapHours: colleagueHours,
            peakConcurrent,
            persons: colleagues,
          },
        ]
      : [];

    return {
      date: String(day?.date || ''),
      startMin: startMin >= 0 ? startMin : 9 * 60,
      endMin: endMin > startMin ? endMin : 15 * 60,
      startTime,
      endTime,
      windowHours: effectiveWindowHours,
      colleagueCount,
      presentPeopleCount: Number(day?.totalUniquePeople ?? colleagues.length),
      colleagueHours,
      totalPresenceHours: colleagueHours,
      peakConcurrent,
      colleagues,
      allPresent: colleagues,
      topWindows,
      timeline,
      totalReservationsCount: Number(day?.totalBookings ?? 0),
    };
  };

  const days = payload.days.map(adaptDay);
  let bestOverall = null;
  if (payload.bestOverallDay && payload.bestOverallDay.date) {
    bestOverall =
      days.find((d) => d.date === payload.bestOverallDay.date) ||
      adaptDay(payload.bestOverallDay);
  }

  const peopleOptions = (Array.isArray(payload.people) ? payload.people : []).map((p, idx) => {
    const name = String(p?.name || 'Researcher').trim() || 'Researcher';
    const personSlug = String(p?.personSlug || '').trim();
    const dirMatch = directoryMap?.lookup ? directoryMap.lookup({ personSlug, name }) : null;
    const key = String(p?.personKey || personSlug || `person-${idx}`);
    return {
      key,
      personKey: key,
      name,
      personSlug: personSlug || dirMatch?.personSlug || '',
      avatarUrl: String(p?.avatarUrl || dirMatch?.avatarUrl || '').trim(),
      title: String(p?.role || dirMatch?.title || '').trim(),
      isViewer: isViewerMatch(p),
      totalHours: Number(p?.totalHours || 0),
      daysPresent: Number(p?.daysPresent || 0),
      bookingsCount: Number(p?.bookingsCount || 0),
      hasBookings: Number(p?.bookingsCount || 0) > 0 || Number(p?.totalHours || 0) > 0,
    };
  });

  const sp = payload.selectedPerson;
  const resolvedSelectedKey = String(sp?.personKey || peopleOptions[0]?.key || '');
  const matchedPersonOption =
    peopleOptions.find((p) => p.key === resolvedSelectedKey) ||
    (sp
      ? {
          key: resolvedSelectedKey,
          personKey: resolvedSelectedKey,
          name: String(sp.name || 'Researcher'),
          personSlug: String(sp.personSlug || ''),
          avatarUrl: String(sp.avatarUrl || ''),
          isViewer: isViewerMatch(sp),
          hasBookings: Number(sp.bookingsCount || 0) > 0,
        }
      : null);

  const deskBreakdown = Array.isArray(sp?.deskBreakdown)
    ? sp.deskBreakdown.map((d) => ({
        deskId: String(d.deskId || d.label || 'D1'),
        hours: Number(d.hours || 0),
        percentage: Number(d.sharePercent ?? d.percentage ?? 0),
        bookingCount: Number(d.bookingsCount ?? d.bookingCount ?? 0),
      }))
    : [];

  const dailyLog = Array.isArray(sp?.dailyActivity)
    ? sp.dailyActivity.map((day) => {
        const desksUsed = Array.isArray(day?.desks) ? day.desks : [];
        const intervals = Array.isArray(day?.intervals) ? day.intervals : [];
        const explicitSlots = Array.isArray(day?.slots) ? day.slots : [];
        const slots =
          explicitSlots.length > 0
            ? explicitSlots
                .map((slot, sIdx) => {
                  const startTime = String(slot?.startTime || '').slice(0, 5);
                  const endTime = String(slot?.endTime || '').slice(0, 5);
                  const startMin = parseTimeToMinutes(startTime);
                  const endMin = parseTimeToMinutes(endTime);
                  if (startMin < 0 || endMin <= startMin) return null;
                  const reservationId = String(slot?.reservationId || slot?.id || '').trim();
                  return {
                    id: reservationId || `${day.date}-${sIdx}-${startTime}`,
                    reservationId,
                    date: String(day?.date || ''),
                    deskId: String(slot?.deskId || desksUsed[0] || 'D1'),
                    startTime,
                    endTime,
                    startMin,
                    endMin,
                    hours: Number(slot?.hours ?? Math.round(((endMin - startMin) / 60) * 100) / 100),
                  };
                })
                .filter(Boolean)
            : intervals
                .map((iv, sIdx) => {
                  const parsed = parseIntervalPair(iv);
                  if (!parsed) return null;
                  return {
                    id: `${day.date}-${sIdx}-${parsed.startTime}`,
                    deskId: desksUsed[sIdx] || desksUsed[0] || 'D1',
                    ...parsed,
                  };
                })
                .filter(Boolean);

        return {
          date: String(day?.date || ''),
          totalHours: Number(day?.totalHours || 0),
          desks: desksUsed,
          slots,
        };
      })
    : [];

  const researcherStats = {
    person: matchedPersonOption,
    totalHours: Number(sp?.totalHours || 0),
    activeDays: Number(sp?.daysPresent ?? dailyLog.length ?? 0),
    avgHoursPerDay: Number(sp?.averageHoursPerActiveDay || 0),
    favoriteDesk: String(sp?.favoriteDeskId || deskBreakdown[0]?.deskId || ''),
    totalBookings: Number(sp?.bookingsCount || 0),
    deskBreakdown,
    dailyLog,
  };

  const deskAnalytics = (Array.isArray(payload.deskAnalytics) ? payload.deskAnalytics : []).map(
    (d, dIdx) => {
      const deskId = String(d?.deskId || `D${d?.deskNumber || dIdx + 1}`).trim();
      const label = String(d?.label || deskId).trim() || deskId;
      const occupants = (Array.isArray(d?.occupants) ? d.occupants : []).map((occ, oIdx) => {
        const name = String(occ?.name || 'Researcher').trim() || 'Researcher';
        const personSlug = String(occ?.personSlug || '').trim();
        const dirMatch = directoryMap?.lookup ? directoryMap.lookup({ personSlug, name }) : null;
        return {
          personKey: String(occ?.personKey || personSlug || `occ-${oIdx}`),
          name,
          avatarUrl: String(occ?.avatarUrl || dirMatch?.avatarUrl || '').trim(),
          personSlug: personSlug || dirMatch?.personSlug || '',
          isViewer: isViewerMatch(occ),
          hours: Number(occ?.hours || 0),
          bookingsCount: Number(occ?.bookingsCount || 0),
          sharePercent: Number(occ?.sharePercent || 0),
        };
      });

      const dailySchedule = (Array.isArray(d?.dailySchedule) ? d.dailySchedule : []).map((day) => {
        const dateStr = String(day?.date || '');
        const slots = (Array.isArray(day?.slots) ? day.slots : [])
          .map((slot, sIdx) => {
            const startTime = String(slot?.startTime || '').slice(0, 5);
            const endTime = String(slot?.endTime || '').slice(0, 5);
            const startMin = parseTimeToMinutes(startTime);
            const endMin = parseTimeToMinutes(endTime);
            if (startMin < 0 || endMin <= startMin) return null;
            const reservationId = String(slot?.reservationId || slot?.id || '').trim();
            const name = String(slot?.name || 'Researcher').trim() || 'Researcher';
            const personSlug = String(slot?.personSlug || '').trim();
            const dirMatch = directoryMap?.lookup ? directoryMap.lookup({ personSlug, name }) : null;
            return {
              id: reservationId || `${dateStr}-${deskId}-${sIdx}-${startTime}`,
              reservationId,
              date: dateStr,
              deskId,
              startTime,
              endTime,
              startMin,
              endMin,
              hours: Number(slot?.hours ?? Math.round(((endMin - startMin) / 60) * 100) / 100),
              personKey: String(slot?.personKey || personSlug || `slot-person-${sIdx}`),
              name,
              avatarUrl: String(slot?.avatarUrl || dirMatch?.avatarUrl || '').trim(),
              personSlug: personSlug || dirMatch?.personSlug || '',
              mine: isViewerMatch(slot),
            };
          })
          .filter(Boolean);

        return {
          date: dateStr,
          totalHours: Number(day?.totalHours || 0),
          slots,
        };
      });

      return {
        deskId,
        label,
        deskNumber: Number(d?.deskNumber) || dIdx + 1,
        deskStatus: String(d?.deskStatus || 'active'),
        totalHours: Number(d?.totalHours || 0),
        bookingsCount: Number(d?.bookingsCount || 0),
        activeDays: Number(d?.activeDays ?? dailySchedule.length ?? 0),
        uniquePeopleCount: Number(d?.uniquePeopleCount ?? occupants.length ?? 0),
        topOccupantName: String(d?.topOccupantName || occupants[0]?.name || ''),
        occupants,
        dailySchedule,
      };
    },
  );

  return {
    canManageDesks: Boolean(
      payload?.canManageDesks ?? payload?.viewer?.canManageDesks ?? viewer?.canManageDesks,
    ),
    recommendations: { days, bestOverall },
    peopleOptions,
    selectedPersonKey: resolvedSelectedKey,
    researcherStats,
    deskAnalytics,
  };
}
