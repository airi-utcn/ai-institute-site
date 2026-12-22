import { createHash } from 'node:crypto';
import type { SerializedLabDesk } from './room-layout';
import {
  formatPersonRecord,
  normalizeEmail,
  type MatchedPersonProfile,
  type ViewerIdentity,
} from './people';

const OPEN_MIN = 480; // 08:00
const CLOSE_MIN = 1320; // 22:00
const SLOT_MIN = 30;
const TOTAL_SLOTS = (CLOSE_MIN - OPEN_MIN) / SLOT_MIN; // 28
const PREFERRED_START_MIN = 540; // 09:00
const DISTINCT_WINDOW_GAP_MIN = 60; // Prefer >= 1h separation between top-3 options when available

export type WindowColleagueSlot = {
  deskId: string;
  startTime: string;
  endTime: string;
  overlapStartTime: string;
  overlapEndTime: string;
  overlapHours: number;
};

export type WindowColleague = {
  personKey: string;
  name: string;
  avatarUrl: string | null;
  personSlug: string | null;
  mine: boolean;
  intervals: string[];
  overlapHours: number;
  desks: string[];
  slots: WindowColleagueSlot[];
};

export type RecommendedWindow = {
  rank: number;
  startTime: string;
  endTime: string;
  label: string;
  windowHours: number;
  uniqueColleagues: number;
  colleagueHours: number;
  peakConcurrent: number;
  colleagues: WindowColleague[];
};

export type DayAnalyticsRecommendation = {
  date: string;
  totalBookings: number;
  totalUniquePeople: number;
  slotCounts: number[];
  startTime: string;
  endTime: string;
  uniqueColleagues: number;
  colleagueHours: number;
  peakConcurrent: number;
  colleagues: WindowColleague[];
  recommendedWindow: RecommendedWindow;
  topWindows: RecommendedWindow[];
};

export type PersonDirectoryEntry = {
  personKey: string;
  name: string;
  avatarUrl: string | null;
  personSlug: string | null;
  role: string;
  isLabMember: boolean;
  isViewer: boolean;
  totalHours: number;
  daysPresent: number;
  bookingsCount: number;
};

export type DeskBreakdownEntry = {
  deskId: string;
  label: string;
  deskNumber: number;
  hours: number;
  bookingsCount: number;
  sharePercent: number;
};

export type PersonDailySlotEntry = {
  reservationId: string;
  deskId: string;
  startTime: string;
  endTime: string;
  hours: number;
};

export type PersonDailyActivityEntry = {
  date: string;
  totalHours: number;
  desks: string[];
  intervals: string[];
  slots: PersonDailySlotEntry[];
};

export type SelectedPersonAnalytics = PersonDirectoryEntry & {
  averageHoursPerActiveDay: number;
  favoriteDeskId: string | null;
  deskBreakdown: DeskBreakdownEntry[];
  dailyActivity: PersonDailyActivityEntry[];
};

export type DeskOccupantSummary = {
  personKey: string;
  name: string;
  avatarUrl: string | null;
  personSlug: string | null;
  isViewer: boolean;
  hours: number;
  bookingsCount: number;
  sharePercent: number;
};

export type DeskDailySlotEntry = {
  reservationId: string;
  deskId: string;
  startTime: string;
  endTime: string;
  hours: number;
  personKey: string;
  name: string;
  avatarUrl: string | null;
  personSlug: string | null;
  mine: boolean;
};

export type DeskDailyScheduleEntry = {
  date: string;
  totalHours: number;
  slots: DeskDailySlotEntry[];
};

export type DeskScheduleAnalytics = {
  deskId: string;
  label: string;
  deskNumber: number;
  deskStatus: string;
  totalHours: number;
  bookingsCount: number;
  activeDays: number;
  uniquePeopleCount: number;
  topOccupantName: string | null;
  occupants: DeskOccupantSummary[];
  dailySchedule: DeskDailyScheduleEntry[];
};

type ParsedBooking = {
  documentId: string;
  date: string;
  deskId: string;
  deskNumber: number;
  startTime: string;
  endTime: string;
  startMin: number;
  endMin: number;
  bookedBy: string;
  userEmail: string;
  userObjectId: string;
  personDocumentId: string;
  personKey: string;
};

