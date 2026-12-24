export interface MediaFileRow {
  id: number;
  name?: string | null;
  hash?: string | null;
  ext?: string | null;
  mime?: string | null;
  size?: number | string | null;
  url?: string | null;
  previewUrl?: string | null;
  formats?: Record<string, unknown> | null;
  alternativeText?: string | null;
  caption?: string | null;
  width?: number | null;
  height?: number | null;
  createdAt?: string | Date | null;
  updatedAt?: string | Date | null;
}

export interface ParsedMediaReference {
  raw: string;
  id?: number;
  filename?: string;
  path?: string;
}

export interface MediaUsageEntry {
  contentTypeUid: string;
  contentTypeDisplayName: string;
  kind: string;
  documentId: string;
  entryTitle: string;
  fieldName?: string;
  isComponent: boolean;
  viaComponent?: string;
}

const MAX_ID_DIGITS = 15;
const MAX_LOOKUP_LENGTH = 2048;
const MAX_NESTED_URLS = 3;

function decodeSafely(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function parsePositiveId(value: unknown): number | undefined {
  const text =
    typeof value === 'number'
      ? String(value)
      : typeof value === 'string'
        ? value.trim()
        : '';
  if (!new RegExp(`^\\d{1,${MAX_ID_DIGITS}}$`).test(text)) return undefined;
  const id = Number(text);
  return Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

function parseUrlReference(raw: string, depth: number): ParsedMediaReference | null {
  let url: URL;
  try {
    // A base lets us accept relative links such as /strapi/uploads/photo.jpg.
    url = new URL(raw, 'http://localhost');
  } catch {
    return null;
  }

  for (const [key, value] of url.searchParams) {
    if (['assetid', 'fileid', 'mediaid'].includes(key.toLowerCase())) {
      const id = parsePositiveId(value);
      if (id) return { raw, id };
    }
  }

  // Image optimizers and preview proxies often wrap the real media URL in ?url=.
  const nested = url.searchParams.get('url');
  if (nested && depth < MAX_NESTED_URLS) {
    const parsedNested = parseMediaReference(nested, depth + 1);
    if (parsedNested?.id || parsedNested?.filename) {
      return parsedNested;
    }
  }

  const pathname = decodeSafely(url.pathname);
  const uploadPathMatch = pathname.match(/(?:^|\/)uploads\/(.+)$/i);
  const path = uploadPathMatch ? `/uploads/${uploadPathMatch[1]}` : pathname;
  const filename = path.split('/').filter(Boolean).pop() || '';

  if (!filename) return null;
  return {
    raw,
    path,
    filename,
  };
}

function parseMediaReference(input: unknown, depth = 0): ParsedMediaReference | null {
  if (typeof input !== 'string' && typeof input !== 'number') return null;
  const raw = String(input).trim();
  if (!raw || raw.length > MAX_LOOKUP_LENGTH) return null;

  const directId = parsePositiveId(raw);
  if (directId) return { raw, id: directId };
  if (/^\d+$/.test(raw)) return null;

  return parseUrlReference(raw, depth);
}

/**
 * Turns a pasted media URL, filename, Strapi asset link, or numeric file ID into
 * the pieces needed to match an upload file record.
 */
export function parseMediaReferenceInput(input: unknown): ParsedMediaReference | null {
  return parseMediaReference(input);
}

function normalizeUrlPath(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value.trim(), 'http://localhost');
    return decodeSafely(url.pathname).toLowerCase();
  } catch {
    return null;
  }
}

function basename(path: string): string {
  return path.split('/').filter(Boolean).pop() || '';
}

function stripExtension(filename: string): string {
  const index = filename.lastIndexOf('.');
  return index > 0 ? filename.slice(0, index) : filename;
}

function collectFormatUrls(formats: unknown, urls: string[]): void {
  if (!formats || typeof formats !== 'object') return;
  for (const value of Object.values(formats as Record<string, unknown>)) {
    if (!value || typeof value !== 'object') continue;
    const url = (value as Record<string, unknown>).url;
    if (typeof url === 'string') urls.push(url);
  }
}

