import type { Core } from '@strapi/strapi';
import type { Context } from 'koa';
import { isTrustedContentApiTokenRequest } from '../../../utils/draft-access';
import { LAB_DESK_RESERVATION_UID, LAB_DESK_UID } from '../document-middleware';
import { computeRoomAnalytics } from '../services/analytics';
import { sendDeskCalendarInviteEmail } from '../services/calendar-invite';
import { searchColleagueSchedule } from '../services/colleague-search';
import { computeMultiLabOccupancy, resolveViewerOccupancyScope } from '../services/occupancy';
import {
  computeScheduleSignature,
  decodeHeaderText,
  formatPersonRecord,
  isGenericPlaceholderName,
  lookupPublishedPeopleByEmails,
  normalizeEmail,
  resolveCanManageLab,
  resolveCanManageRoomKey,
  resolveGuestDisplayName,
  type MatchedPersonProfile,
  type ViewerIdentity,
} from '../services/people';
import {
  LOCK_NS_ROOM_DATE,
  LOCK_NS_ROOM_LAYOUT,
  LOCK_NS_USER_DATE,
  ROOM_CLOSING_TIME,
  ROOM_GRID_COLS,
  ROOM_GRID_ROWS,
  ROOM_OPENING_TIME,
  ROOM_SLOT_MINUTES,
  acquireRoomLock,
  ensureRoomDesks,
  normalizeRoomKey,
  resolveRoomEntrance,
  serializeLabDesk,
  validateRoomDesks,
  validateRoomEntrance,
  type RoomEntranceSpec,
  type SerializedLabDesk,
} from '../services/room-layout';

const LABORATORY_UID = 'api::laboratory.laboratory';
const PERSON_UID = 'api::person.person';
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const CLOCK_TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const DESK_ID_LOOKUP = /^[A-Za-z0-9_-]{1,16}$/;
const MAX_ANALYTICS_RANGE_DAYS = 62;

const bucharestClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Bucharest',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function bucharestNowParts() {
  const parts = Object.fromEntries(
    bucharestClock.formatToParts(new Date()).map(({ type, value }) => [type, value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
  };
}

function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE.test(value) || value.startsWith('0000')) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function isFieldText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 255;
}

function fail(ctx: Context, status: number, message: string) {
  ctx.status = status;
  ctx.body = { error: { status, message } };
}

function getViewer(ctx: Context): ViewerIdentity | null {
  ctx.set('Cache-Control', 'private, no-store');
  const userObjectId = decodeHeaderText(ctx.get('x-airi-user-id'), 255);
  // A generic read-only token has an implicit grant for any Strapi find action.
  if (
    !isTrustedContentApiTokenRequest(ctx) ||
    ctx.state.auth.credentials?.type === 'read-only' ||
    !isFieldText(userObjectId)
  ) {
    fail(ctx, 403, 'An institutional sign-in is required.');
    return null;
  }

  const email = normalizeEmail(decodeHeaderText(ctx.get('x-airi-user-email'), 255));
  const givenName = decodeHeaderText(ctx.get('x-airi-user-given-name'), 128);
  const familyName = decodeHeaderText(ctx.get('x-airi-user-family-name'), 128);
  const headerName = decodeHeaderText(ctx.get('x-airi-user-name'), 255);
  const combinedGivenFamily = `${givenName} ${familyName}`.trim();
  const candidateName = !isGenericPlaceholderName(headerName)
    ? headerName
    : !isGenericPlaceholderName(combinedGivenFamily)
    ? combinedGivenFamily
    : '';
  const displayName = resolveGuestDisplayName(candidateName, email, '');

  return {
    id: userObjectId,
    email,
    givenName,
    familyName,
    displayName,
  };
}

type CalendarInviteMode = 'disabled' | 'opt_in' | 'default_on' | 'mandatory';

function resolveCalendarInviteMode(lab: any): CalendarInviteMode {
  const raw = typeof lab?.calendarInviteMode === 'string' ? lab.calendarInviteMode.trim() : '';
  if (raw === 'disabled' || raw === 'opt_in' || raw === 'default_on' || raw === 'mandatory') {
    return raw;
  }
  return 'default_on';
}

function presentRoomMetadata(
  lab: any,
  roomKey: string,
  desks: ReadonlyArray<SerializedLabDesk> = [],
) {
  return {
    roomKey,
    roomNumber: typeof lab.roomNumber === 'string' ? lab.roomNumber.trim() : '',
    laboratorySlug: String(lab.slug || ''),
    laboratoryTitle: String(lab.title || ''),
    gridCols: ROOM_GRID_COLS,
    gridRows: ROOM_GRID_ROWS,
    openingTime: ROOM_OPENING_TIME,
    closingTime: ROOM_CLOSING_TIME,
    slotMinutes: ROOM_SLOT_MINUTES,
    calendarInviteMode: resolveCalendarInviteMode(lab),
    entrance: resolveRoomEntrance(lab, desks),
  };
}

function presentReservation(
  row: any,
  viewer: ViewerIdentity,
  personMap: Map<string, MatchedPersonProfile>,
) {
  const viewerEmail = normalizeEmail(viewer.email);
  const rowEmail = normalizeEmail(row.userEmail);
  const linkedPerson =
    row.person && typeof row.person === 'object' && row.person.publishedAt !== null
      ? formatPersonRecord(row.person)
      : undefined;
  const profile = (rowEmail ? personMap.get(rowEmail) : undefined) || linkedPerson;

  const mine = Boolean(
    row.userObjectId === viewer.id ||
      (viewerEmail && rowEmail && rowEmail === viewerEmail),
  );

  const deskObj = row.desk && typeof row.desk === 'object' ? row.desk : null;
  const deskNumber = Number(
    deskObj?.deskNumber ?? row.deskNumber ?? (typeof row.desk === 'number' ? row.desk : 1),
  );
  const deskId = `D${deskNumber}`;
  const fallbackName = resolveGuestDisplayName(row.guestName, rowEmail);

  return {
    id: String(row.documentId),
    desk: deskNumber,
    deskId,
    deskNumber,
    date: String(row.date),
    startTime: String(row.startTime),
    endTime: String(row.endTime),
    bookedBy: profile?.name || fallbackName,
    avatarUrl: profile?.avatarUrl ?? null,
    personSlug: profile?.personSlug ?? null,
    mine,
  };
}

