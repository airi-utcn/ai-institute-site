import type { Core } from '@strapi/strapi';
import {
  LAB_DESK_RESERVATION_UID,
  LAB_DESK_ROLE_UID,
  LAB_DESK_UID,
} from '../document-middleware';
import {
  formatDisplayNameFromEmail,
  isGenericPlaceholderName,
  normalizeEmail,
} from './people';
import {
  ENTRANCE_COL_SPAN,
  ENTRANCE_ROW_SPAN,
  ROOM_GRID_COLS,
  ROOM_GRID_ROWS,
  normalizeRoomKey,
} from './room-layout';

const LABORATORY_UID = 'api::laboratory.laboratory';
const PERSON_UID = 'api::person.person';

async function syncNormalizedContentManagerSettings(strapi: Core.Strapi): Promise<void> {
  try {
    const configs: Array<{
      uid: string;
      mainField: string;
      defaultSortBy: string;
      defaultSortOrder: 'ASC' | 'DESC';
      listColumns: string[];
      relationMainFields?: Record<string, string>;
    }> = [
      {
        uid: LAB_DESK_RESERVATION_UID,
        mainField: 'date',
        defaultSortBy: 'date',
        defaultSortOrder: 'DESC',
        listColumns: [
          'id',
          'date',
          'startTime',
          'endTime',
          'reservationStatus',
          'desk',
          'person',
          'guestName',
        ],
        relationMainFields: { desk: 'label', person: 'fullName' },
      },
      {
        uid: LAB_DESK_UID,
        mainField: 'label',
        defaultSortBy: 'roomKey',
        defaultSortOrder: 'ASC',
        listColumns: ['id', 'roomKey', 'label', 'deskNumber', 'deskStatus', 'laboratory'],
        relationMainFields: { laboratory: 'title' },
      },
      {
        uid: LAB_DESK_ROLE_UID,
        mainField: 'role',
        defaultSortBy: 'id',
        defaultSortOrder: 'ASC',
        listColumns: ['id', 'person', 'role', 'allLaboratories', 'laboratories', 'userEmail'],
        relationMainFields: { person: 'fullName', laboratories: 'title' },
      },
    ];

    for (const cfg of configs) {
      const storeKey = `plugin_content_manager_configuration_content_types::${cfg.uid}`;
      const setting = await strapi.db
        .query('strapi::core-store')
        .findOne({ where: { key: storeKey } });
      if (!setting?.value) continue;

      const parsed = typeof setting.value === 'string' ? JSON.parse(setting.value) : setting.value;
      if (!parsed || typeof parsed !== 'object') continue;

      let modified = false;
      parsed.settings = parsed.settings || {};

      if (
        !parsed.settings.defaultSortBy ||
        parsed.settings.defaultSortBy === 'startTime'
      ) {
        if (
          parsed.settings.defaultSortBy !== cfg.defaultSortBy ||
          parsed.settings.defaultSortOrder !== cfg.defaultSortOrder
        ) {
          parsed.settings.defaultSortBy = cfg.defaultSortBy;
          parsed.settings.defaultSortOrder = cfg.defaultSortOrder;
          modified = true;
        }
      }

      if (
        !parsed.settings.mainField ||
        parsed.settings.mainField === 'startTime' ||
        (cfg.uid === LAB_DESK_UID && parsed.settings.mainField === 'roomKey')
      ) {
        if (parsed.settings.mainField !== cfg.mainField) {
          parsed.settings.mainField = cfg.mainField;
          modified = true;
        }
      }

      if (parsed.metadatas && typeof parsed.metadatas === 'object' && cfg.relationMainFields) {
        for (const [relName, relMainField] of Object.entries(cfg.relationMainFields)) {
          if (
            parsed.metadatas[relName]?.edit &&
            parsed.metadatas[relName].edit.mainField !== relMainField
          ) {
            parsed.metadatas[relName].edit.mainField = relMainField;
            modified = true;
          }
        }
      }

      if (parsed.layouts && typeof parsed.layouts === 'object') {
        const validAttrs = parsed.metadatas ? new Set(Object.keys(parsed.metadatas)) : null;
        const desiredList = cfg.listColumns.filter((col) => !validAttrs || validAttrs.has(col));
        if (
          desiredList.length > 0 &&
          JSON.stringify(parsed.layouts.list) !== JSON.stringify(desiredList)
        ) {
          parsed.layouts.list = desiredList;
          modified = true;
        }
      }

      if (modified) {
        await strapi.db.query('strapi::core-store').update({
          where: { id: setting.id },
          data: { value: JSON.stringify(parsed) },
        });
      }
    }
  } catch (err) {
    console.error('Failed syncing normalized Content Manager configuration:', err);
  }
}

