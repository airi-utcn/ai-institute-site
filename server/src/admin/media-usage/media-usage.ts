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

export interface MediaUsageFile {
  id: number;
  name: string | null;
  url: string | null;
  mime: string | null;
  ext: string | null;
  size: number | null;
  width: number | null;
  height: number | null;
  alternativeText: string | null;
  caption: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  usages: MediaUsageEntry[];
  usageError?: string;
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
      contentTypeDisplayName: String(usage.contentTypeDisplayName || contentTypeUid),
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
  return result;
}

export function contentManagerPath(usage: MediaUsageEntry): string | null {
  if (usage.isComponent || usage.kind === 'component') return null;
  const uid = usage.contentTypeUid;
  if (usage.kind === 'singleType') {
    return `/content-manager/single-types/${uid}`;
  }
  return `/content-manager/collection-types/${uid}/${usage.documentId}`;
}

export function formatFileSize(size: number | null | undefined): string {
  if (typeof size !== 'number' || !Number.isFinite(size) || size < 0) return '';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  if (size < 1024 * 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  return `${(size / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function isImageFile(file: Pick<MediaUsageFile, 'mime' | 'ext'>): boolean {
  if (typeof file.mime === 'string' && /^image\//i.test(file.mime)) return true;
  return typeof file.ext === 'string' && /^\.(png|jpe?g|gif|webp|svg|avif)$/i.test(file.ext);
}

export function resolveBackendUrl(
  url: string | null | undefined,
  backendUrl?: string | null,
): string {
  if (typeof url !== 'string' || !url.trim()) return '';
  const value = url.trim();
  if (/^https?:\/\//i.test(value) || value.startsWith('//')) return value;
  const base = typeof backendUrl === 'string' ? backendUrl.replace(/\/+$/, '') : '';
  return `${base}${value.startsWith('/') ? '' : '/'}${value}`;
}

export function usageLocation(usage: MediaUsageEntry): string {
  if (usage.viaComponent) return `in ${usage.viaComponent}`;
  if (usage.fieldName) return `via ${usage.fieldName}`;
  return '';
}
