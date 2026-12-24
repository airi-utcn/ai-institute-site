import type { Core } from '@strapi/strapi';
import { LAB_DESK_UID } from '../document-middleware';

export const ROOM_GRID_COLS = 14;
export const ROOM_GRID_ROWS = 40;
export const ROOM_OPENING_TIME = '08:00';
export const ROOM_CLOSING_TIME = '22:00';
export const ROOM_SLOT_MINUTES = 30;

export const ENTRANCE_COL_SPAN = 4;
export const ENTRANCE_ROW_SPAN = 2;
export const ENTRANCE_ORIENTATION = 'horizontal' as const;

export type DeskOrientation = 'vertical' | 'horizontal';
export type DeskStatus = 'active' | 'maintenance' | 'disabled';

export type RoomDeskSpec = {
  deskId: string;
  label: string;
  deskNumber: number;
  colStart: number;
  colSpan: number;
  rowStart: number;
  rowSpan: number;
  orientation: DeskOrientation;
  deskStatus: DeskStatus;
  notes: string;
  sortOrder: number;
};

export type SerializedLabDesk = RoomDeskSpec & {
  id: string;
};

export type RoomEntranceSpec = {
  colStart: number;
  colSpan: number;
  rowStart: number;
  rowSpan: number;
  orientation: 'horizontal';
};

export const DEFAULT_ROOM_ENTRANCE: Readonly<RoomEntranceSpec> = Object.freeze({
  colStart: 3,
  colSpan: ENTRANCE_COL_SPAN,
  rowStart: 39,
  rowSpan: ENTRANCE_ROW_SPAN,
  orientation: ENTRANCE_ORIENTATION,
});

const NUMERIC_DESK_ID_PATTERN = /^D([1-9]\d?)$/;
const VALID_ORIENTATIONS = new Set<DeskOrientation>(['vertical', 'horizontal']);
const VALID_STATUSES = new Set<DeskStatus>(['active', 'maintenance', 'disabled']);

/**
 * Default 12-desk spatial layout on the 14 x 40 floor grid.
 */
export const ROOM_201_DEFAULT_DESKS: ReadonlyArray<Omit<RoomDeskSpec, 'deskStatus' | 'notes' | 'sortOrder'>> = [
  { deskId: 'D1', label: 'D1', deskNumber: 1, colStart: 9, colSpan: 3, rowStart: 31, rowSpan: 9, orientation: 'vertical' },
  { deskId: 'D2', label: 'D2', deskNumber: 2, colStart: 12, colSpan: 3, rowStart: 31, rowSpan: 9, orientation: 'vertical' },
  { deskId: 'D3', label: 'D3', deskNumber: 3, colStart: 9, colSpan: 3, rowStart: 22, rowSpan: 9, orientation: 'vertical' },
  { deskId: 'D4', label: 'D4', deskNumber: 4, colStart: 12, colSpan: 3, rowStart: 22, rowSpan: 9, orientation: 'vertical' },
  { deskId: 'D5', label: 'D5', deskNumber: 5, colStart: 9, colSpan: 3, rowStart: 11, rowSpan: 9, orientation: 'vertical' },
  { deskId: 'D6', label: 'D6', deskNumber: 6, colStart: 12, colSpan: 3, rowStart: 11, rowSpan: 9, orientation: 'vertical' },
  { deskId: 'D7', label: 'D7', deskNumber: 7, colStart: 9, colSpan: 3, rowStart: 2, rowSpan: 9, orientation: 'vertical' },
  { deskId: 'D8', label: 'D8', deskNumber: 8, colStart: 12, colSpan: 3, rowStart: 2, rowSpan: 9, orientation: 'vertical' },
  { deskId: 'D9', label: 'D9', deskNumber: 9, colStart: 2, colSpan: 3, rowStart: 11, rowSpan: 9, orientation: 'vertical' },
  { deskId: 'D10', label: 'D10', deskNumber: 10, colStart: 5, colSpan: 3, rowStart: 11, rowSpan: 9, orientation: 'vertical' },
  { deskId: 'D11', label: 'D11', deskNumber: 11, colStart: 2, colSpan: 3, rowStart: 2, rowSpan: 9, orientation: 'vertical' },
  { deskId: 'D12', label: 'D12', deskNumber: 12, colStart: 5, colSpan: 3, rowStart: 2, rowSpan: 9, orientation: 'vertical' },
];