type MutablePersonRecord = {
  personKey: string;
  name: string;
  email: string;
  userObjectIds: Set<string>;
  avatarUrl: string | null;
  personSlug: string | null;
  personDocumentId: string | null;
  role: string;
  isLabMember: boolean;
  bookings: ParsedBooking[];
};

type CandidateWindowEval = {
  wStart: number;
  wEnd: number;
  uniqueColleagues: number;
  rawOverlapMinutes: number;
  peakConcurrent: number;
  distanceToPreferred: number;
  personSig: string;
  byPerson: Map<string, ParsedBooking[]>;
};

function buildPublicPersonKey(params: {
  personSlug?: string | null;
  personDocumentId?: string | null;
  email?: string;
  userObjectId?: string;
}): string {
  const slug = typeof params.personSlug === 'string' ? params.personSlug.trim() : '';
  if (slug) {
    return `slug:${slug}`;
  }
  const docId = typeof params.personDocumentId === 'string' ? params.personDocumentId.trim() : '';
  if (docId) {
    return `person:${docId}`;
  }
  const rawSeed = normalizeEmail(params.email) || String(params.userObjectId || '').trim();
  if (!rawSeed) {
    return '';
  }
  return `p:${createHash('sha256').update(rawSeed).digest('hex').slice(0, 12)}`;
}

export function timeToMinutes(hhmm: string): number {
  const [hours, minutes] = hhmm.split(':').map(Number);
  return hours * 60 + minutes;
}

export function minutesToTime(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function enumerateIsoDates(startDate: string, endDate: string): string[] {
  const startMs = Date.parse(`${startDate}T00:00:00Z`);
  const endMs = Date.parse(`${endDate}T00:00:00Z`);
  const dates: string[] = [];
  for (let ms = startMs; ms <= endMs; ms += 86_400_000) {
    dates.push(new Date(ms).toISOString().slice(0, 10));
  }
  return dates;
}

function sumMergedIntervalMinutes(intervals: Array<[number, number]>): number {
  if (intervals.length === 0) return 0;
  const sorted = [...intervals].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let total = 0;
  let [curStart, curEnd] = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    const [nextStart, nextEnd] = sorted[i];
    if (nextStart <= curEnd) {
      if (nextEnd > curEnd) curEnd = nextEnd;
    } else {
      total += curEnd - curStart;
      curStart = nextStart;
      curEnd = nextEnd;
    }
  }
  total += curEnd - curStart;
  return total;
}

function compareCandidateWindows(a: CandidateWindowEval, b: CandidateWindowEval): number {
  if (b.uniqueColleagues !== a.uniqueColleagues) {
    return b.uniqueColleagues - a.uniqueColleagues;
  }
  if (b.rawOverlapMinutes !== a.rawOverlapMinutes) {
    return b.rawOverlapMinutes - a.rawOverlapMinutes;
  }
  if (b.peakConcurrent !== a.peakConcurrent) {
    return b.peakConcurrent - a.peakConcurrent;
  }
  if (a.distanceToPreferred !== b.distanceToPreferred) {
    return a.distanceToPreferred - b.distanceToPreferred;
  }
  return a.wStart - b.wStart;
}

