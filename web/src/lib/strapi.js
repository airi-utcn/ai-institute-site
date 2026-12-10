import { unstable_cache } from 'next/cache';
import { getEnv, normalizeBaseUrl, requireEnv } from './env';
import { buildSrcSetFromFormats } from './media';
import { AIRI_AFFILIATION, mergePublicationAuthors, normalizePublicationSourceKind, publicationExternalUrl } from './publication';
import {
  PUBLICATION_PAGE_SIZE,
  PUBLICATION_SORT_OPTIONS,
} from './publicationQuery';
import { getPreviewSession } from './preview-session';
import { toPublicationSlug } from './slug';

const isServer = typeof window === 'undefined';

const getStrapiPublicUrl = () => {
  const raw = requireEnv(['NEXT_PUBLIC_STRAPI_URL', 'PUBLIC_STRAPI_URL'], {
    where: 'Strapi public base URL (used for media URLs returned to the browser)',
  });
  return normalizeBaseUrl(raw);
};

const getStrapiInternalUrl = () => {
  const raw = getEnv('STRAPI_INTERNAL_URL', 'STRAPI_URL');
  return raw ? normalizeBaseUrl(raw) : '';
};

const getStrapiApiBaseUrl = () => {
  if (!isServer) return getStrapiPublicUrl();

  const internal = getStrapiInternalUrl();
  if (internal) return internal;

  // Fall back to the public URL on the server only if an internal URL isn't provided.
  // In Docker, this usually means you should set STRAPI_INTERNAL_URL=http://strapi:1337.
  return getStrapiPublicUrl();
};

const DEFAULT_REVALIDATE_SECONDS = 60; // 1 minute

// Buckets used by UI tabs; keep normalized values to avoid client-side filtering.
export const PERSON_TYPE_FILTERS = {
  staff: ['staff', 'personal'],
  researchers: ['researcher', 'research'],
  visiting: ['visiting'],
  students: ['student'],
  external: ['external', 'collaborator'],
  alumni: ['alumni', 'alumnus'],
};

const toArray = (value) => (Array.isArray(value) ? value : value ? [value] : []);

const stripHtml = (value) =>
  typeof value === 'string'
    ? value
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    : '';