export function normalizeRoomKey(roomNumber: unknown, laboratoryDocumentId: string): string {
  const cleaned = typeof roomNumber === 'string'
    ? roomNumber.trim().toUpperCase().replace(/\s+/g, '')
    : '';
  return cleaned ? cleaned.slice(0, 128) : `LAB:${laboratoryDocumentId}`;
}

export function rectanglesOverlap(
  a: Pick<RoomDeskSpec, 'colStart' | 'colSpan' | 'rowStart' | 'rowSpan'>,
  b: Pick<RoomDeskSpec, 'colStart' | 'colSpan' | 'rowStart' | 'rowSpan'>,
): boolean {
  return (
    a.colStart < b.colStart + b.colSpan &&
    a.colStart + a.colSpan > b.colStart &&
    a.rowStart < b.rowStart + b.rowSpan &&
    a.rowStart + a.rowSpan > b.rowStart
  );
}

export function buildDefaultRoomDesks(requestedCount?: number | null): RoomDeskSpec[] {
  const count = Number.isInteger(requestedCount)
    ? Math.min(40, Math.max(1, requestedCount as number))
    : 12;

  const desks: RoomDeskSpec[] = ROOM_201_DEFAULT_DESKS.slice(0, Math.min(count, 12)).map((desk) => ({
    ...desk,
    deskStatus: 'active',
    notes: '',
    sortOrder: desk.deskNumber,
  }));

  if (count <= 12) {
    return desks;
  }

  const candidateSizes: ReadonlyArray<{ colSpan: number; rowSpan: number }> = [
    { colSpan: 3, rowSpan: 6 },
    { colSpan: 2, rowSpan: 4 },
    { colSpan: 2, rowSpan: 3 },
  ];

  for (let deskNumber = 13; deskNumber <= count; deskNumber++) {
    let placed: RoomDeskSpec | null = null;

    for (const { colSpan, rowSpan } of candidateSizes) {
      for (let rowStart = 1; rowStart <= ROOM_GRID_ROWS - rowSpan + 1 && !placed; rowStart++) {
        for (let colStart = 1; colStart <= ROOM_GRID_COLS - colSpan + 1; colStart++) {
          const rect = { colStart, colSpan, rowStart, rowSpan };
          if (
            !rectanglesOverlap(DEFAULT_ROOM_ENTRANCE, rect) &&
            !desks.some((existing) => rectanglesOverlap(existing, rect))
          ) {
            const deskId = `D${deskNumber}`;
            placed = {
              deskId,
              label: deskId,
              deskNumber,
              colStart,
              colSpan,
              rowStart,
              rowSpan,
              orientation: 'vertical',
              deskStatus: 'active',
              notes: '',
              sortOrder: deskNumber,
            };
            break;
          }
        }
      }
      if (placed) break;
    }

    if (!placed) break;
    desks.push(placed);
  }

  return desks;
}

export function serializeLabDesk(row: any): SerializedLabDesk {
  const deskNumber = Number(row.deskNumber || 1);
  const deskId = `D${deskNumber}`;
  return {
    id: String(row.documentId || row.id || ''),
    deskId,
    label: String(row.label || deskId),
    deskNumber,
    colStart: Number(row.colStart),
    colSpan: Number(row.colSpan),
    rowStart: Number(row.rowStart),
    rowSpan: Number(row.rowSpan),
    orientation: row.orientation === 'horizontal' ? 'horizontal' : 'vertical',
    deskStatus: VALID_STATUSES.has(row.deskStatus) ? row.deskStatus : 'active',
    notes: typeof row.notes === 'string' ? row.notes : '',
    sortOrder: deskNumber,
  };
}

