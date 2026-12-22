import type { Core } from '@strapi/strapi';
import { LAB_DESK_RESERVATION_UID, LAB_DESK_ROLE_UID } from '../document-middleware';
import {
  computeCanManageDesks,
  formatPersonRecord,
  lookupPublishedPeopleByEmails,
  normalizeEmail,
  type MatchedPersonProfile,
  type ViewerIdentity,
} from './people';
import {
  ROOM_CLOSING_TIME,
  ROOM_OPENING_TIME,
  ensureRoomDesks,
  normalizeRoomKey,
} from './room-layout';

const LABORATORY_UID = 'api::laboratory.laboratory';
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const CLOCK_TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

const bucharestClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Bucharest',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function bucharestNowParts(now = new Date()): { date: string; time: string } {
  const parts = Object.fromEntries(
    bucharestClock.formatToParts(now).map(({ type, value }) => [type, value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
  };
}

function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE.test(value) || value.startsWith('0000')) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function parseMinutes(hhmm: unknown): number {
  if (typeof hhmm !== 'string' || !CLOCK_TIME.test(hhmm.trim())) return NaN;
  const [h, m] = hhmm.trim().split(':').map(Number);
  return h * 60 + m;
}

function minutesToHHMM(mins: number): string {
  const clamped = Math.max(0, Math.min(24 * 60, Math.floor(mins)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export type ViewerOccupancyScope = {
  allowed: boolean;
  isGlobalAdmin: boolean;
  managedLabs: Array<{
    id: number;
    documentId: string;
    slug: string;
    title: string;
    roomNumber: string;
    roomKey: string;
    defaultDeskCount: number;
  }>;
};

export async function resolveViewerOccupancyScope(
  strapi: Core.Strapi,
  viewer: ViewerIdentity,
  viewerProfile?: MatchedPersonProfile,
): Promise<ViewerOccupancyScope> {
  const viewerEmail = normalizeEmail(viewer.email);
  const publishedLabs = await strapi.db.query(LABORATORY_UID).findMany({
    where: { publishedAt: { $notNull: true } },
    select: [
      'id',
      'documentId',
      'slug',
      'title',
      'roomNumber',
      'deskReservationsEnabled',
      'defaultDeskCount',
      'deskManagerEmails',
      'locale',
    ],
    populate: {
      coordinator: {
        where: { publishedAt: { $notNull: true } },
        select: ['id', 'email'],
      },
      coCoordinator: {
        where: { publishedAt: { $notNull: true } },
        select: ['id', 'email'],
      },
    },
    orderBy: [{ id: 'asc' }],
  });

  // Deduplicate published laboratories by physical roomKey (preferring 'en' locale when multiple exist)
  const byRoomKey = new Map<
    string,
    {
      id: number;
      documentId: string;
      slug: string;
      title: string;
      roomNumber: string;
      roomKey: string;
      defaultDeskCount: number;
      locale: string;
      raw: any;
    }
  >();

  const disabledInEnDocIds = new Set<string>();
  for (const lab of publishedLabs) {
    if ((lab.locale || 'en') === 'en' && lab.deskReservationsEnabled === false) {
      const docId = String(lab.documentId || '').trim();
      if (docId) disabledInEnDocIds.add(docId);
    }
  }

  for (const lab of publishedLabs) {
    if (lab.deskReservationsEnabled === false) continue;
    const docId = String(lab.documentId || '').trim();
    if (docId && disabledInEnDocIds.has(docId)) continue;
    const slug = String(lab.slug || '').trim();
    if (!docId || !slug) continue;

    const roomNumber = typeof lab.roomNumber === 'string' ? lab.roomNumber.trim() : '';
    const roomKey = normalizeRoomKey(roomNumber, docId);
    const existing = byRoomKey.get(roomKey);
    const locale = String(lab.locale || 'en');

    if (!existing || (existing.locale !== 'en' && locale === 'en')) {
      byRoomKey.set(roomKey, {
        id: Number(lab.id),
        documentId: docId,
        slug,
        title: String(lab.title || slug),
        roomNumber,
        roomKey,
        defaultDeskCount: Number(lab.defaultDeskCount || 12),
        locale,
        raw: lab,
      });
    }
  }

  const allRooms = Array.from(byRoomKey.values()).sort((a, b) =>
    (a.roomNumber || a.title).localeCompare(b.roomNumber || b.title, undefined, {
      numeric: true,
      sensitivity: 'base',
    }),
  );

  // Check role table for global or room-assigned desk_admin entries
  let isGlobalRoleAdmin = false;
  const roleAssignedDocIds = new Set<string>();
  const roleAssignedRoomKeys = new Set<string>();

  if (!isGlobalRoleAdmin && viewerEmail) {
    let viewerPersonDocId = viewerProfile?.documentId || '';
    if (!viewerPersonDocId) {
      const lookedUp = await lookupPublishedPeopleByEmails(strapi, [viewerEmail]);
      viewerPersonDocId = lookedUp.get(viewerEmail)?.documentId || '';
    }

    const roleEntries = await strapi.db.query(LAB_DESK_ROLE_UID).findMany({
      where: { role: 'desk_admin' },
      populate: {
        person: { select: ['id', 'documentId', 'email', 'publishedAt'] },
        laboratories: { select: ['id', 'documentId', 'roomNumber'] },
      },
    });

    for (const entry of roleEntries || []) {
      if (!entry) continue;
      const entryEmail = normalizeEmail(entry.userEmail);
      const linkedPerson = entry.person;
      const matchesEmail = Boolean(entryEmail && entryEmail === viewerEmail);
      const matchesPersonDoc =
        Boolean(viewerPersonDocId) &&
        Boolean(linkedPerson?.documentId) &&
        String(linkedPerson.documentId).trim() === viewerPersonDocId;
      const matchesPersonEmail =
        Boolean(linkedPerson) &&
        linkedPerson.publishedAt !== null &&
        normalizeEmail(linkedPerson.email) === viewerEmail;

      if (!matchesEmail && !matchesPersonDoc && !matchesPersonEmail) {
        continue;
      }

      if (entry.allLaboratories === true) {
        isGlobalRoleAdmin = true;
        break;
      }

      for (const linkedLab of entry.laboratories || []) {
        if (!linkedLab) continue;
        const lDoc = String(linkedLab.documentId || '').trim();
        if (lDoc) roleAssignedDocIds.add(lDoc);
        const rKey = normalizeRoomKey(linkedLab.roomNumber, lDoc);
        if (rKey) roleAssignedRoomKeys.add(rKey);
      }
    }
  }

  if (isGlobalRoleAdmin) {
    return {
      allowed: true,
      isGlobalAdmin: true,
      managedLabs: allRooms.map(({ raw: _raw, locale: _loc, ...clean }) => clean),
    };
  }

  // Also include rooms where ANY published locale row of that roomKey grants coordinator/deskManagerEmails
  const coordinatorRoomKeys = new Set<string>();

  for (const lab of publishedLabs) {
    if (lab.deskReservationsEnabled === false) continue;
    const docId = String(lab.documentId || '').trim();
    if (docId && disabledInEnDocIds.has(docId)) continue;
    const rKey = normalizeRoomKey(lab.roomNumber, docId);
    if (
      computeCanManageDesks(viewer, lab) ||
      roleAssignedDocIds.has(docId) ||
      roleAssignedRoomKeys.has(rKey)
    ) {
      coordinatorRoomKeys.add(rKey);
    }
  }

  const managed = allRooms
    .filter((room) => coordinatorRoomKeys.has(room.roomKey))
    .map(({ raw: _raw, locale: _loc, ...clean }) => clean);

  return {
    allowed: managed.length > 0,
    isGlobalAdmin: false,
    managedLabs: managed,
  };
}

export async function computeMultiLabOccupancy(
  strapi: Core.Strapi,
  viewer: ViewerIdentity,
  rawQuery: Record<string, unknown>,
): Promise<
  | { ok: false; status: number; message: string }
  | { ok: true; payload: Record<string, unknown> }
> {
  const viewerEmail = normalizeEmail(viewer.email);
  const initialPeople = viewerEmail
    ? await lookupPublishedPeopleByEmails(strapi, [viewerEmail])
    : new Map<string, MatchedPersonProfile>();
  const viewerProfile = viewerEmail ? initialPeople.get(viewerEmail) : undefined;

  const scope = await resolveViewerOccupancyScope(strapi, viewer, viewerProfile);
  if (rawQuery.checkOnly === '1' || rawQuery.checkOnly === 'true') {
    return {
      ok: true,
      payload: {
        allowed: scope.allowed,
        isGlobalAdmin: scope.isGlobalAdmin,
        totalLaboratories: scope.managedLabs.length,
      },
    };
  }
  if (!scope.allowed) {
    return {
      ok: false,
      status: 403,
      message: 'Desk Admin permission is required to view multi-laboratory occupancy.',
    };
  }

  const serverNow = bucharestNowParts();
  const requestedMode =
    typeof rawQuery.mode === 'string' && rawQuery.mode.trim().toLowerCase() === 'window'
      ? 'window'
      : 'live';

  const openMin = parseMinutes(ROOM_OPENING_TIME); // 480 (08:00)
  const closeMin = parseMinutes(ROOM_CLOSING_TIME); // 1320 (22:00)

  let effectiveDate = serverNow.date;
  let winStartMin = 0;
  let winEndMin = 0;
  let effectiveStartTime = serverNow.time;
  let effectiveEndTime = serverNow.time;
  let withinOperatingHours = true;

  if (requestedMode === 'live') {
    const nowMin = parseMinutes(serverNow.time);
    winStartMin = nowMin;
    winEndMin = nowMin + 1;
    effectiveStartTime = serverNow.time;
    effectiveEndTime = minutesToHHMM(Math.min(24 * 60, nowMin + 1));
    withinOperatingHours = nowMin >= openMin && nowMin < closeMin;
  } else {
    const qDate = typeof rawQuery.date === 'string' ? rawQuery.date.trim() : '';
    const qStart = typeof rawQuery.startTime === 'string' ? rawQuery.startTime.trim() : '';
    const qEnd = typeof rawQuery.endTime === 'string' ? rawQuery.endTime.trim() : '';

    if (!isIsoDate(qDate)) {
      return { ok: false, status: 400, message: 'Choose a valid date (YYYY-MM-DD).' };
    }
    const sMin = parseMinutes(qStart);
    const eMin = parseMinutes(qEnd);
    if (
      !Number.isFinite(sMin) ||
      !Number.isFinite(eMin) ||
      sMin < openMin ||
      eMin > closeMin ||
      eMin <= sMin
    ) {
      return {
        ok: false,
        status: 400,
        message: `Choose a valid time window between ${ROOM_OPENING_TIME} and ${ROOM_CLOSING_TIME}.`,
      };
    }

    effectiveDate = qDate;
    winStartMin = sMin;
    winEndMin = eMin;
    effectiveStartTime = qStart;
    effectiveEndTime = qEnd;
  }

  // Ensure physical desks exist for each managed room
  const desksByRoomKey = new Map<
    string,
    Awaited<ReturnType<typeof ensureRoomDesks>>
  >();
  for (const room of scope.managedLabs) {
    const roomDesks = await ensureRoomDesks(strapi, {
      roomKey: room.roomKey,
      laboratoryId: room.id,
      laboratoryDocumentId: room.documentId,
      defaultDeskCount: room.defaultDeskCount,
    });
    desksByRoomKey.set(room.roomKey, roomDesks);
  }

  const targetRoomKeys = scope.managedLabs.map((r) => r.roomKey);
  const allDayBookings =
    targetRoomKeys.length > 0
      ? await strapi.db.query(LAB_DESK_RESERVATION_UID).findMany({
          where: {
            date: effectiveDate,
            reservationStatus: 'active',
            desk: { roomKey: { $in: targetRoomKeys } },
          },
          populate: {
            desk: true,
            person: { populate: { portrait: true } },
          },
          orderBy: [{ startTime: 'asc' }, { id: 'asc' }],
        })
      : [];

  const personMap = await lookupPublishedPeopleByEmails(strapi, [
    viewerEmail,
    ...allDayBookings.map((b: any) => b.userEmail),
  ]);

  const bookingsByRoomKey = new Map<string, any[]>();
  for (const b of allDayBookings) {
    const rKey = String(b?.desk?.roomKey || '');
    if (!rKey) continue;
    const list = bookingsByRoomKey.get(rKey) || [];
    list.push(b);
    bookingsByRoomKey.set(rKey, list);
  }

  let totalDesks = 0;
  let totalBookableDesks = 0;
  let totalMaintenanceDesks = 0;
  let totalOccupiedDesks = 0;
  let totalAvailableDesks = 0;
  const globalUniqueActors = new Set<string>();

  const laboratoriesPayload = scope.managedLabs.map((room) => {
    const desks = desksByRoomKey.get(room.roomKey) || [];
    const activeDeskSet = new Set<number>();
    const deskLabelByNumber = new Map<number, string>();
    let roomMaintenance = 0;

    for (const d of desks) {
      deskLabelByNumber.set(d.deskNumber, d.label || `D${d.deskNumber}`);
      if (d.deskStatus === 'active') {
        activeDeskSet.add(d.deskNumber);
      } else {
        roomMaintenance += 1;
      }
    }

    const roomBookable = activeDeskSet.size;
    const roomTotal = desks.length;
    const dayBookings = bookingsByRoomKey.get(room.roomKey) || [];

    // 28 half-hour slots (08:00..21:30)
    const halfHourSlots = new Array<number>(28).fill(0);
    for (let slotIdx = 0; slotIdx < 28; slotIdx++) {
      const slotStart = openMin + slotIdx * 30;
      const slotEnd = slotStart + 30;
      const slotDesks = new Set<number>();
      for (const b of dayBookings) {
        const dNum = Number(b?.desk?.deskNumber || 0);
        if (!activeDeskSet.has(dNum)) continue;
        const bStart = parseMinutes(String(b.startTime || '').slice(0, 5));
        const bEnd = parseMinutes(String(b.endTime || '').slice(0, 5));
        if (bStart < slotEnd && bEnd > slotStart) {
          slotDesks.add(dNum);
        }
      }
      halfHourSlots[slotIdx] = slotDesks.size;
    }

    const dayPeakOccupiedDesks = halfHourSlots.reduce((m, v) => Math.max(m, v), 0);

    // Filter bookings active in the target live instant or [startTime, endTime) window
    const occupiedDeskNumbers = new Set<number>();
    const roomUniqueActors = new Set<string>();
    const occupants: Array<{
      id: string;
      desk: number;
      deskNumber: number;
      deskId: string;
      deskLabel: string;
      startTime: string;
      endTime: string;
      bookedBy: string;
      avatarUrl: string | null;
      personSlug: string | null;
      mine: boolean;
    }> = [];

    for (const row of dayBookings) {
      const deskNumber = Number(row?.desk?.deskNumber || 0);
      if (!activeDeskSet.has(deskNumber)) continue;

      const sStr = String(row.startTime || '').slice(0, 5);
      const eStr = String(row.endTime || '').slice(0, 5);
      const rStart = parseMinutes(sStr);
      const rEnd = parseMinutes(eStr);

      const matchesWindow =
        requestedMode === 'live'
          ? rStart <= winStartMin && rEnd > winStartMin
          : rStart < winEndMin && rEnd > winStartMin;

      if (!matchesWindow) continue;

      occupiedDeskNumbers.add(deskNumber);

      const rowEmail = normalizeEmail(row.userEmail);
      const linkedPerson =
        row.person && typeof row.person === 'object' && row.person.publishedAt !== null
          ? formatPersonRecord(row.person)
          : undefined;
      const profile = (rowEmail ? personMap.get(rowEmail) : undefined) || linkedPerson;
      const actorKey =
        profile?.documentId ||
        rowEmail ||
        String(row.userObjectId || row.documentId || row.id);
      roomUniqueActors.add(actorKey);
      globalUniqueActors.add(actorKey);

      const fallbackName =
        (typeof row.guestName === 'string' && row.guestName.trim()) ||
        (rowEmail ? rowEmail.split('@')[0] : '') ||
        'Researcher';
      const mine = Boolean(
        row.userObjectId === viewer.id ||
          (viewerEmail && rowEmail && rowEmail === viewerEmail),
      );

      occupants.push({
        id: String(row.documentId),
        desk: deskNumber,
        deskNumber,
        deskId: `D${deskNumber}`,
        deskLabel: deskLabelByNumber.get(deskNumber) || `D${deskNumber}`,
        startTime: sStr,
        endTime: eStr,
        bookedBy: profile?.name || fallbackName,
        avatarUrl: profile?.avatarUrl ?? null,
        personSlug: profile?.personSlug ?? null,
        mine,
      });
    }

    occupants.sort(
      (a, b) =>
        a.deskNumber - b.deskNumber ||
        a.startTime.localeCompare(b.startTime) ||
        a.bookedBy.localeCompare(b.bookedBy),
    );

    const roomOccupied = occupiedDeskNumbers.size;
    const roomAvailable = Math.max(0, roomBookable - roomOccupied);
    const roomPct =
      roomBookable > 0 ? Math.round((roomOccupied / roomBookable) * 100) : 0;

    totalDesks += roomTotal;
    totalBookableDesks += roomBookable;
    totalMaintenanceDesks += roomMaintenance;
    totalOccupiedDesks += roomOccupied;
    totalAvailableDesks += roomAvailable;

    return {
      laboratoryDocumentId: room.documentId,
      laboratorySlug: room.slug,
      laboratoryTitle: room.title,
      roomNumber: room.roomNumber,
      roomKey: room.roomKey,
      totalDesks: roomTotal,
      bookableDesks: roomBookable,
      maintenanceDesks: roomMaintenance,
      occupiedDesks: roomOccupied,
      availableDesks: roomAvailable,
      occupancyPercent: roomPct,
      uniquePeopleCount: roomUniqueActors.size,
      dayTotalBookings: dayBookings.length,
      dayPeakOccupiedDesks,
      halfHourSlots,
      occupants,
    };
  });

  const overallPercent =
    totalBookableDesks > 0
      ? Math.round((totalOccupiedDesks / totalBookableDesks) * 100)
      : 0;

  return {
    ok: true,
    payload: {
      summary: {
        mode: requestedMode,
        isGlobalAdmin: scope.isGlobalAdmin,
        serverNowDate: serverNow.date,
        serverNowTime: serverNow.time,
        withinOperatingHours,
        effectiveDate,
        effectiveStartTime,
        effectiveEndTime,
        openingTime: ROOM_OPENING_TIME,
        closingTime: ROOM_CLOSING_TIME,
        totalLaboratories: laboratoriesPayload.length,
        totalDesks,
        totalBookableDesks,
        totalMaintenanceDesks,
        totalOccupiedDesks,
        totalAvailableDesks,
        totalUniquePeople: globalUniqueActors.size,
        occupancyPercent: overallPercent,
      },
      laboratories: laboratoriesPayload,
    },
  };
}