const normalizeExternalUrl = (value) => {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return '';

  if (/^https?:\/\//i.test(raw)) return raw;
  if (/^www\./i.test(raw) || /\.[a-z]{2,}(\/|$)/i.test(raw)) return `https://${raw}`;

  return '';
};

const resolveMediaUrl = (media) => {
  if (!media) return '';

  if (typeof media === 'string') {
    const rawUrl = media.trim();
    if (!rawUrl) return '';
    if (/^https?:\/\//i.test(rawUrl)) return rawUrl;
    const baseUrl = getStrapiPublicUrl();
    return `${baseUrl}${rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`}`;
  }

  const data = Array.isArray(media?.data) ? media.data[0] : media?.data ?? media;
  if (!data) return '';

  const url = data?.attributes?.url || data?.url;
  if (!url || typeof url !== 'string') return '';

  if (/^https?:\/\//i.test(url)) return url;
  const baseUrl = getStrapiPublicUrl();
  return `${baseUrl}${url.startsWith('/') ? url : `/${url}`}`;
};

/**
 * Resolve the relative URLs Strapi returns inside `formats` to absolute ones,
 * so they can be used verbatim in a `srcset`.
 */
const resolveMediaFormats = (formats) => {
  if (!formats || typeof formats !== 'object') return null;

  const resolved = {};
  for (const [key, format] of Object.entries(formats)) {
    if (!format?.url) continue;
    resolved[key] = { ...format, url: resolveMediaUrl(format.url) };
  }

  return Object.keys(resolved).length ? resolved : null;
};

/**
 * Normalize a Strapi media value into the frontend media shape.
 * Keep URL-only fields compatible while preserving metadata where available.
 */
export const resolveMediaData = (media) => {
  if (!media) return null;

  if (typeof media === 'string') {
    const url = resolveMediaUrl(media);
    return url
      ? {
          id: null,
          url,
          name: '',
          alt: '',
          caption: '',
          mime: '',
          width: null,
          height: null,
          focalPoint: null,
          formats: null,
          srcSet: '',
        }
      : null;
  }

  const data = Array.isArray(media?.data) ? media.data[0] : media?.data ?? media;
  if (!data) return null;

  const attrs = data?.attributes ?? data ?? {};
  const url = resolveMediaUrl(data);
  if (!url) return null;

  const formats = resolveMediaFormats(attrs.formats);

  return {
    id: data?.id ?? null,
    url,
    name: attrs.name || '',
    mime: attrs.mime || '',
    ext: attrs.ext || '',
    size: typeof attrs.size === 'number' ? attrs.size : null,
    alt: attrs.alternativeText || '',
    caption: attrs.caption || '',
    width: attrs.width || null,
    height: attrs.height || null,
    focalPoint: attrs.focalPoint || null,
    formats,
    srcSet: buildSrcSetFromFormats({
      url,
      formats: attrs.formats,
      width: attrs.width,
      resolveUrl: resolveMediaUrl,
    }),
  };
};

const normalizePerson = (person) => {
  if (!person) return null;
  const attrs = person?.attributes ?? person ?? {};
  return {
    id: person?.id ?? null,
    name: `${attrs.firstName || ''} ${attrs.lastName || ''}`.trim() || '',
    slug: attrs.slug || '',
    title: attrs.title || '',
    image: resolveMediaUrl(attrs.portrait || attrs.profileImage),
    imageAlt: resolveMediaData(attrs.portrait || attrs.profileImage)?.alt || '',
    imageSrcSet: resolveMediaData(attrs.portrait || attrs.profileImage)?.srcSet || '',
  };
};

const setPopulate = (params, baseKey, config = {}) => {
  const fields = Array.isArray(config.fields) ? config.fields : [];

  const nestedPopulate = config.populate && typeof config.populate === 'object' ? config.populate : {};
  const fragments = config.on && typeof config.on === 'object' ? config.on : {};
  const hasNestedPopulate = Object.keys(nestedPopulate).length > 0 || Object.keys(fragments).length > 0;

  // Strapi v5: when a populate entry has sub-keys (fields/populate), it must be treated as an object.
  // Only leaf populate keys should get a value.
  const isLeafPopulate = !fields.length && !hasNestedPopulate;

  if (isLeafPopulate) {
    // Nested populate leaves use true; wildcard nested media values are rejected by Strapi v5.
    params.set(baseKey, 'true');
  } else {
    // Ensure we don't leave an incompatible scalar value around.
    params.delete(baseKey);
  }

  fields
    .filter(Boolean)
    .forEach((field, index) => {
      // Strapi expects populated relation fields as an indexed array.
      params.append(`${baseKey}[fields][${index}]`, field);
    });

  Object.entries(nestedPopulate).forEach(([relation, relationConfig]) => {
    setPopulate(params, `${baseKey}[populate][${relation}]`, relationConfig || {});
  });

  Object.entries(fragments).forEach(([componentUid, fragmentConfig]) => {
    setPopulate(params, `${baseKey}[on][${componentUid}]`, fragmentConfig || {});
  });
};

const appendFields = (params, fields = []) => {
  fields.filter(Boolean).forEach((field, idx) => params.append(`fields[${idx}]`, field));
};

const appendSort = (params, sort) => {
  if (!sort) return;
  if (Array.isArray(sort)) {
    sort.filter(Boolean).forEach((rule) => params.append('sort', rule));
  } else {
    params.set('sort', sort);
  }
};

const appendPagination = (params, pagination = {}) => {
  const { page, pageSize } = pagination;
  if (typeof page === 'number') params.set('pagination[page]', page.toString());
  if (typeof pageSize === 'number') params.set('pagination[pageSize]', pageSize.toString());
};

const appendFilters = (params, value, prefix = 'filters') => {
  if (!value || typeof value !== 'object') return;
  Object.entries(value).forEach(([key, val]) => {
    if (val === undefined || val === null || val === '') return;
    const nextPrefix = `${prefix}[${key}]`;
    if (Array.isArray(val)) {
      val.forEach((entry, index) => {
        if (entry === undefined || entry === null || entry === '') return;

        if (typeof entry === 'object') {
          appendFilters(params, entry, `${nextPrefix}[${index}]`);
          return;
        }

        params.append(nextPrefix, entry);
      });
      return;
    }

    if (typeof val === 'object') {
      appendFilters(params, val, nextPrefix);
      return;
    }

    params.append(nextPrefix, val);
  });
};

const createParams = ({
  fields = [],
  populate = {},
  filters = null,
  sort = null,
  pagination = null,
  locale = null,
}) => {
  const params = new URLSearchParams();
  if (locale) params.set('locale', locale);
  appendFields(params, fields);
  appendSort(params, sort);
  appendPagination(params, pagination || {});
  if (filters) appendFilters(params, filters);
  if (typeof populate === 'string') {
    params.set('populate', populate);
  } else if (populate && typeof populate === 'object') {
    Object.entries(populate).forEach(([relation, relationConfig]) => {
      setPopulate(params, `populate[${relation}]`, relationConfig || {});
    });
  }
  return params;
};

const PERSON_FIELDS = ['firstName', 'lastName', 'slug', 'title', 'email', 'phone', 'type', 'scholarId', 'type_alumni', 'type_student', 'type_external', 'type_visiting'];
const PERSON_DIRECTORY_FIELDS = [...PERSON_FIELDS, 'type_researcher', 'visitStartDate', 'visitEndDate'];

const DEPARTMENT_POPULATE = {
  fields: ['name', 'slug', 'summary', 'description'],
};

// Metadata needed to render dynamic-zone media correctly: images/videos need
// dimensions and formats, while documents (e.g. PDFs) need name/mime/ext/size
// so they can be shown as downloadable attachments instead of broken images.
const DYNAMIC_MEDIA_FIELDS = [
  'url',
  'formats',
  'alternativeText',
  'caption',
  'name',
  'mime',
  'ext',
  'size',
  'width',
  'height',
];

const PERSON_FLAT_POPULATE = {
  fields: PERSON_FIELDS,
};

const PERSON_WITH_DEPARTMENT_POPULATE = {
  fields: PERSON_FIELDS,
  populate: {
    department: DEPARTMENT_POPULATE,
  },
};

const PUBLICATION_AUTHOR_POPULATE = {
  ...PERSON_WITH_DEPARTMENT_POPULATE,
  populate: {
    ...PERSON_WITH_DEPARTMENT_POPULATE.populate,
    portrait: { fields: ['url', 'formats', 'alternativeText', 'width'] },
  },
};

// Listing surfaces only render author names. Portraits and department details
// are fetched by the detail page, which uses PUBLICATION_AUTHOR_POPULATE.
const PUBLICATION_AUTHOR_LIST_POPULATE = {
  fields: ['firstName', 'lastName', 'fullName', 'slug', 'type'],
};

// Listing surfaces only need the fields they render. Without an explicit root
// `fields` list Strapi returns every column, including the 384-dimension
// embedding vector and raw import metadata. Those columns are large enough to
// dominate the response and push cached entries toward the Data Cache limit.
const PUBLICATION_LIST_FIELDS = [
  'title',
  'slug',
  'year',
  'kind',
  'description',
  'abstract',
  'sourceKind',
  'openAlexId',
  'doi',
  'cited_by',
];

// The detail page also renders the citation, PDF/BibTeX and video links.
const PUBLICATION_DETAIL_FIELDS = [
  ...PUBLICATION_LIST_FIELDS,
  'bibtex',
  'codeUrl',
  'videoUrl',
];

const PUBLICATION_LIST_POPULATE = {
  authors: PUBLICATION_AUTHOR_LIST_POPULATE,
  authorCredits: { populate: { person: PUBLICATION_AUTHOR_LIST_POPULATE } },
  projects: { fields: ['title', 'slug'] },
  domain: DEPARTMENT_POPULATE,
  themes: { fields: ['name', 'slug'] },
  pdfFile: { fields: ['name', 'url', 'mime', 'ext', 'size'] },
};

const PERSON_WITH_IMAGE_POPULATE = {
  fields: PERSON_FIELDS,
  populate: {
    portrait: {
      fields: ['url', 'formats', 'alternativeText', 'width'],
    },
  },
};

// Minimal person payload for PersonChip cards. Keep this lean: laboratory
// queries are already large and public deployments have request-URI limits.
const PERSON_CARD_POPULATE = {
  fields: ['firstName', 'lastName', 'slug', 'title'],
  populate: {
    portrait: {
      fields: ['url', 'formats', 'alternativeText', 'width'],
    },
  },
};

const PERSON_FULL_POPULATE = {
  fields: [...PERSON_FIELDS, 'bio'],
  populate: {
    portrait: {
      fields: ['url', 'formats', 'alternativeText', 'width'],
    },
  },
};

// People-graph feature: keep relation payloads light. `fields: ['title']` on the
// publication relation is important — without it Strapi would return heavy JSON
// columns (abstract, embedding) for every authored paper. socialLinks is needed
// so resolveScholarUrl() can find a Google Scholar profile when scholarId is absent.
const PEOPLE_GRAPH_POPULATE = {
  department: { fields: ['name', 'slug'] },
  publications: { fields: ['title'] },
  socialLinks: { fields: ['label', 'url', 'icon'] },
};



const PROJECT_POPULATE = {
  fields: ['title', 'slug', 'abstract', 'region', 'startDate', 'endDate', 'isIndustryEngagement'],
  populate: {
    heroImage: {
      fields: ['url', 'formats', 'alternativeText', 'width'],
    },
    domains: DEPARTMENT_POPULATE,
    themes: {
      fields: ['name', 'slug'],
    },
    partners: {
      fields: ['name', 'slug', 'website', 'country', 'role', 'description'],
      populate: {
        logo: {
          fields: ['url', 'formats', 'alternativeText', 'width'],
        },
      },
    },
  },
};

// Map raw type/status values to human-friendly buckets used by the UI tabs
const STAFF_TYPE_LABELS = {
  staff: 'Staff',
  personal: 'Staff', // legacy name
  researcher: 'Researchers',
  research: 'Researchers',
  student: 'Students',
  alumni: 'Alumni',
  alumnus: 'Alumni',
  visiting: 'Visiting Researchers',
  external: 'External',
  collaborator: 'External',
};

const normalizeStaffType = (value) => {
  const raw = value ?? '';
  const stringValue = typeof raw === 'string' ? raw.trim() : String(raw || '').trim();
  const key = stringValue.toLowerCase();
  return {
    key,
    label: STAFF_TYPE_LABELS[key] || '',
  };
};

const normalizeDepartmentType = (value) => {
  const raw = value ?? '';
  const key = raw.toString().trim().toLowerCase();
  const map = {
    research: 'research',
    'research department': 'research',
    'research departments': 'research',
    research_networks: 'research_networks',
    'research networks': 'research_networks',
    support: 'support',
    'support department': 'support',
    'support departments': 'support',
  };
  return map[key] || 'research';
};

/**
 * Helper function to make API calls to Strapi
 * @param {string} endpoint - The API endpoint (without /api prefix)
 * @param {object} options - Additional fetch options
 * @returns {Promise} - Parsed JSON response
 */
export async function fetchAPI(endpoint, options = {}) {
  const baseUrl = getStrapiApiBaseUrl();

  // Server-only token. Do NOT use NEXT_PUBLIC_ prefix for this value.
  const token = process.env.STRAPI_API_TOKEN || null;

  const {
    method = 'GET',
    body,
    headers: customHeaders = {},
    cache = 'force-cache',
    revalidate,
    next,
    tags: explicitTags = [],
    preview = true,
    ...rest
  } = options;

  // Only a valid signed preview session may request anything other than
  // published content. A stale Next draft-mode cookie is intentionally not
  // enough: it only controls caching, not authorisation.
  const previewSession = preview ? await getPreviewSession() : null;

  let url = `${baseUrl}/api${endpoint}`;
  if (previewSession) {
    const target = new URL(url);
    target.searchParams.set('status', previewSession.status);
    url = target.toString();
  }

  const headers = {
    'Content-Type': 'application/json',
    ...customHeaders,
  };

  // Only attach the token on the server to avoid exposing it to client bundles
  if (token && isServer) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  // Preview requests must never be served from the shared data cache.
  const effectiveCache = previewSession ? 'no-store' : cache;
  const shouldUseNext = effectiveCache !== 'no-store';
  const fetchInit = {
    method,
    headers,
    cache: effectiveCache,
    ...rest,
  };

  if (body) {
    fetchInit.body = typeof body === 'string' ? body : JSON.stringify(body);
  }

  if (shouldUseNext) {
    const nextConfig = next
      ? { ...next }
      : { revalidate: typeof revalidate === 'number' ? revalidate : DEFAULT_REVALIDATE_SECONDS };

    // Tag every cached collection so the Strapi webhook can invalidate data
    // across every route that uses it, not just the one that happened to
    // populate the cache entry first.
    const resource = endpoint.split('?')[0].split('/').filter(Boolean)[0];
    const tags = new Set([
      ...(Array.isArray(nextConfig.tags) ? nextConfig.tags : []),
      ...(Array.isArray(explicitTags) ? explicitTags : []),
      ...(resource ? [`strapi:${resource}`] : []),
    ]);
    if (tags.size) nextConfig.tags = [...tags];

    fetchInit.next = nextConfig;
  }

  try {
    const response = await fetch(url, fetchInit);

    if (!response.ok) {
      if (response.status === 404) {
        // Do not throw on 404 to immediately stop log spam and allow getSingleType's fallback localization logic.
        return { data: null, meta: {} };
      }
      // try to capture response body for better diagnostics
      let bodyText = '';
      try { bodyText = await response.text(); } catch (e) { /* ignore */ }
      const error = new Error(`Strapi API call failed: ${response.status} ${response.statusText} - ${url} - ${bodyText}`);
      error.status = response.status;
      throw error;
    }

    return await response.json();
  } catch (error) {
    console.error('Strapi API Error:', {
      message: error.message,
      url,
      tokenAttached: !!(token && isServer),
      stack: error.stack,
    });

    // Return empty data structure instead of throwing to prevent crashes.
    // Network failures have no HTTP status, so report them as a server error
    // instead of `undefined` so pages show the retry state.
    return { data: [], meta: {}, errorStatus: error.status || 500 };
  }
}

async function fetchAllEntries(endpoint, baseOptions = {}, pageSize = 100, fetchOptions = {}) {
  // Strapi enforces a server-side max page size (100 in this project).
  // Requesting larger values causes page index/offset mismatches and silent data loss.
  const safePageSize = Math.max(1, Math.min(Number(pageSize) || 100, 100));
  const results = [];
  const seen = new Set();
  let expectedTotal = 0;
  let emptyRetries = 0;
  const maxPages = 10000;
  // A cold render needs every page. Fetching the known pages in small parallel
  // batches turns a long chain of round trips into a few; the cache then keeps
  // the normal request path off Strapi entirely.
  const concurrency = 4;

  const fetchPage = async (page) => {
    const params = createParams({
      ...baseOptions,
      pagination: { page, pageSize: safePageSize },
    });

    const data = await fetchAPI(`${endpoint}?${params.toString()}`, fetchOptions);
    if (fetchOptions.throwOnError && data?.errorStatus) {
      const error = new Error(
        `Strapi collection fetch failed: ${endpoint} (${data.errorStatus})`,
      );
      error.status = data.errorStatus;
      throw error;
    }
    const rows = Array.isArray(data?.data) ? data.data : [];
    const total = Number(data?.meta?.pagination?.total);
    return { rows, total: Number.isFinite(total) ? total : null };
  };

  const collect = (batch) => {
    if (batch.total !== null && batch.total > expectedTotal) {
      expectedTotal = batch.total;
    }

    for (const row of batch.rows) {
      const key = row?.documentId ?? row?.id;
      if (key != null) {
        if (seen.has(key)) continue;
        seen.add(key);
      }
      results.push(row);
    }
  };

  const first = await fetchPage(1);
  collect(first);
  if (first.rows.length === 0) return results;
  if (expectedTotal > 0 && results.length >= expectedTotal) return results;

  let page = 2;
  if (expectedTotal > 0) {
    const lastPage = Math.min(Math.ceil(expectedTotal / safePageSize), maxPages);
    for (let start = 2; start <= lastPage; start += concurrency) {
      const pages = [];
      for (let next = start; next <= Math.min(start + concurrency - 1, lastPage); next += 1) {
        pages.push(next);
      }
      const batches = await Promise.all(pages.map(fetchPage));
      batches.forEach(collect);
    }
    page = lastPage + 1;

    // A page can come back empty or short while content is being replaced.
    // Fall back to the original sequential sweep (the seen set deduplicates
    // any pages already collected) rather than leaving a hole in the list.
    if (results.length < expectedTotal) {
      page = 2;
    }
  }

  if (expectedTotal > 0 && results.length >= expectedTotal) return results;

  // Pagination metadata is not a safe stopping condition on its own. A graph
  // rebuild replaces links while a page is being rendered, so a page can come
  // back short or empty even though later pages still have rows. Keep the
  // largest total we have seen and only stop on an empty page that we cannot
  // explain (or after we have collected that many unique rows).
  while (page <= maxPages) {
    const batch = await fetchPage(page);

    if (batch.rows.length === 0) {
      if (expectedTotal > results.length && emptyRetries < 3) {
        emptyRetries += 1;
        await new Promise((resolve) => setTimeout(resolve, 150 * emptyRetries));
        continue;
      }
      break;
    }

    emptyRetries = 0;
    collect(batch);

    if (expectedTotal > 0 && results.length >= expectedTotal) {
      break;
    }

    page += 1;
  }

  return results;
}

/**
 * Fetch only the slugs for a collection. Sitemap generation does not need the
 * full records. Pass `strict` to throw on a failed page instead of returning
 * a partial list, so callers do not cache incomplete results.
 */
export async function getCollectionSlugs(endpoint, options = {}) {
  const { filters = null, locale = null, strict = false } = options;
  const rows = await fetchAllEntries(
    endpoint,
    {
      fields: ['slug'],
      filters,
      locale,
      sort: 'id:asc',
    },
    100,
    { preview: false, revalidate: 3600, throwOnError: strict },
  );

  return rows
    .map((row) => row?.slug ?? row?.attributes?.slug)
    .filter(Boolean);
}

/**
 * Get all staff members from Strapi (handles pagination automatically)
 * @returns {Promise<Array>} Array of staff members
 */
export async function getStaff(options = {}) {
  try {
    const {
      types,
      departmentSlug,
      includeBio = true,
      page,
      pageSize = 100,
    } = options;

    const filters = {};
    if (Array.isArray(types) && types.length) {
      filters.type = { $in: types };
    }
    if (departmentSlug) {
      filters.department = { slug: { $eq: departmentSlug } };
    }

    const fields = includeBio ? [...PERSON_DIRECTORY_FIELDS, 'bio'] : PERSON_DIRECTORY_FIELDS;

    const baseOptions = {
      fields,
      sort: 'lastName:asc,firstName:asc',
      filters: Object.keys(filters).length ? filters : null,
      populate: {
        department: DEPARTMENT_POPULATE,
        portrait: {
          fields: ['url', 'formats', 'alternativeText', 'width'],
        },
        socialLinks: {
          fields: ['label', 'url', 'icon'],
        },
      },
    };

    if (page) {
      const params = createParams({ ...baseOptions, pagination: { page, pageSize } });
      const data = await fetchAPI(`/people?${params.toString()}`);
      return data.data || [];
    }

    return await fetchAllEntries('/people', baseOptions, pageSize);
  } catch (error) {
    console.error('Failed to fetch staff:', error);
    return [];
  }
}

/**
 * Get a single staff member by slug
 * @param {string} slug - The staff member's slug
 * @returns {Promise<Object|null>} Staff member object or null
 */
export async function getStaffMember(slug, _locale = null) {
  try {
    if (!slug) return null;
    const params = createParams({
      filters: { slug: { $eq: slug } },
      populate: {
        department: DEPARTMENT_POPULATE,
        portrait: { fields: ['url', 'formats', 'alternativeText', 'width'] },
        socialLinks: {
          fields: ['label', 'url', 'icon'],
        },
        publications: {
          fields: ['title', 'slug', 'year', 'sourceKind', 'openAlexId', 'doi', 'kind'],
          populate: {
            domain: DEPARTMENT_POPULATE,
            pdfFile: { fields: ['name', 'url', 'mime', 'ext', 'size'] },
          },
        },
      },
    });

    const data = await fetchAPI(`/people?${params.toString()}`);
    return data.data?.[0] || null;
  } catch (error) {
    console.error('Failed to fetch staff member:', error);
    return null;
  }
}

/**
 * People-graph feature: fetch every person with the minimal fields and the
 * publication / project relations needed to build the client-side collaboration
 * graph. Co-authorship and co-project edges are derived in the browser from the
 * shared publication/project ids returned here.
 * @returns {Promise<Array>} Array of people with department + publications + contributingProjects
 */
export async function getPeopleGraphData() {
  try {
    return await fetchAllEntries('/people', {
      fields: [
        'firstName',
        'lastName',
        'slug',
        'type',
        'title',
        'scholarId',
        'type_researcher',
        'type_visiting',
        'type_external',
        'type_student',
        'type_alumni',
      ],
      sort: 'lastName:asc,firstName:asc',
      populate: PEOPLE_GRAPH_POPULATE,
    });
  } catch (error) {
    console.error('Failed to fetch people graph data:', error);
    return [];
  }
}

/**
 * Minimal team fetch for the people graph: each team's name plus the ids of its
 * member people. Team membership lives on the team side (a repeatable component),
 * so it can't be read off the person record — co-membership edges are derived in
 * the browser from the shared team ids returned here.
 * @returns {Promise<Array>} Array of teams with members[].person populated
 */
export async function getTeamsGraphData() {
  try {
    return await fetchAllEntries('/teams', {
      fields: ['name', 'slug'],
      populate: {
        members: { populate: { person: { fields: ['id'] } } },
      },
    });
  } catch (error) {
    console.error('Failed to fetch teams graph data:', error);
    return [];
  }
}

/**
 * Minimal project fetch for the people graph: each project's title plus the ids of its
 * individual contributor people. Project contributors live on the project side (a repeatable component),
 * so it can't be read off the person record — co-project edges are derived in
 * the browser from the shared project ids returned here.
 * @returns {Promise<Array>} Array of projects with individualContributors[].person populated
 */
export async function getProjectsGraphData() {
  try {
    return await fetchAllEntries('/projects', {
      fields: ['title', 'slug', 'startDate', 'endDate'],
      populate: {
        individualContributors: { populate: { person: { fields: ['id'] } } },
      },
    });
  } catch (error) {
    console.error('Failed to fetch projects graph data:', error);
    return [];
  }
}

/**
 * Get all projects a person contributes to directly (as an individual
 * contributor), identified by their slug. Team-based project membership is
 * returned separately by getPersonTeams().
 * @param {string} slug - The person's slug
 * @returns {Promise<Array>} Array of project entries
 */
export async function getPersonProjects(slug) {
  try {
    if (!slug) return [];
    const params = createParams({
      filters: { individualContributors: { person: { slug: { $eq: slug } } } },
      fields: ['title', 'slug', 'startDate', 'endDate'],
      sort: 'title:asc',
    });
    const data = await fetchAPI(`/projects?${params.toString()}`);
    return data.data || [];
  } catch (error) {
    console.error('Failed to fetch person projects:', error);
    return [];
  }
}

/**
 * Get all teams a person is a member of, identified by their slug.
 * Filters server-side on the members[].person.slug component relation.
 * @param {string} slug - The person's slug
 * @returns {Promise<Array>} Array of team entries
 */
export async function getPersonTeams(slug) {
  try {
    if (!slug) return [];
    const params = createParams({
      filters: { members: { person: { slug: { $eq: slug } } } },
      populate: {
        department: DEPARTMENT_POPULATE,
        members: {
          populate: { person: PERSON_WITH_IMAGE_POPULATE },
        },
        projects: { fields: ['title', 'slug', 'abstract', 'startDate', 'endDate'] },
      },
    });
    const data = await fetchAPI(`/teams?${params.toString()}`);
    return data.data || [];
  } catch (error) {
    console.error('Failed to fetch person teams:', error);
    return [];
  }
}

/**
 * Get all teams from Strapi
 * @returns {Promise<Array>} Array of team entries
 */
export async function getTeams(options = {}) {
  try {
    const params = createParams({
      sort: 'name:asc',
      populate: {
        department: DEPARTMENT_POPULATE,
        members: {
          populate: { person: PERSON_WITH_IMAGE_POPULATE },
        },
        projects: { fields: ['title', 'slug', 'abstract', 'startDate', 'endDate'] },
      },
    });
    const data = await fetchAPI(`/teams?${params.toString()}`);
    return data.data || [];
  } catch (error) {
    console.error('Failed to fetch teams:', error);
    return [];
  }
}

export async function getDepartmentTeams(departmentSlug) {
  try {
    if (!departmentSlug) return [];
    const params = createParams({
      filters: { department: { slug: { $eq: departmentSlug } } },
      sort: 'name:asc',
      populate: {
        department: DEPARTMENT_POPULATE,
        members: {
          populate: { person: PERSON_WITH_IMAGE_POPULATE },
        },
        projects: { fields: ['title', 'slug', 'abstract', 'startDate', 'endDate'] },
      },
    });
    const data = await fetchAPI(`/teams?${params.toString()}`);
    return data.data || [];
  } catch (error) {
    console.error('Failed to fetch department teams:', error);
    return [];
  }
}

/**
 * Get teams assigned to a laboratory
 * @param {string} laboratorySlug - Laboratory slug
 * @returns {Promise<Array>} Array of team entries
 */
export async function getLaboratoryTeams(laboratorySlug) {
  try {
    if (!laboratorySlug) return [];
    const params = createParams({
      filters: { laboratory: { slug: { $eq: laboratorySlug } } },
      sort: 'name:asc',
      populate: {
        laboratory: { fields: ['title', 'slug'] },
        members: {
          populate: { person: PERSON_WITH_IMAGE_POPULATE },
        },
        projects: { fields: ['title', 'slug', 'abstract', 'startDate', 'endDate'] },
      },
    });
    const data = await fetchAPI(`/teams?${params.toString()}`);
    return data.data || [];
  } catch (error) {
    console.error('Failed to fetch laboratory teams:', error);
    return [];
  }
}

/**
 * Get leadership/governance teams from Strapi
 * @returns {Promise<Array>} Array of normalized team entries with category "leadership"
 */
export async function getLeadershipTeams() {
  try {
    const params = createParams({
      sort: ['displayOrder:asc', 'name:asc'],
      filters: { category: { $eq: 'leadership' } },
      populate: {
        department: DEPARTMENT_POPULATE,
        members: {
          populate: { person: PERSON_WITH_IMAGE_POPULATE },
        },
      },
    });
    const data = await fetchAPI(`/teams?${params.toString()}`);
    return transformTeamData(data.data || []);
  } catch (error) {
    console.error('Failed to fetch leadership teams:', error);
    return [];
  }
}

/**
 * Get all projects from Strapi
 * @returns {Promise<Array>} Array of projects
 */
export async function getProjects(options = {}) {
  try {
    const {
      domainSlug,
      themeSlug,
      locale,
      page,
      pageSize = 100,
    } = options;

    const filters = {};
    if (domainSlug) filters.domains = { slug: { $eq: domainSlug } };
    if (themeSlug) filters.themes = { slug: { $eq: themeSlug } };

    const baseOptions = {
      sort: 'title:asc',
      locale,
      filters: Object.keys(filters).length ? filters : null,
      fields: PROJECT_POPULATE.fields,
      populate: {
        ...PROJECT_POPULATE.populate,
        teams: {
          fields: ['name', 'slug'],
          // The projects page member filter lists people, not team names.
          populate: {
            members: {
              populate: {
                person: { fields: ['firstName', 'lastName', 'slug'] },
              },
            },
          },
        },
        individualContributors: {
          populate: { person: PERSON_WITH_IMAGE_POPULATE },
        },
      },
    };

    if (page) {
      const params = createParams({ ...baseOptions, pagination: { page, pageSize } });
      const data = await fetchAPI(`/projects?${params.toString()}`);
      return data.data || [];
    }

    return await fetchAllEntries('/projects', baseOptions, pageSize);
  } catch (error) {
    console.error('Failed to fetch projects:', error);
    return [];
  }
}

/**
 * Get a single project by slug
 * @param {string} slug - The project's slug
 * @returns {Promise<Object|null>} Project object or null
 */
export async function getProjectBySlug(slug, locale = null) {
  try {
    if (!slug) return null;

    // Split into two parallel requests so neither URL becomes excessively long.
    // 1. Core project data (no publications nested populate).
    const projectParams = createParams({
      filters: { slug: { $eq: slug } },
      locale,
      fields: PROJECT_POPULATE.fields,
      populate: {
        ...PROJECT_POPULATE.populate,
        heroImage: { fields: ['url', 'formats', 'alternativeText', 'width', 'height'] },
        body: {
          on: {
            'shared.rich-text': { fields: ['body'] },
            'shared.section': {
              fields: ['heading', 'subheading', 'body'],
              populate: { media: { fields: DYNAMIC_MEDIA_FIELDS } },
            },
            'shared.media': {
              populate: { file: { fields: DYNAMIC_MEDIA_FIELDS } },
            },
            'shared.slider': {
              populate: { files: { fields: DYNAMIC_MEDIA_FIELDS } },
            },
          },
        },
        researchContent: {
          on: {
            'shared.rich-text': { fields: ['body'] },
            'shared.section': {
              fields: ['heading', 'subheading', 'body'],
              populate: { media: { fields: DYNAMIC_MEDIA_FIELDS } },
            },
            'shared.media': {
              populate: { file: { fields: DYNAMIC_MEDIA_FIELDS } },
            },
            'shared.slider': {
              populate: { files: { fields: DYNAMIC_MEDIA_FIELDS } },
            },
          },
        },
        contactInfo: {
          fields: ['generalInfo'],
          populate: {
            contactEntries: { fields: ['label', 'type', 'value', 'description'] },
          },
        },
        results: {
          fields: ['title', 'slug', 'description', 'publishedDate'],
          populate: {
            attachments: { fields: ['name', 'url', 'mime', 'ext'] },
          },
        },
        teams: {
          populate: {
            members: { populate: { person: PERSON_WITH_IMAGE_POPULATE } },
            department: DEPARTMENT_POPULATE,
          },
        },
        individualContributors: {
          populate: { person: PERSON_WITH_IMAGE_POPULATE },
        },
        news: {
          fields: ['title', 'slug', 'summary', 'category', 'publishedDate', 'linkUrl', 'tags'],
          populate: {
            heroImage: { fields: ['url', 'formats', 'alternativeText', 'width'] },
          },
        },
        events: {
          fields: ['title', 'slug', 'startDate', 'endDate', 'category', 'format', 'location', 'locationType', 'description', 'ctaLabel', 'ctaUrl'],
          populate: {
            heroImage: { fields: ['url', 'formats', 'alternativeText', 'width'] },
          },
        },
        timeline: {},
        resources: { fields: ['title', 'slug', 'url', 'icon', 'category', 'description'] },
      },
    });

    // 2. Publications for this project — fetched from the publications endpoint to keep URLs short.
    const pubParams = createParams({
      filters: { projects: { slug: { $eq: slug } } },
      sort: 'year:desc',
      fields: ['title', 'slug', 'year', 'kind', 'description', 'abstract', 'sourceKind', 'openAlexId', 'doi'],
      populate: {
        authors: PERSON_FLAT_POPULATE,
        pdfFile: { fields: ['name', 'url', 'mime', 'ext', 'size'] },
        domain: DEPARTMENT_POPULATE,
      },
    });

    const fetchProject = async (params) => {
      const withCoordinator = new URLSearchParams(params);
      setPopulate(withCoordinator, 'populate[coordinatingPartner]', { fields: ['name', 'slug'] });
      const result = await fetchAPI(`/projects?${withCoordinator.toString()}`);
      // Web and Strapi can update separately; older schemas reject this field.
      return result.errorStatus === 400
        ? fetchAPI(`/projects?${params.toString()}`)
        : result;
    };

    const projectData = await fetchProject(projectParams);
    let project = projectData.data?.[0];
    if (!project && locale && locale !== 'en') {
      const fallbackParams = new URLSearchParams(projectParams);
      fallbackParams.set("locale", "en");
      const fallbackData = await fetchProject(fallbackParams);
      if (fallbackData.data?.[0]) {
        project = fallbackData.data[0];
        project._isFallback = true;
      }
    }
    if (!project) return null;

    // Publications are optional for this view; do not block project rendering if this call fails.
    let publications = [];
    try {
      const pubData = await fetchAPI(`/publications?${pubParams.toString()}`);
      publications = pubData?.data ?? [];
    } catch (error) {
      console.warn('Failed to fetch publications for project:', slug, error);
    }

    // Inject publications into the project so transformProjectData can pick them up.
    // Works for both Strapi v4 (attributes wrapper) and v5 (flat object).
    const attrs = project?.attributes ?? project;
    attrs.publications = publications;

    return project;
  } catch (error) {
    console.error('Failed to fetch project:', error);
    return null;
  }
}

/**
 * Get all partners from Strapi
 * @returns {Promise<Array>} Array of partners
 */
export async function getPartners(options = {}) {
  const locale = typeof options === 'string' ? options : options?.locale;
  const PARTNER_POPULATE = {
    fields: ['name', 'slug', 'website', 'country', 'role', 'description'],
    populate: {
      logo: {
        fields: ['url', 'formats', 'alternativeText', 'width'],
      },
      heroImage: {
        fields: ['url', 'formats', 'alternativeText', 'width'],
      },
      projects: {
        fields: ['title', 'slug', 'startDate', 'endDate', 'isIndustryEngagement'],
      },
    },
  };

  try {
    return await fetchAllEntries('/partners', {
      fields: PARTNER_POPULATE.fields,
      populate: PARTNER_POPULATE.populate,
      sort: 'name:asc',
      locale,
    });
  } catch (error) {
    console.error("Failed to fetch partners from Strapi: ", error);
    return [];
  }
}

/**
 * Get one partner by slug, including related projects.
 * @param {string} slug - Partner slug
 * @returns {Promise<Object|null>} Partner entry or null
 */
export async function getPartnerBySlug(slug, locale = null) {
  try {
    if (!slug) return null;

    const params = createParams({
      locale,
      filters: { slug: { $eq: slug } },
      fields: ['name', 'slug', 'website', 'country', 'role', 'description'],
      populate: {
        logo: {
          fields: ['url', 'formats', 'alternativeText', 'width'],
        },
        heroImage: {
          fields: ['url', 'formats', 'alternativeText', 'width'],
        },
        projects: {
          fields: ['title', 'slug', 'abstract', 'startDate', 'endDate', 'isIndustryEngagement'],
          populate: {
            heroImage: {
              fields: ['url', 'formats', 'alternativeText', 'width'],
            },
            domains: DEPARTMENT_POPULATE,
          },
        },
        body: {
          on: {
            'shared.rich-text': { fields: ['body'] },
            'shared.section': {
              fields: ['heading', 'subheading', 'body'],
              populate: { media: { fields: DYNAMIC_MEDIA_FIELDS } },
            },
            'shared.media': {
              populate: { file: { fields: DYNAMIC_MEDIA_FIELDS } },
            },
            'shared.slider': {
              populate: { files: { fields: DYNAMIC_MEDIA_FIELDS } },
            },
          },
        },
      },
    });

    const data = await fetchAPI(`/partners?${params.toString()}`);
    if (!data.data?.length && locale && locale !== 'en') {
      const fallbackParams = new URLSearchParams(params);
      fallbackParams.set("locale", "en");
      const fallbackData = await fetchAPI(`/partners?${fallbackParams.toString()}`);
      if (fallbackData.data?.[0]) {
        return { ...fallbackData.data[0], _isFallback: true };
      }
    }
    return data.data?.[0] || null;
  } catch (error) {
    console.error('Failed to fetch partner by slug:', error);
    return null;
  }
}

const RESULT_FIELDS = ['title', 'slug', 'description', 'publishedDate'];
const RESULT_PAGE_FIELDS = [...RESULT_FIELDS, 'category', 'publishedAt'];

const RESULT_DETAIL_POPULATE = {
  fields: RESULT_PAGE_FIELDS,
  populate: {
    attachments: { fields: ['url', 'name', 'mime', 'ext', 'size', 'formats', 'alternativeText', 'caption'] },
    body: {
      on: {
        'shared.rich-text': { fields: ['body'] },
        'shared.section': {
          fields: ['heading', 'subheading', 'body'],
          populate: { media: { fields: DYNAMIC_MEDIA_FIELDS } },
        },
        'shared.media': {
          populate: { file: { fields: DYNAMIC_MEDIA_FIELDS } },
        },
        'shared.slider': {
          populate: { files: { fields: DYNAMIC_MEDIA_FIELDS } },
        },
      },
    },
  },
};

const LABORATORY_POPULATE = {
  fields: [
    'title',
    'slug',
    'roomNumber',
    'summary',
    'capacity',
    'videoUrl',
    'videoTitle',
    'videoDescription',
    'virtualTour360Url',
    'contactEmail',
    'bookingUrl',
    'openHours',
  ],
  populate: {
    heroImage: { fields: ['url', 'formats', 'alternativeText', 'width', 'height', 'focalPoint'] },
    videoFile: { fields: ['url', 'mime', 'alternativeText', 'caption', 'width', 'height'] },
    videoPoster: { fields: ['url', 'formats', 'alternativeText', 'width', 'height'] },
    gallery: { fields: ['url', 'formats', 'alternativeText', 'caption', 'width', 'height'] },
    partners: {
      fields: ['name', 'slug', 'website', 'country', 'role'],
      populate: {
        logo: { fields: ['url', 'formats', 'alternativeText', 'width'] },
      },
    },
    coordinator: PERSON_CARD_POPULATE,
    coCoordinator: PERSON_CARD_POPULATE,
    researchers: PERSON_CARD_POPULATE,
    departments: DEPARTMENT_POPULATE,
    researchThemes: { fields: ['name', 'slug'] },
    projects: {
      fields: ['title', 'slug', 'abstract', 'startDate', 'endDate'],
      populate: {
        heroImage: { fields: ['url', 'formats', 'alternativeText', 'width'] },
      },
    },
    body: {
      on: {
        'shared.rich-text': { fields: ['body'] },
        'shared.section': {
          fields: ['heading', 'subheading', 'body'],
          populate: { media: { fields: DYNAMIC_MEDIA_FIELDS } },
        },
        'shared.media': {
          populate: { file: { fields: DYNAMIC_MEDIA_FIELDS } },
        },
        'shared.slider': {
          populate: { files: { fields: DYNAMIC_MEDIA_FIELDS } },
        },
        'shared.cta': {
          fields: [
            'title',
            'description',
            'primaryButtonText',
            'primaryButtonUrl',
            'secondaryButtonText',
            'secondaryButtonUrl',
            'theme',
          ],
        },
        'shared.card-grid': {
          fields: ['heading', 'subheading', 'columns'],
          populate: {
            cards: {
              fields: ['title', 'description', 'badge', 'linkUrl', 'icon'],
              populate: { image: { fields: ['url', 'alternativeText'] } },
            },
          },
        },
        'shared.card': {
          fields: ['title', 'description', 'badge', 'linkUrl', 'icon'],
          populate: { image: { fields: ['url', 'alternativeText'] } },
        },
        'shared.focus-item': { fields: ['title', 'description', 'richContent'] },
        'shared.separator': { fields: ['label', 'subheading', 'anchorId', 'style'] },
      },
    },
  },
};

/**
 * Get laboratories
 * @param {Object} options - Query options
 * @returns {Promise<Array>}
 */
export async function getLaboratories(options = {}) {
  try {
    const {
      departmentSlug,
      themeSlug,
      locale,
      page,
      pageSize = 100,
    } = options;

    const filters = {};
    if (departmentSlug) filters.departments = { slug: { $eq: departmentSlug } };
    if (themeSlug) filters.researchThemes = { slug: { $eq: themeSlug } };

    const baseOptions = {
      sort: 'title:asc',
      locale,
      filters: Object.keys(filters).length ? filters : null,
      fields: LABORATORY_POPULATE.fields,
      populate: LABORATORY_POPULATE.populate,
    };

    if (page) {
      const params = createParams({ ...baseOptions, pagination: { page, pageSize } });
      const data = await fetchAPI(`/laboratories?${params.toString()}`);
      return data.data || [];
    }

    return await fetchAllEntries('/laboratories', baseOptions, pageSize);
  } catch (error) {
    console.error('Failed to fetch laboratories:', error);
    return [];
  }
}

/**
 * Get every laboratory a person is affiliated with, identified by their slug.
 * Filters server-side on the laboratories[].researchers relation.
 * @param {string} slug - The person's slug
 * @param {string} locale - Locale code
 * @returns {Promise<Array>} Array of laboratory entries
 */
export async function getPersonLaboratories(slug, locale = null) {
  try {
    if (!slug) return [];
    const params = createParams({
      filters: { researchers: { slug: { $eq: slug } } },
      locale,
      fields: ['title', 'slug', 'roomNumber', 'summary'],
      sort: 'title:asc',
    });
    const data = await fetchAPI(`/laboratories?${params.toString()}`);
    if (!data.data?.length && locale && locale !== 'en') {
      const fallbackParams = new URLSearchParams(params);
      fallbackParams.set('locale', 'en');
      const fallbackData = await fetchAPI(`/laboratories?${fallbackParams.toString()}`);
      return fallbackData.data || [];
    }
    return data.data || [];
  } catch (error) {
    console.error('Failed to fetch person laboratories:', error);
    return [];
  }
}

/**
 * Get every news article that features a person, identified by their slug.
 * Filters server-side on the news-articles[].featuredPeople relation.
 * @param {string} slug - The person's slug
 * @param {string} locale - Locale code
 * @returns {Promise<Array>} Array of news article entries
 */
export async function getPersonNews(slug, locale = null) {
  try {
    if (!slug) return [];
    return await getNewsArticles({
      locale,
      filters: { featuredPeople: { slug: { $eq: slug } } },
    });
  } catch (error) {
    console.error('Failed to fetch person news:', error);
    return [];
  }
}

/**
 * Get a single laboratory by slug
 * @param {string} slug - Laboratory slug
 * @param {string} locale - Locale code
 * @returns {Promise<Object|null>}
 */
export async function getLaboratoryBySlug(slug, locale = null) {
  try {
    if (!slug) return null;

    const params = createParams({
      filters: { slug: { $eq: slug } },
      locale,
      fields: LABORATORY_POPULATE.fields,
      populate: LABORATORY_POPULATE.populate,
    });

    const data = await fetchAPI(`/laboratories?${params.toString()}`);
    if (!data.data?.length && locale && locale !== 'en') {
      const fallbackParams = new URLSearchParams(params);
      fallbackParams.set('locale', 'en');
      const fallbackData = await fetchAPI(`/laboratories?${fallbackParams.toString()}`);
      if (fallbackData.data?.[0]) {
        return { ...fallbackData.data[0], _isFallback: true };
      }
    }
    return data.data?.[0] || null;
  } catch (error) {
    console.error('Failed to fetch laboratory by slug:', error);
    return null;
  }
}

/** Fetch the result summaries for the laboratory's Results tab. */
export async function getLaboratoryResults(slug, locale = null) {
  try {
    if (!slug) return [];
    const params = createParams({
      filters: { slug: { $eq: slug } },
      locale,
      fields: ['slug'],
      populate: {
        results: {
          fields: RESULT_FIELDS,
          populate: { attachments: { fields: ['url'] } },
        },
      },
    });
    let data = await fetchAPI(`/laboratories?${params.toString()}`);
    if (!data.data?.length && !data.errorStatus && locale && locale !== 'en') {
      params.set('locale', 'en');
      data = await fetchAPI(`/laboratories?${params.toString()}`);
    }
    return data.data?.[0]?.results ?? [];
  } catch (error) {
    console.error('Failed to fetch laboratory results:', error);
    return [];
  }
}

/**
 * Get graph-eligible publications for the paper graph views.
 * @param {Object} options
 * @param {number} options.community - Optional community id filter
 * @param {string} options.macroSlug - Optional macro slug filter
 * @returns {Promise<Array>}
 */
export async function getGraphPublications(options = {}) {
  try {
    const { community, macroSlug } = options;
    const filters = {
      graphEligible: { $eq: true },
    };

    if (typeof macroSlug === 'string' && macroSlug.trim()) {
      filters.graphMacroPrimary = { slug: { $eq: macroSlug.trim() } };
    } else if (typeof community === 'number' && Number.isFinite(community)) {
      filters.community = { $eq: community };
    }

    const baseOptions = {
      sort: ['cited_by:desc', 'year:desc'],
      filters,
      fields: [
        'slug',
        'openAlexId',
        'title',
        'doi',
        'year',
        'cited_by',
        'abstract',
        'description',
        'topics',
        'community',
        'communityLabel',
        'secondaryClusters',
        'metadata',
      ],
      populate: {
        authors: PERSON_FLAT_POPULATE,
        pdfFile: { fields: ['url'] },
        graphMacroPrimary: { fields: ['name', 'slug', 'sortOrder', 'isActive'] },
        graphMacroTags: { fields: ['name', 'slug'] },
        graphMesoPrimary: { fields: ['name', 'slug'] },
        graphMesoTags: { fields: ['name', 'slug'] },
      },
    };

    return await fetchAllEntries('/publications', baseOptions, 100);
  } catch (error) {
    console.error('Failed to fetch graph publications:', error);
    return [];
  }
}

/**
 * Get graph-eligible publications scoped to one community.
 * @param {number} communityId
 * @returns {Promise<Array>}
 */
export async function getGraphPublicationsByCommunity(communityId) {
  if (typeof communityId !== 'number' || !Number.isFinite(communityId)) return [];
  return getGraphPublications({ community: communityId });
}

/**
 * Get graph-eligible publications scoped to one macro slug.
 * @param {string} macroSlug
 * @returns {Promise<Array>}
 */
export async function getGraphPublicationsByMacroSlug(macroSlug) {
  if (typeof macroSlug !== 'string' || !macroSlug.trim()) return [];
  return getGraphPublications({ macroSlug });
}

/**
 * Get graph macros for the paper graph views.
 * @returns {Promise<Array>}
 */
export async function getGraphMacros() {
  try {
    const baseOptions = {
      sort: ['sortOrder:asc', 'name:asc'],
      fields: ['name', 'slug', 'sortOrder', 'isActive'],
    };
    return await fetchAllEntries('/graph-macros', baseOptions, 100);
  } catch (error) {
    console.error('Failed to fetch graph macros:', error);
    return [];
  }
}

/**
 * Transform graph macro records into a frontend-friendly shape.
 * @param {Array|Object} strapiMacros
 * @returns {Array}
 */
export function transformGraphMacroData(strapiMacros) {
  const list = Array.isArray(strapiMacros) ? strapiMacros : strapiMacros ? [strapiMacros] : [];

  return list
    .map((macro) => {
      const attributes = macro?.attributes ?? macro ?? {};
      return {
        id: macro?.documentId ?? macro?.id ?? null,
        name: attributes.name || '',
        slug: attributes.slug || '',
        sortOrder: typeof attributes.sortOrder === 'number' ? attributes.sortOrder : null,
        isActive: attributes.isActive !== false,
      };
    })
    .filter((macro) => macro.id !== null && macro.slug && macro.name);
}

/**
 * Get relation edges between publications used by the paper graph.
 * @returns {Promise<Array>}
 */
export async function getGraphLinks() {
  try {
    const baseOptions = {
      fields: ['isCrossCluster', 'score'],
      populate: {
        source: { fields: ['openAlexId', 'documentId'] },
        target: { fields: ['openAlexId', 'documentId'] },
      },
    };

    return await fetchAllEntries('/graph-links', baseOptions, 100);
  } catch (error) {
    console.error('Failed to fetch graph links:', error);
    return [];
  }
}

/**
 * Transform graph publication records into a frontend-friendly shape.
 * @param {Array|Object} strapiPublications
 * @returns {Array}
 */
export function transformGraphPublicationData(strapiPublications) {
  const list = Array.isArray(strapiPublications)
    ? strapiPublications
    : strapiPublications
      ? [strapiPublications]
      : [];

  return list
    .map((publication) => {
      const attributes = publication?.attributes ?? publication ?? {};
      const abstractText = stripHtml(attributes.description || attributes.abstract || '');

      const topics = Array.isArray(attributes.topics)
        ? attributes.topics.filter(Boolean).map((value) => String(value))
        : [];

      const authorEntries = toArray(attributes.authors?.data ?? attributes.authors);
      const authors = authorEntries
        .map((author) => {
          const authorData = author?.attributes ?? author ?? {};
          return `${authorData.firstName || ''} ${authorData.lastName || ''}`.trim() || '';
        })
        .filter(Boolean);

      const pdfUrl = resolveMediaUrl(attributes.pdfFile) || normalizeExternalUrl(attributes.pdf_url);

      // Secondary clusters: array of { clusterId, clusterLabel, distance }
      const secondaryClusters = Array.isArray(attributes.secondaryClusters)
        ? attributes.secondaryClusters
        : [];

      const graphMetadata =
        attributes.metadata && typeof attributes.metadata === 'object'
          ? attributes.metadata.graph
          : null;
      const rawTopicSuperclusters =
        graphMetadata && typeof graphMetadata === 'object'
          ? graphMetadata.topicSuperclusters
          : null;
      const topicSuperclusters =
        rawTopicSuperclusters && typeof rawTopicSuperclusters === 'object'
          ? {
              ids: Array.isArray(rawTopicSuperclusters.ids)
                ? rawTopicSuperclusters.ids.filter((value) => Number.isInteger(value))
                : [],
              labels: Array.isArray(rawTopicSuperclusters.labels)
                ? rawTopicSuperclusters.labels.filter(Boolean).map((value) => String(value))
                : [],
              primaryId: Number.isInteger(rawTopicSuperclusters.primaryId)
                ? rawTopicSuperclusters.primaryId
                : null,
              primaryLabel:
                typeof rawTopicSuperclusters.primaryLabel === 'string'
                  ? rawTopicSuperclusters.primaryLabel
                  : null,
            }
          : null;

      const slug = attributes.slug || toPublicationSlug({
        slug: attributes.slug,
        title: attributes.title,
        year: attributes.year,
      });
      const publicationHref = slug ? `/research/publications/${encodeURIComponent(slug)}` : null;

      const macroPrimaryEntry = attributes.graphMacroPrimary?.data ?? attributes.graphMacroPrimary;
      const macroPrimaryAttributes = macroPrimaryEntry?.attributes ?? macroPrimaryEntry ?? {};
      const graphMacroPrimary = macroPrimaryEntry
        ? {
            id: macroPrimaryEntry?.documentId ?? macroPrimaryEntry?.id ?? null,
            slug: macroPrimaryAttributes.slug || '',
            name: macroPrimaryAttributes.name || '',
            sortOrder:
              typeof macroPrimaryAttributes.sortOrder === 'number'
                ? macroPrimaryAttributes.sortOrder
                : null,
            isActive: macroPrimaryAttributes.isActive !== false,
          }
        : null;

      const graphMacroTags = toArray(attributes.graphMacroTags?.data ?? attributes.graphMacroTags)
        .map((entry) => {
          const entryAttributes = entry?.attributes ?? entry ?? {};
          return {
            id: entry?.documentId ?? entry?.id ?? null,
            slug: entryAttributes.slug || '',
            name: entryAttributes.name || '',
          };
        })
        .filter((entry) => entry.id !== null || entry.slug || entry.name);

      const graphMesoTags = toArray(attributes.graphMesoTags?.data ?? attributes.graphMesoTags)
        .map((entry) => {
          const entryAttributes = entry?.attributes ?? entry ?? {};
          return {
            id: entry?.documentId ?? entry?.id ?? null,
            slug: entryAttributes.slug || '',
            name: entryAttributes.name || '',
          };
        })
        .filter((entry) => entry.id !== null || entry.slug || entry.name);

      const mesoPrimaryEntry = attributes.graphMesoPrimary?.data ?? attributes.graphMesoPrimary;
      const mesoPrimaryAttributes = mesoPrimaryEntry?.attributes ?? mesoPrimaryEntry ?? {};
      const graphMesoPrimary = mesoPrimaryEntry
        ? {
            id: mesoPrimaryEntry?.documentId ?? mesoPrimaryEntry?.id ?? null,
            slug: mesoPrimaryAttributes.slug || '',
            name: mesoPrimaryAttributes.name || '',
          }
        : null;

      return {
        id: publication?.documentId ?? publication?.id ?? null,
        slug,
        publicationHref,
        openAlexId: attributes.openAlexId || '',
        title: attributes.title || '',
        doi: attributes.doi || '',
        year: typeof attributes.year === 'number' ? attributes.year : null,
        cited_by: typeof attributes.cited_by === 'number' ? attributes.cited_by : 0,
        abstract: abstractText,
        topics,
        authors,
        pdf_url: pdfUrl,
        community: typeof attributes.community === 'number' ? attributes.community : null,
        communityLabel: attributes.communityLabel || '',
        secondaryClusters,
        topicSuperclusters,
        graphMacroPrimary,
        graphMacroTags,
        graphMesoPrimary,
        graphMesoTags,
      };
    })
    .filter((publication) => publication.id !== null && publication.title);
}

/**
 * Transform graph links into source/target publication ids.
 * @param {Array|Object} strapiLinks
 * @param {Object} oaToIdMap - Mapping of OpenAlex ids to visible publication ids
 * @returns {Array}
 */
export function transformGraphLinkData(strapiLinks, oaToIdMap = {}) {
  const list = Array.isArray(strapiLinks) ? strapiLinks : strapiLinks ? [strapiLinks] : [];
  const byPair = new Map();

  for (const link of list) {
    const attributes = link?.attributes ?? link ?? {};
    const sourceEntry = attributes.source?.data ?? attributes.source;
    const targetEntry = attributes.target?.data ?? attributes.target;

    const sourceData = sourceEntry?.attributes ?? sourceEntry ?? {};
    const targetData = targetEntry?.attributes ?? targetEntry ?? {};

    const sourceOpenAlexId = sourceData.openAlexId || '';
    const targetOpenAlexId = targetData.openAlexId || '';

    const sourceId = sourceEntry?.documentId ?? sourceEntry?.id ?? oaToIdMap[sourceOpenAlexId] ?? null;
    const targetId = targetEntry?.documentId ?? targetEntry?.id ?? oaToIdMap[targetOpenAlexId] ?? null;
    if (sourceId === null || targetId === null || sourceId === targetId) continue;

    const scoreValue = Number(attributes.score);
    const score = Number.isFinite(scoreValue) ? scoreValue : 0;

    const transformed = {
      id: link?.id ?? `${sourceOpenAlexId}->${targetOpenAlexId}`,
      sourceId,
      targetId,
      sourceOpenAlexId,
      targetOpenAlexId,
      isCrossCluster: !!attributes.isCrossCluster,
      score,
    };

    // Link replacement uploads the new set before deleting the old one, so the
    // same pair can briefly appear twice. Keep the strongest copy instead of
    // rendering overlapping edges.
    const pairKey = sourceId < targetId
      ? `${sourceId}::${targetId}`
      : `${targetId}::${sourceId}`;
    const existing = byPair.get(pairKey);
    if (!existing || transformed.score > existing.score) {
      byPair.set(pairKey, transformed);
    }
  }

  return Array.from(byPair.values());
}

/**
 * Minimal data source for the derived knowledge graph.
 *
 * The knowledge graph is a query-time projection, not a stored collection. Keep
 * this payload lean: abstracts, descriptions, embeddings, and media are fetched
 * by the pages that actually render them. Graph topology only needs ids,
 * labels, years, authorship, lab membership, project membership, and topics.
 *
 * Topic and publication labels intentionally come from Strapi's default locale.
 * Graph topology must not disappear for a locale that only has partial
 * translations; detail links still resolve through the localized pages.
 *
 * @returns {Promise<{people: Array, publications: Array, laboratories: Array, teams: Array, projects: Array, links: Array, exclusions: Array}>}
 */
export async function getKnowledgeGraphSource() {
  const relationPerson = {
    fields: ['firstName', 'lastName', 'fullName', 'slug', 'type', 'title'],
  };
  const relationTopic = { fields: ['name', 'slug'] };
  // Surface a Strapi outage instead of returning an empty graph. The public
  // API treats a failed build as a server error, so callers never mistake an
  // outage for "the institute has no connections".
  const strict = { throwOnError: true };

  try {
    const [people, publications, laboratories, teams, projects, links, exclusions] =
      await Promise.all([
      fetchAllEntries(
        '/people',
        {
          fields: ['firstName', 'lastName', 'fullName', 'slug', 'type', 'title'],
          sort: 'lastName:asc,firstName:asc',
          populate: {
            department: { fields: ['name', 'slug'] },
          },
        },
        100,
        strict,
      ),
      fetchAllEntries(
        '/publications',
        {
          fields: [
            'slug',
            'title',
            'year',
            'cited_by',
            'kind',
            'graphEligible',
            'openAlexId',
            'doi',
          ],
          sort: ['year:desc'],
          populate: {
            authors: relationPerson,
            domain: { fields: ['name', 'slug'] },
            projects: { fields: ['title', 'slug'] },
            laboratories: { fields: ['title', 'slug'] },
            graphMacroPrimary: relationTopic,
            graphMacroTags: relationTopic,
            graphMesoPrimary: relationTopic,
            graphMesoTags: relationTopic,
          },
        },
        100,
        strict,
      ),
      fetchAllEntries(
        '/laboratories',
        {
          fields: ['title', 'slug'],
          sort: 'title:asc',
          populate: {
            coordinator: relationPerson,
            coCoordinator: relationPerson,
            researchers: relationPerson,
            departments: { fields: ['name', 'slug'] },
            publications: { fields: ['slug', 'title'] },
          },
        },
        100,
        strict,
      ),
      fetchAllEntries(
        '/teams',
        {
          fields: ['name', 'slug'],
          sort: 'name:asc',
          populate: {
            laboratory: { fields: ['title', 'slug'] },
            department: { fields: ['name', 'slug'] },
            members: { populate: { person: relationPerson } },
          },
        },
        100,
        strict,
      ),
      fetchAllEntries(
        '/projects',
        {
          fields: ['title', 'slug', 'startDate', 'endDate'],
          sort: 'title:asc',
          populate: {
            domains: { fields: ['name', 'slug'] },
            teams: { fields: ['name', 'slug'] },
            individualContributors: { populate: { person: relationPerson } },
          },
        },
        100,
        strict,
      ),
      getGraphLinks(),
      fetchAllEntries(
        '/graph-exclusions',
        {
          filters: { isActive: { $eq: true } },
          fields: ['label', 'openAlexId', 'doi', 'title', 'scope'],
        },
        100,
        strict,
      ),
    ]);

    return {
      people,
      publications,
      laboratories,
      teams,
      projects,
      links,
      exclusions,
    };
  } catch (error) {
    console.error('Failed to fetch knowledge graph source:', error);
    throw error;
  }
}

/**
 * Get all publications from Strapi
 * @returns {Promise<Array>} Array of publications
 */
export async function getPublications(options = {}) {
  try {
    const {
      domainSlug,
      laboratorySlug,
      includeUnlisted = false,
      graphEligibleOnly = false,
      sourceKind,
      locale,
    } = options;
    const filters = {};

    if (domainSlug) {
      filters.domain = { slug: { $eq: domainSlug } };
    }

    if (laboratorySlug) {
      filters.laboratories = { slug: { $eq: laboratorySlug } };
    }

    if (graphEligibleOnly) {
      filters.graphEligible = { $eq: true };
    }

    if (sourceKind) {
      filters.sourceKind = { $eq: sourceKind };
    }
    const baseOptions = {
      sort: 'year:desc',
      filters: Object.keys(filters).length ? filters : null,
      locale,
      fields: PUBLICATION_LIST_FIELDS,
      populate: PUBLICATION_LIST_POPULATE,
    };
    // Each page of 100 listing records stays well under the 2 MB Data Cache
    // entry limit once the unused publication columns are excluded.
    return await fetchAllEntries('/publications', baseOptions, 100);
  } catch (error) {
    console.error('Failed to fetch publications:', error);
    return [];
  }
}

// Values accepted by normalizePublicationSourceKind. The listing filter has to
// match the normalized value the UI renders, not just the raw column value.
const MANUAL_SOURCE_KINDS = ['manual', 'curated', 'handmade'];
const OPENALEX_SOURCE_KINDS = [
  'openAlexAutomated',
  'openalex',
  'openalexautomated',
  'open_alex_automated',
  'openalex_automated',
  'merged',
];

/**
 * Old imports left `sourceKind` empty on manually curated publications. Those
 * rows render as "Manual" once normalized, so filtering by the raw empty value
 * would silently hide them.
 */
function buildPublicationSourceFilter(source) {
  if (source === 'manual') {
    return {
      $or: [
        { sourceKind: { $in: MANUAL_SOURCE_KINDS } },
        {
          $and: [
            { sourceKind: { $null: true } },
            { openAlexId: { $null: true } },
          ],
        },
      ],
    };
  }

  if (source === 'openAlexAutomated') {
    return {
      $or: [
        { sourceKind: { $in: OPENALEX_SOURCE_KINDS } },
        {
          $and: [
            { sourceKind: { $null: true } },
            { openAlexId: { $notNull: true } },
          ],
        },
        {
          $and: [
            { sourceKind: { $notIn: MANUAL_SOURCE_KINDS } },
            { openAlexId: { $notNull: true } },
          ],
        },
      ],
    };
  }

  return null;
}

/**
 * Build the Strapi filter object for the publication listing. Multi-term
 * search is an AND of OR clauses so each term can match any searchable field.
 */
function buildPublicationSearchFilters(filters = {}) {
  const result = {};
  const andConditions = [];

  if (filters.year) result.year = { $eq: Number(filters.year) };
  if (filters.domain) result.domain = { slug: { $eq: filters.domain } };
  if (filters.kind) result.kind = { $eq: filters.kind };
  if (filters.project) result.projects = { slug: { $eq: filters.project } };

  if (filters.author) {
    andConditions.push({
      $or: [
        { authors: { slug: { $eq: filters.author } } },
        { authorCredits: { person: { slug: { $eq: filters.author } } } },
      ],
    });
  }

  if (filters.theme) {
    andConditions.push({
      $or: [
        { themes: { slug: { $eq: filters.theme } } },
        { themes: { name: { $eqi: filters.theme } } },
      ],
    });
  }

  const sourceFilter = buildPublicationSourceFilter(filters.source);
  if (sourceFilter) andConditions.push(sourceFilter);

  const terms = String(filters.q || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 4)
    .map((term) => term.slice(0, 60));

  if (terms.length) {
    andConditions.push(
      ...terms.map((term) => ({
        $or: [
          { title: { $containsi: term } },
          { abstract: { $containsi: term } },
          { description: { $containsi: term } },
          { authors: { firstName: { $containsi: term } } },
          { authors: { lastName: { $containsi: term } } },
          { projects: { title: { $containsi: term } } },
          { themes: { name: { $containsi: term } } },
        ],
      })),
    );
  }

  if (andConditions.length) result.$and = andConditions;

  return Object.keys(result).length ? result : null;
}

/**
 * Fetch one page of publications for the listing page. The caller gets only
 * the compact list shape; the full collection never reaches the browser.
 */
export async function getPublicationPage(options = {}) {
  const {
    locale = null,
    page = 1,
    pageSize = PUBLICATION_PAGE_SIZE,
    sort = 'year-desc',
    filters = {},
  } = options;
  const sortOption =
    PUBLICATION_SORT_OPTIONS.find((option) => option.value === sort) ||
    PUBLICATION_SORT_OPTIONS[0];
  const safePage = Math.max(1, Number(page) || 1);
  const safePageSize = Math.max(1, Math.min(Number(pageSize) || PUBLICATION_PAGE_SIZE, 100));
  const strapiFilters = buildPublicationSearchFilters(filters);

  const fetchPage = async (pageNumber) => {
    const params = createParams({
      locale,
      fields: PUBLICATION_LIST_FIELDS,
      populate: PUBLICATION_LIST_POPULATE,
      sort: sortOption.strapi,
      pagination: { page: pageNumber, pageSize: safePageSize },
      filters: strapiFilters,
    });
    const data = await fetchAPI(`/publications?${params.toString()}`);
    const total = Number(data?.meta?.pagination?.total) || 0;
    return {
      data,
      rows: Array.isArray(data?.data) ? data.data : [],
      total,
      pageCount: Math.max(1, Math.ceil(total / safePageSize)),
    };
  };

  const first = await fetchPage(safePage);
  const resolvedPage = Math.min(safePage, first.pageCount);
  const result = resolvedPage === safePage ? first : await fetchPage(resolvedPage);

  return {
    items: transformPublicationListData(result.rows),
    total: result.total,
    page: resolvedPage,
    pageCount: result.pageCount,
    pageSize: safePageSize,
    errorStatus: result.data?.errorStatus || null,
  };
}

async function fetchLocalizedRows(endpoint, options, locale, fetchOptions = {}) {
  const rows = await fetchAllEntries(
    endpoint,
    { ...options, locale },
    100,
    { preview: false, ...fetchOptions },
  );

  if (rows.length || !locale || locale === 'en') return rows;

  return fetchAllEntries(
    endpoint,
    { ...options, locale: 'en' },
    100,
    { preview: false, ...fetchOptions },
  );
}

function normalizeFacetAuthor(person, fallbackName = '') {
  const data = person?.attributes ?? person ?? {};
  const slug = String(data.slug || '').trim();
  const name = String(
    fallbackName ||
      data.fullName ||
      `${data.firstName || ''} ${data.lastName || ''}`,
  ).trim();
  return slug && name ? { slug, name } : null;
}

async function buildPublicationFacets(locale) {
  const strict = { throwOnError: true };
  const [publicationRows, departmentRows, projectRows, themeRows] =
    await Promise.all([
      fetchLocalizedRows(
        '/publications',
        {
          fields: ['year', 'kind'],
          sort: 'year:desc',
          // Author options must come from real authors (including explicit
          // credits), not every person in the directory. Staying on the
          // publication collection also keeps credit-only authors visible.
          populate: {
            authors: { fields: ['firstName', 'lastName', 'slug'] },
            authorCredits: {
              populate: {
                person: { fields: ['firstName', 'lastName', 'slug'] },
              },
            },
          },
        },
        locale,
        strict,
      ),
      fetchLocalizedRows(
        '/departments',
        { fields: ['name', 'slug'], sort: 'name:asc' },
        locale,
        strict,
      ),
      fetchLocalizedRows(
        '/projects',
        { fields: ['title', 'slug'], sort: 'title:asc' },
        locale,
        strict,
      ),
      fetchLocalizedRows(
        '/research-themes',
        { fields: ['name', 'slug'], sort: 'name:asc' },
        locale,
        strict,
      ),
    ]);

  const years = Array.from(
    new Set(publicationRows.map((row) => row.year).filter((year) => Number.isFinite(year))),
  )
    .sort((a, b) => b - a)
    .map(String);

  const kinds = Array.from(
    new Set(publicationRows.map((row) => row.kind).filter(Boolean)),
  ).sort((a, b) => a.localeCompare(b));

  const authorsBySlug = new Map();
  publicationRows.forEach((row) => {
    toArray(row.authors?.data ?? row.authors).forEach((person) => {
      const author = normalizeFacetAuthor(person);
      if (author) authorsBySlug.set(author.slug, author);
    });
    toArray(row.authorCredits?.data ?? row.authorCredits).forEach((credit) => {
      const creditData = credit?.attributes ?? credit ?? {};
      const person = creditData.person?.data ?? creditData.person;
      const author = normalizeFacetAuthor(person, creditData.name);
      if (author) authorsBySlug.set(author.slug, author);
    });
  });
  const authors = Array.from(authorsBySlug.values()).sort((a, b) =>
    a.name.localeCompare(b.name),
  );

  const domains = departmentRows
    .map((department) => ({
      slug: department.slug || '',
      name: department.name || '',
    }))
    .filter((department) => department.slug && department.name)
    .sort((a, b) => a.name.localeCompare(b.name));

  const projects = projectRows
    .map((project) => ({
      slug: project.slug || '',
      title: project.title || '',
    }))
    .filter((project) => project.slug && project.title)
    .sort((a, b) => a.title.localeCompare(b.title));

  const themes = themeRows
    .map((theme) => ({
      slug: theme.slug || '',
      name: theme.name || '',
    }))
    .filter((theme) => theme.slug && theme.name)
    .sort((a, b) => a.name.localeCompare(b.name));

  return { years, authors, domains, kinds, projects, themes };
}

const cachedPublicationFacets = unstable_cache(
  buildPublicationFacets,
  ['publication-facets'],
  {
    revalidate: 3600,
    tags: [
      'strapi:publications',
      'strapi:departments',
      'strapi:projects',
      'strapi:research-themes',
    ],
  },
);

/**
 * Filter options for the publication page. This is intentionally public-only:
 * previews still get the full publication query, but the option lists are
 * served from the published catalog and cached for an hour.
 *
 * A failed facet build must not be cached as an empty option list. The strict
 * fetch above throws, `unstable_cache` skips storing the rejection, and this
 * fallback keeps the listing usable while the next request retries Strapi.
 */
export async function getPublicationFacets(locale = 'en') {
  try {
    return await cachedPublicationFacets(locale || 'en');
  } catch (error) {
    console.error('Failed to build publication facets:', error);
    return {
      years: [],
      authors: [],
      domains: [],
      kinds: [],
      projects: [],
      themes: [],
    };
  }
}

/**
 * Get a single publication by slug from Strapi
 * @param {string} slug - The publication slug
 * @returns {Promise<Object|null>} Publication entry or null
 */
export async function getPublicationBySlug(slug, locale = null) {
  try {
    if (!slug) return null;
    const params = new URLSearchParams();
    if (locale) params.set('locale', locale);
    params.set('filters[slug][$eq]', slug);
    params.set('sort', 'year:desc');
    appendFields(params, PUBLICATION_DETAIL_FIELDS);
    setPopulate(params, 'populate[authors]', PUBLICATION_AUTHOR_POPULATE);
    setPopulate(params, 'populate[authorCredits]', { populate: { person: PUBLICATION_AUTHOR_POPULATE } });
    setPopulate(params, 'populate[videoFile]', { fields: ['name', 'url', 'mime', 'ext', 'size'] });
    setPopulate(params, 'populate[projects]', {
      fields: ['title', 'slug'],
      populate: {
        domains: DEPARTMENT_POPULATE,
      },
    });
    setPopulate(params, 'populate[domain]', DEPARTMENT_POPULATE);
    setPopulate(params, 'populate[themes]', { fields: ['name', 'slug'] });
    setPopulate(params, 'populate[resources]', { fields: ['title', 'slug', 'url', 'icon', 'category'] });
    setPopulate(params, 'populate[pdfFile]', { fields: ['name', 'url', 'mime', 'ext', 'size'] });
    setPopulate(params, 'populate[bibFile]', { fields: ['name', 'url', 'mime', 'ext', 'size'] });
    setPopulate(params, 'populate[attachments]', { fields: ['name', 'url', 'mime', 'ext', 'size'] });
    let data = await fetchAPI(`/publications?${params.toString()}`);
    if (!data.data?.length && locale && locale !== 'en') {
      // Fallback: The localized version doesn't exist at all.
      // Fetch the default English version instead so the user doesn't get a 404 blank page.
      const fallbackParams = new URLSearchParams(params);
      fallbackParams.set("locale", "en"); // explicitly request the default locale
      const fallbackData = await fetchAPI(`/publications?${fallbackParams.toString()}`);

      if (fallbackData.data?.[0]) {
        return { ...fallbackData.data[0], _isFallback: true };
      }
    }
    return data.data?.[0] || null;
  } catch (error) {
    console.error('Failed to fetch publication by slug:', error);
    return null;
  }
}

/**
 * Get all news articles from Strapi
 * @param {Object} options - Options for the query
 * @param {number} options.pageSize - Maximum number of articles to fetch; omit to fetch every page
 * @returns {Promise<Array>} Array of news articles
 */
export async function getNewsArticles(options = {}) {
  const { pageSize, locale } = options;

  try {
    const baseOptions = {
      sort: ['publishedDate:desc', 'id:asc'],
      fields: ['title', 'slug', 'summary', 'category', 'publishedDate', 'linkUrl', 'tags'],
      filters: options.filters || null,
      locale,
      populate: {
        heroImage: { fields: ['url', 'formats', 'alternativeText', 'width'] },
        author: PERSON_FLAT_POPULATE,
      },
    };

    // Callers that need a bounded feed (homepage, RSS, sitemap) pass an
    // explicit pageSize. Everything else must see the full collection;
    // otherwise Strapi's default limit silently hides older articles from
    // listings, archives, static params, and the site-search index.
    if (pageSize) {
      const params = createParams({ ...baseOptions, pagination: { pageSize } });
      const data = await fetchAPI(`/news-articles?${params.toString()}`);
      return data.data || [];
    }

    return await fetchAllEntries('/news-articles', baseOptions);
  } catch (error) {
    console.error('Failed to fetch news articles:', error);
    return [];
  }
}

/**
 * Get a single news article by slug with full body content
 * @param {string} slug - The article's slug
 * @returns {Promise<Object|null>} The news article or null if not found
 */
export async function getNewsArticleBySlug(slug, locale = null) {
  try {
    if (!slug) return null;

    const params = createParams({
      locale,
      filters: { slug: { $eq: slug } },
      fields: ['title', 'slug', 'summary', 'category', 'publishedDate', 'linkUrl', 'tags'],
      populate: {
        heroImage: { fields: ['url', 'formats', 'alternativeText', 'width', 'height'] },
        gallery: { fields: ['url', 'formats', 'alternativeText', 'caption', 'width', 'height'] },
        author: PERSON_FLAT_POPULATE,
        relatedDepartments: DEPARTMENT_POPULATE,
        relatedProjects: {
          fields: ['title', 'slug', 'abstract', 'startDate', 'endDate'],
          populate: {
            heroImage: { fields: ['url', 'formats', 'alternativeText', 'width'] },
          },
        },
        featuredPeople: PERSON_CARD_POPULATE,
        body: {
          on: {
            'shared.rich-text': { fields: ['body'] },
            'shared.section': {
              fields: ['heading', 'subheading', 'body'],
              populate: { media: { fields: DYNAMIC_MEDIA_FIELDS } },
            },
            'shared.media': {
              populate: { file: { fields: DYNAMIC_MEDIA_FIELDS } },
            },
            'shared.slider': {
              populate: { files: { fields: DYNAMIC_MEDIA_FIELDS } },
            },
            'shared.quote': { fields: ['title', 'body'] },
          },
        },
      },
    });

    const data = await fetchAPI(`/news-articles?${params.toString()}`);
    if (!data.data?.length && locale && locale !== 'en') {
      const fallbackParams = new URLSearchParams(params);
      fallbackParams.set("locale", "en");
      const fallbackData = await fetchAPI(`/news-articles?${fallbackParams.toString()}`);
      if (fallbackData.data?.[0]) {
        return { ...fallbackData.data[0], _isFallback: true };
      }
    }
    return data.data?.[0] || null;
  } catch (error) {
    console.error('Failed to fetch news article by slug:', error);
    return null;
  }
}

/**
 * Get all results from Strapi
 * @param {Object} options - Options for the query
 * @returns {Promise<Array>} Array of results
 */
export async function getResults(options = {}) {
  try {
    const { locale } = options;
    const query = {
      sort: ['publishedDate:desc', 'id:desc'],
      locale,
      fields: RESULT_PAGE_FIELDS,
      populate: {
        projects: { fields: ['title', 'slug'] },
      },
    };

    if (!locale || locale === 'en') return await fetchAllEntries('/results', query);

    const [english, localized] = await Promise.all([
      fetchAllEntries('/results', { ...query, locale: 'en' }),
      fetchAllEntries('/results', query),
    ]);
    const byDocument = new Map(
      [...english, ...localized].map((result) => [result.documentId ?? result.id, result]),
    );
    return [...byDocument.values()];
  } catch (error) {
    console.error('Failed to fetch results:', error);
    return [];
  }
}

/**
 * Get a single result by slug
 * @param {string} slug - The result's slug
 * @returns {Promise<Object|null>} The result or null
 */
export async function getResultBySlug(slug, locale = null) {
  try {
    if (!slug) return null;

    const params = createParams({
      filters: { slug: { $eq: slug } },
      locale,
      fields: RESULT_DETAIL_POPULATE.fields,
      populate: {
        ...RESULT_DETAIL_POPULATE.populate,
        projects: { fields: ['title', 'slug'] },
        laboratories: { fields: ['title', 'slug'] },
      },
    });

    const data = await fetchAPI(`/results?${params.toString()}`);
    if (!data.data?.length && locale && locale !== 'en') {
      const fallbackParams = new URLSearchParams(params);
      fallbackParams.set("locale", "en");
      const fallbackData = await fetchAPI(`/results?${fallbackParams.toString()}`);
      if (fallbackData.data?.[0]) {
        return { ...fallbackData.data[0], _isFallback: true };
      }
    }
    return data.data?.[0] || null;
  } catch (error) {
    console.error('Failed to fetch result by slug:', error);
    return null;
  }
}

/**
 * Get publications by author slug
 * @param {string} authorSlug - The author's slug
 * @returns {Promise<Array>} Array of publications by the author
 */
export async function getPublicationsByAuthor(authorSlug) {
  try {
    if (!authorSlug) return [];
    const params = new URLSearchParams();
    params.set('filters[authors][slug][$eq]', authorSlug);
    params.set('sort', 'year:desc');
    setPopulate(params, 'populate[authors]', PERSON_FLAT_POPULATE);
    setPopulate(params, 'populate[projects]', { fields: ['title', 'slug'] });
    setPopulate(params, 'populate[domain]', DEPARTMENT_POPULATE);
    setPopulate(params, 'populate[themes]', { fields: ['name', 'slug'] });
    setPopulate(params, 'populate[pdfFile]', { fields: ['name', 'url', 'mime', 'ext', 'size'] });
    const data = await fetchAPI(`/publications?${params.toString()}`);
    return data.data || [];
  } catch (error) {
    console.error('Failed to fetch publications by author:', error);
    return [];
  }
}

/**
 * Get projects associated with a staff member via their teams
 * @param {string} memberSlug - The staff member's slug
 * @returns {Promise<Array>} Array of projects associated with the staff member
 */
export async function getProjectsByMember(memberSlug) {
  try {
    if (!memberSlug) return [];
    // Projects are now linked through teams; filter teams whose membership includes this person
    const params = new URLSearchParams();
    params.set('sort', 'title:asc');
    params.set('filters[teams][members][person][slug][$eq]', memberSlug);
    setPopulate(params, 'populate[domains]', DEPARTMENT_POPULATE);
    setPopulate(params, 'populate[teams]', { fields: ['name', 'slug'] });
    setPopulate(params, 'populate[publications]', {
      fields: ['title', 'slug', 'year', 'kind', 'sourceKind', 'openAlexId', 'doi'],
      populate: {
        domain: DEPARTMENT_POPULATE,
        pdfFile: { fields: ['name', 'url', 'mime', 'ext', 'size'] },
      },
    });
    const data = await fetchAPI(`/projects?${params.toString()}`);
    return data.data || [];
  } catch (error) {
    console.error('Failed to fetch projects by member:', error);
    return [];
  }
}

const DEPARTMENT_BODY_POPULATE = {
  on: {
    'shared.rich-text': { fields: ['body'] },
    'shared.section': {
      fields: ['heading', 'subheading', 'body'],
      populate: {
        media: { fields: DYNAMIC_MEDIA_FIELDS },
      },
    },
    'shared.media': {
      populate: {
        file: { fields: DYNAMIC_MEDIA_FIELDS },
      },
    },
    'shared.slider': {
      populate: {
        files: { fields: DYNAMIC_MEDIA_FIELDS },
      },
    },
    'shared.quote': { fields: ['title', 'body'] },
  },
};

const DEPARTMENT_DETAIL_POPULATE = {
  focusItems: { fields: ['title', 'description', 'richContent'] },
  contactLinks: { fields: ['label', 'url', 'icon'] },
  body: DEPARTMENT_BODY_POPULATE,
  heroImage: {
    fields: ['url', 'formats', 'alternativeText', 'caption', 'width', 'height', 'focalPoint'],
  },
  coordinator: PERSON_WITH_IMAGE_POPULATE,
  coCoordinator: PERSON_WITH_IMAGE_POPULATE,
};

export async function getDepartmentBySlug(slug, locale = 'en') {
  try {
    if (!slug) return null;
    const baseOptions = {
      filters: { slug: { $eq: slug } },
      locale,
      fields: ['name', 'slug', 'summary', 'description', 'type'],
      populate: DEPARTMENT_DETAIL_POPULATE,
    };

    // Convert to query string
    const params = createParams(baseOptions);
    const data = await fetchAPI(`/departments?${params.toString()}`);

    // Fallback logic
    if (!data.data?.length && locale && locale !== 'en') {
      const fallbackOptions = { ...baseOptions, locale: 'en' };
      const fallbackParams = createParams(fallbackOptions);
      const fallbackData = await fetchAPI(`/departments?${fallbackParams.toString()}`);
      if (fallbackData.data?.[0]) {
        return { ...fallbackData.data[0], _isFallback: true };
      }
    }

    return data.data?.[0] || null;
  } catch (error) {
    console.error('Failed to fetch department by slug:', error);
    return null;
  }
}

export async function getDepartments(options = {}) {
  try {
    const { type, page, pageSize = 100, slim = false, locale } = options;
    const filters = type ? { type: { $eq: type } } : null;

    // slim=true: only fetch the fields needed for list/card views (name, slug, summary, type).
    // slim=false (default): full populate for detail pages.
    const baseOptions = slim ? {
      sort: 'name:asc',
      fields: ['name', 'slug', 'summary', 'type'],
      filters,
      locale,
    } : {
      sort: 'name:asc',
      fields: ['name', 'slug', 'summary', 'description', 'type'],
      filters,
      locale,
      populate: DEPARTMENT_DETAIL_POPULATE,
    };

    if (page) {
      const params = createParams({ ...baseOptions, pagination: { page, pageSize } });
      const data = await fetchAPI(`/departments?${params.toString()}`);
      return data.data || [];
    }

    return await fetchAllEntries('/departments', baseOptions, pageSize);
  } catch (error) {
    console.error('Failed to fetch departments:', error);
    return [];
  }
}

export async function getResearchThemes(options = {}) {
  try {
    const locale = typeof options === 'string' ? options : options?.locale;
    return await fetchAllEntries('/research-themes', {
      sort: ['name:asc', 'id:asc'],
      fields: ['name', 'slug', 'summary', 'color', 'category'],
      locale,
    });
  } catch (error) {
    console.error('Failed to fetch research themes:', error);
    return [];
  }
}

/* --- Added Fetchers for Migration --- */


export async function getEventBySlug(slug, locale) {
  try {
    if (!slug) return null;
    const params = createParams({
      filters: { slug: { $eq: slug } },
      populate: {
        heroImage: { fields: ['url', 'formats', 'alternativeText', 'width', 'height'] },
        participants: {
          populate: {
            person: PERSON_FULL_POPULATE,
            photo: { fields: ['url', 'formats', 'alternativeText', 'width'] }
          }
        },
        contactPerson: PERSON_FULL_POPULATE,
        speakers: PERSON_FULL_POPULATE,
        projects: { fields: ['title', 'slug'] },
        agenda: { populate: { speakers: PERSON_FLAT_POPULATE } },
        organizers: DEPARTMENT_POPULATE,
        partners: { fields: ['name', 'slug', 'website'] },
        body: {
          on: {
            'shared.rich-text': { fields: ['body'] },
            'shared.section': {
              fields: ['heading', 'subheading', 'body'],
              populate: { media: { fields: DYNAMIC_MEDIA_FIELDS } },
            },
            'shared.media': {
              populate: { file: { fields: DYNAMIC_MEDIA_FIELDS } },
            },
            'shared.slider': {
              populate: { files: { fields: DYNAMIC_MEDIA_FIELDS } },
            },
            'shared.quote': { fields: ['title', 'body'] },
          },
        },
      },
      locale,
    });

    let res = await fetchAPI(`/events?${params.toString()}`);

    if (!res?.data?.length && locale && locale !== 'en') {
      const fallbackParams = new URLSearchParams(params);
      fallbackParams.set('locale', 'en');
      res = await fetchAPI(`/events?${fallbackParams.toString()}`);
      if (res?.data?.[0]) {
        return { ...res.data[0], _isFallback: true };
      }
    }

    return res?.data?.[0] || null;
  } catch (error) {
    console.error('Failed to fetch event by slug:', error);
    return null;
  }
}

export async function getEvents(options = {}) {
  try {
    const locale = typeof options === 'string' ? options : options?.locale;
    return await fetchAllEntries('/events', {
      fields: EVENT_FIELDS,
      populate: EVENT_POPULATE,
      sort: 'startDate:desc',
      locale,
    });
  } catch (error) {
    console.error('Failed to fetch events:', error);
    return [];
  }
}

export async function getScientificEvents(locale) {
  return fetchAllEntries('/events', {
    fields: EVENT_FIELDS,
    populate: {
      ...EVENT_POPULATE,
      projects: { fields: ['title', 'slug'] },
      speakers: PERSON_FLAT_POPULATE,
      agenda: { populate: { speakers: PERSON_FLAT_POPULATE } },
    },
    filters: {
      category: { $in: ['conference', 'workshop', 'project_meeting', 'airi_invited_lecture', 'seminar', 'research_presentation'] },
      projects: { id: { $notNull: true } },
    },
    sort: ['startDate:desc', 'id:asc'],
    locale,
  });
}

export async function getSeminars(options = {}) {
  try {
    const locale = typeof options === 'string' ? options : options?.locale;
    return await fetchAllEntries('/seminars', {
      fields: SEMINAR_FIELDS,
      populate: SEMINAR_POPULATE,
      sort: 'title:asc',
      locale,
    });
  } catch (error) {
    console.error('Failed to fetch seminars:', error);
    return [];
  }
}

/**
 * Helper function to transform Strapi data structure to match current app structure
 * This helps reduce the changes needed in existing components
 */
export function transformStaffData(strapiStaff) {
  const list = Array.isArray(strapiStaff) ? strapiStaff : strapiStaff ? [strapiStaff] : [];

  return list.map((person) => {
    // Strapi 5 returns flat objects, Strapi 4 had attributes wrapper
    const attributes = person?.attributes ?? person ?? {};
    const { key: typeKey, label: typeLabel } = normalizeStaffType(
      attributes.type ?? attributes.status ?? attributes.category ?? attributes.role ?? ''
    );
    // Strapi 5: department is direct object, Strapi 4: department.data
    const departmentEntry = attributes.department?.data ?? attributes.department;
    const departmentAttributes = departmentEntry?.attributes ?? departmentEntry ?? {};

    const department = departmentEntry
      ? {
          id: departmentEntry.id,
          slug: departmentAttributes.slug || '',
          name: departmentAttributes.name || '',
          description: stripHtml(
            departmentAttributes.description ||
              departmentAttributes.markdown ||
              departmentAttributes.content ||
              ''
          ),
        }
      : null;

    const socialLinks = toArray(attributes.socialLinks).map((link) => {
      if (!link) return null;
      const rawUrl = (link.url || '').toString().trim();
      const icon = link.icon || 'link';

      const normalizeUrl = (u, iconType) => {
        if (!u) return '';
        let url = u.trim();

        // Emails
        if (iconType === 'mail' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(url)) {
          if (!/^mailto:/i.test(url)) return `mailto:${url}`;
          return url;
        }

        // Phones
        if (iconType === 'phone' || /^\+?[0-9\s\-()]{3,}$/.test(url)) {
          if (!/^tel:/i.test(url)) return `tel:${url}`;
          return url;
        }

        // Already absolute or protocol-relative
        if (/^https?:\/\//i.test(url) || /^mailto:|^tel:/i.test(url)) return url;
        if (/^\/\//.test(url)) return `https:${url}`;

        // Relative paths (keep as-is)
        if (/^\//.test(url)) return url;

        // If it looks like a hostname (contains a dot) or starts with www, assume https
        if (/^www\./i.test(url) || /\.[a-z]{2,}(\/|$)/i.test(url)) {
          return `https://${url}`;
        }

        // Fallback: return as-is
        return url;
      };

      return {
        label: link.label || '',
        url: normalizeUrl(rawUrl, icon),
        icon,
        raw: rawUrl,
      };
    }).filter(Boolean);

    const publications = toArray(attributes.publications?.data ?? attributes.publications).map((pub) => {
      const pubData = pub?.attributes ?? pub ?? {};
      return {
        id: pub?.id ?? null,
        slug: pubData.slug || '',
        title: pubData.title || '',
        year: pubData.year ?? null,
      };
    });

    // Use 'portrait' field from schema
    const image = resolveMediaUrl(attributes.portrait);
    const imageSrcSet = resolveMediaData(attributes.portrait)?.srcSet || '';

    // ============================================================================
    // QUICKFIX: Validate subtypes match parent type
    // ============================================================================
    // Issue: When editors change person type in Strapi (e.g., student → visiting),
    // the old subtype fields (type_student, type_alumni, type_external) remain in
    // the database due to Strapi's conditional field visibility not clearing them.
    // This causes mismatches like "Visiting • University" in the frontend.
    //
    // Root Cause: Strapi conditional fields are hidden in the UI but not cleared
    // in the database when the parent field changes. Lifecycle hooks were attempted
    // but caused unpredictable behavior with Strapi's field visibility system.
    //
    // TODO: Implement proper solution:
    // - Option 1: Strapi lifecycle hook that correctly handles conditional fields
    // - Option 2: Database migration to clean up orphaned subtypes
    // - Option 3: Strapi plugin to manage conditional field cleanup
    //
    // Current Solution: Filter out subtypes that don't match the parent type
    // in the data transformation layer. This prevents display issues but doesn't
    // clean the database.
    // ============================================================================

    const getValidSubtype = () => {
      // Only include subtype if it matches the parent type
      if (typeKey === 'researcher' && attributes.type_researcher) {
        return attributes.type_researcher;
      }
      if (typeKey === 'visiting' && attributes.type_visiting) {
        return attributes.type_visiting;
      }
      if (typeKey === 'alumni' && attributes.type_alumni) {
        return attributes.type_alumni;
      }
      if (typeKey === 'student' && attributes.type_student) {
        return attributes.type_student;
      }
      if (typeKey === 'external' && attributes.type_external) {
        return attributes.type_external;
      }
      // Ignore orphaned subtypes
      return null;
    };

    const subtype = getValidSubtype();
    const isVisitingResearcher = typeKey === 'visiting' && subtype === 'visiting_researcher';

    return {
      id: person?.id ?? null,
      slug: attributes.slug || '',
      // Construct name from firstName and lastName (schema) for display
      firstName: attributes.firstName || '',
      lastName: attributes.lastName || '',
      name: `${attributes.firstName || ''} ${attributes.lastName || ''}`.trim(),
      title: attributes.title || '',
      phone: attributes.phone || '',
      email: attributes.email || '',
      scholarId: attributes.scholarId || '',
      type: typeKey,
      role: typeKey || attributes.role || '',
      category: typeLabel || typeKey || '',
      // Include only validated subtypes that match the parent type (see QUICKFIX above)
      subtype,
      type_alumni: typeKey === 'alumni' ? attributes.type_alumni || null : null,
      type_student: typeKey === 'student' ? attributes.type_student || null : null,
      type_external: typeKey === 'external' ? attributes.type_external || null : null,
      type_visiting: typeKey === 'visiting' ? attributes.type_visiting || null : null,
      visitStartDate: isVisitingResearcher ? attributes.visitStartDate || null : null,
      visitEndDate: isVisitingResearcher ? attributes.visitEndDate || null : null,
      department: department?.name || '',
      departmentInfo: department,
      image,
      imageSrcSet,
      bio: stripHtml(attributes.bio) || '',
      bioMarkdown: typeof attributes.bio === 'string' ? attributes.bio : '',
      socialLinks,
      publications,
      _isFallback: person._isFallback || false,
    };
  });
}

