import type { Core } from '@strapi/strapi';
import { LAB_DESK_ROLE_UID } from '../document-middleware';
import { normalizeRoomKey } from './room-layout';

const PERSON_UID = 'api::person.person';
const LABORATORY_UID = 'api::laboratory.laboratory';

export type ViewerIdentity = {
  id: string;
  email: string;
  givenName: string;
  familyName: string;
  displayName: string;
};

export type MatchedPersonProfile = {
  id: number;
  documentId: string;
  name: string;
  firstName: string;
  lastName: string;
  email: string;
  personSlug: string | null;
  avatarUrl: string | null;
};

export function normalizeEmail(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

const GENERIC_PLACEHOLDER_NAMES = new Set([
  'dev user',
  'researcher',
  'authenticated member',
]);

export function isGenericPlaceholderName(value: unknown): boolean {
  if (typeof value !== 'string') return true;
  const trimmed = value.trim();
  if (!trimmed || trimmed.includes('@')) return true;
  return GENERIC_PLACEHOLDER_NAMES.has(trimmed.toLowerCase());
}

export function formatDisplayNameFromEmail(emailRaw: unknown): string {
  const email = normalizeEmail(emailRaw);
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

export function resolveGuestDisplayName(
  rawName: unknown,
  emailRaw: unknown,
  fallback = 'Researcher',
): string {
  if (typeof rawName === 'string' && !isGenericPlaceholderName(rawName)) {
    return rawName.trim().slice(0, 255);
  }
  return formatDisplayNameFromEmail(emailRaw) || fallback;
}

export function decodeHeaderText(value: unknown, maxLen = 255): string {
  if (typeof value !== 'string') return '';
  let text = value.trim();
  if (!text) return '';
  if (text.includes('%')) {
    try {
      text = decodeURIComponent(text).trim();
    } catch {
      // Keep original trimmed string if not URI-encoded.
    }
  }
  return text.slice(0, maxLen);
}

export function extractPortraitUrl(portrait: any): string | null {
  if (!portrait || typeof portrait !== 'object') return null;

  let formats = portrait.formats;
  if (typeof formats === 'string') {
    try {
      formats = JSON.parse(formats);
    } catch {
      formats = null;
    }
  }

  const rawUrl: unknown =
    formats?.small?.url ||
    formats?.thumbnail?.url ||
    portrait.url ||
    null;

  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return null;
  }

  const url = rawUrl.trim();
  if (/^https?:\/\//i.test(url)) {
    return url;
  }

  const relPath = url.startsWith('/') ? url : `/${url}`;
  const publicBase = (process.env.PUBLIC_STRAPI_URL || '').trim().replace(/\/+$/, '');
  return publicBase ? `${publicBase}${relPath}` : relPath;
}

export function formatPersonRecord(person: any): MatchedPersonProfile {
  const firstName = typeof person.firstName === 'string' ? person.firstName.trim() : '';
  const lastName = typeof person.lastName === 'string' ? person.lastName.trim() : '';
  const fullName = typeof person.fullName === 'string' ? person.fullName.trim() : '';
  const name =
    fullName ||
    `${firstName} ${lastName}`.trim() ||
    formatDisplayNameFromEmail(person.email) ||
    'Researcher';

  return {
    id: Number(person.id || 0),
    documentId: String(person.documentId || ''),
    name,
    firstName,
    lastName,
    email: normalizeEmail(person.email),
    personSlug: typeof person.slug === 'string' && person.slug.trim() ? person.slug.trim() : null,
    avatarUrl: extractPortraitUrl(person.portrait),
  };
}

export async function lookupPublishedPeopleByEmails(
  strapi: Core.Strapi,
  emails: ReadonlyArray<unknown>,
): Promise<Map<string, MatchedPersonProfile>> {
  const result = new Map<string, MatchedPersonProfile>();
  const targetEmails = Array.from(
    new Set(emails.map(normalizeEmail).filter((email) => email.length > 0)),
  );
  if (targetEmails.length === 0) {
    return result;
  }

  const peopleTable = strapi.db.metadata.get(PERSON_UID).tableName;
  const placeholders = targetEmails.map(() => '?').join(', ');
  const matchedIdRows = await strapi.db
    .getConnection(peopleTable)
    .whereNotNull('published_at')
    .whereNotNull('email')
    .whereRaw(`LOWER(TRIM(email)) IN (${placeholders})`, targetEmails)
    .select('id');

  const ids = matchedIdRows.map((row: any) => row.id).filter(Boolean);
  if (ids.length === 0) {
    return result;
  }

  const people = await strapi.db.query(PERSON_UID).findMany({
    where: {
      id: { $in: ids },
      publishedAt: { $notNull: true },
    },
    select: ['id', 'documentId', 'firstName', 'lastName', 'fullName', 'slug', 'email'],
    populate: { portrait: true },
    orderBy: { id: 'asc' },
  });

  for (const person of people) {
    const email = normalizeEmail(person.email);
    if (email && !result.has(email)) {
      result.set(email, formatPersonRecord(person));
    }
  }

  return result;
}

export function computeCanManageDesks(
  viewer: Pick<ViewerIdentity, 'email'>,
  lab: any,
): boolean {
  const viewerEmail = normalizeEmail(viewer.email);
  if (!viewerEmail) return false;

  const allowed = new Set<string>();
  const coordEmail = normalizeEmail(lab?.coordinator?.email);
  if (coordEmail) allowed.add(coordEmail);

  const coCoordEmail = normalizeEmail(lab?.coCoordinator?.email);
  if (coCoordEmail) allowed.add(coCoordEmail);

  if (typeof lab?.deskManagerEmails === 'string' && lab.deskManagerEmails.trim()) {
    for (const token of lab.deskManagerEmails.split(/[,;\s\n]+/)) {
      const email = normalizeEmail(token);
      if (email) allowed.add(email);
    }
  }

  return allowed.has(viewerEmail);
}

/**
 * Evaluates whether `viewer` has `desk_admin` permission via `public.lab_desk_roles`
 * (`Laboratory Desk Role` in Strapi Admin) either globally (`allLaboratories: true`)
 * or scoped to any laboratory / physical `roomKey` in `targetLabDocIds` / `targetRoomKey`.
 *
 * Users absent from `lab_desk_roles` default to Standard Users (`false`).
 */
export async function hasAssignedLabDeskAdminRole(
  strapi: Core.Strapi,
  viewerEmailRaw: unknown,
  options: {
    viewerPersonDocId?: string | null;
    targetLabDocumentId?: string | null;
    targetRoomKey?: string | null;
  } = {},
): Promise<boolean> {
  const viewerEmail = normalizeEmail(viewerEmailRaw);
  if (!viewerEmail) return false;

  let viewerPersonDocId =
    typeof options.viewerPersonDocId === 'string' && options.viewerPersonDocId.trim()
      ? options.viewerPersonDocId.trim()
      : '';

  if (options.viewerPersonDocId === undefined) {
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

  if (!Array.isArray(roleEntries) || roleEntries.length === 0) {
    return false;
  }

  const matchingEntries = roleEntries.filter((entry: any) => {
    if (!entry) return false;
    const entryEmail = normalizeEmail(entry.userEmail);
    if (entryEmail && entryEmail === viewerEmail) {
      return true;
    }
    const linkedPerson = entry.person;
    if (linkedPerson && typeof linkedPerson === 'object') {
      const linkedDocId = String(linkedPerson.documentId || '').trim();
      if (viewerPersonDocId && linkedDocId && linkedDocId === viewerPersonDocId) {
        return true;
      }
      if (linkedPerson.publishedAt !== null && normalizeEmail(linkedPerson.email) === viewerEmail) {
        return true;
      }
    }
    return false;
  });

  if (matchingEntries.length === 0) {
    return false;
  }

  if (matchingEntries.some((entry: any) => entry.allLaboratories === true)) {
    return true;
  }

  const targetLabDocId = String(options.targetLabDocumentId || '').trim();
  const targetRoomKey = String(options.targetRoomKey || '').trim();
  if (!targetLabDocId && !targetRoomKey) {
    return false;
  }

  const assignedLabDocIds = new Set<string>();
  const assignedRoomKeys = new Set<string>();

  for (const entry of matchingEntries) {
    if (!Array.isArray(entry.laboratories)) continue;
    for (const linkedLab of entry.laboratories) {
      if (!linkedLab) continue;
      const docId = String(linkedLab.documentId || '').trim();
      if (docId) {
        assignedLabDocIds.add(docId);
      }
      const rKey = normalizeRoomKey(linkedLab.roomNumber, docId);
      if (rKey) {
        assignedRoomKeys.add(rKey);
      }
    }
  }

  if (targetLabDocId && assignedLabDocIds.has(targetLabDocId)) {
    return true;
  }
  if (targetRoomKey && assignedRoomKeys.has(targetRoomKey)) {
    return true;
  }

  // Handle Strapi v5 Draft & Publish / i18n where the `_lnk` row points to a draft row
  // whose published counterpart carries the canonical `roomNumber` matching `targetRoomKey`.
  if (targetRoomKey && assignedLabDocIds.size > 0) {
    const publishedAssignedLabs = await strapi.db.query(LABORATORY_UID).findMany({
      where: {
        documentId: { $in: Array.from(assignedLabDocIds) },
        publishedAt: { $notNull: true },
      },
      select: ['id', 'documentId', 'roomNumber'],
    });
    for (const pubLab of publishedAssignedLabs) {
      if (normalizeRoomKey(pubLab.roomNumber, pubLab.documentId) === targetRoomKey) {
        return true;
      }
    }
  }

  return false;
}

export async function resolveCanManageLab(
  strapi: Core.Strapi,
  viewer: Pick<ViewerIdentity, 'email'>,
  lab: any,
  matchedViewerProfile?: MatchedPersonProfile,
): Promise<boolean> {
  if (computeCanManageDesks(viewer, lab)) {
    return true;
  }
  const targetLabDocId = String(lab?.documentId || '').trim();
  const targetRoomKey = normalizeRoomKey(lab?.roomNumber, targetLabDocId);
  return hasAssignedLabDeskAdminRole(strapi, viewer.email, {
    viewerPersonDocId:
      matchedViewerProfile !== undefined ? matchedViewerProfile?.documentId || '' : undefined,
    targetLabDocumentId: targetLabDocId,
    targetRoomKey,
  });
}

export async function resolveCanManageRoomKey(
  strapi: Core.Strapi,
  viewer: Pick<ViewerIdentity, 'email'>,
  targetRoomKey: string,
): Promise<boolean> {
  const viewerEmail = normalizeEmail(viewer.email);
  if (!viewerEmail || !targetRoomKey) return false;

  const candidateLabs = await strapi.db.query(LABORATORY_UID).findMany({
    where: { publishedAt: { $notNull: true } },
    select: ['id', 'documentId', 'roomNumber', 'deskManagerEmails'],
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
  });

  for (const candidate of candidateLabs) {
    const candidateRoomKey = normalizeRoomKey(candidate.roomNumber, candidate.documentId);
    if (candidateRoomKey === targetRoomKey && computeCanManageDesks(viewer, candidate)) {
      return true;
    }
  }

  return hasAssignedLabDeskAdminRole(strapi, viewerEmail, {
    targetRoomKey,
  });
}

/**
 * Computes a deterministic `v3:<fnv1a32>-<djb2a32>` signature for delta polling.
 */
export function computeScheduleSignature(payload: unknown): string {
  const serialized = JSON.stringify(payload);
  let fnv = 0x811c9dc5;
  let djb = 5381;

  for (let i = 0; i < serialized.length; i++) {
    const code = serialized.charCodeAt(i);
    fnv ^= code;
    fnv = Math.imul(fnv, 0x01000193);
    djb = (Math.imul(djb, 33) ^ code) | 0;
  }

  const fnvHex = (fnv >>> 0).toString(16).padStart(8, '0');
  const djbHex = (djb >>> 0).toString(16).padStart(8, '0');
  return `v3:${fnvHex}-${djbHex}`;
}
