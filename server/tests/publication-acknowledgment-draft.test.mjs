import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  applyAtomicAckDraftWrite,
  createAckDraftHandler,
  draftAttachmentMatches,
  evaluateAckDraftWrite,
  registerPublicationAckRoute,
} from '../src/api/publication/ack-route.ts';

function createMockStrapi(initialRows, { dbClient = 'sqlite', onBeforeUpdate = null } = {}) {
  const rows = initialRows.map((row) => ({ ...row }));
  let transactionCount = 0;
  let forUpdateCalled = false;
  let updateCalls = 0;

  const trx = (tableName) => ({
    where(col, val) {
      assert.equal(tableName, 'publications');
      assert.equal(col, 'document_id');
      return {
        forUpdate() {
          forUpdateCalled = true;
          return {
            async select() {
              return rows.filter((r) => r.documentId === val).map((r) => ({ id: r.id }));
            },
          };
        },
      };
    },
  });
  trx.client = { config: { client: dbClient } };

  const strapi = {
    getModel: () => ({ collectionName: 'publications' }),
    db: {
      async transaction(fn) {
        transactionCount += 1;
        return fn({ trx });
      },
      query(uid) {
        assert.equal(uid, 'api::publication.publication');
        return {
          async findMany({ where }) {
            return rows
              .filter((r) => r.documentId === where.documentId)
              .map((r) => ({ ...r, pdfFile: r.pdfFile ? { ...r.pdfFile } : null }));
          },
          async updateMany({ where, data }) {
            updateCalls += 1;
            if (typeof onBeforeUpdate === 'function') {
              await onBeforeUpdate(rows);
            }
            const allowedIds = new Set(where.id?.$in || []);
            const orConds = where.$or || [];
            let count = 0;
            for (const row of rows) {
              if (!allowedIds.has(row.id)) continue;
              if (where.publishedAt?.$null && row.publishedAt != null) continue;
              const matchesBlank = orConds.some((cond) => {
                if (cond.acknowledgment?.$null) return row.acknowledgment == null;
                return row.acknowledgment === cond.acknowledgment;
              });
              if (!matchesBlank) continue;
              row.acknowledgment = data.acknowledgment;
              if (data.updatedAt) row.updatedAt = data.updatedAt;
              count += 1;
            }
            return { count };
          },
        };
      },
    },
  };

  return {
    strapi,
    rows,
    stats: () => ({ transactionCount, forUpdateCalled, updateCalls }),
  };
}

const SAMPLE_PDF = {
  id: 42,
  documentId: 'media-doc-42',
  hash: 'paper_abc123',
  url: '/uploads/paper_abc123.pdf',
  updatedAt: '2026-12-08T10:00:00.000Z',
};

const EXPECTED_ATT =
  'doc_id=media-doc-42|hash=paper_abc123|updated=2026-12-08T10:00:00.000Z|url=/uploads/paper_abc123.pdf';

test('updates draft only, preserves published version and unpublished draft title edits', async () => {
  const { strapi, rows, stats } = createMockStrapi(
    [
      {
        id: 1,
        documentId: 'pub-1',
        locale: 'en',
        title: 'Unpublished Draft Title WIP',
        publishedAt: null,
        acknowledgment: null,
        pdfFile: SAMPLE_PDF,
      },
      {
        id: 2,
        documentId: 'pub-1',
        locale: 'en',
        title: 'Live Published Title',
        publishedAt: '2026-12-01T00:00:00.000Z',
        acknowledgment: null,
        pdfFile: SAMPLE_PDF,
      },
    ],
    { dbClient: 'postgres' },
  );

  const result = await applyAtomicAckDraftWrite(strapi, {
    documentId: 'pub-1',
    acknowledgment: 'Funded by Horizon Europe Grant 101136216.',
    expectedAttachmentVersion: EXPECTED_ATT,
    expectedPdfUrl: '/uploads/paper_abc123.pdf',
  });

  assert.equal(result.status, 200);
  assert.equal(result.outcome, 'updated_draft');
  assert.equal(stats().transactionCount, 1);
  assert.equal(stats().forUpdateCalled, true);

  // Draft updated, title intact; published completely untouched
  assert.equal(rows[0].acknowledgment, 'Funded by Horizon Europe Grant 101136216.');
  assert.equal(rows[0].title, 'Unpublished Draft Title WIP');
  assert.equal(rows[0].publishedAt, null);
  assert.ok(rows[0].updatedAt, 'draft updatedAt must be bumped by the direct DB write');
  assert.equal(rows[1].acknowledgment, null);
  assert.equal(rows[1].title, 'Live Published Title');
  assert.equal(rows[1].updatedAt, undefined, 'published row must not be touched');
});

