import crypto from 'crypto';
import type { Core } from '@strapi/strapi';
import { LAB_DESK_RESERVATION_UID } from '../document-middleware';
import { timeToMinutes } from './analytics';
import {
  extractPortraitUrl,
  formatPersonRecord,
  normalizeEmail,
  type ViewerIdentity,
} from './people';
import { normalizeRoomKey } from './room-layout';

const LABORATORY_UID = 'api::laboratory.laboratory';
const PERSON_UID = 'api::person.person';

export type ColleagueMatchSummary = {
  personKey: string;
  name: string;
  title: string | null;
  personSlug: string | null;
  avatarUrl: string | null;
  isViewer: boolean;
  bookingCount: number;
  activeDays: number;
  totalHours: number;
  laboratories: string[];
};

export type ColleagueDayBookingItem = {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  hours: number;
  deskId: string;
  deskNumber: number;
  roomKey: string;
  roomNumber: string;
  laboratorySlug: string;
  laboratoryTitle: string;
  mine: boolean;
};

export type ColleagueDayGroup = {
  date: string;
  totalHours: number;
  bookings: ColleagueDayBookingItem[];
};

function foldText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

function hashKey(prefix: string, raw: string): string {
  const digest = crypto.createHash('sha256').update(`${prefix}:${raw}`).digest('hex').slice(0, 12);
  return `p:${digest}`;
}

function roundHours(minutes: number): number {
  return Math.round((minutes / 60) * 100) / 100;
}

function matchesSearchTokens(
  tokens: string[],
  rawQueryFolded: string,
  candidateName: string,
  candidateEmail: string,
  candidateSlug: string | null,
): { matched: boolean; exact: boolean } {
  if (tokens.length === 0) {
    return { matched: true, exact: false };
  }
  const foldedName = foldText(candidateName);
  const foldedEmail = normalizeEmail(candidateEmail);
  const foldedSlug = foldText(candidateSlug || '');
  const haystack = `${foldedName} ${foldedEmail} ${foldedSlug}`.trim();

  for (const token of tokens) {
    if (!haystack.includes(token)) {
      return { matched: false, exact: false };
    }
  }

  const exact =
    foldedName === rawQueryFolded ||
    foldedEmail === rawQueryFolded ||
    (foldedEmail.includes('@') && foldedEmail.split('@')[0] === rawQueryFolded);

  return { matched: true, exact };
}

type InternalCandidate = {
  personKey: string;
  name: string;
  title: string | null;
  personSlug: string | null;
  avatarUrl: string | null;
  emails: Set<string>;
  guestEmails: Set<string>;
  personDocIds: Set<string>;
  userObjectIds: Set<string>;
  foldedNames: Set<string>;
  isViewer: boolean;
  exactMatch: boolean;
};