export function validateRoomDesks(
  rawDesks: unknown,
): { ok: true; desks: RoomDeskSpec[] } | { ok: false; message: string } {
  if (!Array.isArray(rawDesks) || rawDesks.length < 1 || rawDesks.length > 40) {
    return { ok: false, message: 'Room layout must contain between 1 and 40 desks.' };
  }

  const usedDeskNumbers = new Set<number>();

  // First pass: validate and reserve explicitly supplied deskNumbers.
  for (let i = 0; i < rawDesks.length; i++) {
    const raw = rawDesks[i];
    if (!raw || typeof raw !== 'object') {
      return { ok: false, message: `Desk entry #${i + 1} is invalid.` };
    }
    if (raw.deskNumber !== undefined && raw.deskNumber !== null) {
      if (!Number.isInteger(raw.deskNumber) || raw.deskNumber < 1 || raw.deskNumber > 99) {
        return { ok: false, message: `Desk #${i + 1} has an invalid deskNumber (must be 1..99).` };
      }
      if (usedDeskNumbers.has(raw.deskNumber)) {
        return { ok: false, message: `Duplicate deskNumber ${raw.deskNumber} in layout.` };
      }
      usedDeskNumbers.add(raw.deskNumber);
    }
  }

  const nextAvailableDeskNumber = () => {
    for (let candidate = 1; candidate <= 99; candidate++) {
      if (!usedDeskNumbers.has(candidate)) {
        usedDeskNumbers.add(candidate);
        return candidate;
      }
    }
    return null;
  };

  const validated: RoomDeskSpec[] = [];

  for (let i = 0; i < rawDesks.length; i++) {
    const raw = rawDesks[i] as Record<string, any>;
    const rawDeskId = typeof raw.deskId === 'string' ? raw.deskId.trim().toUpperCase() : '';

    let deskNumber: number;
    if (raw.deskNumber !== undefined && raw.deskNumber !== null) {
      deskNumber = raw.deskNumber;
      if (rawDeskId && rawDeskId !== `D${deskNumber}`) {
        return {
          ok: false,
          message: `Desk #${i + 1} deskId "${rawDeskId}" does not match deskNumber ${deskNumber}.`,
        };
      }
    } else if (rawDeskId) {
      const match = NUMERIC_DESK_ID_PATTERN.exec(rawDeskId);
      if (!match) {
        return {
          ok: false,
          message: `Desk #${i + 1} has an invalid deskId "${rawDeskId}" (use D1..D99).`,
        };
      }
      const parsed = Number(match[1]);
      if (usedDeskNumbers.has(parsed)) {
        return { ok: false, message: `Duplicate deskId "${rawDeskId}" in layout.` };
      }
      usedDeskNumbers.add(parsed);
      deskNumber = parsed;
    } else {
      const fallback = nextAvailableDeskNumber();
      if (fallback === null) {
        return { ok: false, message: 'No available deskNumber (1..99) remaining.' };
      }
      deskNumber = fallback;
    }

    const deskId = `D${deskNumber}`;

    let label = deskId;
    if (raw.label !== undefined && raw.label !== null) {
      if (typeof raw.label !== 'string' || raw.label.trim().length < 1 || raw.label.trim().length > 32) {
        return { ok: false, message: `Desk "${deskId}" label must be 1..32 characters.` };
      }
      label = raw.label.trim();
    }

    const { colStart, colSpan, rowStart, rowSpan } = raw;
    if (!Number.isInteger(colStart) || !Number.isInteger(colSpan) || !Number.isInteger(rowStart) || !Number.isInteger(rowSpan)) {
      return { ok: false, message: `Desk "${deskId}" coordinates must be integers.` };
    }
    if (colStart < 1 || colSpan < 2 || colSpan > ROOM_GRID_COLS || colStart + colSpan - 1 > ROOM_GRID_COLS) {
      return {
        ok: false,
        message: `Desk "${deskId}" exceeds horizontal grid bounds (1..${ROOM_GRID_COLS}, min colSpan 2).`,
      };
    }
    if (rowStart < 1 || rowSpan < 3 || rowSpan > ROOM_GRID_ROWS || rowStart + rowSpan - 1 > ROOM_GRID_ROWS) {
      return {
        ok: false,
        message: `Desk "${deskId}" exceeds vertical grid bounds (1..${ROOM_GRID_ROWS}, min rowSpan 3).`,
      };
    }

    let orientation: DeskOrientation = colSpan >= rowSpan ? 'horizontal' : 'vertical';
    if (raw.orientation !== undefined && raw.orientation !== null) {
      if (!VALID_ORIENTATIONS.has(raw.orientation)) {
        return { ok: false, message: `Desk "${deskId}" has an invalid orientation.` };
      }
      orientation = raw.orientation;
    }

    const rawStatus = raw.deskStatus ?? raw.status;
    let deskStatus: DeskStatus = 'active';
    if (rawStatus !== undefined && rawStatus !== null) {
      if (!VALID_STATUSES.has(rawStatus)) {
        return { ok: false, message: `Desk "${deskId}" has an invalid deskStatus.` };
      }
      deskStatus = rawStatus;
    }

    let notes = '';
    if (raw.notes !== undefined && raw.notes !== null) {
      if (typeof raw.notes !== 'string' || raw.notes.length > 255) {
        return { ok: false, message: `Desk "${deskId}" notes cannot exceed 255 characters.` };
      }
      notes = raw.notes.trim();
    }

    validated.push({
      deskId,
      label,
      deskNumber,
      colStart,
      colSpan,
      rowStart,
      rowSpan,
      orientation,
      deskStatus,
      notes,
      sortOrder: deskNumber,
    });
  }

  for (let i = 0; i < validated.length; i++) {
    for (let j = i + 1; j < validated.length; j++) {
      if (rectanglesOverlap(validated[i], validated[j])) {
        return {
          ok: false,
          message: `Desk ${validated[i].deskId} overlaps with desk ${validated[j].deskId}.`,
        };
      }
    }
  }

  return { ok: true, desks: validated };
}