/**
 * Idempotent Strapi Admin UI configuration, relational link-integrity pass, and
 * default-value backfill on existing `public.laboratories` rows in PostgreSQL.
 */
export async function migrateNormalizedLabDeskTables(strapi: Core.Strapi): Promise<void> {
  await syncNormalizedContentManagerSettings(strapi);

  if (strapi.db.dialect.client !== 'postgres') {
    return;
  }

  const knex = strapi.db.connection;
  const desksMeta = strapi.db.metadata.get(LAB_DESK_UID);
  const resMeta = strapi.db.metadata.get(LAB_DESK_RESERVATION_UID);
  const desksTable = desksMeta?.tableName || 'lab_desks';
  const reservationsTable = resMeta?.tableName || 'lab_desk_reservations';
  const laboratoriesTable = strapi.db.metadata.get(LABORATORY_UID)?.tableName || 'laboratories';
  const peopleTable = strapi.db.metadata.get(PERSON_UID)?.tableName || 'people';

  const labJoin = (desksMeta?.attributes as any)?.laboratory?.joinTable;
  const labJoinTable = labJoin?.name || 'lab_desks_laboratory_lnk';
  const labJoinDeskCol = labJoin?.joinColumn?.name || 'lab_desk_id';
  const labJoinLabCol = labJoin?.inverseJoinColumn?.name || 'laboratory_id';

  const personJoin = (resMeta?.attributes as any)?.person?.joinTable;
  const personJoinTable = personJoin?.name || 'lab_desk_reservations_person_lnk';
  const personJoinResCol = personJoin?.joinColumn?.name || 'lab_desk_reservation_id';
  const personJoinPersonCol = personJoin?.inverseJoinColumn?.name || 'person_id';

  try {
    // 1. Ensure every `lab_desks` row with a matching published `room_key` is linked in `lab_desks_laboratory_lnk`
    const publishedLabs = await knex(laboratoriesTable)
      .whereNotNull('published_at')
      .orderBy('id', 'asc')
      .select('id', 'document_id', 'room_number', 'locale');

    const labIdByRoomKey = new Map<string, { id: number; locale: string }>();
    for (const l of publishedLabs) {
      const docId = String(l.document_id || '');
      const rKey = normalizeRoomKey(l.room_number, docId);
      const loc = String(l.locale || 'en');
      const curRoom = rKey ? labIdByRoomKey.get(rKey) : undefined;
      if (rKey && (!curRoom || (curRoom.locale !== 'en' && loc === 'en'))) {
        labIdByRoomKey.set(rKey, { id: l.id, locale: loc });
      }
    }

    if (await knex.schema.hasTable(labJoinTable)) {
      const unlinkedDesks = await knex(desksTable)
        .whereNotExists(function (this: any) {
          this.select(1)
            .from(labJoinTable)
            .whereRaw(`"${labJoinTable}"."${labJoinDeskCol}" = "${desksTable}"."id"`);
        })
        .select('id', 'room_key');

      for (const d of unlinkedDesks) {
        const targetLabId = d.room_key ? labIdByRoomKey.get(String(d.room_key))?.id || null : null;
        if (targetLabId) {
          await knex.raw(
            `INSERT INTO "${labJoinTable}" ("${labJoinDeskCol}", "${labJoinLabCol}") VALUES (?, ?) ON CONFLICT DO NOTHING`,
            [d.id, targetLabId],
          );
        }
      }
    }

    // 2. Link any reservation whose lowercase `user_email` matches a published `Person` & ensure `guest_name = NULL`
    const publishedPeople = await knex(peopleTable)
      .whereNotNull('published_at')
      .orderBy('id', 'asc')
      .select('id', 'email');
    const personIdByEmail = new Map<string, number>();
    for (const p of publishedPeople) {
      const em = normalizeEmail(p.email);
      if (em && !personIdByEmail.has(em)) personIdByEmail.set(em, p.id);
    }

    if (await knex.schema.hasTable(personJoinTable)) {
      const resRows = await knex(reservationsTable)
        .leftJoin(personJoinTable, `${personJoinTable}.${personJoinResCol}`, `${reservationsTable}.id`)
        .whereNotNull(`${reservationsTable}.user_email`)
        .andWhere((qb: any) => {
          qb.whereNull(`${personJoinTable}.${personJoinPersonCol}`)
            .orWhereNotNull(`${reservationsTable}.guest_name`)
            .orWhereRaw(
              `"${reservationsTable}"."user_email" <> LOWER(TRIM("${reservationsTable}"."user_email"))`,
            );
        })
        .select(
          `${reservationsTable}.id`,
          `${reservationsTable}.user_email`,
          `${reservationsTable}.guest_name`,
          `${personJoinTable}.${personJoinPersonCol} as linked_person_id`,
        );

      for (const r of resRows) {
        const normEm = normalizeEmail(r.user_email);
        const matchedPersonId = normEm ? personIdByEmail.get(normEm) : undefined;
        if (matchedPersonId) {
          if (!r.linked_person_id) {
            await knex.raw(
              `INSERT INTO "${personJoinTable}" ("${personJoinResCol}", "${personJoinPersonCol}") VALUES (?, ?) ON CONFLICT DO NOTHING`,
              [r.id, matchedPersonId],
            );
          }
          if (r.guest_name !== null || r.user_email !== normEm) {
            await knex(reservationsTable)
              .where({ id: r.id })
              .update({ user_email: normEm, guest_name: null });
          }
        } else if (normEm) {
          const derivedGuest = isGenericPlaceholderName(r.guest_name)
            ? formatDisplayNameFromEmail(normEm) || null
            : r.guest_name;
          if (r.user_email !== normEm || derivedGuest !== r.guest_name) {
            await knex(reservationsTable)
              .where({ id: r.id })
              .update({ user_email: normEm, guest_name: derivedGuest });
          }
        }
      }
    }

    // 3. Clamp fixed-size `4x2` horizontal entrance door coordinates & backfill NULL defaults on existing `laboratories` rows
    const maxColStart = ROOM_GRID_COLS - ENTRANCE_COL_SPAN + 1;
    const maxRowStart = ROOM_GRID_ROWS - ENTRANCE_ROW_SPAN + 1;
    await knex.raw(
      `UPDATE "${laboratoriesTable}"
       SET entrance_col_start = LEAST(?, GREATEST(1, entrance_col_start)),
           entrance_row_start = LEAST(?, GREATEST(1, entrance_row_start))
       WHERE (entrance_col_start IS NOT NULL AND (entrance_col_start < 1 OR entrance_col_start > ?))
          OR (entrance_row_start IS NOT NULL AND (entrance_row_start < 1 OR entrance_row_start > ?))`,
      [maxColStart, maxRowStart, maxColStart, maxRowStart],
    );

    if (await knex.schema.hasColumn(laboratoriesTable, 'calendar_invite_mode')) {
      await knex(laboratoriesTable)
        .whereNull('calendar_invite_mode')
        .update({ calendar_invite_mode: 'default_on' });
    }
    if (await knex.schema.hasColumn(laboratoriesTable, 'desk_reservations_enabled')) {
      await knex(laboratoriesTable)
        .whereNull('desk_reservations_enabled')
        .update({ desk_reservations_enabled: true });
    }
    if (await knex.schema.hasColumn(laboratoriesTable, 'default_desk_count')) {
      await knex(laboratoriesTable)
        .whereNull('default_desk_count')
        .update({ default_desk_count: 12 });
    }
    if (await knex.schema.hasColumn(laboratoriesTable, 'entrance_col_start')) {
      await knex(laboratoriesTable)
        .whereNull('entrance_col_start')
        .update({ entrance_col_start: 3 });
    }
    if (await knex.schema.hasColumn(laboratoriesTable, 'entrance_row_start')) {
      await knex(laboratoriesTable)
        .whereNull('entrance_row_start')
        .update({ entrance_row_start: 39 });
    }
  } catch (err) {
    console.error('Failed running lab desk bootstrap initialization:', err);
  }
}