export function groupStaffByType(staffList) {
  const list = Array.isArray(staffList) ? staffList : staffList ? [staffList] : [];

  return list.reduce((acc, person) => {
    const { key, label } = normalizeStaffType(
      person?.type ?? person?.role ?? person?.category ?? person?.status ?? ''
    );

    const bucket = label || STAFF_TYPE_LABELS[key] || 'Other';
    if (!acc[bucket]) acc[bucket] = [];
    acc[bucket].push(person);
    return acc;
  }, {});
}

const PUBLICATION_LIST_DESCRIPTION_LIMIT = 320;

/**
 * Trim the publication shape down to what listing surfaces render. Detail
 * pages keep the full transform so citations, attachments and media still work.
 */
export function transformPublicationListData(strapiPubs) {
  return transformPublicationData(strapiPubs).map((publication) => ({
    id: publication.id,
    slug: publication.slug,
    title: publication.title,
    year: publication.year,
    kind: publication.kind,
    sourceKind: publication.sourceKind,
    openAlexId: publication.openAlexId,
    doi: publication.doi,
    cited_by: publication.cited_by,
    domain: publication.domain,
    description:
      publication.description.length > PUBLICATION_LIST_DESCRIPTION_LIMIT
        ? `${publication.description.slice(0, PUBLICATION_LIST_DESCRIPTION_LIMIT).trimEnd()}…`
        : publication.description,
    // Listing cards only render author names; portraits and affiliations are
    // fetched by the detail page.
    authors: publication.authors.map(({ slug, name }) => ({ slug, name })),
    pdfFile: publication.pdfFile?.url ? { url: publication.pdfFile.url } : null,
    projects: publication.projects.map(({ slug, title }) => ({ slug, title })),
    themes: publication.themes.map(({ slug, name }) => ({ slug, name })),
    _isFallback: publication._isFallback,
  }));
}