export function computeRoomAnalytics(params: {
  startDate: string;
  endDate: string;
  windowHours: number;
  requestedPersonKey?: string;
  viewer: ViewerIdentity;
  canManageDesks?: boolean;
  lab: any;
  desks: SerializedLabDesk[];
  bookings: any[];
  personMap: Map<string, MatchedPersonProfile>;
}) {
  const {
    startDate,
    endDate,
    windowHours,
    requestedPersonKey,
    viewer,
    canManageDesks = true,
    lab,
    desks,
    bookings: rawBookings,
    personMap,
  } = params;

  const viewerEmail = normalizeEmail(viewer?.email);
  const viewerId = typeof viewer?.id === 'string' ? viewer.id.trim() : '';
  const viewerMatchedProfile = viewerEmail ? personMap.get(viewerEmail) : undefined;

  const isViewerRecord = (record: MutablePersonRecord): boolean => {
    if (viewerEmail && record.email && viewerEmail === record.email) return true;
    if (viewerId && record.userObjectIds.has(viewerId)) return true;
    return false;
  };

  const deskById = new Map<string, SerializedLabDesk>();
  for (const desk of desks) {
    deskById.set(desk.deskId, desk);
  }

  // ---------------------------------------------------------------------------
  // Build unified Person directory from lab relations + viewer + active bookings
  // ---------------------------------------------------------------------------
  const peopleByKey = new Map<string, MutablePersonRecord>();
  const keyByPersonDocId = new Map<string, string>();
  const keyByEmail = new Map<string, string>();
  const keyByUserObjectId = new Map<string, string>();

  const registerLabPerson = (rawPerson: any, role: string) => {
    if (!rawPerson || typeof rawPerson !== 'object') return;
    if (rawPerson.publishedAt === null) return;
    const formatted = formatPersonRecord(rawPerson);
    const enriched = (formatted.email && personMap.get(formatted.email)) || formatted;
    const email = normalizeEmail(enriched.email);
    const docId = enriched.documentId || '';

    const personKey =
      (email && keyByEmail.get(email)) ||
      (docId && keyByPersonDocId.get(docId)) ||
      buildPublicPersonKey({
        personSlug: enriched.personSlug,
        personDocumentId: docId || null,
        email,
      });
    if (!personKey) return;

    if (!peopleByKey.has(personKey)) {
      peopleByKey.set(personKey, {
        personKey,
        name: enriched.name,
        email,
        userObjectIds: new Set<string>(),
        avatarUrl: enriched.avatarUrl,
        personSlug: enriched.personSlug,
        personDocumentId: docId || null,
        role,
        isLabMember: true,
        bookings: [],
      });
    }
    if (email && !keyByEmail.has(email)) {
      keyByEmail.set(email, personKey);
    }
    if (docId && !keyByPersonDocId.has(docId)) {
      keyByPersonDocId.set(docId, personKey);
    }
  };

  registerLabPerson(lab?.coordinator, 'Coordinator');
  registerLabPerson(lab?.coCoordinator, 'Co-Coordinator');
  if (Array.isArray(lab?.researchers)) {
    for (const researcher of lab.researchers) {
      registerLabPerson(researcher, 'Researcher');
    }
  }
  if (Array.isArray(lab?.teams)) {
    for (const team of lab.teams) {
      if (!team || team.publishedAt === null || !Array.isArray(team.members)) continue;
      for (const member of team.members) {
        if (member?.person) {
          const memberRole = typeof member.role === 'string' && member.role.trim()
            ? member.role.trim()
            : 'Team Member';
          registerLabPerson(member.person, memberRole);
        }
      }
    }
  }

  // Ensure the signed-in viewer always has a directory record (even with 0 bookings)
  const viewerPersonKey =
    (viewerEmail && keyByEmail.get(viewerEmail)) ||
    (viewerMatchedProfile?.documentId && keyByPersonDocId.get(viewerMatchedProfile.documentId)) ||
    buildPublicPersonKey({
      personSlug: viewerMatchedProfile?.personSlug ?? null,
      personDocumentId: viewerMatchedProfile?.documentId ?? null,
      email: viewerEmail,
      userObjectId: viewerId,
    });

  if (viewerPersonKey) {
    if (!peopleByKey.has(viewerPersonKey)) {
      peopleByKey.set(viewerPersonKey, {
        personKey: viewerPersonKey,
        name:
          viewerMatchedProfile?.name ||
          (typeof viewer?.displayName === 'string' && viewer.displayName.trim()) ||
          'Researcher',
        email: viewerEmail,
        userObjectIds: new Set<string>(viewerId ? [viewerId] : []),
        avatarUrl: viewerMatchedProfile?.avatarUrl ?? null,
        personSlug: viewerMatchedProfile?.personSlug ?? null,
        personDocumentId: viewerMatchedProfile?.documentId ?? null,
        role: 'Researcher',
        isLabMember: false,
        bookings: [],
      });
    } else if (viewerId) {
      peopleByKey.get(viewerPersonKey)!.userObjectIds.add(viewerId);
    }
    if (viewerEmail && !keyByEmail.has(viewerEmail)) {
      keyByEmail.set(viewerEmail, viewerPersonKey);
    }
    if (viewerId && !keyByUserObjectId.has(viewerId)) {
      keyByUserObjectId.set(viewerId, viewerPersonKey);
    }
  }

  const parsedBookings: ParsedBooking[] = [];
  const bookingsByDate = new Map<string, ParsedBooking[]>();

  for (const row of rawBookings) {
    const startMin = Math.max(OPEN_MIN, timeToMinutes(String(row.startTime)));
    const endMin = Math.min(CLOSE_MIN, timeToMinutes(String(row.endTime)));
    if (endMin <= startMin) continue;

    const email = normalizeEmail(row.userEmail);
    const userObjectId = String(row.userObjectId || '').trim();
    const linkedPerson =
      row.person && typeof row.person === 'object' && row.person.publishedAt !== null
        ? formatPersonRecord(row.person)
        : undefined;
    const personDocId =
      linkedPerson?.documentId ||
      (typeof row.personDocumentId === 'string' ? row.personDocumentId.trim() : '');
    const matchedProfile = (email ? personMap.get(email) : undefined) || linkedPerson;
    const resolvedDocId = matchedProfile?.documentId || personDocId || '';
    const fallbackDisplayName =
      String(row.guestName || row.bookedBy || '').trim() ||
      (email ? email.split('@')[0] : '') ||
      'Researcher';

    const personKey =
      (email && keyByEmail.get(email)) ||
      (resolvedDocId && keyByPersonDocId.get(resolvedDocId)) ||
      (userObjectId && keyByUserObjectId.get(userObjectId)) ||
      buildPublicPersonKey({
        personSlug: matchedProfile?.personSlug ?? null,
        personDocumentId: resolvedDocId || null,
        email,
        userObjectId,
      });
    if (!personKey) continue;

    if (!peopleByKey.has(personKey)) {
      peopleByKey.set(personKey, {
        personKey,
        name: matchedProfile?.name || fallbackDisplayName,
        email,
        userObjectIds: new Set<string>(userObjectId ? [userObjectId] : []),
        avatarUrl: matchedProfile?.avatarUrl ?? null,
        personSlug: matchedProfile?.personSlug ?? null,
        personDocumentId: resolvedDocId || null,
        role: 'Researcher',
        isLabMember: false,
        bookings: [],
      });
    } else {
      const existing = peopleByKey.get(personKey)!;
      if (!existing.email && email) {
        existing.email = email;
      }
      if (userObjectId) {
        existing.userObjectIds.add(userObjectId);
      }
      if (!existing.avatarUrl && matchedProfile?.avatarUrl) {
        existing.avatarUrl = matchedProfile.avatarUrl;
      }
      if (!existing.personSlug && matchedProfile?.personSlug) {
        existing.personSlug = matchedProfile.personSlug;
      }
    }

    if (email && !keyByEmail.has(email)) {
      keyByEmail.set(email, personKey);
    }
    if (resolvedDocId && !keyByPersonDocId.has(resolvedDocId)) {
      keyByPersonDocId.set(resolvedDocId, personKey);
    }
    if (userObjectId && !keyByUserObjectId.has(userObjectId)) {
      keyByUserObjectId.set(userObjectId, personKey);
    }

    const deskObj = row.desk && typeof row.desk === 'object' ? row.desk : null;
    const deskNumber = Number(deskObj?.deskNumber ?? row.deskNumber ?? 1);
    const deskId =
      typeof row.deskId === 'string' && row.deskId.trim()
        ? row.deskId.trim()
        : `D${deskNumber}`;

    const parsed: ParsedBooking = {
      documentId: String(row.documentId || row.id || ''),
      date: String(row.date),
      deskId,
      deskNumber,
      startTime: String(row.startTime),
      endTime: String(row.endTime),
      startMin,
      endMin,
      bookedBy: matchedProfile?.name || fallbackDisplayName,
      userEmail: email,
      userObjectId,
      personDocumentId: resolvedDocId,
      personKey,
    };

    parsedBookings.push(parsed);
    peopleByKey.get(personKey)!.bookings.push(parsed);
    if (!bookingsByDate.has(parsed.date)) {
      bookingsByDate.set(parsed.date, []);
    }
    bookingsByDate.get(parsed.date)!.push(parsed);
  }

  const buildWindowFromCandidate = (candidate: CandidateWindowEval, rank: number): RecommendedWindow => {
    const startTime = minutesToTime(candidate.wStart);
    const endTime = minutesToTime(candidate.wEnd);
    const colleagueHours = round2(Math.max(0, candidate.rawOverlapMinutes) / 60);

    const colleagues: WindowColleague[] = [];
    for (const [personKey, personBookings] of candidate.byPerson.entries()) {
      const personMeta = peopleByKey.get(personKey)!;
      const sortedBookings = [...personBookings].sort(
        (a, b) => a.startMin - b.startMin || a.endMin - b.endMin || a.deskNumber - b.deskNumber,
      );
      const intervals = Array.from(
        new Set(sortedBookings.map((b) => `${b.startTime}–${b.endTime}`)),
      );
      const desksUsed = Array.from(new Set(sortedBookings.map((b) => b.deskId)));
      const clipped = sortedBookings.map(
        (b) => [Math.max(b.startMin, candidate.wStart), Math.min(b.endMin, candidate.wEnd)] as [number, number],
      );
      const overlapHours = round2(sumMergedIntervalMinutes(clipped) / 60);

      const slots: WindowColleagueSlot[] = sortedBookings.map((b) => {
        const ovStart = Math.max(b.startMin, candidate.wStart);
        const ovEnd = Math.min(b.endMin, candidate.wEnd);
        return {
          deskId: b.deskId,
          startTime: b.startTime,
          endTime: b.endTime,
          overlapStartTime: minutesToTime(ovStart),
          overlapEndTime: minutesToTime(ovEnd),
          overlapHours: round2(Math.max(0, ovEnd - ovStart) / 60),
        };
      });

      colleagues.push({
        personKey,
        name: personMeta.name,
        avatarUrl: personMeta.avatarUrl,
        personSlug: personMeta.personSlug,
        mine: isViewerRecord(personMeta),
        intervals,
        overlapHours,
        desks: desksUsed,
        slots,
      });
    }

    colleagues.sort((a, b) => b.overlapHours - a.overlapHours || a.name.localeCompare(b.name));

    return {
      rank,
      startTime,
      endTime,
      label: `${startTime}–${endTime}`,
      windowHours,
      uniqueColleagues: Math.max(0, candidate.uniqueColleagues),
      colleagueHours,
      peakConcurrent: Math.max(0, candidate.peakConcurrent),
      colleagues,
    };
  };

  // ---------------------------------------------------------------------------
  // Module 1: Optimal Top-3 Colleague Window Recommender (Admins Only)
  // ---------------------------------------------------------------------------
  const windowMin = Math.min(CLOSE_MIN - OPEN_MIN, Math.max(60, Math.round(windowHours * 60)));
  const allDates = enumerateIsoDates(startDate, endDate);
  const days: DayAnalyticsRecommendation[] = [];
  let bestOverallDay: DayAnalyticsRecommendation | null = null;
  let bestOverallRawMinutes = -1;

  if (canManageDesks) {
    for (const date of allDates) {
      const dayBookings = bookingsByDate.get(date) || [];

      const slotCounts = new Array<number>(TOTAL_SLOTS).fill(0);
      for (let slotIdx = 0; slotIdx < TOTAL_SLOTS; slotIdx++) {
        const sStart = OPEN_MIN + slotIdx * SLOT_MIN;
        const sEnd = sStart + SLOT_MIN;
        const presentKeys = new Set<string>();
        for (const booking of dayBookings) {
          if (booking.startMin < sEnd && booking.endMin > sStart) {
            presentKeys.add(booking.personKey);
          }
        }
        slotCounts[slotIdx] = presentKeys.size;
      }

      const allDayUniquePeople = new Set(dayBookings.map((b) => b.personKey)).size;
      const candidates: CandidateWindowEval[] = [];

      for (let wStart = OPEN_MIN; wStart <= CLOSE_MIN - windowMin; wStart += SLOT_MIN) {
        const wEnd = wStart + windowMin;
        const byPerson = new Map<string, ParsedBooking[]>();

        for (const booking of dayBookings) {
          if (booking.startMin < wEnd && booking.endMin > wStart) {
            if (!byPerson.has(booking.personKey)) {
              byPerson.set(booking.personKey, []);
            }
            byPerson.get(booking.personKey)!.push(booking);
          }
        }

        const uniqueColleagues = byPerson.size;
        let rawOverlapMinutes = 0;
        for (const personBookings of byPerson.values()) {
          const clipped = personBookings.map(
            (b) => [Math.max(b.startMin, wStart), Math.min(b.endMin, wEnd)] as [number, number],
          );
          rawOverlapMinutes += sumMergedIntervalMinutes(clipped);
        }

        const startSlotIdx = (wStart - OPEN_MIN) / SLOT_MIN;
        const endSlotIdx = (wEnd - OPEN_MIN) / SLOT_MIN;
        let peakConcurrent = 0;
        for (let s = startSlotIdx; s < endSlotIdx; s++) {
          if (slotCounts[s] > peakConcurrent) {
            peakConcurrent = slotCounts[s];
          }
        }

        candidates.push({
          wStart,
          wEnd,
          uniqueColleagues,
          rawOverlapMinutes,
          peakConcurrent,
          distanceToPreferred: Math.abs(wStart - PREFERRED_START_MIN),
          personSig: Array.from(byPerson.keys()).sort().join('|'),
          byPerson,
        });
      }

      candidates.sort(compareCandidateWindows);
      const bestCandidate = candidates[0];
      const recommendedWindow = buildWindowFromCandidate(bestCandidate, 1);

      // Select Top 3 Ranked Options for days that have active bookings
      const populatedCandidates = candidates.filter((c) => c.uniqueColleagues > 0);
      const chosenTop: CandidateWindowEval[] = [];

      // Pass 1: prefer windows separated by >= 60m or having a distinct attendee set
      for (const cand of populatedCandidates) {
        if (chosenTop.length >= 3) break;
        const tooCloseWithSamePeople = chosenTop.some(
          (existing) =>
            Math.abs(existing.wStart - cand.wStart) < DISTINCT_WINDOW_GAP_MIN &&
            existing.personSig === cand.personSig,
        );
        if (!tooCloseWithSamePeople) {
          chosenTop.push(cand);
        }
      }

      // Pass 2: fill up to 3 if remaining valid 30m windows exist
      if (chosenTop.length < 3) {
        for (const cand of populatedCandidates) {
          if (chosenTop.length >= 3) break;
          if (!chosenTop.includes(cand)) {
            chosenTop.push(cand);
          }
        }
      }

      chosenTop.sort(compareCandidateWindows);
      const topWindows = chosenTop.map((cand, idx) => buildWindowFromCandidate(cand, idx + 1));

      const dayRec: DayAnalyticsRecommendation = {
        date,
        totalBookings: dayBookings.length,
        totalUniquePeople: allDayUniquePeople,
        slotCounts,
        startTime: recommendedWindow.startTime,
        endTime: recommendedWindow.endTime,
        uniqueColleagues: recommendedWindow.uniqueColleagues,
        colleagueHours: recommendedWindow.colleagueHours,
        peakConcurrent: recommendedWindow.peakConcurrent,
        colleagues: recommendedWindow.colleagues,
        recommendedWindow,
        topWindows,
      };

      days.push(dayRec);

      if (dayRec.uniqueColleagues > 0) {
        const beatsOverall =
          !bestOverallDay ||
          dayRec.uniqueColleagues > bestOverallDay.uniqueColleagues ||
          (dayRec.uniqueColleagues === bestOverallDay.uniqueColleagues &&
            (bestCandidate.rawOverlapMinutes > bestOverallRawMinutes ||
              (bestCandidate.rawOverlapMinutes === bestOverallRawMinutes &&
                dayRec.peakConcurrent > bestOverallDay.peakConcurrent)));

        if (beatsOverall) {
          bestOverallDay = dayRec;
          bestOverallRawMinutes = bestCandidate.rawOverlapMinutes;
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Module 2: Individual Person Analytics (RBAC-scoped: self for user, all for admin)
  // ---------------------------------------------------------------------------
  const allPeople: PersonDirectoryEntry[] = [];
  for (const record of peopleByKey.values()) {
    let totalMinutes = 0;
    const activeDates = new Set<string>();
    for (const b of record.bookings) {
      totalMinutes += b.endMin - b.startMin;
      activeDates.add(b.date);
    }
    allPeople.push({
      personKey: record.personKey,
      name: record.name,
      avatarUrl: record.avatarUrl,
      personSlug: record.personSlug,
      role: record.role,
      isLabMember: record.isLabMember,
      isViewer: isViewerRecord(record),
      totalHours: round2(totalMinutes / 60),
      daysPresent: activeDates.size,
      bookingsCount: record.bookings.length,
    });
  }

  allPeople.sort(
    (a, b) =>
      b.totalHours - a.totalHours ||
      b.daysPresent - a.daysPresent ||
      a.name.localeCompare(b.name),
  );

  let targetEntry: PersonDirectoryEntry | undefined;

  if (!canManageDesks) {
    // Non-admins strictly view only their own personal analytics
    targetEntry = allPeople.find((p) => p.isViewer);
  } else {
    const normalizedQueryKey = typeof requestedPersonKey === 'string' ? requestedPersonKey.trim() : '';
    const normalizedQueryLower = normalizedQueryKey.toLowerCase();

    if (normalizedQueryKey) {
      targetEntry = allPeople.find((p) => {
        const rec = peopleByKey.get(p.personKey);
        return (
          p.personKey === normalizedQueryKey ||
          p.personKey.toLowerCase() === normalizedQueryLower ||
          (rec?.email && rec.email === normalizedQueryLower) ||
          (p.personSlug && p.personSlug.toLowerCase() === normalizedQueryLower)
        );
      });
    }
    if (!targetEntry) {
      targetEntry =
        allPeople.find((p) => p.isViewer && p.bookingsCount > 0) ||
        allPeople.find((p) => p.bookingsCount > 0) ||
        allPeople.find((p) => p.isViewer) ||
        allPeople[0];
    }
  }

  const visiblePeople = canManageDesks
    ? allPeople
    : targetEntry
    ? [targetEntry]
    : [];

  let selectedPerson: SelectedPersonAnalytics | null = null;
  if (targetEntry) {
    const record = peopleByKey.get(targetEntry.personKey)!;
    const sortedBookings = [...record.bookings].sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.startMin - b.startMin ||
        a.endMin - b.endMin ||
        a.deskNumber - b.deskNumber,
    );

    let totalMinutes = 0;
    const deskAccum = new Map<
      string,
      { deskId: string; label: string; deskNumber: number; minutes: number; bookingsCount: number }
    >();
    const dayAccum = new Map<
      string,
      { date: string; minutes: number; desks: Set<string>; intervals: string[]; slots: PersonDailySlotEntry[] }
    >();

    for (const b of sortedBookings) {
      const duration = b.endMin - b.startMin;
      totalMinutes += duration;

      const deskMeta = deskById.get(b.deskId);
      if (!deskAccum.has(b.deskId)) {
        deskAccum.set(b.deskId, {
          deskId: b.deskId,
          label: deskMeta?.label || b.deskId,
          deskNumber: deskMeta?.deskNumber ?? b.deskNumber,
          minutes: 0,
          bookingsCount: 0,
        });
      }
      const dAcc = deskAccum.get(b.deskId)!;
      dAcc.minutes += duration;
      dAcc.bookingsCount += 1;

      if (!dayAccum.has(b.date)) {
        dayAccum.set(b.date, {
          date: b.date,
          minutes: 0,
          desks: new Set<string>(),
          intervals: [],
          slots: [],
        });
      }
      const dayEntry = dayAccum.get(b.date)!;
      dayEntry.minutes += duration;
      dayEntry.desks.add(b.deskId);
      dayEntry.intervals.push(`${b.startTime}–${b.endTime}`);
      dayEntry.slots.push({
        reservationId: b.documentId,
        deskId: b.deskId,
        startTime: b.startTime,
        endTime: b.endTime,
        hours: round2(duration / 60),
      });
    }

    const deskBreakdown: DeskBreakdownEntry[] = Array.from(deskAccum.values())
      .sort(
        (a, b) =>
          b.minutes - a.minutes ||
          b.bookingsCount - a.bookingsCount ||
          a.deskNumber - b.deskNumber,
      )
      .map((entry) => ({
        deskId: entry.deskId,
        label: entry.label,
        deskNumber: entry.deskNumber,
        hours: round2(entry.minutes / 60),
        bookingsCount: entry.bookingsCount,
        sharePercent: totalMinutes > 0 ? round1((entry.minutes / totalMinutes) * 100) : 0,
      }));

    const dailyActivity: PersonDailyActivityEntry[] = Array.from(dayAccum.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((entry) => ({
        date: entry.date,
        totalHours: round2(entry.minutes / 60),
        desks: Array.from(entry.desks),
        intervals: entry.intervals,
        slots: entry.slots,
      }));

    const daysPresent = dailyActivity.length;
    selectedPerson = {
      ...targetEntry,
      averageHoursPerActiveDay: daysPresent > 0 ? round2(totalMinutes / 60 / daysPresent) : 0,
      favoriteDeskId: deskBreakdown.length > 0 ? deskBreakdown[0].deskId : null,
      deskBreakdown,
      dailyActivity,
    };
  }

  // ---------------------------------------------------------------------------
  // Module 3: Per-Desk Reservations & Occupants Inspector (Admins Only)
  // ---------------------------------------------------------------------------
  const deskAnalytics: DeskScheduleAnalytics[] = [];
  if (canManageDesks) {
    const bookingsByDeskId = new Map<string, ParsedBooking[]>();
    for (const b of parsedBookings) {
      if (!bookingsByDeskId.has(b.deskId)) {
        bookingsByDeskId.set(b.deskId, []);
      }
      bookingsByDeskId.get(b.deskId)!.push(b);
    }

    const orderedDesks = [...desks].sort((a, b) => a.deskNumber - b.deskNumber);
    for (const desk of orderedDesks) {
      const deskBookings = [...(bookingsByDeskId.get(desk.deskId) || [])].sort(
        (a, b) =>
          a.date.localeCompare(b.date) ||
          a.startMin - b.startMin ||
          a.endMin - b.endMin,
      );

      let deskTotalMinutes = 0;
      const occupantAccum = new Map<string, { personKey: string; minutes: number; bookingsCount: number }>();
      const dayScheduleAccum = new Map<
        string,
        { date: string; minutes: number; slots: DeskDailySlotEntry[] }
      >();

      for (const b of deskBookings) {
        const duration = b.endMin - b.startMin;
        deskTotalMinutes += duration;

        if (!occupantAccum.has(b.personKey)) {
          occupantAccum.set(b.personKey, {
            personKey: b.personKey,
            minutes: 0,
            bookingsCount: 0,
          });
        }
        const occ = occupantAccum.get(b.personKey)!;
        occ.minutes += duration;
        occ.bookingsCount += 1;

        if (!dayScheduleAccum.has(b.date)) {
          dayScheduleAccum.set(b.date, {
            date: b.date,
            minutes: 0,
            slots: [],
          });
        }
        const dayEntry = dayScheduleAccum.get(b.date)!;
        dayEntry.minutes += duration;
        const personMeta = peopleByKey.get(b.personKey);
        dayEntry.slots.push({
          reservationId: b.documentId,
          deskId: desk.deskId,
          startTime: b.startTime,
          endTime: b.endTime,
          hours: round2(duration / 60),
          personKey: b.personKey,
          name: personMeta?.name || b.bookedBy,
          avatarUrl: personMeta?.avatarUrl ?? null,
          personSlug: personMeta?.personSlug ?? null,
          mine: personMeta ? isViewerRecord(personMeta) : false,
        });
      }

      const occupants: DeskOccupantSummary[] = Array.from(occupantAccum.values())
        .map((occ) => {
          const personMeta = peopleByKey.get(occ.personKey);
          return {
            personKey: occ.personKey,
            name: personMeta?.name || 'Researcher',
            avatarUrl: personMeta?.avatarUrl ?? null,
            personSlug: personMeta?.personSlug ?? null,
            isViewer: personMeta ? isViewerRecord(personMeta) : false,
            hours: round2(occ.minutes / 60),
            bookingsCount: occ.bookingsCount,
            sharePercent: deskTotalMinutes > 0 ? round1((occ.minutes / deskTotalMinutes) * 100) : 0,
          };
        })
        .sort(
          (a, b) =>
            b.hours - a.hours ||
            b.bookingsCount - a.bookingsCount ||
            a.name.localeCompare(b.name),
        );

      const dailySchedule: DeskDailyScheduleEntry[] = Array.from(dayScheduleAccum.values())
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((d) => ({
          date: d.date,
          totalHours: round2(d.minutes / 60),
          slots: d.slots,
        }));

      deskAnalytics.push({
        deskId: desk.deskId,
        label: desk.label || desk.deskId,
        deskNumber: desk.deskNumber,
        deskStatus: desk.deskStatus || 'active',
        totalHours: round2(deskTotalMinutes / 60),
        bookingsCount: deskBookings.length,
        activeDays: dailySchedule.length,
        uniquePeopleCount: occupants.length,
        topOccupantName: occupants.length > 0 ? occupants[0].name : null,
        occupants,
        dailySchedule,
      });
    }
  }

  return {
    canManageDesks,
    range: {
      startDate,
      endDate,
      windowHours,
      totalBookings: canManageDesks ? parsedBookings.length : selectedPerson?.bookingsCount ?? 0,
      activeDesksCount: desks.filter((d) => d.deskStatus === 'active').length,
      totalDesksCount: desks.length,
    },
    bestOverallDay,
    days,
    people: visiblePeople,
    selectedPerson,
    deskAnalytics,
  };
}