test('preserves editor acknowledgment saved in draft (does not overwrite)', async () => {
  const { strapi, rows, stats } = createMockStrapi([
    {
      id: 1,
      documentId: 'pub-2',
      locale: 'en',
      publishedAt: null,
      acknowledgment: 'Editor manually saved this while job was running.',
      pdfFile: SAMPLE_PDF,
    },
    {
      id: 2,
      documentId: 'pub-2',
      locale: 'en',
      publishedAt: '2026-12-01T00:00:00.000Z',
      acknowledgment: null,
      pdfFile: SAMPLE_PDF,
    },
  ]);

  const result = await applyAtomicAckDraftWrite(strapi, {
    documentId: 'pub-2',
    acknowledgment: 'AI extracted text that must NOT overwrite editor.',
    expectedAttachmentVersion: EXPECTED_ATT,
    expectedPdfUrl: '/uploads/paper_abc123.pdf',
  });

  assert.equal(result.status, 200);
  assert.equal(result.outcome, 'preserved_existing');
  assert.equal(stats().updateCalls, 0);
  assert.equal(rows[0].acknowledgment, 'Editor manually saved this while job was running.');
});

test('preserves acknowledgment when present on published row or another locale', async () => {
  const { strapi, rows, stats } = createMockStrapi([
    {
      id: 1,
      documentId: 'pub-3',
      locale: 'en',
      publishedAt: null,
      acknowledgment: '',
      pdfFile: SAMPLE_PDF,
    },
    {
      id: 2,
      documentId: 'pub-3',
      locale: 'ro',
      publishedAt: '2026-12-01T00:00:00.000Z',
      acknowledgment: 'Text existent pe versiunea publicata.',
      pdfFile: SAMPLE_PDF,
    },
  ]);

  const result = await applyAtomicAckDraftWrite(strapi, {
    documentId: 'pub-3',
    acknowledgment: 'AI extracted text',
    expectedAttachmentVersion: EXPECTED_ATT,
    expectedPdfUrl: '/uploads/paper_abc123.pdf',
  });

  assert.equal(result.status, 200);
  assert.equal(result.outcome, 'preserved_existing');
  assert.equal(stats().updateCalls, 0);
  assert.equal(rows[0].acknowledgment, '');
});

test('updates only the matching locale draft instead of failing on unrelated locale rows', async () => {
  const { strapi, rows } = createMockStrapi([
    {
      id: 1,
      documentId: 'pub-locales',
      locale: 'en',
      publishedAt: null,
      acknowledgment: '',
      pdfFile: SAMPLE_PDF,
    },
    {
      id: 2,
      documentId: 'pub-locales',
      locale: 'ro',
      publishedAt: null,
      acknowledgment: '',
      pdfFile: null, // second locale has no PDF attached
    },
  ]);

  const result = await applyAtomicAckDraftWrite(strapi, {
    documentId: 'pub-locales',
    acknowledgment: 'Funded by Horizon Europe Grant 101136216.',
    expectedAttachmentVersion: EXPECTED_ATT,
    expectedPdfUrl: '/uploads/paper_abc123.pdf',
  });

  assert.equal(result.status, 200);
  assert.equal(result.outcome, 'updated_draft');
  assert.equal(rows[0].acknowledgment, 'Funded by Horizon Europe Grant 101136216.');
  assert.equal(rows[1].acknowledgment, '', 'other locale draft must stay untouched');
});

test('refuses write (409 stale_attachment) when PDF was removed from draft even if published still has it', async () => {
  const { strapi, rows, stats } = createMockStrapi([
    {
      id: 1,
      documentId: 'pub-4',
      locale: 'en',
      publishedAt: null,
      acknowledgment: null,
      pdfFile: null, // Editor removed PDF from draft!
    },
    {
      id: 2,
      documentId: 'pub-4',
      locale: 'en',
      publishedAt: '2026-12-01T00:00:00.000Z',
      acknowledgment: null,
      pdfFile: SAMPLE_PDF, // Published still has the old PDF!
    },
  ]);

  const result = await applyAtomicAckDraftWrite(strapi, {
    documentId: 'pub-4',
    acknowledgment: 'Extracted from old PDF before removal.',
    expectedAttachmentVersion: EXPECTED_ATT,
    expectedPdfUrl: '/uploads/paper_abc123.pdf',
  });

  assert.equal(result.status, 409);
  assert.equal(result.outcome, 'stale_attachment');
  assert.equal(stats().updateCalls, 0);
  assert.equal(rows[0].acknowledgment, null);
  assert.equal(rows[1].acknowledgment, null);
});