/**
 * Helper function to transform publication data
 */
export function transformPublicationData(strapiPubs) {
  const list = Array.isArray(strapiPubs) ? strapiPubs : strapiPubs ? [strapiPubs] : [];

  return list.map((pub) => {
    const attributes = pub?.attributes ?? pub ?? {};

    const normalizeAuthor = (author) => {
      const authorData = author?.attributes ?? author ?? {};
      const departmentEntry = authorData.department?.data ?? authorData.department;
      const departmentAttributes = departmentEntry?.attributes ?? departmentEntry ?? {};
      const isExternal = authorData.type === 'external';
      const affiliationName = isExternal ? '' : [AIRI_AFFILIATION, departmentAttributes.name].filter(Boolean).join(' — ');
      return {
        id: author?.id ?? null,
        documentId: author?.documentId ?? null,
        slug: authorData.slug || '',
        isExternal,
        image: resolveMediaUrl(authorData.portrait),
        imageSrcSet: resolveMediaData(authorData.portrait)?.srcSet || '',
        // Construct name from firstName and lastName
        name: `${authorData.firstName || ''} ${authorData.lastName || ''}`.trim() || authorData.fullName || '',
        affiliation: affiliationName
          ? {
              name: affiliationName,
              slug: departmentAttributes.slug || '',
            }
          : null,
      };
    };
    const authors = mergePublicationAuthors(
      toArray(attributes.authors?.data ?? attributes.authors).map(normalizeAuthor),
      toArray(attributes.authorCredits).map((credit) => {
        const person = credit.person?.data ?? credit.person;
        return { ...credit, person: person ? normalizeAuthor(person) : null };
      })
    );

    const projects = toArray(attributes.projects?.data ?? attributes.projects).map((project) => {
      const projectData = project?.attributes ?? project ?? {};
      return {
        id: project?.id ?? null,
        slug: projectData.slug || '',
        title: projectData.title || '',
      };
    });

    const themes = toArray(attributes.themes?.data ?? attributes.themes).map((theme) => {
      const themeData = theme?.attributes ?? theme ?? {};
      return {
        id: theme?.id ?? null,
        slug: themeData.slug || '',
        name: themeData.name || '',
      };
    });

    const resources = toArray(attributes.resources?.data ?? attributes.resources).map((resource) => {
      const resourceData = resource?.attributes ?? resource ?? {};
      return {
        id: resource?.id ?? null,
        slug: resourceData.slug || '',
        title: resourceData.title || '',
        url: resourceData.url || '',
        icon: resourceData.icon || 'link',
        category: resourceData.category || '',
      };
    });

    const pdfFile = (() => {
      const file = attributes.pdfFile?.data ?? attributes.pdfFile;
      if (!file) return null;
      const fileData = file?.attributes ?? file ?? {};
      return {
        id: file?.id ?? null,
        name: fileData.name || '',
        url: resolveMediaUrl(file),
        mime: fileData.mime || '',
        ext: fileData.ext || '',
        size: typeof fileData.size === 'number' ? fileData.size : null,
      };
    })();

    const bibFile = (() => {
      const file = attributes.bibFile?.data ?? attributes.bibFile;
      if (!file) return null;
      const fileData = file?.attributes ?? file ?? {};
      return {
        id: file?.id ?? null,
        name: fileData.name || '',
        url: resolveMediaUrl(file),
        mime: fileData.mime || '',
        ext: fileData.ext || '',
        size: typeof fileData.size === 'number' ? fileData.size : null,
      };
    })();

    const attachments = toArray(attributes.attachments?.data ?? attributes.attachments).map((file) => {
      const fileData = file?.attributes ?? file ?? {};
      return {
        id: file?.id ?? null,
        name: fileData.name || '',
        url: resolveMediaUrl(file),
        mime: fileData.mime || '',
        ext: fileData.ext || '',
        size: typeof fileData.size === 'number' ? fileData.size : null,
      };
    });

    const domainEntry = attributes.domain?.data ?? attributes.domain;
    const domainData = domainEntry?.attributes ?? domainEntry ?? {};
    const domain = domainData.name || (typeof attributes.domain === 'string' ? attributes.domain : '');

    return {
      id: pub?.id ?? null,
      slug: attributes.slug || toPublicationSlug({ title: attributes.title, year: attributes.year }),
      title: attributes.title || '',
      sourceKind: normalizePublicationSourceKind(attributes.sourceKind, attributes.openAlexId),
      openAlexId: attributes.openAlexId || '',
      doi: attributes.doi || '',
      cited_by: Number.isFinite(Number(attributes.cited_by)) ? Number(attributes.cited_by) : 0,
      year: attributes.year ?? null,
      domain,
      kind: attributes.kind || '',
      description: stripHtml(attributes.description || attributes.abstract || ''),
      abstract: stripHtml(attributes.abstract || ''),
      authors,
      pdfFile,
      bibFile,
      bibtex: attributes.bibtex || '',
      codeUrl: publicationExternalUrl(attributes.codeUrl),
      videoUrl: publicationExternalUrl(attributes.videoUrl),
      videoFile: resolveMediaData(attributes.videoFile),
      themes,
      resources,
      attachments,
      projects,
      _isFallback: pub._isFallback || false,
    };
  });
}

