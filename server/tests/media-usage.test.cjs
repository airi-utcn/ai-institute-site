const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const cache = new Map();

function loadTsFile(filename) {
  const resolved = path.resolve(filename);
  if (cache.has(resolved)) return cache.get(resolved);

  const source = fs.readFileSync(resolved, 'utf8');
  const js = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;

  const module = { exports: {} };
  cache.set(resolved, module.exports);
  const localRequire = (request) => {
    if (request.startsWith('.')) {
      let target = path.resolve(path.dirname(resolved), request);
      if (!path.extname(target)) target += '.ts';
      return loadTsFile(target);
    }
    return require(request);
  };
  new Function('exports', 'module', 'require', '__filename', '__dirname', js)(
    module.exports,
    module,
    localRequire,
    resolved,
    path.dirname(resolved),
  );
  cache.set(resolved, module.exports);
  return module.exports;
}

const media = loadTsFile(path.join(root, 'src/api/media-usage/media-usage.ts'));
const route = loadTsFile(path.join(root, 'src/api/media-usage/lookup-route.ts'));
const admin = loadTsFile(path.join(root, 'src/admin/media-usage/media-usage.ts'));

const uploads = [
  {
    id: 1,
    name: 'My Photo.jpg',
    hash: 'my_photo_ab12',
    ext: '.jpg',
    mime: 'image/jpeg',
    size: 2048,
    url: '/uploads/my_photo_ab12.jpg',
    formats: { thumbnail: { url: '/uploads/thumbnail_my_photo_ab12.jpg' } },
  },
  {
    id: 2,
    name: 'report.pdf',
    hash: 'report_cd34',
    ext: '.pdf',
    mime: 'application/pdf',
    size: 4096,
    url: '/uploads/report_cd34.pdf',
  },
];

test('parses numeric IDs, upload URLs, filenames and admin asset links', () => {
  assert.deepEqual(media.parseMediaReferenceInput('42'), { raw: '42', id: 42 });
  assert.equal(media.parseMediaReferenceInput('0'), null);
  assert.equal(media.parseMediaReferenceInput('   '), null);

  const full = media.parseMediaReferenceInput(
    'https://airi.utcluj.ro/strapi/uploads/my_photo_ab12.jpg?updatedAt=2026-01-01',
  );
  assert.equal(full.filename, 'my_photo_ab12.jpg');
  assert.equal(full.path, '/uploads/my_photo_ab12.jpg');

  const encoded = media.parseMediaReferenceInput(
    'https://airi.utcluj.ro/strapi/uploads/my%20photo.jpg',
  );
  assert.equal(encoded.filename, 'my photo.jpg');

  const adminLink = media.parseMediaReferenceInput(
    'https://airi.utcluj.ro/strapi/admin/media-library?assetId=77',
  );
  assert.equal(adminLink.id, 77);

  const optimized = media.parseMediaReferenceInput(
    `https://airi.utcluj.ro/_next/image?url=${encodeURIComponent(
      'https://airi.utcluj.ro/strapi/uploads/my_photo_ab12.jpg',
    )}&w=640&q=75`,
  );
  assert.equal(optimized.filename, 'my_photo_ab12.jpg');

  assert.equal(
    media.parseMediaReferenceInput('/uploads/report_cd34.pdf').path,
    '/uploads/report_cd34.pdf',
  );
});

test('matches upload files by URL, filename, hash and generated format URL', () => {
  const idsFor = (query) =>
    media.resolveMediaFiles(uploads, query).files.map((file) => file.id);

  assert.deepEqual(idsFor('https://airi.utcluj.ro/strapi/uploads/my_photo_ab12.jpg'), [1]);
  assert.deepEqual(idsFor('My Photo.jpg'), [1]);
  assert.deepEqual(idsFor('my_photo_ab12.jpg'), [1]);
  assert.deepEqual(idsFor('https://airi.utcluj.ro/strapi/uploads/thumbnail_my_photo_ab12.jpg'), [1]);
  assert.deepEqual(idsFor('/uploads/report_cd34.pdf'), [2]);
  assert.deepEqual(idsFor('2'), [2]);
  assert.deepEqual(idsFor('/uploads/unknown.jpg'), []);
});

test('dedupes usages with the same content entry and field', () => {
  const usages = media.dedupeUsages([
    {
      contentTypeUid: 'api::news-article.news-article',
      contentTypeDisplayName: 'News Article',
      kind: 'collectionType',
      documentId: 'doc-1',
      entryTitle: 'Lab opening',
      fieldName: 'cover',
      isComponent: false,
    },
    {
      contentTypeUid: 'api::news-article.news-article',
      contentTypeDisplayName: 'News Article',
      kind: 'collectionType',
      documentId: 'doc-1',
      entryTitle: 'Lab opening',
      fieldName: 'cover',
      isComponent: false,
    },
    {
      contentTypeUid: 'api::laboratory.laboratory',
      contentTypeDisplayName: 'Laboratory',
      kind: 'collectionType',
      documentId: 'doc-2',
      entryTitle: 'AI Lab',
      fieldName: 'hero',
      isComponent: false,
      viaComponent: 'Hero',
    },
  ]);

  assert.equal(usages.length, 2);
  assert.deepEqual(
    usages.map((usage) => `${usage.contentTypeUid}:${usage.documentId}:${usage.fieldName}`),
    ['api::laboratory.laboratory:doc-2:hero', 'api::news-article.news-article:doc-1:cover'],
  );
});