test('refuses write (409 stale_attachment) when draft PDF was replaced with a newer file', async () => {
  const { strapi, rows, stats } = createMockStrapi([
    {
      id: 1,
      documentId: 'pub-5',
      locale: 'en',
      publishedAt: null,
      acknowledgment: null,
      pdfFile: {
        id: 99,
        documentId: 'media-doc-99',
        hash: 'paper_v2',
        url: '/uploads/paper_v2.pdf',
        updatedAt: '2026-12-08T12:00:00.000Z',
      },
    },
  ]);

  const result = await applyAtomicAckDraftWrite(strapi, {
    documentId: 'pub-5',
    acknowledgment: 'Old v1 extracted text',
    expectedAttachmentVersion: EXPECTED_ATT,
    expectedPdfUrl: '/uploads/paper_abc123.pdf',
  });

  assert.equal(result.status, 409);
  assert.equal(result.outcome, 'stale_attachment');
  assert.equal(stats().updateCalls, 0);
  assert.equal(rows[0].acknowledgment, null);
});

test('conditional atomic update protects against concurrent editor save between read and write', async () => {
  const { strapi, rows } = createMockStrapi(
    [
      {
        id: 1,
        documentId: 'pub-race',
        locale: 'en',
        publishedAt: null,
        acknowledgment: null,
        pdfFile: SAMPLE_PDF,
      },
    ],
    {
      onBeforeUpdate: (liveRows) => {
        // Simulate an editor committing their own acknowledgment right before our UPDATE executes
        liveRows[0].acknowledgment = 'Concurrent editor save wins!';
      },
    },
  );

  const result = await applyAtomicAckDraftWrite(strapi, {
    documentId: 'pub-race',
    acknowledgment: 'Pipeline extraction loses race safely',
    expectedAttachmentVersion: EXPECTED_ATT,
    expectedPdfUrl: '/uploads/paper_abc123.pdf',
  });

  assert.equal(result.status, 200);
  assert.equal(result.outcome, 'preserved_existing');
  assert.equal(rows[0].acknowledgment, 'Concurrent editor save wins!');
});

test('returns 404 not_found for unknown publication and validates handler/route registration', async () => {
  const { strapi } = createMockStrapi([]);
  const missing = await applyAtomicAckDraftWrite(strapi, {
    documentId: 'missing-doc',
    acknowledgment: 'Grant 123',
  });
  assert.equal(missing.status, 404);
  assert.equal(missing.outcome, 'not_found');

  // Verify timestamp normalization matches Date vs ISO string
  assert.equal(
    draftAttachmentMatches(
      { ...SAMPLE_PDF, updatedAt: new Date('2026-12-08T10:00:00.000Z') },
      EXPECTED_ATT,
      '/uploads/paper_abc123.pdf',
    ),
    true,
  );
  assert.equal(evaluateAckDraftWrite([], 'x').decision, 'not_found');

  // Handler rejects empty acknowledgment with 400
  const handler = createAckDraftHandler(strapi);
  let badRequestMsg = null;
  await handler({
    params: { documentId: 'pub-1' },
    request: { body: { data: { acknowledgment: '   ' } } },
    badRequest(msg) {
      badRequestMsg = msg;
    },
  });
  assert.equal(badRequestMsg, 'acknowledgment is required');

  // Route registers with content-api + publication.update auth scope
  let registered = null;
  registerPublicationAckRoute({
    server: {
      routes(def) {
        registered = def;
      },
    },
  });
  assert.equal(registered.type, 'content-api');
  assert.equal(registered.routes.length, 1);
  assert.equal(registered.routes[0].method, 'POST');
  assert.equal(registered.routes[0].path, '/publications/:documentId/acknowledgment-draft');
  assert.deepEqual(registered.routes[0].config.auth.scope, ['api::publication.publication.update']);
});