/**
 * Helper function to transform result data
 */
export function transformResultData(strapiResults) {
  const list = Array.isArray(strapiResults) ? strapiResults : strapiResults ? [strapiResults] : [];

  const normalizeBodyBlocks = (blocks) =>
    toArray(blocks)
      .map((block) => {
        const blockData = block?.attributes ?? block ?? {};
        const componentType = block?.__component;

        switch (componentType) {
          case 'shared.media':
            return {
              ...blockData,
              __component: componentType,
              file: resolveMediaData(blockData.file),
            };
          case 'shared.section':
            return {
              ...blockData,
              __component: componentType,
              media: resolveMediaData(blockData.media),
            };
          case 'shared.slider':
            return {
              ...blockData,
              __component: componentType,
              files: toArray(blockData.files).map(resolveMediaData).filter(Boolean),
            };
          default:
            return {
              ...blockData,
              __component: componentType,
            };
        }
      })
      .filter((block) => block.__component);

  return list.map((result) => {
    const attributes = result?.attributes ?? result ?? {};

    const projects = toArray(attributes.projects?.data ?? attributes.projects).map((project) => {
      const projectData = project?.attributes ?? project ?? {};
      return {
        id: project?.id ?? null,
        slug: projectData.slug || '',
        title: projectData.title || '',
      };
    });

    const attachments = toArray(attributes.attachments?.data ?? attributes.attachments).map((file) => {
      const fileData = file?.attributes ?? file ?? {};
      return {
        id: file?.id ?? null,
        name: fileData.name || '',
        url: resolveMediaUrl(file),
        mime: fileData.mime || '',
        ext: fileData.ext || '',
        size: typeof fileData.size === 'number' ? fileData.size : null,
        alt: fileData.alternativeText || '',
        caption: fileData.caption || '',
      };
    });

    const laboratories = toArray(attributes.laboratories?.data ?? attributes.laboratories)
      .map((laboratory) => laboratory?.attributes ?? laboratory)
      .filter((laboratory) => laboratory?.slug)
      .map(({ slug, title }) => ({ slug, title }));

    const body = normalizeBodyBlocks(attributes.body);

    const normalizeDate = (value) => {
      if (!value) return '';
      const d = new Date(value);
      if (Number.isNaN(d.getTime())) return '';
      return d.toISOString();
    };

    return {
      id: result?.id ?? null,
      slug: attributes.slug || '',
      title: attributes.title || '',
      description: attributes.description || '',
      category: attributes.category || '',
      publishedDate: normalizeDate(attributes.publishedDate),
      publishedAt: normalizeDate(attributes.publishedAt),
      projects,
      laboratories,
      attachments,
      body,
      _isFallback: result._isFallback || false,
    };
  });
}

