const PUBLICATION_UID = 'api::publication.publication';

export type AckDraftOutcome =
  | 'updated_draft'
  | 'preserved_existing'
  | 'stale_attachment'
  | 'not_found';

export interface AckDraftMedia {
  id?: number | string | null;
  documentId?: string | null;
  hash?: string | null;
  url?: string | null;
  updatedAt?: string | Date | null;
}

export interface AckDraftRow {
  id: number;
  documentId: string;
  locale?: string | null;
  publishedAt?: string | Date | null;
  acknowledgment?: string | null;
  pdfFile?: AckDraftMedia | null;
}

export interface AckDraftResult {
  status: number;
  outcome: AckDraftOutcome;
  documentId: string;
  reason?: string;
}

export function extractCanonicalPdfUrlSuffix(rawUrl?: string | null): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  let pathPart = rawUrl.trim();
  if (!pathPart) return '';

  if (/^https?:\/\//i.test(pathPart)) {
    try {
      pathPart = new URL(pathPart).pathname;
    } catch {
      return '';
    }
  } else {
    pathPart = pathPart.replace(/\\/g, '/');
  }

  const uploadsIndex = pathPart.indexOf('/uploads/');
  if (uploadsIndex >= 0) {
    return '/uploads/' + pathPart.slice(uploadsIndex + '/uploads/'.length).replace(/^\/+/, '');
  }
  if (pathPart.toLowerCase().endsWith('.pdf')) {
    return '/' + pathPart.replace(/^\/+/, '');
  }
  return '';
}

export function parseAttachmentVersion(raw?: string | null): Record<string, string> {
  const parsed: Record<string, string> = {};
  if (!raw || typeof raw !== 'string') return parsed;
  for (const segment of raw.split('|')) {
    const idx = segment.indexOf('=');
    if (idx <= 0) continue;
    const key = segment.slice(0, idx).trim();
    const value = segment.slice(idx + 1).trim();
    if (key && value) {
      parsed[key] = value;
    }
  }
  return parsed;
}

function timestampsMatch(expected: string, current: string | Date): boolean {
  const expTrim = expected.trim();
  const curIso = current instanceof Date ? current.toISOString() : String(current).trim();
  if (expTrim === curIso) return true;
  const expMs = Date.parse(expTrim);
  const curMs = Date.parse(curIso);
  return Number.isFinite(expMs) && Number.isFinite(curMs) && expMs === curMs;
}

/**
 * Verifies that a draft's current `pdfFile` matches the originating task's
 * `expectedAttachmentVersion` and/or `expectedPdfUrl`.
 * Returns false if the draft no longer has a PDF attached (NEVER falls back to published!).
 */
export function draftAttachmentMatches(
  draftMedia: AckDraftMedia | null | undefined,
  expectedAttachmentVersion?: string | null,
  expectedPdfUrl?: string | null,
): boolean {
  const expVersionStr = (expectedAttachmentVersion || '').trim();
  const expUrlStr = (expectedPdfUrl || '').trim();

  if (!expVersionStr && !expUrlStr) {
    return true;
  }
  if (!draftMedia || typeof draftMedia !== 'object') {
    return false;
  }

  const curDocId = draftMedia.documentId ? String(draftMedia.documentId).trim() : '';
  const curId = draftMedia.id != null ? String(draftMedia.id).trim() : '';
  const curHash = draftMedia.hash ? String(draftMedia.hash).trim() : '';
  const curUrlSuffix = extractCanonicalPdfUrlSuffix(draftMedia.url);
  const curUpdated = draftMedia.updatedAt ?? '';

  if (expVersionStr) {
    const expected = parseAttachmentVersion(expVersionStr);
    let comparedAnyField = false;

    if (expected.doc_id) {
      if (!curDocId || curDocId !== expected.doc_id) return false;
      comparedAnyField = true;
    } else if (expected.id) {
      if (!curId || curId !== expected.id) return false;
      comparedAnyField = true;
    }

    if (expected.hash) {
      if (!curHash || curHash !== expected.hash) return false;
      comparedAnyField = true;
    }

    if (expected.url) {
      const expSuffix = extractCanonicalPdfUrlSuffix(expected.url) || expected.url;
      if (!curUrlSuffix || curUrlSuffix !== expSuffix) return false;
      comparedAnyField = true;
    }

    if (expected.updated) {
      if (!curUpdated || !timestampsMatch(expected.updated, curUpdated)) return false;
      comparedAnyField = true;
    }

    if (comparedAnyField) {
      return true;
    }
  }

  if (expUrlStr) {
    const expSuffix = extractCanonicalPdfUrlSuffix(expUrlStr);
    if (expSuffix && expSuffix.startsWith('/uploads/') && curUrlSuffix) {
      return expSuffix === curUrlSuffix;
    }
  }

  return false;
}