function fileCandidates(file: MediaFileRow): { paths: Set<string>; names: Set<string> } {
  const paths = new Set<string>();
  const names = new Set<string>();

  const addUrl = (value: unknown) => {
    if (typeof value !== 'string' || !value.trim()) return;
    const path = normalizeUrlPath(value);
    if (path) {
      paths.add(path);
      names.add(basename(path));
      names.add(stripExtension(basename(path)));
    }
    const trimmed = value.trim().toLowerCase();
    names.add(trimmed);
    names.add(stripExtension(trimmed));
  };

  addUrl(file.url);
  addUrl(file.previewUrl);

  const formatUrls: string[] = [];
  collectFormatUrls(file.formats, formatUrls);
  for (const url of formatUrls) addUrl(url);

  const name = typeof file.name === 'string' ? file.name.trim() : '';
  if (name) {
    names.add(name.toLowerCase());
    names.add(stripExtension(name.toLowerCase()));
  }

  const hash = typeof file.hash === 'string' ? file.hash.trim() : '';
  const ext = typeof file.ext === 'string' ? file.ext.trim() : '';
  if (hash) {
    const hashLower = hash.toLowerCase();
    names.add(hashLower);
    names.add(`${hashLower}${ext.toLowerCase()}`);
  }

  return { paths, names };
}

export function matchMediaFile(file: MediaFileRow, reference: ParsedMediaReference): boolean {
  if (reference.id) return Number(file.id) === reference.id;

  const candidates = fileCandidates(file);
  if (reference.path && candidates.paths.has(reference.path.toLowerCase())) {
    return true;
  }
  const filename = reference.filename?.toLowerCase();
  if (filename) {
    return candidates.names.has(filename) || candidates.names.has(stripExtension(filename));
  }
  return false;
}

export function resolveMediaFiles(
  files: MediaFileRow[],
  input: unknown,
): { reference: ParsedMediaReference; files: MediaFileRow[] } | null {
  const reference = parseMediaReference(input);
  if (!reference) return null;

  const matches = files.filter((file) => matchMediaFile(file, reference));
  matches.sort((a, b) => Number(a.id) - Number(b.id));
  return { reference, files: matches };
}

export function dedupeUsages(usages: unknown): MediaUsageEntry[] {
  if (!Array.isArray(usages)) return [];

  const seen = new Set<string>();
  const result: MediaUsageEntry[] = [];

  for (const raw of usages) {
    if (!raw || typeof raw !== 'object') continue;
    const usage = raw as Record<string, unknown>;
    const contentTypeUid = String(usage.contentTypeUid || '').trim();
    const documentId = String(usage.documentId || '').trim();
    if (!contentTypeUid || !documentId) continue;

    const fieldName = typeof usage.fieldName === 'string' ? usage.fieldName : '';
    const key = `${contentTypeUid}::${documentId}::${fieldName}`;
    if (seen.has(key)) continue;
    seen.add(key);

    result.push({
      contentTypeUid,
      contentTypeDisplayName: String(
        usage.contentTypeDisplayName || contentTypeUid,
      ),
      kind: String(usage.kind || 'collectionType'),
      documentId,
      entryTitle: String(usage.entryTitle || `#${documentId}`),
      ...(fieldName ? { fieldName } : {}),
      isComponent: Boolean(usage.isComponent),
      ...(typeof usage.viaComponent === 'string' && usage.viaComponent
        ? { viaComponent: usage.viaComponent }
        : {}),
    });
  }

  result.sort(
    (a, b) =>
      a.contentTypeDisplayName.localeCompare(b.contentTypeDisplayName) ||
      a.entryTitle.localeCompare(b.entryTitle) ||
      (a.fieldName || '').localeCompare(b.fieldName || ''),
  );
  return result;
}

export function summarizeMediaFile(file: MediaFileRow) {
  const numericSize =
    typeof file.size === 'number'
      ? file.size
      : typeof file.size === 'string' && file.size.trim()
        ? Number(file.size)
        : null;

  return {
    id: Number(file.id),
    name: typeof file.name === 'string' ? file.name : null,
    url: typeof file.url === 'string' ? file.url : null,
    mime: typeof file.mime === 'string' ? file.mime : null,
    ext: typeof file.ext === 'string' ? file.ext : null,
    size: numericSize !== null && Number.isFinite(numericSize) ? numericSize : null,
    width: typeof file.width === 'number' ? file.width : null,
    height: typeof file.height === 'number' ? file.height : null,
    alternativeText:
      typeof file.alternativeText === 'string' ? file.alternativeText : null,
    caption: typeof file.caption === 'string' ? file.caption : null,
    createdAt: file.createdAt ?? null,
    updatedAt: file.updatedAt ?? null,
  };
}