export function transformNewsData(strapiNews) {
  const list = Array.isArray(strapiNews) ? strapiNews : strapiNews ? [strapiNews] : [];

  const normalizeDate = (value) => {
    if (!value) return '';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    return d.toISOString();
  };

  const derivePhase = (startDate, endDate) => {
    const now = new Date();
    const start = startDate ? new Date(startDate) : null;
    const end = endDate ? new Date(endDate) : null;

    const hasValidStart = !!start && !Number.isNaN(start.getTime());
    const hasValidEnd = !!end && !Number.isNaN(end.getTime());

    if (hasValidEnd && end < now) return 'completed';
    if (hasValidStart && start > now) return 'planned';
    if (hasValidStart || hasValidEnd) return 'ongoing';

    return '';
  };

  const normalizeBodyBlocks = (blocks) =>
    toArray(blocks)
      .map((block) => {
        if (!block || typeof block !== 'object') return null;
        switch (block.__component) {
          case 'shared.media':
            return { ...block, file: resolveMediaData(block.file) || resolveMediaUrl(block.file) };
          case 'shared.section':
            return { ...block, media: resolveMediaData(block.media) || resolveMediaUrl(block.media) };
          case 'shared.slider':
            return {
              ...block,
              files: toArray(block.files)
                .map(f => resolveMediaData(f) || resolveMediaUrl(f))
                .filter(Boolean)
            };
          default:
            return block;
        }
      })
      .filter(Boolean);

  return list
    .map((item) => {
      const attributes = item?.attributes ?? item ?? {};
      const tags = Array.isArray(attributes.tags) ? attributes.tags : [];

      // Related data (may not be present in listing queries)
      const rawAuthor = attributes.author?.data ?? attributes.author ?? null;
      const rawDepartments = attributes.relatedDepartments?.data ?? attributes.relatedDepartments ?? [];
      const rawProjects = attributes.relatedProjects?.data ?? attributes.relatedProjects ?? [];
      const rawPeople = attributes.featuredPeople?.data ?? attributes.featuredPeople ?? [];
      const rawGallery = attributes.gallery?.data ?? attributes.gallery ?? [];
      const rawBody = attributes.body ?? [];

      return {
        id: item?.id ?? null,
        title: attributes.title || '',
        slug: attributes.slug || '',
        summary: attributes.summary || '',
        category: attributes.category || 'other',
        date: normalizeDate(attributes.publishedDate),
        linkUrl: normalizeExternalUrl(attributes.linkUrl),
        image: resolveMediaUrl(attributes.heroImage),
        imageAlt: resolveMediaData(attributes.heroImage)?.alt || '',
        imageSrcSet: resolveMediaData(attributes.heroImage)?.srcSet || '',
        imageWidth: resolveMediaData(attributes.heroImage)?.width || null,
        imageHeight: resolveMediaData(attributes.heroImage)?.height || null,
        focalPoint: attributes.heroImage?.data?.attributes?.focalPoint ?? attributes.heroImage?.focalPoint ?? null,
        tags,
        // Full article data
        author: normalizePerson(rawAuthor),
        gallery: toArray(rawGallery).map(resolveMediaData).filter(Boolean),
        body: normalizeBodyBlocks(rawBody),
        relatedDepartments: toArray(rawDepartments).map((d) => {
          const da = d?.attributes ?? d ?? {};
          return { id: d?.id, name: da.name || '', slug: da.slug || '' };
        }),
        relatedProjects: toArray(rawProjects).map((p) => {
          const pa = p?.attributes ?? p ?? {};
          return {
            id: p?.id,
            title: pa.title || '',
            slug: pa.slug || '',
            abstract: pa.abstract || '',
            phase: pa.phase || derivePhase(pa.startDate, pa.endDate),
            image: resolveMediaUrl(pa.heroImage),
            imageAlt: resolveMediaData(pa.heroImage)?.alt || '',
            imageSrcSet: resolveMediaData(pa.heroImage)?.srcSet || '',
          };
        }),
        featuredPeople: toArray(rawPeople).map(normalizePerson).filter(Boolean),
        _isFallback: item._isFallback || false,
      };
    });
}

/**
 * Helper function to transform project data
 */