/**
 * Pure decision evaluator used inside the DB transaction (and directly unit-testable):
 * 1. Requires at least one draft row (`publishedAt == null`).
 * 2. Verifies the draft row(s)' `pdfFile` strictly against expected attachment — NEVER falls
 *    back to the published row's `pdfFile` if the PDF was removed from the draft.
 * 3. Guards existing editorial text across BOTH draft AND published rows (all locales).
 */
export function evaluateAckDraftWrite(
  rows: AckDraftRow[],
  documentId: string,
  expectedAttachmentVersion?: string | null,
  expectedPdfUrl?: string | null,
): { decision: AckDraftOutcome; draftIds: number[]; reason?: string } {
  if (!Array.isArray(rows) || rows.length === 0) {
    return { decision: 'not_found', draftIds: [], reason: 'Publication not found' };
  }

  const draftRows = rows.filter((row) => !row.publishedAt);
  if (draftRows.length === 0) {
    return { decision: 'not_found', draftIds: [], reason: 'Publication draft row not found' };
  }

  // Strict draft-only attachment verification: only drafts whose current `pdfFile` matches
  // the processed attachment are eligible. If no draft matches, refuse writeback even when
  // the published version still holds the old PDF. Other locales are left untouched rather
  // than turning a missing PDF on an unrelated locale into a stale-attachment failure.
  let targetDrafts = draftRows;
  if ((expectedAttachmentVersion || '').trim() || (expectedPdfUrl || '').trim()) {
    targetDrafts = draftRows.filter((row) =>
      draftAttachmentMatches(row.pdfFile, expectedAttachmentVersion, expectedPdfUrl),
    );
    if (targetDrafts.length === 0) {
      return {
        decision: 'stale_attachment',
        draftIds: [],
        reason: 'Draft PDF attachment was removed or changed',
      };
    }
  }

  // Editorial guard across BOTH draft AND published versions in ALL locales.
  const hasExistingAck = rows.some(
    (row) => typeof row.acknowledgment === 'string' && row.acknowledgment.trim().length > 0,
  );
  if (hasExistingAck) {
    return {
      decision: 'preserved_existing',
      draftIds: [],
      reason: 'Existing acknowledgment found on draft or published version',
    };
  }

  return {
    decision: 'updated_draft',
    draftIds: targetDrafts.map((row) => row.id),
  };
}

/**
 * Atomically checks and writes `acknowledgment` to ONLY the draft row(s) of a publication
 * inside a single DB transaction (with PostgreSQL `FOR UPDATE` row locking when available
 * and conditional empty-acknowledgment update semantics).
 */
