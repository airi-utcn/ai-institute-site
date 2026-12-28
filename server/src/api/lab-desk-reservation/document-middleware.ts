import type { Core } from '@strapi/strapi';
import { errors } from '@strapi/utils';
import { normalizeEmail } from './services/people';
import { normalizeRoomKey } from './services/room-layout';

export const LAB_DESK_RESERVATION_UID = 'api::lab-desk-reservation.lab-desk-reservation';
export const LAB_DESK_UID = 'api::lab-desk.lab-desk';
export const LAB_DESK_ROLE_UID = 'api::lab-desk-role.lab-desk-role';
const PERSON_UID = 'api::person.person';
const LABORATORY_UID = 'api::laboratory.laboratory';

async function resyncPublishedPersonReservationLinks(
  strapi: Core.Strapi,
  documentId?: string,
) {
  if (!documentId || !strapi.db?.connection) return;
  try {
    const publishedPeople = await strapi.db.query(PERSON_UID).findMany({
      where: { documentId, publishedAt: { $notNull: true } },
      select: ['id', 'email', 'locale'],
      orderBy: { id: 'asc' },
    });
    const chosen =
      publishedPeople.find((p: any) => (p.locale || 'en') === 'en') || publishedPeople[0];
    const email = normalizeEmail(chosen?.email);
    if (!chosen?.id || !email) return;

    const resMeta = strapi.db.metadata.get(LAB_DESK_RESERVATION_UID);
    const reservationsTable = resMeta?.tableName || 'lab_desk_reservations';
    const personJoin = (resMeta?.attributes as any)?.person?.joinTable;
    const personJoinTable = personJoin?.name || 'lab_desk_reservations_person_lnk';
    const personJoinResCol = personJoin?.joinColumn?.name || 'lab_desk_reservation_id';
    const personJoinPersonCol = personJoin?.inverseJoinColumn?.name || 'person_id';

    const knex = strapi.db.connection;
    const matchingRes = await knex(reservationsTable)
      .whereRaw('LOWER(TRIM(user_email)) = ?', [email])
      .whereNotExists(function (this: any) {
        this.select(1)
          .from(personJoinTable)
          .whereRaw(`"${personJoinTable}"."${personJoinResCol}" = "${reservationsTable}"."id"`)
          .andWhere(`${personJoinTable}.${personJoinPersonCol}`, '=', chosen.id);
      })
      .select('id');

    for (const row of matchingRes) {
      await knex(personJoinTable)
        .insert({
          [personJoinResCol]: row.id,
          [personJoinPersonCol]: chosen.id,
        })
        .catch(() => {});
    }
  } catch (err) {
    strapi.log?.warn?.('Could not resync reservation person FK after Person publish', err);
  }
}

async function resyncPublishedLaboratoryDeskLinks(
  strapi: Core.Strapi,
  documentId?: string,
) {
  if (!documentId || !strapi.db?.connection) return;
  try {
    const publishedLabs = await strapi.db.query(LABORATORY_UID).findMany({
      where: { documentId, publishedAt: { $notNull: true } },
      select: ['id', 'documentId', 'roomNumber', 'locale'],
      orderBy: { id: 'asc' },
    });
    const chosen =
      publishedLabs.find((l: any) => (l.locale || 'en') === 'en') || publishedLabs[0];
    if (!chosen?.id) return;
    const roomKey = normalizeRoomKey(chosen.roomNumber, String(chosen.documentId || documentId));
    if (!roomKey) return;

    const deskMeta = strapi.db.metadata.get(LAB_DESK_UID);
    const desksTable = deskMeta?.tableName || 'lab_desks';
    const labJoin = (deskMeta?.attributes as any)?.laboratory?.joinTable;
    const labJoinTable = labJoin?.name || 'lab_desks_laboratory_lnk';
    const labJoinDeskCol = labJoin?.joinColumn?.name || 'lab_desk_id';
    const labJoinLabCol = labJoin?.inverseJoinColumn?.name || 'laboratory_id';

    const knex = strapi.db.connection;
    const unlinkedDesks = await knex(desksTable)
      .where({ room_key: roomKey })
      .whereNotExists(function (this: any) {
        this.select(1)
          .from(labJoinTable)
          .whereRaw(`"${labJoinTable}"."${labJoinDeskCol}" = "${desksTable}"."id"`);
      })
      .select('id');

    for (const d of unlinkedDesks) {
      await knex(labJoinTable)
        .insert({
          [labJoinDeskCol]: d.id,
          [labJoinLabCol]: chosen.id,
        })
        .catch(() => {});
    }
  } catch (err) {
    strapi.log?.warn?.('Could not resync desk laboratory FK after Laboratory publish', err);
  }
}

export function registerLabDeskReservationAccess(strapi: Core.Strapi) {
  strapi.documents.use(async (ctx: any, next: any) => {
    if (
      ctx.uid === LAB_DESK_RESERVATION_UID ||
      ctx.uid === LAB_DESK_UID ||
      ctx.uid === LAB_DESK_ROLE_UID
    ) {
      const requestCtx = (strapi as any).requestContext?.get?.();
      // Strapi Admin Content Manager requests run with route.info.type === 'admin'.
      // Block public content-api routes and unauthenticated direct strapi.documents calls
      // so reservations, room layouts, and role assignments stay protected.
      if (requestCtx?.state?.route?.info?.type !== 'admin') {
        throw new errors.ForbiddenError('Manage desk reservations on the AIRi website.');
      }

      if (
        ctx.uid === LAB_DESK_ROLE_UID &&
        (ctx.action === 'create' || ctx.action === 'update') &&
        ctx.params &&
        typeof (ctx.params as any).data === 'object' &&
        (ctx.params as any).data !== null
      ) {
        const data = (ctx.params as any).data;
        if ('userEmail' in data) {
          const cleaned =
            typeof data.userEmail === 'string' ? data.userEmail.trim().toLowerCase() : '';
          data.userEmail = cleaned || null;
        }
      }

      return next();
    }

    const result = await next();

    if (
      (ctx.uid === PERSON_UID || ctx.uid === LABORATORY_UID) &&
      (ctx.action === 'publish' || ctx.action === 'create' || ctx.action === 'update')
    ) {
      const docId =
        String(ctx.params?.documentId || (result as any)?.documentId || '').trim();
      if (docId) {
        if (ctx.uid === PERSON_UID) {
          await resyncPublishedPersonReservationLinks(strapi, docId);
        } else {
          await resyncPublishedLaboratoryDeskLinks(strapi, docId);
        }
      }
    }

    return result;
  });
}