export async function searchColleagueSchedule(
  strapi: Core.Strapi,
  params: {
    query: string;
    startDate: string;
    endDate: string;
    requestedPersonKey?: string;
    targetRoomKey?: string;
    targetLab?: any;
    viewer: ViewerIdentity;
  },
) {
  const rawQuery = (params.query || '').trim().slice(0, 120);
  const rawQueryFolded = foldText(rawQuery);
  const tokens = rawQueryFolded ? rawQueryFolded.split(' ').filter(Boolean) : [];
  const requestedKey = (params.requestedPersonKey || '').trim();
  const scopedRoomKey = typeof params.targetRoomKey === 'string' ? params.targetRoomKey.trim() : '';

  // 1. Load published laboratories so every roomKey / laboratoryDocumentId maps to title, slug & roomNumber (preferring 'en' locale)
  const labs = await strapi.db.query(LABORATORY_UID).findMany({
    where: { publishedAt: { $notNull: true } },
    select: ['id', 'documentId', 'title', 'slug', 'roomNumber', 'deskReservationsEnabled', 'locale'],
    orderBy: { id: 'asc' },
  });

  const disabledInEnDocIds = new Set<string>();
  for (const lab of labs) {
    if ((lab.locale || 'en') === 'en' && lab.deskReservationsEnabled === false) {
      const docId = String(lab.documentId || '');
      if (docId) disabledInEnDocIds.add(docId);
    }
  }

  const labByDocId = new Map<string, any>();
  const labByRoomKey = new Map<string, any>();
  for (const lab of labs) {
    if (lab.deskReservationsEnabled === false) continue;
    const docId = String(lab.documentId || '');
    if (docId && disabledInEnDocIds.has(docId)) continue;
    const rKey = normalizeRoomKey(lab.roomNumber, docId);
    const isEn = (lab.locale || 'en') === 'en';
    const curDoc = docId ? labByDocId.get(docId) : undefined;
    if (docId && (!curDoc || ((curDoc.locale || 'en') !== 'en' && isEn))) {
      labByDocId.set(docId, lab);
    }
    const curRoom = rKey ? labByRoomKey.get(rKey) : undefined;
    if (rKey && (!curRoom || ((curRoom.locale || 'en') !== 'en' && isEn))) {
      labByRoomKey.set(rKey, lab);
    }
  }

  // 2. Load published Strapi Person directory
  const peopleRows = await strapi.db.query(PERSON_UID).findMany({
    where: { publishedAt: { $notNull: true } },
    select: ['id', 'documentId', 'firstName', 'lastName', 'fullName', 'slug', 'email', 'title'],
    populate: { portrait: true },
    orderBy: { id: 'asc' },
  });

  const candidates = new Map<string, InternalCandidate>();
  const keyByEmail = new Map<string, string>();
  const keyByPersonDocId = new Map<string, string>();
  const keyByFoldedName = new Map<string, string>();

  for (const p of peopleRows) {
    const firstName = typeof p.firstName === 'string' ? p.firstName.trim() : '';
    const lastName = typeof p.lastName === 'string' ? p.lastName.trim() : '';
    const fullName = typeof p.fullName === 'string' ? p.fullName.trim() : '';
    const name = fullName || `${firstName} ${lastName}`.trim();
    if (!name) continue;

    const slug = typeof p.slug === 'string' && p.slug.trim() ? p.slug.trim() : null;
    const docId = String(p.documentId || '');
    const email = normalizeEmail(p.email);
    const personKey = slug ? `slug:${slug}` : docId ? `doc:${docId}` : hashKey('name', foldText(name));

    const existing = candidates.get(personKey);
    const avatarUrl = extractPortraitUrl(p.portrait);
    const title = typeof p.title === 'string' && p.title.trim() ? p.title.trim() : null;
    const isViewer = Boolean(viewerMatches(params.viewer, email, '', name));

    if (!existing) {
      const entry: InternalCandidate = {
        personKey,
        name,
        title,
        personSlug: slug,
        avatarUrl,
        emails: new Set(email ? [email] : []),
        guestEmails: new Set(),
        personDocIds: new Set(docId ? [docId] : []),
        userObjectIds: new Set(),
        foldedNames: new Set([foldText(name)]),
        isViewer,
        exactMatch: false,
      };
      candidates.set(personKey, entry);
    } else {
      if (!existing.avatarUrl && avatarUrl) existing.avatarUrl = avatarUrl;
      if (!existing.title && title) existing.title = title;
      if (email) existing.emails.add(email);
      if (docId) existing.personDocIds.add(docId);
      existing.foldedNames.add(foldText(name));
      if (isViewer) existing.isViewer = true;
    }

    if (email && !keyByEmail.has(email)) keyByEmail.set(email, personKey);
    if (docId && !keyByPersonDocId.has(docId)) keyByPersonDocId.set(docId, personKey);
    const fn = foldText(name);
    if (fn && !keyByFoldedName.has(fn)) keyByFoldedName.set(fn, personKey);
  }

  // 3. Load active reservations within [startDate, endDate] (strictly scoped to roomKey when provided)
  const bookingWhere: Record<string, any> = {
    reservationStatus: 'active',
    date: { $gte: params.startDate, $lte: params.endDate },
  };
  if (scopedRoomKey) {
    bookingWhere.desk = { roomKey: scopedRoomKey };
  }

  const rangeBookings = await strapi.db.query(LAB_DESK_RESERVATION_UID).findMany({
    where: bookingWhere,
    populate: {
      desk: true,
      person: { populate: { portrait: true } },
    },
    orderBy: [{ date: 'asc' }, { startTime: 'asc' }, { id: 'asc' }],
  });

  // Only load historical OIDC-only bookers across all dates when NOT strictly scoped to a single room
  const extraBookings =
    !scopedRoomKey && tokens.length > 0
      ? await strapi.db.query(LAB_DESK_RESERVATION_UID).findMany({
          where: { reservationStatus: 'active', guestName: { $notNull: true } },
          select: ['id', 'guestName', 'userEmail', 'userObjectId'],
          limit: 500,
          orderBy: { id: 'desc' },
        })
      : [];

  const resolveBookingPersonKey = (row: any): string => {
    const linkedPerson =
      row.person && typeof row.person === 'object' && row.person.publishedAt !== null
        ? formatPersonRecord(row.person)
        : null;
    const email = normalizeEmail(row.userEmail || linkedPerson?.email);
    const pDocId = linkedPerson?.documentId || '';
    const guestDisplay =
      linkedPerson?.name ||
      (typeof row.guestName === 'string' && row.guestName.trim()) ||
      (email ? email.split('@')[0] : '') ||
      'Researcher';
    const foldedBookedBy = foldText(guestDisplay);
    const uObjId = typeof row.userObjectId === 'string' ? row.userObjectId.trim() : '';

    // Only fall back to name-only matching when the booking carries neither an email nor an OIDC subject,
    // preventing OIDC guests/students from being merged into unrelated directory people sharing the same name.
    let key =
      (pDocId && keyByPersonDocId.get(pDocId)) ||
      (email && keyByEmail.get(email)) ||
      (!email && !uObjId && foldedBookedBy ? keyByFoldedName.get(foldedBookedBy) : '') ||
      '';

    if (!key) {
      key = email
        ? hashKey('email', email)
        : uObjId
        ? hashKey('sub', uObjId)
        : hashKey('name', foldedBookedBy || 'researcher');
    }

    let cand = candidates.get(key);
    const isViewer = viewerMatches(params.viewer, email, uObjId, guestDisplay);
    const isDirectoryPerson = Boolean(linkedPerson?.documentId);
    if (!cand) {
      cand = {
        personKey: key,
        name: guestDisplay || 'Researcher',
        title: null,
        personSlug: linkedPerson?.personSlug ?? null,
        avatarUrl: linkedPerson?.avatarUrl ?? null,
        emails: new Set(isDirectoryPerson && email ? [email] : []),
        guestEmails: new Set(!isDirectoryPerson && email ? [email] : []),
        personDocIds: new Set(pDocId ? [pDocId] : []),
        userObjectIds: new Set(uObjId ? [uObjId] : []),
        foldedNames: new Set(foldedBookedBy ? [foldedBookedBy] : []),
        isViewer,
        exactMatch: false,
      };
      candidates.set(key, cand);
    } else {
      if (email) {
        if (isDirectoryPerson || cand.personDocIds.size > 0) {
          cand.emails.add(email);
        } else {
          cand.guestEmails.add(email);
        }
      }
      if (pDocId) cand.personDocIds.add(pDocId);
      if (uObjId) cand.userObjectIds.add(uObjId);
      if (foldedBookedBy) cand.foldedNames.add(foldedBookedBy);
      if (isViewer) cand.isViewer = true;
    }

    if (email && !keyByEmail.has(email)) keyByEmail.set(email, key);
    if (!email && !uObjId && foldedBookedBy && !keyByFoldedName.has(foldedBookedBy)) {
      keyByFoldedName.set(foldedBookedBy, key);
    }
    return key;
  };

  // Index bookings in range by personKey
  const bookingsByPersonKey = new Map<string, ColleagueDayBookingItem[]>();

  for (const row of rangeBookings) {
    const deskObj = row.desk && typeof row.desk === 'object' ? row.desk : null;
    if (!deskObj) continue;
    const rowRoomKey = String(deskObj.roomKey || '');
    const lab =
      scopedRoomKey && params.targetLab
        ? params.targetLab
        : (rowRoomKey && labByRoomKey.get(rowRoomKey)) || null;
    // Skip reservations belonging to unpublished or desk-disabled laboratories
    if (!lab) continue;

    const pKey = resolveBookingPersonKey(row);
    const startMin = timeToMinutes(String(row.startTime || ''));
    const endMin = timeToMinutes(String(row.endTime || ''));
    const durationMin = startMin >= 0 && endMin > startMin ? endMin - startMin : 0;
    const deskNumber = Number(deskObj.deskNumber ?? 1);
    const deskId = `D${deskNumber}`;
    const viewerEmail = normalizeEmail(params.viewer.email);
    const rowEmail = normalizeEmail(row.userEmail);
    const mine = Boolean(
      row.userObjectId === params.viewer.id ||
        (viewerEmail && rowEmail && rowEmail === viewerEmail),
    );

    const item: ColleagueDayBookingItem = {
      id: String(row.documentId || row.id),
      date: String(row.date),
      startTime: String(row.startTime),
      endTime: String(row.endTime),
      hours: roundHours(durationMin),
      deskId,
      deskNumber,
      roomKey: rowRoomKey || normalizeRoomKey(lab.roomNumber, lab.documentId),
      roomNumber: typeof lab.roomNumber === 'string' ? lab.roomNumber.trim() : '',
      laboratorySlug: String(lab.slug || ''),
      laboratoryTitle: String(lab.title || ''),
      mine,
    };

    if (!bookingsByPersonKey.has(pKey)) {
      bookingsByPersonKey.set(pKey, []);
    }
    bookingsByPersonKey.get(pKey)!.push(item);
  }

  for (const row of extraBookings) {
    resolveBookingPersonKey(row);
  }

  // 4. Filter candidates by search query (or requestedPersonKey)
  const matchedSummaries: Array<ColleagueMatchSummary & { _exact: boolean }> = [];

  for (const cand of candidates.values()) {
    let isMatch = false;
    let isExact = false;

    if (tokens.length > 0) {
      const emailsToCheck = cand.emails.size > 0 ? Array.from(cand.emails) : [''];
      const namesToCheck = [cand.name, ...Array.from(cand.foldedNames)];
      for (const nm of namesToCheck) {
        for (const em of emailsToCheck) {
          const res = matchesSearchTokens(tokens, rawQueryFolded, nm, em, cand.personSlug);
          if (res.matched) {
            isMatch = true;
            if (res.exact) isExact = true;
          }
        }
      }
      // For non-directory OIDC guests, allow direct email or local-part lookup (>= 3 chars, no @domain enumeration)
      if (!isMatch && cand.guestEmails.size > 0 && rawQueryFolded.length >= 3) {
        const cleanRawEmailQuery = normalizeEmail(rawQuery);
        for (const gEm of cand.guestEmails) {
          const localPart = gEm.split('@')[0] || '';
          if (
            gEm === cleanRawEmailQuery ||
            (tokens.length === 1 && !cleanRawEmailQuery.startsWith('@') && localPart.startsWith(cleanRawEmailQuery))
          ) {
            isMatch = true;
            isExact = gEm === cleanRawEmailQuery || localPart === cleanRawEmailQuery;
            break;
          }
        }
      }
    } else if (requestedKey) {
      isMatch = cand.personKey === requestedKey;
      isExact = isMatch;
    } else {
      // No query yet: list colleagues who actually have bookings in [startDate, endDate]
      const list = bookingsByPersonKey.get(cand.personKey) || [];
      isMatch = list.length > 0;
    }

    if (!isMatch) continue;

    const personBookings = bookingsByPersonKey.get(cand.personKey) || [];
    // When scoped to a specific room, exclude colleagues who have no bookings in this room during [startDate, endDate]
    if (scopedRoomKey && personBookings.length === 0) {
      continue;
    }
    const uniqueDates = new Set(personBookings.map((b) => b.date));
    const uniqueLabs = Array.from(
      new Set(
        personBookings
          .map((b) => (b.roomNumber ? `${b.laboratoryTitle} (${b.roomNumber})` : b.laboratoryTitle))
          .filter(Boolean),
      ),
    );
    const totalHours = Math.round(personBookings.reduce((acc, b) => acc + b.hours, 0) * 100) / 100;

    matchedSummaries.push({
      personKey: cand.personKey,
      name: cand.name,
      title: cand.title,
      personSlug: cand.personSlug,
      avatarUrl: cand.avatarUrl,
      isViewer: cand.isViewer,
      bookingCount: personBookings.length,
      activeDays: uniqueDates.size,
      totalHours,
      laboratories: uniqueLabs,
      _exact: isExact,
    });
  }

  matchedSummaries.sort((a, b) => {
    if (a._exact !== b._exact) return a._exact ? -1 : 1;
    if ((a.bookingCount > 0) !== (b.bookingCount > 0)) return a.bookingCount > 0 ? -1 : 1;
    if (b.totalHours !== a.totalHours) return b.totalHours - a.totalHours;
    return a.name.localeCompare(b.name);
  });

  const cleanMatches: ColleagueMatchSummary[] = matchedSummaries
    .slice(0, 24)
    .map(({ _exact, ...rest }) => rest);

  // 5. Select target colleague when query or requestedPersonKey was provided
  let selectedColleague: ColleagueMatchSummary | null = null;
  if (requestedKey) {
    selectedColleague = cleanMatches.find((m) => m.personKey === requestedKey) || cleanMatches[0] || null;
  } else if (tokens.length > 0 && cleanMatches.length > 0) {
    selectedColleague = cleanMatches[0];
  }

  const days: ColleagueDayGroup[] = [];
  if (selectedColleague) {
    const list = bookingsByPersonKey.get(selectedColleague.personKey) || [];
    const byDate = new Map<string, ColleagueDayBookingItem[]>();
    for (const b of list) {
      if (!byDate.has(b.date)) byDate.set(b.date, []);
      byDate.get(b.date)!.push(b);
    }
    for (const [date, items] of Array.from(byDate.entries()).sort((a, b) =>
      a[0].localeCompare(b[0]),
    )) {
      items.sort(
        (a, b) =>
          a.startTime.localeCompare(b.startTime) ||
          a.laboratoryTitle.localeCompare(b.laboratoryTitle) ||
          a.deskId.localeCompare(b.deskId, undefined, { numeric: true }),
      );
      const dayHours = Math.round(items.reduce((acc, it) => acc + it.hours, 0) * 100) / 100;
      days.push({
        date,
        totalHours: dayHours,
        bookings: items,
      });
    }
  }

  return {
    query: rawQuery,
    startDate: params.startDate,
    endDate: params.endDate,
    matches: cleanMatches,
    selectedColleague,
    days,
  };
}

function viewerMatches(
  viewer: ViewerIdentity,
  email: string,
  userObjectId: string,
  name: string,
): boolean {
  if (userObjectId && viewer.id && userObjectId === viewer.id) return true;
  const normCandidateEmail = normalizeEmail(email);
  const normViewerEmail = normalizeEmail(viewer.email);
  if (normCandidateEmail && normViewerEmail && normCandidateEmail === normViewerEmail) {
    return true;
  }
  if (!normCandidateEmail && !userObjectId && viewer.displayName) {
    return foldText(name) === foldText(viewer.displayName);
  }
  return false;
}