export function transformProjectData(strapiProjects) {
  const list = Array.isArray(strapiProjects) ? strapiProjects : strapiProjects ? [strapiProjects] : [];

  const normalizeBodyBlocks = (blocks) =>
    toArray(blocks)
      .map((block) => {
        if (!block || typeof block !== 'object') return null;
        switch (block.__component) {
          case 'shared.media':
            return {
              ...block,
              file: resolveMediaData(block.file),
            };
          case 'shared.section':
            return {
              ...block,
              media: resolveMediaData(block.media),
            };
          case 'shared.slider':
            return {
              ...block,
              files: toArray(block.files).map(resolveMediaData).filter(Boolean),
            };
          default:
            return block;
        }
      })
      .filter(Boolean);

  const normalizeTeamEntries = (items) =>
    toArray(items)
      .map((entry) => {
        if (!entry) return null;
        const personEntry = entry?.person?.data ?? entry?.person;
        const personAttr = personEntry?.attributes ?? personEntry ?? {};
        return {
          role: entry?.role || '',
          isLead: !!entry?.isLead,
          person: personEntry
            ? {
                id: personEntry?.id ?? null,
                slug: personAttr.slug || '',
                name: `${personAttr.firstName || ''} ${personAttr.lastName || ''}`.trim() || '',
                title: personAttr.title || '',
                type: personAttr.type || '',
                email: personAttr.email || '',
                phone: personAttr.phone || '',
                image: resolveMediaUrl(personAttr.portrait),
                imageSrcSet: resolveMediaData(personAttr.portrait)?.srcSet || '',
              }
            : null,
        };
      })
      .filter(Boolean);

  const normalizeTimelineEntries = (items) =>
    toArray(items)
      .map((entry) => {
        if (!entry) return null;
        return {
          label: entry?.label || '',
          date: entry?.date || '',
          description: entry?.description || '',
        };
      })
      .filter(Boolean);

  const normalizeContactInfo = (contactInfo) => {
    if (!contactInfo) return null;

    const contactData = contactInfo?.attributes ?? contactInfo ?? {};
    const contactEntries = toArray(contactData.contactEntries?.data ?? contactData.contactEntries)
      .map((entry) => {
        if (!entry) return null;
        const entryData = entry?.attributes ?? entry ?? {};
        return {
          label: entryData.label || '',
          type: entryData.type || 'email',
          value: entryData.value || '',
          description: entryData.description || '',
        };
      })
      .filter(Boolean);

    return {
      contactEntries,
      generalInfo: contactData.generalInfo || null,
    };
  };

  return list.map((project) => {
    const attributes = project?.attributes ?? project ?? {};
    const coordinator = attributes.coordinatingPartner?.data ?? attributes.coordinatingPartner;
    const coordinatorData = coordinator?.attributes ?? coordinator;

    const domains = toArray(attributes.domains?.data ?? attributes.domains).map((department) => {
      const deptData = department?.attributes ?? department ?? {};
      return {
        id: department?.id ?? null,
        slug: deptData.slug || '',
        name: deptData.name || '',
      };
    });

    const themes = toArray(attributes.themes?.data ?? attributes.themes).map((theme) => {
      const themeData = theme?.attributes ?? theme ?? {};
      return {
        id: theme?.id ?? null,
        slug: themeData.slug || '',
        name: themeData.name || '',
      };
    });

    const partners = toArray(attributes.partners?.data ?? attributes.partners).map((partner) => {
      const partnerData = partner?.attributes ?? partner ?? {};
      const partnerProjects = toArray(partnerData.projects?.data ?? partnerData.projects).map((linkedProject) => {
        const linkedProjectData = linkedProject?.attributes ?? linkedProject ?? {};
        return {
          id: linkedProject?.id ?? null,
          slug: linkedProjectData.slug || '',
          title: linkedProjectData.title || '',
        };
      }).filter((linkedProject) => linkedProject.slug || linkedProject.title);

      const role = normalizePartnerRole(partnerData.role || partnerData.type);

      return {
        id: partner?.id ?? null,
        slug: partnerData.slug || '',
        name: partnerData.name || '',
        country: partnerData.country || '',
        role,
        type: role,
        partnerRole: role,
        description: stripHtml(partnerData.description || ''),
        descriptionMarkdown: typeof partnerData.description === 'string' ? partnerData.description : '',
        url: normalizeExternalUrl(partnerData.website),
        logo: resolveMediaUrl(partnerData.logo),
        logoAlt: resolveMediaData(partnerData.logo)?.alt || '',
        heroImageAlt: resolveMediaData(partnerData.heroImage)?.alt || '',
        projects: partnerProjects,
      };
    });

    const teams = toArray(attributes.teams?.data ?? attributes.teams).map((team) => {
      const teamAttr = team?.attributes ?? team ?? {};
      const deptEntry = teamAttr.department?.data ?? teamAttr.department;
      const deptAttr = deptEntry?.attributes ?? deptEntry ?? {};
      return {
        id: team?.id ?? null,
        slug: teamAttr.slug || '',
        name: teamAttr.name || '',
        description: teamAttr.description || '',
        subtitle: teamAttr.subtitle || '',
        category: teamAttr.category || 'research',
        displayOrder: teamAttr.displayOrder ?? 0,
        department: deptEntry ? { id: deptEntry?.id ?? null, name: deptAttr.name || '', slug: deptAttr.slug || '' } : null,
        members: toArray(teamAttr.members).map((m) => {
          const personEntry = m?.person?.data ?? m?.person;
          const personAttr = personEntry?.attributes ?? personEntry ?? {};
          return {
            role: m?.role || '',
            isLead: !!m?.isLead,
            person: personEntry ? {
              id: personEntry?.id ?? null,
              slug: personAttr.slug || '',
              name: `${personAttr.firstName || ''} ${personAttr.lastName || ''}`.trim() || '',
              title: personAttr.title || '',
              type: personAttr.type || '',
              email: personAttr.email || '',
              image: resolveMediaUrl(personAttr.portrait),
              imageSrcSet: resolveMediaData(personAttr.portrait)?.srcSet || '',
            } : null,
          };
        }).filter((m) => m.person),
      };
    });

    const individualContributors = toArray(attributes.individualContributors).map((c) => {
      const person = c?.person?.data ?? c?.person;
      const personData = person?.attributes ?? person ?? {};
      if (!person && !c?.name) return null;
      return {
        id: person?.id ?? c?.id ?? null,
        slug: personData.slug || c?.slug || '',
        name: `${personData.firstName || ''} ${personData.lastName || ''}`.trim() || c?.name || '',
        title: personData.title || '',
        type: personData.type || '',
        role: c?.role || '',
        isLead: Boolean(c?.isLead),
        email: personData.email || '',
        image: resolveMediaUrl(personData.portrait),
      };
    }).filter((c) => c && (c.slug || c.name));

    const publications = toArray(attributes.publications?.data ?? attributes.publications).map((pub) => {
      const pubData = pub?.attributes ?? pub ?? {};

      const pubAuthors = toArray(pubData.authors?.data ?? pubData.authors).map((a) => {
        const aData = a?.attributes ?? a ?? {};
        return `${aData.firstName || ''} ${aData.lastName || ''}`.trim() || '';
      }).filter(Boolean);

      const pubDomainEntry = pubData.domain?.data ?? pubData.domain;
      const pubDomainAttr = pubDomainEntry?.attributes ?? pubDomainEntry ?? {};
      const pubDomain = pubDomainAttr.name || '';

      return {
        id: pub?.id ?? null,
        slug: pubData.slug || '',
        title: pubData.title || '',
        year: pubData.year ?? null,
        sourceKind: normalizePublicationSourceKind(pubData.sourceKind, pubData.openAlexId),
        openAlexId: pubData.openAlexId || '',
        doi: pubData.doi || '',
        kind: pubData.kind || '',
        description: stripHtml(pubData.description || pubData.abstract || ''),
        authors: pubAuthors,
        domain: pubDomain,
        pdfFile: pubData.pdfFile
          ? {
              url: resolveMediaUrl(pubData.pdfFile),
              name: (pubData.pdfFile?.data?.attributes ?? pubData.pdfFile?.data ?? pubData.pdfFile)?.name || '',
            }
          : null,
      };
    });

    const resources = toArray(attributes.resources?.data ?? attributes.resources).map((resource) => {
      const resourceAttrs = resource?.attributes ?? resource ?? {};
      return {
        id: resource?.id ?? null,
        title: resourceAttrs.title || '',
        slug: resourceAttrs.slug || '',
        description: resourceAttrs.description || '',
        url: normalizeExternalUrl(resourceAttrs.url),
        icon: resourceAttrs.icon || 'link',
        category: resourceAttrs.category || '',
      };
    });

    const news = toArray(attributes.news?.data ?? attributes.news)
      .map((newsItem) => {
        const newsData = newsItem?.attributes ?? newsItem ?? {};
        const tags = Array.isArray(newsData.tags) ? newsData.tags : [];
        const parsedDate = newsData.publishedDate ? new Date(newsData.publishedDate) : null;
        const date = parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate.toISOString() : '';

        return {
          id: newsItem?.id ?? null,
          title: newsData.title || '',
          slug: newsData.slug || '',
          summary: newsData.summary || '',
          category: newsData.category || 'other',
          date,
          linkUrl: normalizeExternalUrl(newsData.linkUrl),
          image: resolveMediaUrl(newsData.heroImage),
          imageAlt: resolveMediaData(newsData.heroImage)?.alt || '',
          imageSrcSet: resolveMediaData(newsData.heroImage)?.srcSet || '',
          tags,
        };
      })
      .filter((item) => item.title || item.slug || item.linkUrl)
      .sort((a, b) => {
        if (!a.date && !b.date) return 0;
        if (!a.date) return 1;
        if (!b.date) return -1;
        return new Date(b.date).getTime() - new Date(a.date).getTime();
      });

    const events = toArray(attributes.events?.data ?? attributes.events)
      .map((eventItem) => {
        const eventData = eventItem?.attributes ?? eventItem ?? {};
        const parsedStartDate = eventData.startDate ? new Date(eventData.startDate) : null;
        const startDate = parsedStartDate && !Number.isNaN(parsedStartDate.getTime()) ? parsedStartDate.toISOString() : '';
        const parsedEndDate = eventData.endDate ? new Date(eventData.endDate) : null;
        const endDate = parsedEndDate && !Number.isNaN(parsedEndDate.getTime()) ? parsedEndDate.toISOString() : '';

        return {
          id: eventItem?.id ?? null,
          title: eventData.title || '',
          slug: eventData.slug || '',
          category: eventData.category || 'event',
          startDate,
          endDate,
          format: eventData.format || 'onsite',
          location: eventData.location || '',
          locationType: eventData.locationType || 'airi_utcn',
          description: stripHtml(eventData.description || ''),
          ctaLabel: eventData.ctaLabel || '',
          ctaUrl: normalizeExternalUrl(eventData.ctaUrl),
          image: resolveMediaUrl(eventData.heroImage),
          imageAlt: resolveMediaData(eventData.heroImage)?.alt || '',
          imageSrcSet: resolveMediaData(eventData.heroImage)?.srcSet || '',
        };
      })
      .filter((item) => item.title || item.slug)
      .sort((a, b) => {
        if (!a.startDate && !b.startDate) return 0;
        if (!a.startDate) return 1;
        if (!b.startDate) return -1;
        return new Date(b.startDate).getTime() - new Date(a.startDate).getTime();
      });

    const isArchived = (() => {
      if (!attributes.endDate) return false;
      const end = new Date(attributes.endDate);
      if (Number.isNaN(end.getTime())) return false;
      // Start of today so it expires effectively the day after
      const now = new Date();
      now.setHours(0, 0, 0, 0);
      return end.getTime() < now.getTime();
    })();

    return {
      id: project?.id ?? null,
      slug: attributes.slug || '',
      isArchived,
      title: attributes.title || '',
      abstract: attributes.abstract || '',
      body: normalizeBodyBlocks(attributes.body),
      researchContent: normalizeBodyBlocks(attributes.researchContent),
      startDate: attributes.startDate || null,
      endDate: attributes.endDate || null,
      contactInfo: normalizeContactInfo(attributes.contactInfo),
      results: toArray(attributes.results?.data ?? attributes.results).map((result) => {
        const resultData = result?.attributes ?? result ?? {};
        return {
          id: result?.id ?? null,
          slug: resultData.slug || '',
          title: resultData.title || '',
          description: resultData.description || '',
          publishedDate: resultData.publishedDate || '',
          attachments: toArray(resultData.attachments?.data ?? resultData.attachments).map((file) => {
            const fileData = file?.attributes ?? file ?? {};
            return {
              name: fileData.name || '',
              url: resolveMediaUrl(file),
              mime: fileData.mime || '',
              ext: fileData.ext || '',
            };
          }),
        };
      }),
      isIndustryEngagement: !!attributes.isIndustryEngagement,
      heroImage: resolveMediaUrl(attributes.heroImage),
      heroImageAlt: resolveMediaData(attributes.heroImage)?.alt || '',
      heroImageSrcSet: resolveMediaData(attributes.heroImage)?.srcSet || '',
      heroImageWidth: resolveMediaData(attributes.heroImage)?.width || null,
      heroImageHeight: resolveMediaData(attributes.heroImage)?.height || null,
      // Map themes relation to simple array for frontend compatibility
      themes: themes.map(t => t.name).filter(Boolean),
      // Map partners relation to simple array for frontend compatibility
      partners: partners.map(p => p.name).filter(Boolean),
      themesData: themes,
      partnersData: partners,
      coordinatingPartner: coordinatorData?.name
        ? { name: coordinatorData.name, slug: coordinatorData.slug || '' }
        : null,
      region: attributes.region || '',
      domains,
      domain: domains.map((d) => d.name).filter(Boolean),
      teams,
      individualContributors,
      contributors: individualContributors,
      timeline: normalizeTimelineEntries(attributes.timeline),
      publications,
      resources,
      news,
      events,
      _isFallback: project._isFallback || false,
    };
  });
}

export function isProjectArchived(proj) {
  if (!proj) return false;
  // If proj is a Strapi raw object or transformed object
  const attributes = proj?.attributes ?? proj ?? {};
  if (typeof attributes.isArchived === 'boolean') {
    return attributes.isArchived;
  }
  const endDate = attributes.endDate;
  if (!endDate) return false;
  const end = new Date(endDate);
  if (Number.isNaN(end.getTime())) return false;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return end.getTime() < now.getTime();
}

export function isTeamArchived(team) {
  if (!team) return false;
  const projects = team.projects || [];
  if (!projects.length) return false;
  return projects.every((p) => isProjectArchived(p));
}

/**
 * A researcher is considered "former" when they are linked to at least one
 * project and every one of those projects has ended. People with no project
 * data are deliberately treated as active rather than guessed at.
 * @param {Object} person - Transformed or raw person record
 * @param {Array} projects - Projects associated with the person
 * @returns {boolean}
 */
export function isFormerResearcher(person, projects = []) {
  if (!person) return false;
  const attributes = person?.attributes ?? person;
  const type = attributes.type || person.type || '';
  if (type !== 'researcher') return false;

  const list = toArray(projects);
  if (list.length === 0) return false;
  return list.every((project) => isProjectArchived(project));
}

// check if a partner is a former/previous partner
// per issue 172, if they don't have any active projects, they belong to previous partners
export function isPartnerFormer(partner) {
  if (!partner) return true;
  const attributes = partner?.attributes ?? partner ?? {};
  // if partner already had isFormer or partnerStatus computed, reuse that
  if (typeof attributes.isFormer === 'boolean') {
    return attributes.isFormer;
  }
  if (typeof attributes.isArchived === 'boolean') {
    return attributes.isArchived;
  }
  if (typeof partner.isFormer === 'boolean') {
    return partner.isFormer;
  }
  if (partner.partnerStatus === 'former') {
    return true;
  }
  if (partner.partnerStatus === 'current') {
    return false;
  }
  // grab projects from either strapi relation data or transformed array
  const projects = toArray(attributes.projects?.data ?? attributes.projects ?? partner.projects ?? []);
  // no projects means no active project, so they are former
  if (!projects.length) return true;
  // if every project is ended/archived, partner is former
  return projects.every((p) => isProjectArchived(p));
}

export const isPartnerArchived = isPartnerFormer;

export { PARTNER_ROLES, PARTNER_ROLE_ORDER } from './partnerRoles';

export function normalizePartnerRole(rawRole) {
  if (!rawRole) return 'Partner';
  const val = String(rawRole).trim();
  const lower = val.toLowerCase();
  if (lower === 'strategic') return 'Strategic';
  if (lower === 'diamond') return 'Diamond';
  if (lower === 'platinum' || lower === 'platinum') return 'Platinum';
  if (lower === 'gold') return 'Gold';
  if (lower === 'partner') return 'Partner';
  return 'Partner';
}

export function transformTeamData(strapiTeams) {
  const list = Array.isArray(strapiTeams) ? strapiTeams : strapiTeams ? [strapiTeams] : [];

  return list.map((team) => {
    const attributes = team?.attributes ?? team ?? {};
    const deptEntry = attributes.department?.data ?? attributes.department;
    const deptAttr = deptEntry?.attributes ?? deptEntry ?? {};

    const department = deptEntry
      ? {
          id: deptEntry?.id ?? null,
          slug: deptAttr.slug || '',
          name: deptAttr.name || '',
        }
      : null;

    const labEntry = attributes.laboratory?.data ?? attributes.laboratory;
    const labAttr = labEntry?.attributes ?? labEntry ?? {};
    const laboratory = labEntry
      ? {
          id: labEntry?.id ?? null,
          slug: labEntry ? (labAttr.slug || '') : '',
          name: labEntry ? (labAttr.title || labAttr.name || '') : '',
        }
      : null;

    const members = toArray(attributes.members).map((m) => {
      const personEntry = m?.person?.data ?? m?.person;
      const personAttr = personEntry?.attributes ?? personEntry ?? {};
      return {
        role: m?.role || '',
        isLead: !!m?.isLead,
        person: personEntry
          ? {
              id: personEntry?.id ?? null,
              slug: personAttr.slug || '',
              name: `${personAttr.firstName || ''} ${personAttr.lastName || ''}`.trim() || '',
              title: personAttr.title || '',
              type: personAttr.type || '',
              email: personAttr.email || '',
              image: resolveMediaUrl(personAttr.portrait),
              imageSrcSet: resolveMediaData(personAttr.portrait)?.srcSet || '',
            }
          : null,
      };
    }).filter((m) => m.person && (m.person.slug || m.person.name));

    const projects = toArray(attributes.projects?.data ?? attributes.projects).map((proj) => {
      const pAttr = proj?.attributes ?? proj ?? {};
      return {
        id: proj?.id ?? null,
        slug: pAttr.slug || '',
        title: pAttr.title || '',
        abstract: pAttr.abstract || '',
        startDate: pAttr.startDate || null,
        endDate: pAttr.endDate || null,
        isArchived: isProjectArchived(proj),
      };
    }).filter((p) => p.slug || p.title);

    const isArchived = projects.length > 0 && projects.every((p) => p.isArchived);

    return {
      id: team?.id ?? null,
      slug: attributes.slug || '',
      name: attributes.name || '',
      description: attributes.description || '',
      subtitle: attributes.subtitle || '',
      category: attributes.category || 'research',
      displayOrder: attributes.displayOrder ?? 0,
      type: attributes.type || '',
      department,
      laboratory,
      members,
      projects,
      isArchived,
    };
  });
}

export function transformDepartmentData(strapiDepartments) {
  const list = Array.isArray(strapiDepartments)
    ? strapiDepartments
    : strapiDepartments
    ? [strapiDepartments]
    : [];

  const normalizeFocusItems = (items) =>
    toArray(items)
      .map((item) => {
        if (!item) return null;

        const title = String(item.title || item.heading || item.label || '').trim();
        const description = String(item.description || item.content || item.body || '');
        const richContent = String(item.richContent || '');

        if (!title && !description.trim() && !richContent.trim()) return null;

        return {
          title,
          description,
          richContent,
        };
      })
      .filter(Boolean);

  const normalizeContactLinks = (links) =>
    toArray(links)
      .map((link) => {
        const label = String(link?.label || link?.title || link?.text || '').trim();
        const url = String(link?.url || link?.href || '').trim();

        if (!label && !url) return null;

        return {
          label: label || url,
          url,
          icon: String(link?.icon || 'link').toLowerCase(),
        };
      })
      .filter(Boolean);

  return list.map((department) => {
    const attributes = department?.attributes ?? department ?? {};
    const coordinatorEntry = attributes.coordinator?.data ?? attributes.coordinator;
    const coCoordinatorEntry = attributes.coCoordinator?.data ?? attributes.coCoordinator;
    const coordinatorData = coordinatorEntry?.attributes ?? coordinatorEntry ?? {};
    const coCoordinatorData = coCoordinatorEntry?.attributes ?? coCoordinatorEntry ?? {};

    const buildPersonObj = (entry, data, rawFieldValue) => {
      if (!entry && typeof rawFieldValue === 'string') return { name: rawFieldValue, slug: '', title: '' };
      if (!entry && !data.firstName && !data.lastName) return null;
      return {
        id: entry?.id ?? null,
        slug: data.slug || '',
        name: `${data.firstName || ''} ${data.lastName || ''}`.trim() || '',
        title: data.title || '',
        image: resolveMediaUrl(data.portrait),
        imageSrcSet: resolveMediaData(data.portrait)?.srcSet || '',
      };
    };

    const coordinator = buildPersonObj(coordinatorEntry, coordinatorData, attributes.coordinator);
    const coCoordinator = buildPersonObj(coCoordinatorEntry, coCoordinatorData, attributes.coCoordinator);

    const focusItems = normalizeFocusItems(attributes.focusItems);
    const contactLinks = normalizeContactLinks(attributes.contactLinks);
    const heroMedia = resolveMediaData(attributes.heroImage);

    return {
      id: department?.id ?? null,
      name: attributes.name || '',
      slug: attributes.slug || '',
      type: normalizeDepartmentType(attributes.type),
      summary: attributes.summary || '',
      // `description` stays plain text for metadata/snippets, while
      // `rawDescription` keeps the original markdown for rendering.
      description:
        typeof attributes.description === 'string'
          ? stripHtml(attributes.description)
          : stripHtml(attributes.description?.toString?.() || ''),
      rawDescription: attributes.description || '',
      body: toArray(attributes.body),
      focusItems,
      // Kept as an alias for older consumers of the transform.
      elements: focusItems,
      contactLinks,
      heroImage: heroMedia?.url || '',
      heroImageAlt: heroMedia?.alt || '',
      heroImageSrcSet: heroMedia?.srcSet || '',
      heroImageWidth: heroMedia?.width || null,
      heroImageHeight: heroMedia?.height || null,
      focalPoint: heroMedia?.focalPoint || null,
      icon: '🏷️', // Default icon since schema doesn't have icon field
      coordinator,
      coCoordinator,
      coCoordinatorSlug: coCoordinatorData.slug || '',
      coordinatorSlug: coordinatorData.slug || '',
      _isFallback: department._isFallback || false,
    };
  });
}

