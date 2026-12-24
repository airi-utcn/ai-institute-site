import {
  dedupeUsages,
  parseMediaReferenceInput,
  resolveMediaFiles,
  summarizeMediaFile,
  type MediaFileRow,
} from './media-usage';

const UPLOAD_FILE_UID = 'plugin::upload.file';
const MAX_RESULTS = 20;
const FILE_FIELDS = [
  'id',
  'name',
  'hash',
  'ext',
  'mime',
  'size',
  'url',
  'previewUrl',
  'formats',
  'alternativeText',
  'caption',
  'width',
  'height',
  'createdAt',
  'updatedAt',
];

function firstQueryValue(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return '';
}

export interface MediaUsageLookupOptions {
  getFileUsages?: (fileId: number) => Promise<unknown>;
}

export function createMediaUsageLookupHandler(
  strapi: any,
  options: MediaUsageLookupOptions = {},
) {
  return async (ctx: any) => {
    const query = firstQueryValue(
      ctx.query?.q,
      ctx.query?.query,
      ctx.query?.url,
      ctx.query?.id,
    );

    if (!query) {
      return ctx.badRequest('Provide a media URL, filename or file ID.');
    }
    if (!parseMediaReferenceInput(query)) {
      return ctx.badRequest('That media link, filename or ID could not be parsed.');
    }

    let rows: MediaFileRow[];
    try {
      rows = await strapi.db.query(UPLOAD_FILE_UID).findMany({
        select: FILE_FIELDS,
        orderBy: { id: 'asc' },
      });
    } catch (error: any) {
      strapi.log?.error?.('[media-usage] Failed to load upload files', error);
      ctx.status = 500;
      ctx.body = { error: { message: 'Could not read the Media Library.' } };
      return;
    }

    const resolved = resolveMediaFiles(rows || [], query);
    if (!resolved || resolved.files.length === 0) {
      ctx.set('Cache-Control', 'no-store');
      ctx.body = { data: { query, files: [] } };
      return;
    }

    const loadUsages =
      options.getFileUsages ||
      (async (fileId: number) => {
        const service = strapi.plugin?.('media-usage')?.service?.('mediaUsage');
        if (!service || typeof service.getFileUsages !== 'function') {
          throw new Error('The media-usage plugin service is unavailable.');
        }
        return service.getFileUsages(fileId);
      });

    const files = await Promise.all(
      resolved.files.slice(0, MAX_RESULTS).map(async (file) => {
        const summary = summarizeMediaFile(file);
        try {
          const usages = await loadUsages(Number(file.id));
          return { ...summary, usages: dedupeUsages(usages) };
        } catch (error: any) {
          strapi.log?.warn?.(
            `[media-usage] Failed to load usage for file ${file.id}: ${error?.message || error}`,
          );
          return {
            ...summary,
            usages: [],
            usageError: 'Could not load usage data for this file.',
          };
        }
      }),
    );

    ctx.set('Cache-Control', 'no-store');
    ctx.body = { data: { query, files } };
  };
}

/**
 * Admin-only endpoint used by the custom "Media usage" page. It accepts a
 * pasted media URL/filename/ID so an editor does not have to search the Media
 * Library manually before checking where an asset is referenced.
 */
export function registerMediaUsageLookupRoute(strapi: any) {
  strapi.server.routes({
    type: 'admin',
    routes: [
      {
        method: 'GET',
        path: '/media-usage/lookup',
        handler: createMediaUsageLookupHandler(strapi),
        config: {
          policies: ['admin::isAuthenticatedAdmin'],
        },
      },
    ],
  });
}