export default ({ strapi }: { strapi: Core.Strapi }) => {
  const reservations = () => strapi.db.query(LAB_DESK_RESERVATION_UID);
  const desksQuery = () => strapi.db.query(LAB_DESK_UID);

  const getJoinMeta = () => {
    const resMeta = strapi.db.metadata.get(LAB_DESK_RESERVATION_UID);
    const deskJoin = (resMeta?.attributes as any)?.desk?.joinTable;
    const personJoin = (resMeta?.attributes as any)?.person?.joinTable;
    return {
      reservationsTable: resMeta?.tableName || 'lab_desk_reservations',
      desksTable: strapi.db.metadata.get(LAB_DESK_UID)?.tableName || 'lab_desks',
      laboratoriesTable: strapi.db.metadata.get(LABORATORY_UID)?.tableName || 'laboratories',
      peopleTable: strapi.db.metadata.get(PERSON_UID)?.tableName || 'people',
      deskJoinTable: (deskJoin?.name as string) || 'lab_desk_reservations_desk_lnk',
      deskJoinResCol: (deskJoin?.joinColumn?.name as string) || 'lab_desk_reservation_id',
      deskJoinDeskCol: (deskJoin?.inverseJoinColumn?.name as string) || 'lab_desk_id',
      personJoinTable: (personJoin?.name as string) || 'lab_desk_reservations_person_lnk',
      personJoinResCol: (personJoin?.joinColumn?.name as string) || 'lab_desk_reservation_id',
      personJoinPersonCol: (personJoin?.inverseJoinColumn?.name as string) || 'person_id',
    };
  };

  const loadPublishedLabsByRoomKey = async (conn: any, laboratoriesTable: string) => {
    const labRows = await conn(laboratoriesTable)
      .whereNotNull('published_at')
      .orderBy('id', 'asc')
      .select('document_id', 'slug', 'title', 'room_number', 'locale', 'desk_reservations_enabled');

    const disabledInEnDocIds = new Set<string>();
    for (const lr of labRows) {
      if (
        (lr.locale || 'en') === 'en' &&
        (lr.desk_reservations_enabled === false || lr.desk_reservations_enabled === 0)
      ) {
        const dId = String(lr.document_id || '');
        if (dId) disabledInEnDocIds.add(dId);
      }
    }

    const map = new Map<
      string,
      { documentId: string; slug: string; title: string; roomNumber: string; locale: string }
    >();
    for (const lr of labRows) {
      if (lr.desk_reservations_enabled === false || lr.desk_reservations_enabled === 0) continue;
      const docId = String(lr.document_id || '');
      if (docId && disabledInEnDocIds.has(docId)) continue;
      const rKey = normalizeRoomKey(lr.room_number, docId);
      const loc = String(lr.locale || 'en');
      const existing = rKey ? map.get(rKey) : undefined;
      if (rKey && (!existing || (existing.locale !== 'en' && loc === 'en'))) {
        map.set(rKey, {
          documentId: docId,
          slug: String(lr.slug || ''),
          title: String(lr.title || ''),
          roomNumber: typeof lr.room_number === 'string' ? lr.room_number.trim() : '',
          locale: loc,
        });
      }
    }
    return map;
  };

  const buildLabPopulate = (withFullDirectory: boolean) =>
    withFullDirectory
      ? {
          coordinator: {
            where: { publishedAt: { $notNull: true } },
            populate: { portrait: true },
          },
          coCoordinator: {
            where: { publishedAt: { $notNull: true } },
            populate: { portrait: true },
          },
          researchers: {
            where: { publishedAt: { $notNull: true } },
            populate: { portrait: true },
          },
          teams: {
            where: { publishedAt: { $notNull: true } },
            populate: {
              members: {
                populate: {
                  person: {
                    where: { publishedAt: { $notNull: true } },
                    populate: { portrait: true },
                  },
                },
              },
            },
          },
        }
      : {
          coordinator: {
            where: { publishedAt: { $notNull: true } },
            select: ['id', 'documentId', 'email', 'firstName', 'lastName', 'fullName', 'slug'],
          },
          coCoordinator: {
            where: { publishedAt: { $notNull: true } },
            select: ['id', 'documentId', 'email', 'firstName', 'lastName', 'fullName', 'slug'],
          },
        };

  const findPublishedLab = async (slug: string, withFullDirectory = false) => {
    const populate = buildLabPopulate(withFullDirectory);
    const matches = await strapi.db.query(LABORATORY_UID).findMany({
      where: { slug, publishedAt: { $notNull: true } },
      populate,
      orderBy: { id: 'asc' },
    });
    if (!matches.length) return null;

    let chosen = matches.find((r: any) => (r.locale || 'en') === 'en') || matches[0];

    // If matched via a non-English localized slug, also consult canonical 'en' localization of the same documentId
    if ((chosen.locale || 'en') !== 'en' && chosen.documentId) {
      const enSibling = await strapi.db.query(LABORATORY_UID).findOne({
        where: {
          documentId: chosen.documentId,
          locale: 'en',
          publishedAt: { $notNull: true },
        },
        populate,
      });
      if (enSibling) {
        chosen = {
          ...enSibling,
          // Keep localized title/slug if caller explicitly requested the localized slug,
          // while ensuring canonical 'en' settings & directory relations remain authoritative!
          title: chosen.title || enSibling.title,
          slug: chosen.slug || enSibling.slug,
          deskReservationsEnabled:
            enSibling.deskReservationsEnabled === false
              ? false
              : chosen.deskReservationsEnabled,
        };
      }
    }

    return chosen;
  };

  const canViewerManageRoomKey = async (
    viewer: ViewerIdentity,
    targetRoomKey: string,
  ): Promise<boolean> => resolveCanManageRoomKey(strapi, viewer, targetRoomKey);

  return {
    async find(ctx: Context) {
      const viewer = getViewer(ctx);
      if (!viewer) return;

      const { laboratory, date, sig: clientSig } = ctx.query;
      if (!isFieldText(laboratory) || !isIsoDate(date)) {
        return fail(ctx, 400, 'Choose a laboratory and a valid date.');
      }

      const lab = await findPublishedLab(laboratory.trim());
      if (!lab) return fail(ctx, 404, 'Laboratory not found.');
      if (lab.deskReservationsEnabled === false) {
        return fail(ctx, 404, 'Desk reservations are not enabled for this laboratory.');
      }

      const roomKey = normalizeRoomKey(lab.roomNumber, lab.documentId);
      const desks = await ensureRoomDesks(strapi, {
        roomKey,
        laboratoryId: lab.id,
        laboratoryDocumentId: lab.documentId,
        defaultDeskCount: lab.defaultDeskCount,
      });

      const rawBookings = await reservations().findMany({
        where: {
          date,
          reservationStatus: 'active',
          desk: { roomKey },
        },
        populate: {
          desk: true,
          person: { populate: { portrait: true } },
        },
        orderBy: [{ startTime: 'asc' }, { id: 'asc' }],
      });

      const bookings = [...rawBookings].sort(
        (a: any, b: any) =>
          String(a.startTime).localeCompare(String(b.startTime)) ||
          Number(a.desk?.deskNumber || 0) - Number(b.desk?.deskNumber || 0) ||
          Number(a.id || 0) - Number(b.id || 0),
      );

      const viewerEmail = normalizeEmail(viewer.email);
      const personMap = await lookupPublishedPeopleByEmails(strapi, [
        viewerEmail,
        ...bookings.map((b: any) => b.userEmail),
      ]);

      const viewerProfile = viewerEmail ? personMap.get(viewerEmail) : undefined;
      const [canManageDesks, occupancyScope] = await Promise.all([
        resolveCanManageLab(strapi, viewer, lab, viewerProfile),
        resolveViewerOccupancyScope(strapi, viewer, viewerProfile),
      ]);
      const viewerPayload = {
        name: viewerProfile?.name || resolveGuestDisplayName(viewer.displayName, viewerEmail),
        email: viewerEmail || '',
        avatarUrl: viewerProfile?.avatarUrl ?? null,
        personSlug: viewerProfile?.personSlug ?? null,
        canManageDesks,
        canViewOccupancy: Boolean(canManageDesks || occupancyScope.allowed),
        isGlobalDeskAdmin: Boolean(occupancyScope.isGlobalAdmin),
      };

      const presentedReservations = bookings.map((b: any) =>
        presentReservation(b, viewer, personMap),
      );
      const room = presentRoomMetadata(lab, roomKey, desks);

      const {
        reservationsTable,
        desksTable,
        laboratoriesTable,
        peopleTable,
        deskJoinTable,
        deskJoinResCol,
        deskJoinDeskCol,
        personJoinTable,
        personJoinResCol,
        personJoinPersonCol,
      } = getJoinMeta();

      const otherRoomRows = await strapi.db
        .connection(`${reservationsTable} as r`)
        .innerJoin(`${deskJoinTable} as dl`, `dl.${deskJoinResCol}`, 'r.id')
        .innerJoin(`${desksTable} as d`, 'd.id', `dl.${deskJoinDeskCol}`)
        .where({ 'r.date': date, 'r.reservation_status': 'active' })
        .andWhere('d.room_key', '<>', roomKey)
        .andWhere((qb: any) => {
          qb.where('r.user_object_id', '=', viewer.id);
          if (viewerEmail) {
            qb.orWhereRaw('LOWER(TRIM(r.user_email)) = ?', [viewerEmail]);
          }
          if (viewerProfile?.documentId) {
            qb.orWhereExists(function (this: any) {
              this.select(1)
                .from(`${personJoinTable} as pl`)
                .innerJoin(`${peopleTable} as p`, 'p.id', `pl.${personJoinPersonCol}`)
                .whereRaw(`pl."${personJoinResCol}" = r.id`)
                .andWhere('p.document_id', '=', viewerProfile.documentId);
            });
          }
        })
        .orderBy('r.start_time', 'asc')
        .orderBy('r.id', 'asc')
        .select(
          'r.document_id as document_id',
          'r.date as date',
          'r.start_time as start_time',
          'r.end_time as end_time',
          'd.room_key as room_key',
          'd.desk_number as desk_number',
        );

      let myOtherReservations: Array<{
        id: string;
        roomKey: string;
        roomNumber: string;
        laboratorySlug: string;
        laboratoryTitle: string;
        desk: number;
        deskNumber: number;
        deskId: string;
        date: string;
        startTime: string;
        endTime: string;
      }> = [];

      if (otherRoomRows.length > 0) {
        const labByRoomKey = await loadPublishedLabsByRoomKey(
          strapi.db.connection,
          laboratoriesTable,
        );

        myOtherReservations = otherRoomRows.map((row: any) => {
          const rKey = String(row.room_key || '');
          const labInfo = labByRoomKey.get(rKey);
          const deskNumber = Number(row.desk_number || 1);
          const deskId = `D${deskNumber}`;
          return {
            id: String(row.document_id),
            roomKey: rKey,
            roomNumber: labInfo?.roomNumber || '',
            laboratorySlug: labInfo?.slug || '',
            laboratoryTitle: labInfo?.title || '',
            desk: deskNumber,
            deskNumber,
            deskId,
            date: String(row.date || date).slice(0, 10),
            startTime: String(row.start_time || '').slice(0, 5),
            endTime: String(row.end_time || '').slice(0, 5),
          };
        });
      }

      const sig = computeScheduleSignature({
        room,
        viewer: viewerPayload,
        desks,
        reservations: presentedReservations,
        myOtherReservations,
      });

      if (typeof clientSig === 'string' && clientSig.length > 0 && clientSig === sig) {
        ctx.body = { unchanged: true, date, sig };
        return;
      }

      ctx.body = {
        unchanged: false,
        date,
        sig,
        room,
        viewer: viewerPayload,
        desks,
        reservations: presentedReservations,
        myOtherReservations,
      };
    },

    async create(ctx: Context) {
      const viewer = getViewer(ctx);
      if (!viewer) return;

      const body = ctx.request.body;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return fail(ctx, 400, 'Invalid reservation payload.');
      }

      const { laboratory, date, deskId, desk, startTime, endTime, bookedBy, sendCalendarInvite } = body;
      if (!isFieldText(laboratory) || !isIsoDate(date)) {
        return fail(ctx, 400, 'Choose a laboratory and a valid date.');
      }
      if (bookedBy !== undefined && !isFieldText(bookedBy)) {
        return fail(ctx, 400, 'Provide a valid researcher name.');
      }

      const hasDeskId = deskId !== undefined && deskId !== null && deskId !== '';
      if (hasDeskId) {
        if (typeof deskId !== 'string' || !DESK_ID_LOOKUP.test(deskId.trim())) {
          return fail(ctx, 400, 'Choose a valid desk.');
        }
        if (desk !== undefined && desk !== null && (!Number.isInteger(desk) || desk < 1 || desk > 99)) {
          return fail(ctx, 400, 'Choose a valid desk number.');
        }
      } else if (!Number.isInteger(desk) || desk < 1 || desk > 99) {
        return fail(ctx, 400, 'Choose a valid desk.');
      }

      if (
        typeof startTime !== 'string' ||
        !CLOCK_TIME.test(startTime) ||
        typeof endTime !== 'string' ||
        !CLOCK_TIME.test(endTime) ||
        startTime < ROOM_OPENING_TIME ||
        endTime > ROOM_CLOSING_TIME ||
        endTime <= startTime
      ) {
        return fail(ctx, 400, `Choose a start and end time between ${ROOM_OPENING_TIME} and ${ROOM_CLOSING_TIME}.`);
      }

      const lab = await findPublishedLab(laboratory.trim());
      if (!lab) return fail(ctx, 404, 'Laboratory not found.');
      if (lab.deskReservationsEnabled === false) {
        return fail(ctx, 404, 'Desk reservations are not enabled for this laboratory.');
      }

      const laboratoryDocumentId = String(lab.documentId);
      const roomKey = normalizeRoomKey(lab.roomNumber, laboratoryDocumentId);
      const roomDesks = await ensureRoomDesks(strapi, {
        roomKey,
        laboratoryId: lab.id,
        laboratoryDocumentId,
        defaultDeskCount: lab.defaultDeskCount,
      });

      const normalizedDeskId = hasDeskId ? String(deskId).trim().toUpperCase() : '';
      const targetDesk = hasDeskId
        ? roomDesks.find((d) => d.deskId.toUpperCase() === normalizedDeskId)
        : roomDesks.find((d) => d.deskNumber === desk);

      if (!targetDesk) {
        return fail(ctx, 400, 'Choose a valid desk in this room.');
      }
      if (hasDeskId && desk !== undefined && desk !== null && targetDesk.deskNumber !== desk) {
        return fail(ctx, 400, 'Desk ID and desk number do not match.');
      }
      if (targetDesk.deskStatus !== 'active') {
        return fail(ctx, 409, `Desk ${targetDesk.label} is currently unavailable (${targetDesk.deskStatus}).`);
      }

      const viewerEmail = normalizeEmail(viewer.email);
      const personMap = await lookupPublishedPeopleByEmails(strapi, [viewerEmail]);
      const matchedPerson = viewerEmail ? personMap.get(viewerEmail) : undefined;

      const explicitBookedBy = isFieldText(bookedBy) ? bookedBy.trim() : '';
      const resolvedDisplayName =
        matchedPerson?.name ||
        resolveGuestDisplayName(
          !isGenericPlaceholderName(explicitBookedBy) ? explicitBookedBy : viewer.displayName,
          viewerEmail,
          '',
        );

      if (!isFieldText(resolvedDisplayName)) {
        return fail(ctx, 400, 'Provide a valid researcher name.');
      }

      const {
        reservationsTable,
        desksTable,
        laboratoriesTable,
        peopleTable,
        deskJoinTable,
        deskJoinResCol,
        deskJoinDeskCol,
        personJoinTable,
        personJoinResCol,
        personJoinPersonCol,
      } = getJoinMeta();

      const userLockActor = matchedPerson?.documentId
        ? `person:${matchedPerson.documentId}`
        : viewerEmail
        ? `email:${viewerEmail}`
        : `sub:${viewer.id}`;

      const calendarInviteMode = resolveCalendarInviteMode(lab);
      const wantCalendarInvite =
        (calendarInviteMode === 'mandatory' ||
          (sendCalendarInvite === true && calendarInviteMode !== 'disabled')) &&
        Boolean(viewerEmail);

      let createdBooking: any = null;
      let createdDeskLabel = targetDesk.label || `D${targetDesk.deskNumber}`;

      await strapi.db.transaction(async ({ trx }) => {
        // Strict global lock hierarchy (USER_DATE -> shared ROOM_LAYOUT -> exclusive ROOM_DATE)
        // serializes same-user cross-room bookings, coordinates cleanly with updateLayout, and prevents deadlocks.
        await acquireRoomLock(
          strapi,
          trx,
          `${userLockActor}:${date}`,
          laboratoryDocumentId,
          { namespace: LOCK_NS_USER_DATE },
        );
        if (strapi.db.dialect.client === 'postgres') {
          await acquireRoomLock(strapi, trx, roomKey, laboratoryDocumentId, {
            namespace: LOCK_NS_ROOM_LAYOUT,
            shared: true,
          });
          await acquireRoomLock(strapi, trx, `${roomKey}:${date}`, laboratoryDocumentId, {
            namespace: LOCK_NS_ROOM_DATE,
          });
        }

        const publishedLabRows = await trx(laboratoriesTable)
          .where({ document_id: laboratoryDocumentId })
          .whereNotNull('published_at')
          .orderBy('id', 'asc')
          .select('id', 'locale', 'desk_reservations_enabled');

        const publishedLabRow =
          publishedLabRows.find((r: any) => (r.locale || 'en') === 'en') || publishedLabRows[0];

        if (
          !publishedLabRow ||
          publishedLabRow.desk_reservations_enabled === false ||
          publishedLabRow.desk_reservations_enabled === 0
        ) {
          return fail(ctx, 404, 'Laboratory not found.');
        }

        const freshDesk = await trx(desksTable)
          .where({ room_key: roomKey, desk_number: targetDesk.deskNumber })
          .first('id', 'desk_number', 'label', 'desk_status');

        if (!freshDesk) {
          return fail(ctx, 400, 'Choose a valid desk in this room.');
        }
        if (freshDesk.desk_status && freshDesk.desk_status !== 'active') {
          return fail(
            ctx,
            409,
            `Desk ${freshDesk.label || `D${freshDesk.desk_number}`} is currently unavailable (${freshDesk.desk_status}).`,
          );
        }

        // 1. Target desk overlap guard in this physical room (via foreign-key link to freshDesk.id)
        const overlap = await trx(`${reservationsTable} as r`)
          .innerJoin(`${deskJoinTable} as dl`, `dl.${deskJoinResCol}`, 'r.id')
          .where(`dl.${deskJoinDeskCol}`, freshDesk.id)
          .andWhere('r.date', date)
          .andWhere('r.reservation_status', 'active')
          .andWhere('r.start_time', '<', endTime)
          .andWhere('r.end_time', '>', startTime)
          .first('r.id');

        if (overlap) {
          return fail(ctx, 409, 'This desk is already booked during the selected time.');
        }

        // 2. Person-level overlap guard across ALL rooms and desks on this date
        const viewerConflicts = await trx(`${reservationsTable} as r`)
          .innerJoin(`${deskJoinTable} as dl`, `dl.${deskJoinResCol}`, 'r.id')
          .innerJoin(`${desksTable} as d`, 'd.id', `dl.${deskJoinDeskCol}`)
          .where({
            'r.date': date,
            'r.reservation_status': 'active',
          })
          .andWhere('r.start_time', '<', endTime)
          .andWhere('r.end_time', '>', startTime)
          .andWhere((qb: any) => {
            qb.where('r.user_object_id', '=', viewer.id);
            if (viewerEmail) {
              qb.orWhereRaw('LOWER(TRIM(r.user_email)) = ?', [viewerEmail]);
            }
            if (matchedPerson?.documentId) {
              qb.orWhereExists(function (this: any) {
                this.select(1)
                  .from(`${personJoinTable} as pl`)
                  .innerJoin(`${peopleTable} as p`, 'p.id', `pl.${personJoinPersonCol}`)
                  .whereRaw(`pl."${personJoinResCol}" = r.id`)
                  .andWhere('p.document_id', '=', matchedPerson.documentId);
              });
            }
          })
          .orderBy('r.start_time', 'asc')
          .orderBy('r.id', 'asc')
          .select(
            'r.id as id',
            'r.start_time as start_time',
            'r.end_time as end_time',
            'd.room_key as room_key',
            'd.desk_number as desk_number',
          );

        if (viewerConflicts.length > 0) {
          const hasCrossRoomConflict = viewerConflicts.some((c: any) => c.room_key !== roomKey);
          const labByRoomKey = hasCrossRoomConflict
            ? await loadPublishedLabsByRoomKey(trx, laboratoriesTable)
            : new Map();

          const formattedDescriptions = viewerConflicts.map((c: any) => {
            const conflictDesk = `D${Number(c.desk_number || 1)}`;
            const conflictStart = String(c.start_time || '').slice(0, 5);
            const conflictEnd = String(c.end_time || '').slice(0, 5);
            if (c.room_key === roomKey) {
              return `in this room on Desk ${conflictDesk} (${conflictStart}–${conflictEnd})`;
            }
            const conflictLab = labByRoomKey.get(String(c.room_key || ''));
            const conflictRoomNum = String(conflictLab?.roomNumber || '').trim();
            const conflictLabTitle = String(conflictLab?.title || '').trim();
            const whereLabel = conflictRoomNum
              ? `Room ${conflictRoomNum}${conflictLabTitle ? ` (${conflictLabTitle})` : ''}`
              : conflictLabTitle || 'another room';
            return `in ${whereLabel} on Desk ${conflictDesk} (${conflictStart}–${conflictEnd})`;
          });

          return fail(
            ctx,
            409,
            `You already have an overlapping reservation ${formattedDescriptions.join('; ')}.`,
          );
        }

        // Normalized insert: link `desk` and `person` FKs; keep `guestName` NULL whenever `person` exists!
        const booking = await reservations().create({
          data: {
            desk: freshDesk.id,
            person: matchedPerson?.id || null,
            date,
            startTime,
            endTime,
            userEmail: viewerEmail || null,
            userObjectId: viewer.id,
            guestName: matchedPerson ? null : resolvedDisplayName,
            reservationStatus: 'active',
          },
        });

        createdBooking = booking;
        createdDeskLabel = freshDesk.label || `D${freshDesk.desk_number}`;

        ctx.status = 201;
        ctx.body = {
          reservation: presentReservation(
            {
              ...booking,
              desk: { deskNumber: freshDesk.desk_number },
            },
            viewer,
            personMap,
          ),
        };
      });

      if (ctx.status === 201 && createdBooking && wantCalendarInvite) {
        let inviteSent = false;
        try {
          inviteSent = await sendDeskCalendarInviteEmail(
            strapi,
            {
              reservationDocumentId: String(createdBooking.documentId),
              laboratoryTitle: String(lab.title || ''),
              roomNumber: lab.roomNumber,
              deskLabel: createdDeskLabel,
              date,
              startTime,
              endTime,
              attendeeEmail: viewerEmail,
              attendeeName: matchedPerson?.name || resolvedDisplayName,
              laboratorySlug: String(lab.slug || ''),
            },
            'REQUEST',
          );
          if (inviteSent) {
            await reservations().update({
              where: { id: createdBooking.id },
              data: { calendarInviteSent: true },
            });
          }
        } catch (err) {
          strapi.log?.warn?.('Could not send desk reservation calendar invite', err);
        }
        if (ctx.body && typeof ctx.body === 'object') {
          (ctx.body as Record<string, unknown>).calendarInviteSent = inviteSent;
        }
      }
    },

    async cancel(ctx: Context) {
      const viewer = getViewer(ctx);
      if (!viewer) return;

      const { id } = ctx.params;
      if (!isFieldText(id)) return fail(ctx, 400, 'Choose a valid reservation.');

      const booking = await reservations().findOne({
        where: { documentId: id, reservationStatus: 'active' },
        populate: { desk: true, person: true },
      });
      if (!booking) return fail(ctx, 404, 'Reservation not found.');

      const viewerEmail = normalizeEmail(viewer.email);
      const bookingEmail = normalizeEmail(booking.userEmail || booking.person?.email);
      const isOwner =
        booking.userObjectId === viewer.id ||
        Boolean(viewerEmail && bookingEmail && bookingEmail === viewerEmail);

      if (!isOwner) {
        const bookingRoomKey = String(booking.desk?.roomKey || '');
        const isManager = await canViewerManageRoomKey(viewer, bookingRoomKey);
        if (!isManager) {
          return fail(ctx, 404, 'Reservation not found.');
        }
      }

      const updated = await reservations().updateMany({
        where: { id: booking.id, reservationStatus: 'active' },
        data: {
          reservationStatus: 'cancelled',
        },
      });
      if (!updated?.count) {
        return fail(ctx, 404, 'Reservation not found.');
      }

      if (booking.calendarInviteSent === true && bookingEmail) {
        try {
          const bookingRoomKey = String(booking.desk?.roomKey || '');
          const candidateLabs = bookingRoomKey
            ? await strapi.db.query(LABORATORY_UID).findMany({
                where: { publishedAt: { $notNull: true } },
                select: [
                  'id',
                  'documentId',
                  'slug',
                  'title',
                  'roomNumber',
                  'locale',
                ],
                orderBy: [{ id: 'asc' }],
              })
            : [];
          const matchingRoomLabs = candidateLabs.filter(
            (l: any) =>
              normalizeRoomKey(l.roomNumber, String(l.documentId || '')) === bookingRoomKey,
          );
          const matchedLab =
            matchingRoomLabs.find((l: any) => (l.locale || 'en') === 'en') ||
            matchingRoomLabs[0] ||
            null;
          const deskNum = Number(booking.desk?.deskNumber || 1);
          const deskLabel = String(booking.desk?.label || `D${deskNum}`);
          let fallbackPersonName = '';
          if (!booking.person && bookingEmail) {
            const pMap = await lookupPublishedPeopleByEmails(strapi, [bookingEmail]);
            fallbackPersonName = pMap.get(bookingEmail)?.name || '';
          }
          const attendeeName =
            (booking.person && formatPersonRecord(booking.person).name) ||
            fallbackPersonName ||
            resolveGuestDisplayName(booking.guestName, bookingEmail, bookingEmail);

          await sendDeskCalendarInviteEmail(
            strapi,
            {
              reservationDocumentId: String(booking.documentId),
              laboratoryTitle: String(matchedLab?.title || bookingRoomKey || 'AIRi Laboratory'),
              roomNumber: matchedLab?.roomNumber ?? null,
              deskLabel,
              date: String(booking.date),
              startTime: String(booking.startTime || '').slice(0, 5),
              endTime: String(booking.endTime || '').slice(0, 5),
              attendeeEmail: bookingEmail,
              attendeeName,
              laboratorySlug: matchedLab?.slug ?? null,
            },
            'CANCEL',
          );
        } catch (err) {
          strapi.log?.warn?.('Could not send desk cancellation calendar notice', err);
        }
      }

      ctx.status = 204;
    },

    async updateLayout(ctx: Context) {
      const viewer = getViewer(ctx);
      if (!viewer) return;

      const body = ctx.request.body;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return fail(ctx, 400, 'Invalid room layout payload.');
      }

      const { laboratory, desks: rawDesks } = body;
      if (!isFieldText(laboratory)) {
        return fail(ctx, 400, 'Choose a valid laboratory.');
      }

      const lab = await findPublishedLab(laboratory.trim());
      if (!lab) return fail(ctx, 404, 'Laboratory not found.');
      if (lab.deskReservationsEnabled === false) {
        return fail(ctx, 404, 'Desk reservations are not enabled for this laboratory.');
      }

      if (!(await resolveCanManageLab(strapi, viewer, lab))) {
        return fail(ctx, 403, 'You do not have permission to edit the desk layout for this room.');
      }

      const validation = validateRoomDesks(rawDesks);
      if (!validation.ok) {
        return fail(ctx, 400, (validation as { ok: false; message: string }).message);
      }

      const validatedDesks = validation.desks;
      const rawEntrance =
        body.room && typeof body.room === 'object' && !Array.isArray(body.room) && body.room.entrance !== undefined
          ? body.room.entrance
          : body.entrance;

      let finalEntrance: RoomEntranceSpec;
      if (rawEntrance !== undefined && rawEntrance !== null) {
        const entranceCheck = validateRoomEntrance(rawEntrance, validatedDesks);
        if (!entranceCheck.ok) {
          return fail(ctx, 400, (entranceCheck as { ok: false; message: string }).message);
        }
        finalEntrance = entranceCheck.entrance;
      } else {
        finalEntrance = resolveRoomEntrance(lab, validatedDesks);
      }

      const newDeskNumbers = validatedDesks.map((d) => d.deskNumber);
      const newDeskNumberSet = new Set(newDeskNumbers);
      const laboratoryDocumentId = String(lab.documentId);
      const roomKey = normalizeRoomKey(lab.roomNumber, laboratoryDocumentId);

      const {
        reservationsTable,
        desksTable,
        laboratoriesTable,
        deskJoinTable,
        deskJoinResCol,
        deskJoinDeskCol,
      } = getJoinMeta();

      await strapi.db.transaction(async ({ trx }) => {
        await acquireRoomLock(strapi, trx, roomKey, laboratoryDocumentId, {
          namespace: LOCK_NS_ROOM_LAYOUT,
        });

        const blockingBooking = await trx(`${reservationsTable} as r`)
          .innerJoin(`${deskJoinTable} as dl`, `dl.${deskJoinResCol}`, 'r.id')
          .innerJoin(`${desksTable} as d`, 'd.id', `dl.${deskJoinDeskCol}`)
          .where({ 'd.room_key': roomKey, 'r.reservation_status': 'active' })
          .whereNotIn('d.desk_number', newDeskNumbers)
          .orderBy('d.desk_number', 'asc')
          .first('d.desk_number as desk_number');

        if (blockingBooking) {
          return fail(
            ctx,
            409,
            `Desk D${blockingBooking.desk_number} has active or historical reservations. Cancel them first or mark the desk as Disabled or Maintenance to preserve reservation history.`,
          );
        }

        const existingRows = await desksQuery().findMany({
          where: { roomKey },
          orderBy: [{ id: 'asc' }],
        });

        const existingByDeskNumber = new Map<number, any>();
        const duplicateRowIds: number[] = [];
        for (const row of existingRows) {
          const num = Number(row.deskNumber);
          if (!existingByDeskNumber.has(num)) {
            existingByDeskNumber.set(num, row);
          } else {
            duplicateRowIds.push(row.id);
          }
        }

        for (const desk of validatedDesks) {
          const existing = existingByDeskNumber.get(desk.deskNumber);
          const payload = {
            roomKey,
            laboratory: lab.id || null,
            deskNumber: desk.deskNumber,
            label: desk.label,
            colStart: desk.colStart,
            colSpan: desk.colSpan,
            rowStart: desk.rowStart,
            rowSpan: desk.rowSpan,
            orientation: desk.orientation,
            deskStatus: desk.deskStatus,
            notes: desk.notes,
          };
          if (existing) {
            await desksQuery().update({
              where: { id: existing.id },
              data: payload,
            });
          } else {
            await desksQuery().create({ data: payload });
          }
        }

        const removedDeskRowIds: number[] = [];
        for (const row of existingRows) {
          if (!newDeskNumberSet.has(Number(row.deskNumber))) {
            removedDeskRowIds.push(row.id);
          }
        }
        removedDeskRowIds.push(...duplicateRowIds);

        if (removedDeskRowIds.length > 0) {
          // Clean up any cancelled reservation rows attached to removed desks before deleting the desk row
          const cancelledLinks = await trx(deskJoinTable)
            .whereIn(deskJoinDeskCol, removedDeskRowIds)
            .select(`${deskJoinResCol} as res_id`);
          const cancelledResIds = cancelledLinks.map((l: any) => Number(l.res_id)).filter(Boolean);
          if (cancelledResIds.length > 0) {
            await trx(reservationsTable)
              .whereIn('id', cancelledResIds)
              .andWhere('reservation_status', '=', 'cancelled')
              .del();
          }
          for (const delId of removedDeskRowIds) {
            await desksQuery().delete({ where: { id: delId } });
          }
        }

        // Enforce strictly 1 canonical fixed-size entrance (colStart, rowStart) & desk count per physical roomKey
        const matchingLabRows = await trx(laboratoriesTable).select(
          'id',
          'document_id',
          'room_number',
        );
        const targetRowIds: number[] = [];
        for (const lRow of matchingLabRows) {
          const rowDocId = String(lRow.document_id || '');
          const rowRoomKey = normalizeRoomKey(lRow.room_number, rowDocId);
          if (rowDocId === laboratoryDocumentId || rowRoomKey === roomKey) {
            targetRowIds.push(lRow.id);
          }
        }

        const labUpdateCols = {
          default_desk_count: validatedDesks.length,
          entrance_col_start: finalEntrance.colStart,
          entrance_row_start: finalEntrance.rowStart,
        };

        if (targetRowIds.length > 0) {
          await trx(laboratoriesTable).whereIn('id', targetRowIds).update(labUpdateCols);
        } else {
          await trx(laboratoriesTable)
            .where({ document_id: laboratoryDocumentId })
            .update(labUpdateCols);
        }

        const updatedRows = await desksQuery().findMany({
          where: { roomKey },
          orderBy: [{ deskNumber: 'asc' }, { id: 'asc' }],
        });
        const serializedDesks = updatedRows.map(serializeLabDesk);
        const updatedLabSnapshot = {
          ...lab,
          entranceColStart: finalEntrance.colStart,
          entranceRowStart: finalEntrance.rowStart,
        };

        ctx.status = 200;
        ctx.body = {
          desks: serializedDesks,
          room: presentRoomMetadata(updatedLabSnapshot, roomKey, serializedDesks),
        };
      });
    },

    async analytics(ctx: Context) {
      const viewer = getViewer(ctx);
      if (!viewer) return;

      const { laboratory, startDate, endDate, windowHours: rawWindowHours, personKey } = ctx.query;
      if (!isFieldText(laboratory) || !isIsoDate(startDate) || !isIsoDate(endDate)) {
        return fail(ctx, 400, 'Choose a laboratory and a valid startDate and endDate (YYYY-MM-DD).');
      }
      if (startDate > endDate) {
        return fail(ctx, 400, 'startDate must be on or before endDate.');
      }

      const spanDays = Math.round(
        (Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86_400_000,
      );
      if (spanDays > MAX_ANALYTICS_RANGE_DAYS) {
        return fail(ctx, 400, `Analytics date span cannot exceed ${MAX_ANALYTICS_RANGE_DAYS} days.`);
      }

      const windowHours = rawWindowHours === undefined || rawWindowHours === ''
        ? 6
        : Number(rawWindowHours);
      if (
        !Number.isFinite(windowHours) ||
        windowHours < 1 ||
        windowHours > 12 ||
        Math.abs(windowHours * 2 - Math.round(windowHours * 2)) > 1e-9
      ) {
        return fail(ctx, 400, 'windowHours must be between 1 and 12 in 0.5-hour steps.');
      }

      const lab = await findPublishedLab(laboratory.trim(), true);
      if (!lab) return fail(ctx, 404, 'Laboratory not found.');
      if (lab.deskReservationsEnabled === false) {
        return fail(ctx, 404, 'Desk reservations are not enabled for this laboratory.');
      }

      const roomKey = normalizeRoomKey(lab.roomNumber, lab.documentId);
      const desks = await ensureRoomDesks(strapi, {
        roomKey,
        laboratoryId: lab.id,
        laboratoryDocumentId: lab.documentId,
        defaultDeskCount: lab.defaultDeskCount,
      });

      const rawBookings = await reservations().findMany({
        where: {
          reservationStatus: 'active',
          date: { $gte: startDate, $lte: endDate },
          desk: { roomKey },
        },
        populate: {
          desk: true,
          person: { populate: { portrait: true } },
        },
        orderBy: [{ date: 'asc' }, { startTime: 'asc' }, { id: 'asc' }],
      });

      const bookings = [...rawBookings].sort(
        (a: any, b: any) =>
          String(a.date).localeCompare(String(b.date)) ||
          String(a.startTime).localeCompare(String(b.startTime)) ||
          Number(a.desk?.deskNumber || 0) - Number(b.desk?.deskNumber || 0) ||
          Number(a.id || 0) - Number(b.id || 0),
      );

      const labEmails: unknown[] = [
        lab.coordinator?.email,
        lab.coCoordinator?.email,
        ...(Array.isArray(lab.researchers) ? lab.researchers.map((r: any) => r?.email) : []),
      ];
      if (Array.isArray(lab.teams)) {
        for (const team of lab.teams) {
          if (Array.isArray(team?.members)) {
            for (const member of team.members) {
              if (member?.person?.email) labEmails.push(member.person.email);
            }
          }
        }
      }

      const personMap = await lookupPublishedPeopleByEmails(strapi, [
        viewer.email,
        ...labEmails,
        ...bookings.map((b: any) => b.userEmail),
      ]);

      const viewerProfile = viewer.email ? personMap.get(viewer.email) : undefined;
      const canManageDesks = await resolveCanManageLab(strapi, viewer, lab, viewerProfile);

      const analyticsData = computeRoomAnalytics({
        startDate,
        endDate,
        windowHours,
        requestedPersonKey: typeof personKey === 'string' ? personKey : undefined,
        viewer,
        canManageDesks,
        lab,
        desks,
        bookings,
        personMap,
      });

      const scopedBookings = canManageDesks
        ? bookings
        : bookings.filter((b: any) => {
            const rowEmail = normalizeEmail(b.userEmail);
            return (
              b.userObjectId === viewer.id ||
              (viewer.email && rowEmail && rowEmail === viewer.email)
            );
          });

      ctx.body = {
        ...analyticsData,
        viewer: {
          name: viewerProfile?.name || resolveGuestDisplayName(viewer.displayName, viewer.email),
          avatarUrl: viewerProfile?.avatarUrl ?? null,
          personSlug: viewerProfile?.personSlug ?? null,
          canManageDesks,
          isDeskAdmin: canManageDesks,
        },
        room: presentRoomMetadata(lab, roomKey, desks),
        reservations: scopedBookings.map((b: any) => presentReservation(b, viewer, personMap)),
      };
    },

    async colleagueSearch(ctx: Context) {
      const viewer = getViewer(ctx);
      if (!viewer) return;

      const {
        laboratory,
        q,
        startDate: rawStart,
        endDate: rawEnd,
        personKey,
      } = ctx.query;

      let targetLab: any = null;
      let targetRoomKey: string | undefined;
      if (typeof laboratory === 'string' && laboratory.trim()) {
        if (!isFieldText(laboratory)) {
          return fail(ctx, 400, 'Choose a valid laboratory.');
        }
        targetLab = await findPublishedLab(laboratory.trim());
        if (!targetLab || targetLab.deskReservationsEnabled === false) {
          return fail(ctx, 404, 'Laboratory not found.');
        }
        targetRoomKey = normalizeRoomKey(
          targetLab.roomNumber,
          String(targetLab.documentId),
        );
      }

      const { date: todayIso } = bucharestNowParts();
      const defaultEnd = new Date(`${todayIso}T00:00:00Z`);
      defaultEnd.setUTCDate(defaultEnd.getUTCDate() + 6);
      const defaultEndIso = defaultEnd.toISOString().slice(0, 10);

      const startDate =
        typeof rawStart === 'string' && rawStart.trim() ? rawStart.trim() : todayIso;
      const endDate =
        typeof rawEnd === 'string' && rawEnd.trim() ? rawEnd.trim() : defaultEndIso;

      if (!isIsoDate(startDate) || !isIsoDate(endDate)) {
        return fail(ctx, 400, 'Choose a valid startDate and endDate (YYYY-MM-DD).');
      }
      if (startDate > endDate) {
        return fail(ctx, 400, 'startDate must be on or before endDate.');
      }

      const spanDays = Math.round(
        (Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86_400_000,
      );
      if (spanDays > MAX_ANALYTICS_RANGE_DAYS) {
        return fail(ctx, 400, `Search date span cannot exceed ${MAX_ANALYTICS_RANGE_DAYS} days.`);
      }

      const result = await searchColleagueSchedule(strapi, {
        query: typeof q === 'string' ? q : '',
        startDate,
        endDate,
        requestedPersonKey: typeof personKey === 'string' ? personKey : '',
        targetRoomKey,
        targetLab,
        viewer,
      });

      ctx.body = result;
    },

    async occupancy(ctx: Context) {
      const viewer = getViewer(ctx);
      if (!viewer) return;

      const outcome = await computeMultiLabOccupancy(
        strapi,
        viewer,
        (ctx.query || {}) as Record<string, unknown>,
      );
      if (!outcome.ok) {
        const failure = outcome as { ok: false; status: number; message: string };
        return fail(ctx, failure.status, failure.message);
      }
      ctx.body = outcome.payload;
    },
  };
};