test('lookup handler resolves a pasted URL and loads usage from the media-usage plugin', async () => {
  const calls = [];
  let loadedFilesOptions = null;
  const ctx = {
    query: { q: 'https://airi.utcluj.ro/strapi/uploads/my_photo_ab12.jpg' },
    body: null,
    status: 200,
    headers: {},
    set(key, value) {
      this.headers[key] = value;
    },
    badRequest(message) {
      this.status = 400;
      this.body = { error: { message } };
    },
  };
  const strapi = {
    db: {
      query(uid) {
        assert.equal(uid, 'plugin::upload.file');
        return {
          async findMany(options) {
            loadedFilesOptions = options;
            return uploads;
          },
        };
      },
    },
    plugin(id) {
      assert.equal(id, 'media-usage');
      return {
        service(name) {
          assert.equal(name, 'mediaUsage');
          return {
            async getFileUsages(fileId) {
              calls.push(fileId);
              return [
                {
                  contentTypeUid: 'api::home-page.home-page',
                  contentTypeDisplayName: 'Home Page',
                  kind: 'singleType',
                  documentId: 'home',
                  entryTitle: 'Home',
                  fieldName: 'hero',
                  isComponent: false,
                },
                {
                  contentTypeUid: 'api::home-page.home-page',
                  contentTypeDisplayName: 'Home Page',
                  kind: 'singleType',
                  documentId: 'home',
                  entryTitle: 'Home',
                  fieldName: 'hero',
                  isComponent: false,
                },
              ];
            },
          };
        },
      };
    },
    log: { warn() {}, error() {} },
  };

  await route.createMediaUsageLookupHandler(strapi)(ctx);

  assert.deepEqual(calls, [1]);
  assert.equal(loadedFilesOptions.select.includes('url'), true);
  assert.equal(ctx.headers['Cache-Control'], 'no-store');
  assert.equal(ctx.body.data.files.length, 1);
  assert.equal(ctx.body.data.files[0].id, 1);
  assert.equal(ctx.body.data.files[0].size, 2048);
  assert.equal(ctx.body.data.files[0].usages.length, 1);
  assert.equal(ctx.body.data.files[0].usages[0].contentTypeDisplayName, 'Home Page');
});

test('lookup handler rejects empty queries and reports usage loading failures', async () => {
  const badCtx = {
    query: {},
    status: 200,
    body: null,
    badRequest(message) {
      this.status = 400;
      this.body = { error: { message } };
    },
  };
  await route.createMediaUsageLookupHandler({})(badCtx);
  assert.equal(badCtx.status, 400);

  const ctx = {
    query: { q: 'report.pdf' },
    status: 200,
    body: null,
    set() {},
  };
  const strapi = {
    db: {
      query() {
        return { async findMany() { return uploads; } };
      },
    },
    plugin() {
      return {
        service() {
          return { async getFileUsages() { throw new Error('table missing'); } };
        },
      };
    },
    log: { warn() {}, error() {} },
  };
  await route.createMediaUsageLookupHandler(strapi)(ctx);
  assert.equal(ctx.body.data.files[0].id, 2);
  assert.deepEqual(ctx.body.data.files[0].usages, []);
  assert.match(ctx.body.data.files[0].usageError, /Could not load usage/);
});

test('admin helpers build correct Content Manager links and file metadata', () => {
  assert.equal(
    admin.contentManagerPath({
      contentTypeUid: 'api::home-page.home-page',
      kind: 'singleType',
      documentId: 'home',
      isComponent: false,
    }),
    '/content-manager/single-types/api::home-page.home-page',
  );
  assert.equal(
    admin.contentManagerPath({
      contentTypeUid: 'api::news-article.news-article',
      kind: 'collectionType',
      documentId: 'doc-1',
      isComponent: false,
    }),
    '/content-manager/collection-types/api::news-article.news-article/doc-1',
  );
  assert.equal(
    admin.contentManagerPath({
      contentTypeUid: 'shared.media',
      kind: 'component',
      documentId: 'c-1',
      isComponent: true,
    }),
    null,
  );
  assert.equal(admin.formatFileSize(2048), '2.0 KB');
  assert.equal(admin.isImageFile({ mime: 'image/jpeg', ext: '.jpg' }), true);
  assert.equal(admin.isImageFile({ mime: 'application/pdf', ext: '.pdf' }), false);
  assert.equal(
    admin.resolveBackendUrl('/uploads/photo.jpg', 'https://airi.utcluj.ro/strapi/'),
    'https://airi.utcluj.ro/strapi/uploads/photo.jpg',
  );
  assert.equal(
    admin.usageLocation({ viaComponent: 'Hero', fieldName: 'image' }),
    'in Hero',
  );
});