/**
 * Resolves the single fixed-size (4x2, horizontal, non-rotated) entrance door for a room.
 */
export function resolveRoomEntrance(
  lab: any,
  desks: ReadonlyArray<Pick<RoomDeskSpec, 'colStart' | 'colSpan' | 'rowStart' | 'rowSpan'>> = [],
): RoomEntranceSpec {
  const maxColStart = ROOM_GRID_COLS - ENTRANCE_COL_SPAN + 1; // 11
  const maxRowStart = ROOM_GRID_ROWS - ENTRANCE_ROW_SPAN + 1; // 39

  const colStart = Number(lab?.entranceColStart);
  const rowStart = Number(lab?.entranceRowStart);
  const hasExplicitDbCoords =
    Number.isInteger(colStart) &&
    Number.isInteger(rowStart) &&
    colStart >= 1 &&
    colStart <= maxColStart &&
    rowStart >= 1 &&
    rowStart <= maxRowStart;

  if (hasExplicitDbCoords) {
    const candidate: RoomEntranceSpec = {
      colStart,
      colSpan: ENTRANCE_COL_SPAN,
      rowStart,
      rowSpan: ENTRANCE_ROW_SPAN,
      orientation: ENTRANCE_ORIENTATION,
    };
    if (!desks.some((d) => rectanglesOverlap(candidate, d))) {
      return candidate;
    }
  }

  if (!desks.some((d) => rectanglesOverlap(DEFAULT_ROOM_ENTRANCE, d))) {
    return { ...DEFAULT_ROOM_ENTRANCE };
  }

  // Fallback scan for an open 4x2 horizontal doorway slot (bottom wall, top wall, then interior rows)
  const candidateRows = [maxRowStart, 1, 37, 35, 3, 20];
  const candidateCols = [3, 4, 2, 5, 1, 6, 7, 8, 9, 10, 11];
  for (const r of candidateRows) {
    if (r < 1 || r > maxRowStart) continue;
    for (const c of candidateCols) {
      if (c < 1 || c > maxColStart) continue;
      const cand: RoomEntranceSpec = {
        colStart: c,
        colSpan: ENTRANCE_COL_SPAN,
        rowStart: r,
        rowSpan: ENTRANCE_ROW_SPAN,
        orientation: ENTRANCE_ORIENTATION,
      };
      if (!desks.some((d) => rectanglesOverlap(cand, d))) {
        return cand;
      }
    }
  }

  return { ...DEFAULT_ROOM_ENTRANCE };
}

/**
 * Validates the single fixed-size (4x2 horizontal, non-rotated) room entrance door.
 */