export async function applyAtomicAckDraftWrite(
  strapi: any,
  params: {
    documentId: string;
    acknowledgment: string;
    expectedAttachmentVersion?: string;
    expectedPdfUrl?: string;
  },
): Promise<AckDraftResult> {
  const cleanDocId = String(params.documentId || '').trim();
  const cleanAck = String(params.acknowledgment || '').trim();

  if (!cleanDocId) {
    return { status: 400, outcome: 'not_found', documentId: '', reason: 'documentId is required' };
  }
  if (!cleanAck) {
    return {
      status: 200,
      outcome: 'preserved_existing',
      documentId: cleanDocId,
      reason: 'Empty acknowledgment skipped',
    };
  }

  return strapi.db.transaction(async ({ trx }: any = {}) => {
    const model = strapi.getModel?.(PUBLICATION_UID);
    const tableName = model?.collectionName || 'publications';

    // Serialize concurrent writes on the same publication documentId on PostgreSQL.
    const clientName = String(trx?.client?.config?.client || '').toLowerCase();
    if (trx && (clientName.includes('pg') || clientName.includes('postgres'))) {
      await trx(tableName).where('document_id', cleanDocId).forUpdate().select('id');
    }

    const rows: AckDraftRow[] = await strapi.db.query(PUBLICATION_UID).findMany({
      where: { documentId: cleanDocId },
      select: ['id', 'documentId', 'locale', 'publishedAt', 'acknowledgment'],
      populate: {
        pdfFile: {
          select: ['id', 'documentId', 'name', 'url', 'hash', 'mime', 'size', 'updatedAt'],
        },
      },
    });

    const evaluation = evaluateAckDraftWrite(
      rows,
      cleanDocId,
      params.expectedAttachmentVersion,
      params.expectedPdfUrl,
    );

    if (evaluation.decision === 'not_found') {
      return { status: 404, outcome: 'not_found', documentId: cleanDocId, reason: evaluation.reason };
    }
    if (evaluation.decision === 'stale_attachment') {
      return {
        status: 409,
        outcome: 'stale_attachment',
        documentId: cleanDocId,
        reason: evaluation.reason,
      };
    }
    if (evaluation.decision === 'preserved_existing') {
      return {
        status: 200,
        outcome: 'preserved_existing',
        documentId: cleanDocId,
        reason: evaluation.reason,
      };
    }

    // Collect any blank/whitespace values currently on the draft rows so the conditional
    // update stays safe against a concurrent writer filling in non-empty text.
    const blankValues = Array.from(
      new Set(
        rows
          .filter((row) => !row.publishedAt && typeof row.acknowledgment === 'string' && row.acknowledgment.trim() === '')
          .map((row) => row.acknowledgment as string),
      ),
    );
    const ackBlankFilter: any[] = [{ acknowledgment: { $null: true } }, { acknowledgment: '' }];
    for (const blankVal of blankValues) {
      if (blankVal !== '') {
        ackBlankFilter.push({ acknowledgment: blankVal });
      }
    }

    const updated = await strapi.db.query(PUBLICATION_UID).updateMany({
      where: {
        id: { $in: evaluation.draftIds },
        publishedAt: { $null: true },
        $or: ackBlankFilter,
      },
      data: {
        acknowledgment: cleanAck,
        // Direct DB writes bypass the document service, so bump the timestamp explicitly.
        // The admin "modified" badge compares values, but the draft-reminder email uses updatedAt.
        updatedAt: new Date().toISOString(),
      },
    });

    const updatedCount = typeof updated === 'number' ? updated : Number(updated?.count ?? 0);
    if (updatedCount === 0) {
      return {
        status: 200,
        outcome: 'preserved_existing',
        documentId: cleanDocId,
        reason: 'Draft acknowledgment was populated concurrently',
      };
    }

    return {
      status: 200,
      outcome: 'updated_draft',
      documentId: cleanDocId,
    };
  });
}

export function createAckDraftHandler(strapi: any) {
  return async (ctx: any) => {
    const documentId = String(ctx.params?.documentId || '').trim();
    if (!documentId) {
      ctx.badRequest('documentId is required');
      return;
    }

    const body = ctx.request?.body?.data ?? ctx.request?.body ?? {};
    const acknowledgment = typeof body.acknowledgment === 'string' ? body.acknowledgment : '';
    const expectedAttachmentVersion =
      typeof body.expectedAttachmentVersion === 'string' ? body.expectedAttachmentVersion : '';
    const expectedPdfUrl =
      typeof body.expectedPdfUrl === 'string' ? body.expectedPdfUrl : '';

    if (!acknowledgment.trim()) {
      ctx.badRequest('acknowledgment is required');
      return;
    }

    try {
      const result = await applyAtomicAckDraftWrite(strapi, {
        documentId,
        acknowledgment,
        expectedAttachmentVersion,
        expectedPdfUrl,
      });
      ctx.status = result.status;
      ctx.body = {
        data: {
          outcome: result.outcome,
          documentId: result.documentId,
          ...(result.reason ? { reason: result.reason } : {}),
        },
      };
    } catch (error: any) {
      ctx.throw(500, error?.message || 'Could not update publication acknowledgment draft');
    }
  };
}

/**
 * Exposes an atomic, draft-only acknowledgment write endpoint so the PDF acknowledgment
 * pipeline can safely verify both draft and published versions (and draft `pdfFile`
 * identity) inside a single DB transaction without risking TOCTOU overwrites or
 * accidentally publishing pending editorial draft changes.
 */
export function registerPublicationAckRoute(strapi: any) {
  strapi.server.routes({
    type: 'content-api',
    routes: [
      {
        method: 'POST',
        path: '/publications/:documentId/acknowledgment-draft',
        handler: createAckDraftHandler(strapi),
        config: {
          auth: {
            scope: ['api::publication.publication.update'],
          },
        },
      },
    ],
  });
}