export function transformEventData(strapiEvents) {
  const list = Array.isArray(strapiEvents) ? strapiEvents : strapiEvents ? [strapiEvents] : [];
  return list.map((evt) => {
    const attributes = evt?.attributes ?? evt ?? {};

    const participants = (attributes.participants || []).map((p) => {
      const pPerson = p.person?.data?.attributes ?? p.person ?? null;

      let personName, personTitle, personBio, personImage, personImageSrcSet, personSlug, personEmail;

      // If a relationship is selected, ONLY use data from the relationship
      if (pPerson && (pPerson.firstName || pPerson.slug)) {
        personName = `${pPerson.firstName || ''} ${pPerson.lastName || ''}`.trim() || '';
        personTitle = pPerson.title || '';
        personBio = pPerson.bio || '';
        personImage = resolveMediaUrl(pPerson.portrait);
        personImageSrcSet = resolveMediaData(pPerson.portrait)?.srcSet || '';
        personSlug = pPerson.slug || '';
        personEmail = pPerson.email || '';
      } else {
        // If no relationship is selected, use the manual frontend fields from the component
        personName = `${p.firstName || ''} ${p.lastName || ''}`.trim() || '';
        personTitle = p.title || '';
        personBio = p.bio || '';
        personImage = resolveMediaUrl(p.photo);
        personImageSrcSet = resolveMediaData(p.photo)?.srcSet || '';
        personSlug = '';
        personEmail = '';
      }

      return {
        role: p.role || 'speaker',
        name: personName,
        title: personTitle,
        bio: personBio,
        image: personImage,
        imageSrcSet: personImageSrcSet,
        slug: personSlug,
        email: personEmail,
        person: {
          name: personName,
          title: personTitle,
          slug: personSlug,
          email: personEmail,
          image: personImage,
          imageSrcSet: personImageSrcSet,
          bio: personBio,
        },
      };
    });

    const speakers = toArray(attributes.speakers?.data ?? attributes.speakers).map((sp) => {
      const spData = sp?.attributes ?? sp ?? {};
      const name = `${spData.firstName || ''} ${spData.lastName || ''}`.trim() || '';
      const image = resolveMediaUrl(spData.portrait);
      return {
        role: 'speaker',
        name,
        title: spData.title || '',
        slug: spData.slug || '',
        email: spData.email || '',
        image,
        bio: spData.bio || '',
        person: {
          name,
          title: spData.title || '',
          slug: spData.slug || '',
          email: spData.email || '',
          image,
          bio: spData.bio || '',
        },
      };
    });

    const allParticipants = participants.length > 0 ? participants : speakers;

    const contactPersonData = attributes.contactPerson?.data?.attributes ?? attributes.contactPerson ?? null;
    const contactPersonName = contactPersonData
      ? `${contactPersonData.firstName || ''} ${contactPersonData.lastName || ''}`.trim() || ''
      : attributes.contactName || '';

    const organizers = toArray(attributes.organizers?.data ?? attributes.organizers).map((org) => {
      const orgData = org?.attributes ?? org ?? {};
      return {
        name: orgData.name || '',
        slug: orgData.slug || '',
      };
    });

    const partners = toArray(attributes.partners?.data ?? attributes.partners).map((part) => {
      const partData = part?.attributes ?? part ?? {};
      return {
        name: partData.name || '',
        slug: partData.slug || '',
        website: partData.website || '',
      };
    });

    const projects = toArray(attributes.projects?.data ?? attributes.projects).map((project) => {
      const projectData = project?.attributes ?? project ?? {};
      return {
        id: project?.id ?? null,
        title: projectData.title || '',
        slug: projectData.slug || '',
      };
    }).filter((project) => project.title || project.slug);

    const agenda = toArray(attributes.agenda).map((item) => {
      const itemData = item?.attributes ?? item ?? {};
      const agendaSpeakers = toArray(itemData.speakers?.data ?? itemData.speakers).map((speaker) => {
        const speakerData = speaker?.attributes ?? speaker ?? {};
        return {
          id: speaker?.id ?? null,
          name: `${speakerData.firstName || ''} ${speakerData.lastName || ''}`.trim(),
          slug: speakerData.slug || '',
        };
      }).filter((speaker) => speaker.name || speaker.slug);
      return {
        id: item?.id ?? null,
        title: itemData.title || '',
        startTime: itemData.startTime || '',
        endTime: itemData.endTime || '',
        description: itemData.description || '',
        speakers: agendaSpeakers,
      };
    }).filter((item) => item.title);

    return {
      id: evt?.id ?? null,
      title: attributes.title || '',
      slug: attributes.slug || '',
      description: attributes.description || '',
      category: attributes.category || 'event',
      location: attributes.location || '',
      format: attributes.format || 'onsite',
      locationType: attributes.locationType || 'airi_utcn',
      address: attributes.address || attributes.location || '',
      roomOrLink: attributes.roomOrLink || '',
      roomOrPlatformLink: attributes.roomOrLink || '',
      host: attributes.host || '',
      audience: attributes.audienceCustom || attributes.audience || '',
      language: attributes.language || 'english',
      contactEmail: attributes.contactEmail || contactPersonData?.email || '',
      contactName: contactPersonName,
      contactPerson: contactPersonData ? {
        name: contactPersonName,
        slug: contactPersonData.slug || '',
        email: contactPersonData.email || '',
      } : null,
      partnerInstitutions: attributes.partnerInstitutionsText || '',
      partnerInstitutionsText: attributes.partnerInstitutionsText || '',
      additionalNotes: attributes.additionalNotes || '',
      privacyNotice: attributes.privacyNotice || '',
      photoCredits: attributes.photoCredits || '',
      registrationRequired: !!attributes.registrationRequired,
      registrationUrl: attributes.registrationUrl || '',
      registrationEmail: attributes.registrationEmail || '',
      registrationLinkOrEmail: attributes.registrationUrl || attributes.registrationEmail || '',
      registrationDeadline: attributes.registrationDeadline || null,
      accessConditions: attributes.accessConditions || '',
      participants: allParticipants,
      speakerNames: [...new Set(
        [...speakers, ...participants.filter((person) => ['speaker', 'keynote_speaker'].includes(person.role))]
          .map((person) => person.name)
          .filter(Boolean)
      )],
      organizers,
      partners,
      projects,
      agenda,
      startDate: attributes.startDate || null,
      endDate: attributes.endDate || null,
      date: attributes.startDate || null,
      ctaLabel: attributes.ctaLabel || '',
      url: attributes.ctaUrl || '',
      image: resolveMediaUrl(attributes.heroImage),
      imageAlt: resolveMediaData(attributes.heroImage)?.alt || '',
      imageSrcSet: resolveMediaData(attributes.heroImage)?.srcSet || '',
      imageWidth: resolveMediaData(attributes.heroImage)?.width || null,
      imageHeight: resolveMediaData(attributes.heroImage)?.height || null,
      focalPoint: attributes.heroImage?.data?.attributes?.focalPoint ?? attributes.heroImage?.focalPoint ?? null,
      body: attributes.body || [],
      _isFallback: evt._isFallback || false,
    };
  });
}

export function transformSeminarData(strapiSeminars) {
  const list = Array.isArray(strapiSeminars) ? strapiSeminars : strapiSeminars ? [strapiSeminars] : [];
  return list.map((sem) => {
    const attributes = sem?.attributes ?? sem ?? {};
    const modules = toArray(attributes.modules).map(m => m.title || m.heading || '');

    return {
      id: sem?.id ?? null,
      title: attributes.title || '',
      slug: attributes.slug || '',
      about: attributes.summary ? [attributes.summary] : [],
      modules,
      url: attributes.ctaUrl || '',
      _isFallback: sem._isFallback || false,
    };
  });
}

/* --- Resource Fetcher --- */

const RESOURCE_FIELDS = ['title', 'slug', 'description', 'url', 'icon', 'category', 'tags', 'featured'];

const RESOURCE_POPULATE = {
  department: {
    fields: ['name', 'slug'],
  },
  maintainers: {
    fields: ['firstName', 'lastName', 'slug'],
  },
};

const EVENT_FIELDS = ['title', 'slug', 'startDate', 'endDate', 'location', 'category', 'ctaLabel', 'ctaUrl', 'description', 'format', 'locationType', 'address', 'roomOrLink', 'language', 'registrationRequired', 'registrationUrl', 'registrationEmail', 'registrationDeadline'];

const EVENT_POPULATE = {
  heroImage: { fields: ['url', 'formats', 'alternativeText', 'width', 'height'] },
};

const SEMINAR_FIELDS = ['title', 'slug', 'provider', 'summary', 'ctaLabel', 'ctaUrl'];

const SEMINAR_POPULATE = {
  modules: { fields: ['title', 'description', 'richContent'] },
};

export async function getResources(options = {}) {
  try {
    const { category, featured, locale } = options;

    const filters = {};
    if (category) {
      filters.category = { $eq: category };
    }
    if (featured !== undefined) {
      filters.featured = { $eq: featured };
    }

    return await fetchAllEntries('/resources', {
      fields: RESOURCE_FIELDS,
      populate: RESOURCE_POPULATE,
      filters: Object.keys(filters).length ? filters : null,
      sort: 'title:asc',
      locale,
    });
  } catch (error) {
    console.error('Failed to fetch resources:', error);
    return [];
  }
}

/**
 * Get a single resource by slug
 * @param {string} slug - The resource's slug
 * @returns {Promise<Object|null>} The resource or null
 */
export function transformResourceData(strapiResources) {
  const list = Array.isArray(strapiResources) ? strapiResources : strapiResources ? [strapiResources] : [];

  return list.map((res) => {
    const attributes = res?.attributes ?? res ?? {};

    const maintainers = toArray(attributes.maintainers?.data ?? attributes.maintainers).map((m) => {
      const mAttr = m?.attributes ?? m ?? {};
      return {
        name: `${mAttr.firstName || ''} ${mAttr.lastName || ''}`.trim() || '',
        slug: mAttr.slug || '',
      };
    });

    const department = (() => {
      const dept = attributes.department?.data ?? attributes.department;
      if (!dept) return null;
      const deptAttr = dept?.attributes ?? dept ?? {};
      return {
        name: deptAttr.name || '',
        slug: deptAttr.slug || '',
      };
    })();

    return {
      id: res?.id ?? null,
      title: attributes.title || '',
      slug: attributes.slug || '',
      description: attributes.description || '',
      url: normalizeExternalUrl(attributes.url),
      icon: attributes.icon || 'link',
      category: attributes.category || 'other',
      tags: attributes.tags || [],
      featured: attributes.featured || false,
      maintainers,
      department,
      _isFallback: res._isFallback || false,
    };
  });
}

/**
 * Helper function to transform partner data for the frontend
 */
export function transformPartnerData(strapiPartners) {
  const list = Array.isArray(strapiPartners) ? strapiPartners : strapiPartners ? [strapiPartners] : [];

  const normalizeBodyBlocks = (blocks) =>
    toArray(blocks)
      .map((block) => {
        if (!block || typeof block !== 'object') return null;
        switch (block.__component) {
          case 'shared.media':
            return {
              ...block,
              file: resolveMediaData(block.file),
            };
          case 'shared.section':
            return {
              ...block,
              media: resolveMediaData(block.media),
            };
          case 'shared.slider':
            return {
              ...block,
              files: toArray(block.files).map(resolveMediaData).filter(Boolean),
            };
          default:
            return block;
        }
      })
      .filter(Boolean);

  return list.map((partner) => {
    const attributes = partner?.attributes ?? partner ?? {};

    const partnerProjects = toArray(attributes.projects?.data ?? attributes.projects)
      .map((project) => {
        const projectData = project?.attributes ?? project ?? {};
        return {
          id: project?.id ?? null,
          title: projectData.title || '',
          slug: projectData.slug || '',
          abstract: projectData.abstract || '',
          startDate: projectData.startDate || null,
          endDate: projectData.endDate || null,
          isArchived: isProjectArchived(project),
          isIndustryEngagement: !!projectData.isIndustryEngagement,
          heroImage: resolveMediaUrl(projectData.heroImage),
          domains: toArray(projectData.domains?.data ?? projectData.domains)
            .map((domain) => {
              const domainData = domain?.attributes ?? domain ?? {};
              return {
                id: domain?.id ?? null,
                name: domainData.name || '',
                slug: domainData.slug || '',
              };
            })
            .filter((domain) => domain.name || domain.slug),
        };
      })
      .filter((project) => project.title || project.slug);

    // split into active and past projects
    // this directly addresses issue 172 where za cloud had the expired
    // 'distributed ledger' project mistakenly showing up under active projects
    const activeProjects = partnerProjects.filter((p) => !p.isArchived);
    const pastProjects = partnerProjects.filter((p) => p.isArchived);

    // a partner is former if they do not have any active project
    const isFormer = activeProjects.length === 0;
    const isCurrent = !isFormer;
    const status = isFormer ? 'former' : 'current';
    const role = normalizePartnerRole(attributes.role || attributes.type);

    const website = normalizeExternalUrl(attributes.website);
    const markdownDescription = typeof attributes.description === 'string' ? attributes.description : '';
    const plainDescription = stripHtml(markdownDescription);
    const blurb = plainDescription;

    return {
      id: partner?.id ?? null,
      name: attributes.name || '',
      slug: attributes.slug || '',
      country: attributes.country || '',
      role,
      type: role,
      partnerRole: role,
      description: plainDescription,
      descriptionMarkdown: markdownDescription,
      blurb,
      url: website,
      website,
      logo: resolveMediaUrl(attributes.logo),
      logoAlt: resolveMediaData(attributes.logo)?.alt || '',
      heroImage: resolveMediaUrl(attributes.heroImage),
      heroImageAlt: resolveMediaData(attributes.heroImage)?.alt || '',
      heroImageSrcSet: resolveMediaData(attributes.heroImage)?.srcSet || '',
      heroImageWidth: resolveMediaData(attributes.heroImage)?.width || null,
      heroImageHeight: resolveMediaData(attributes.heroImage)?.height || null,
      body: normalizeBodyBlocks(attributes.body),
      projects: partnerProjects,
      activeProjects,
      pastProjects,
      hasActiveProjects: activeProjects.length > 0,
      partnerStatus: status,
      status,
      isCurrentPartner: isCurrent,
      isFormer,
      isArchived: isFormer,
      _isFallback: partner._isFallback || false,
    };
  });
}

/**
 * Helper function to transform laboratory data for the frontend
 */
export function transformLaboratoryData(strapiLaboratories) {
  const list = Array.isArray(strapiLaboratories)
    ? strapiLaboratories
    : strapiLaboratories
    ? [strapiLaboratories]
    : [];

  return list.map((lab) => {
    const attributes = lab?.attributes ?? lab ?? {};

    const rawPartners = toArray(attributes.partners?.data ?? attributes.partners);
    const partners = rawPartners.map((p) => {
      const pAttr = p?.attributes ?? p ?? {};
      return {
        id: p?.id ?? null,
        name: pAttr.name || '',
        slug: pAttr.slug || '',
        tier: pAttr.role || 'Partner',
        country: pAttr.country || '',
        website: pAttr.website || '',
        logo: resolveMediaUrl(pAttr.logo),
        logoAlt: resolveMediaData(pAttr.logo)?.alt || '',
      };
    });

    const rawGallery = toArray(attributes.gallery?.data ?? attributes.gallery);
    const gallery = rawGallery
      .map(resolveMediaData)
      .filter(Boolean);

    const rawProjects = toArray(attributes.projects?.data ?? attributes.projects);
    const projects = rawProjects.map((proj) => {
      const projAttr = proj?.attributes ?? proj ?? {};
      return {
        id: proj?.id ?? null,
        title: projAttr.title || '',
        slug: projAttr.slug || '',
        abstract: projAttr.abstract || '',
        startDate: projAttr.startDate || null,
        endDate: projAttr.endDate || null,
        // Laboratories keep their past projects in the relation, so derive the
        // completed flag here to let the detail page separate them from active work.
        isArchived: isProjectArchived(proj),
        heroImage: resolveMediaUrl(projAttr.heroImage),
        heroImageAlt: resolveMediaData(projAttr.heroImage)?.alt || '',
        heroImageSrcSet: resolveMediaData(projAttr.heroImage)?.srcSet || '',
      };
    });

    const rawResearchers = toArray(attributes.researchers?.data ?? attributes.researchers);
    const researchers = rawResearchers.map(normalizePerson).filter(Boolean);

    const rawDepartments = toArray(attributes.departments?.data ?? attributes.departments);
    const departments = rawDepartments.map((d) => {
      const dAttr = d?.attributes ?? d ?? {};
      return {
        name: dAttr.name || '',
        slug: dAttr.slug || '',
        code: dAttr.code || '',
      };
    });

    const rawThemes = toArray(attributes.researchThemes?.data ?? attributes.researchThemes);
    const researchThemes = rawThemes.map((t) => {
      const tAttr = t?.attributes ?? t ?? {};
      return {
        name: tAttr.name || '',
        slug: tAttr.slug || '',
      };
    });

    const videoFile = resolveMediaData(attributes.videoFile);
    const videoUrl = attributes.videoUrl || '';
    const hasVideo = Boolean(videoFile || videoUrl);

    return {
      id: lab?.id ?? null,
      documentId: lab?.documentId ?? null,
      title: attributes.title || '',
      slug: attributes.slug || '',
      roomNumber: attributes.roomNumber || '',
      summary: attributes.summary || '',
      capacity: attributes.capacity || null,
      heroImage: resolveMediaUrl(attributes.heroImage),
      heroImageAlt: resolveMediaData(attributes.heroImage)?.alt || '',
      heroImageSrcSet: resolveMediaData(attributes.heroImage)?.srcSet || '',
      heroImageWidth: resolveMediaData(attributes.heroImage)?.width || null,
      heroImageHeight: resolveMediaData(attributes.heroImage)?.height || null,
      focalPoint: attributes.heroImage?.data?.attributes?.focalPoint ?? attributes.heroImage?.focalPoint ?? null,
      videoFile,
      videoUrl,
      videoPoster: resolveMediaData(attributes.videoPoster),
      videoTitle: attributes.videoTitle || '',
      videoDescription: attributes.videoDescription || '',
      hasVideo,
      partners,
      gallery,
      virtualTour360Url: attributes.virtualTour360Url || '',
      coordinator: normalizePerson(attributes.coordinator?.data ?? attributes.coordinator),
      coCoordinator: normalizePerson(attributes.coCoordinator?.data ?? attributes.coCoordinator),
      researchers,
      departments,
      researchThemes,
      projects,
      body: attributes.body || [],
      contactEmail: attributes.contactEmail || '',
      bookingUrl: attributes.bookingUrl || '',
      openHours: attributes.openHours || '',
      _isFallback: lab._isFallback || false,
    };
  });
}

/* --- Global & Page Single Type Fetchers --- */

export const DEFAULT_GLOBAL = {
  siteName: "AIRi @ UTCN",
  siteDescription: "Artificial Intelligence Research Institute at Technical University of Cluj-Napoca",
  navbar: {
    navResearch: "Research",
    navEngagement: "Engagement",
    navPeople: "People",
    navNews: "News",
    navAbout: "About",
    researchDepartments: "Departments",
    researchThemes: "Research Themes",
    researchProjects: "Projects",
    researchPublications: "Publications",
    researchResources: "Resources",
    researchPaperGraph: "Paper Graph",
    researchPeopleGraph: "People Graph",
    newsNews: "News",
    newsEvents: "Events",
    newsSeminars: "Seminars",
    newsCalls: "Calls for Projects",
    newsAwards: "Awards",
    newsCareers: "Careers",
    aboutMission: "Mission",
    aboutLeadership: "Leadership",
    aboutOrganigram: "Leadership",
    aboutSitemap: "Sitemap",
    aboutReports: "Reports",
    aboutRegulations: "Regulations",
    aboutGuidelines: "Guidelines",
    aboutTour: "Virtual Tour",
    aboutRooms: "Calendar",
    aboutContact: "Contact",
    searchPlaceholder: "Type to search pages…",
    searchMobilePlaceholder: "Search…",
    searchButton: "Search",
    searchChatbot: "Chatbot",
    searchKnowledgeGraph: "Knowledge Graph",
  },
  footer: {
    contactTitle: "Contact Us",
    addressLine1: "Strada Observatorului 2",
    addressLine2: "Cluj-Napoca 400347, Romania",
    quickLinksTitle: "Quick Links",
    quickLinkProjects: "Projects",
    quickLinkSitemap: "Sitemap",
    quickLinkRooms: "Calendar",
    quickLinkDissemination: "Dissemination Materials",
    quickLinkContactUs: "Contact Us",
    copyright: "© {year} Artificial Intelligence Research Institute. All rights reserved.",
  },
};

export async function getGlobal(locale = "en") {
  try {
    const populate = { navbar: true, footer: true, favicon: true, defaultSeo: true };
    const params = createParams({
      locale,
      populate: {
        ...populate,
        footer: { populate: { quickLinks: true, socialLinks: true } },
      },
    });
    let res = await fetchAPI(`/global?${params.toString()}`);
    // The frontend and CMS images can update separately during deployment.
    if (res?.errorStatus === 400) {
      res = await fetchAPI(`/global?${createParams({ locale, populate }).toString()}`);
    }
    if (res?.data && !Array.isArray(res.data)) {
      const data = res.data;
      return {
        ...DEFAULT_GLOBAL,
        ...data,
        navbar: {
          ...DEFAULT_GLOBAL.navbar,
          ...(data.navbar || {}),
        },
        footer: {
          ...DEFAULT_GLOBAL.footer,
          ...(data.footer || {}),
        },
      };
    }
  } catch (error) {
    console.error(`Failed to fetch global settings for locale [${locale}]:`, error);
  }
  return DEFAULT_GLOBAL;
}

export async function getSingleType(
  endpoint,
  locale = "en",
  populate = "*",
  fetchOptions = {},
) {
  try {
    const params = createParams({
      locale,
      populate,
    });
    let res = await fetchAPI(`/${endpoint}?${params.toString()}`, fetchOptions);
    if (!res?.data && locale && locale !== "en") {
      const fallbackParams = new URLSearchParams(params);
      fallbackParams.set("locale", "en");
      const fallbackRes = await fetchAPI(`/${endpoint}?${fallbackParams.toString()}`, fetchOptions);
      if (fallbackRes?.data) {
        res = fallbackRes;
        res.data._isFallback = true;
      }
    }
    return res?.data || null;
  } catch (error) {
    console.error(`Failed to fetch single type [${endpoint}] for locale [${locale}]:`, error);
    return null;
  }
}