export function validateRoomEntrance(
  rawEntrance: unknown,
  desks: ReadonlyArray<Pick<RoomDeskSpec, 'deskId' | 'colStart' | 'colSpan' | 'rowStart' | 'rowSpan'>> = [],
): { ok: true; entrance: RoomEntranceSpec } | { ok: false; message: string } {
  if (!rawEntrance || typeof rawEntrance !== 'object' || Array.isArray(rawEntrance)) {
    return { ok: false, message: 'Room entrance configuration must be an object.' };
  }

  const raw = rawEntrance as Record<string, any>;
  const { colStart, rowStart } = raw;

  if (!Number.isInteger(colStart) || !Number.isInteger(rowStart)) {
    return { ok: false, message: 'Room entrance coordinates must be integers.' };
  }

  if (
    raw.orientation !== undefined &&
    raw.orientation !== null &&
    raw.orientation !== ENTRANCE_ORIENTATION
  ) {
    return {
      ok: false,
      message: 'Room entrance has a fixed horizontal orientation and cannot be rotated.',
    };
  }

  if (
    (raw.colSpan !== undefined && raw.colSpan !== null && raw.colSpan !== ENTRANCE_COL_SPAN) ||
    (raw.rowSpan !== undefined && raw.rowSpan !== null && raw.rowSpan !== ENTRANCE_ROW_SPAN)
  ) {
    return {
      ok: false,
      message: `Room entrance has a fixed ${ENTRANCE_COL_SPAN}×${ENTRANCE_ROW_SPAN} size and cannot be resized.`,
    };
  }

  if (colStart < 1 || colStart + ENTRANCE_COL_SPAN - 1 > ROOM_GRID_COLS) {
    return {
      ok: false,
      message: `Room entrance exceeds horizontal grid bounds (colStart 1..${
        ROOM_GRID_COLS - ENTRANCE_COL_SPAN + 1
      }).`,
    };
  }

  if (rowStart < 1 || rowStart + ENTRANCE_ROW_SPAN - 1 > ROOM_GRID_ROWS) {
    return {
      ok: false,
      message: `Room entrance exceeds vertical grid bounds (rowStart 1..${
        ROOM_GRID_ROWS - ENTRANCE_ROW_SPAN + 1
      }).`,
    };
  }

  const entrance: RoomEntranceSpec = {
    colStart,
    colSpan: ENTRANCE_COL_SPAN,
    rowStart,
    rowSpan: ENTRANCE_ROW_SPAN,
    orientation: ENTRANCE_ORIENTATION,
  };

  for (const desk of desks) {
    if (rectanglesOverlap(entrance, desk)) {
      return {
        ok: false,
        message: `Room entrance overlaps with desk ${desk.deskId}.`,
      };
    }
  }

  return { ok: true, entrance };
}

export const LOCK_NS_USER_DATE = 101;
export const LOCK_NS_ROOM_LAYOUT = 102;
export const LOCK_NS_ROOM_DATE = 103;

export async function acquireRoomLock(
  strapi: Core.Strapi,
  trx: any,
  lockKey: string,
  laboratoryDocumentId?: string,
  options?: { namespace?: number; shared?: boolean },
) {
  if (strapi.db.dialect.client === 'postgres') {
    const ns = options?.namespace ?? LOCK_NS_ROOM_LAYOUT;
    const fn = options?.shared ? 'pg_advisory_xact_lock_shared' : 'pg_advisory_xact_lock';
    await trx.raw(`SELECT ${fn}(?, hashtext(?))`, [ns, lockKey]);
  } else if (strapi.db.dialect.client === 'sqlite' && laboratoryDocumentId) {
    const labTable = strapi.db.metadata.get('api::laboratory.laboratory').tableName;
    await trx(labTable)
      .where({ document_id: laboratoryDocumentId })
      .update({ document_id: laboratoryDocumentId });
  }
}

export async function ensureRoomDesks(
  strapi: Core.Strapi,
  params: {
    roomKey: string;
    laboratoryId?: number | null;
    laboratoryDocumentId: string;
    defaultDeskCount?: number | null;
  },
): Promise<SerializedLabDesk[]> {
  const { roomKey, laboratoryId, laboratoryDocumentId, defaultDeskCount } = params;
  const deskQuery = () => strapi.db.query(LAB_DESK_UID);

  const existing = await deskQuery().findMany({
    where: { roomKey },
    orderBy: [{ deskNumber: 'asc' }, { id: 'asc' }],
  });
  if (existing.length > 0) {
    return existing.map(serializeLabDesk);
  }

  return strapi.db.transaction(async ({ trx }) => {
    await acquireRoomLock(strapi, trx, roomKey, laboratoryDocumentId, {
      namespace: LOCK_NS_ROOM_LAYOUT,
    });

    const desksTable = strapi.db.metadata.get(LAB_DESK_UID).tableName;
    const seededCheck = await trx(desksTable).where({ room_key: roomKey }).first('id');
    if (seededCheck) {
      const rows = await deskQuery().findMany({
        where: { roomKey },
        orderBy: [{ deskNumber: 'asc' }, { id: 'asc' }],
      });
      return rows.map(serializeLabDesk);
    }

    const defaults = buildDefaultRoomDesks(defaultDeskCount);
    const created: SerializedLabDesk[] = [];
    for (const desk of defaults) {
      const row = await deskQuery().create({
        data: {
          roomKey,
          laboratory: laboratoryId || null,
          deskNumber: desk.deskNumber,
          label: desk.label,
          colStart: desk.colStart,
          colSpan: desk.colSpan,
          rowStart: desk.rowStart,
          rowSpan: desk.rowSpan,
          orientation: desk.orientation,
          deskStatus: desk.deskStatus,
          notes: desk.notes,
        },
      });
      created.push(serializeLabDesk(row));
    }
    return created;
  });
}
