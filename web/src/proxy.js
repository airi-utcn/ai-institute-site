import { NextResponse } from 'next/server';

import {
  buildEvent,
  shouldTrack,
} from './lib/analytics/track';

const STRAPI_URL = (
  process.env.STRAPI_INTERNAL_URL
  || process.env.STRAPI_URL
  || 'http://strapi:1337'
).replace(/\/+$/, '');

const INGEST_SECRET = process.env.ANALYTICS_INGEST_SECRET || '';
const ENABLED = process.env.ANALYTICS_ENABLED === 'true';
const DEBUG = process.env.ANALYTICS_DEBUG === 'true';
const EXCLUDED_PATHS = (process.env.ANALYTICS_EXCLUDE_PATHS || '')
  .split(',')
  .map((path) => path.trim())
  .filter(Boolean);

if (ENABLED && !INGEST_SECRET) {
  console.warn('[analytics] ANALYTICS_ENABLED=true but ANALYTICS_INGEST_SECRET is empty; collection is disabled.');
}

/**
 * Server-side, cookieless pageview collection.
 *
 * This runs on the Node.js runtime in Next.js 16. Events are posted to the
 * Strapi content API over the internal Docker network, so no public collector
 * endpoint or browser script is needed. `waitUntil` keeps the request alive
 * without delaying the page response.
 */
export function proxy(request, event) {
  const response = NextResponse.next();

  if (!ENABLED || !INGEST_SECRET) return response;

  if (!shouldTrack({
    method: request.method,
    pathname: request.nextUrl.pathname,
    headers: request.headers,
    cookies: request.cookies,
    enabled: ENABLED,
    excludedPaths: EXCLUDED_PATHS,
  })) {
    return response;
  }

  const payload = buildEvent({
    pathname: request.nextUrl.pathname,
    search: request.nextUrl.search,
    headers: request.headers,
    cookies: request.cookies,
  });

  if (DEBUG) {
    console.log('[analytics]', JSON.stringify({
      path: payload.path,
      query: payload.query,
      destination: request.headers.get('sec-fetch-dest') || '',
      accept: request.headers.get('accept') || '',
      rsc: payload.isRsc,
      referrer: payload.referrer,
      ip: payload.ip,
      language: payload.language,
      mobile: payload.mobile,
      platform: payload.platform,
      userAgent: payload.userAgent.slice(0, 120),
    }));
  }

  event.waitUntil(
    fetch(`${STRAPI_URL}/api/analytics/collect`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-analytics-secret': INGEST_SECRET,
      },
      body: JSON.stringify({ events: [payload] }),
      signal: AbortSignal.timeout(2000),
    })
      .then((result) => {
        if (!result.ok && DEBUG) {
          console.warn(`[analytics] ingest returned HTTP ${result.status}`);
        }
      })
      .catch((error) => {
        // Analytics is best-effort. A Strapi outage must never affect the
        // visitor's page.
        if (DEBUG) {
          console.warn(`[analytics] ingest failed: ${error?.message || error}`);
        }
      })
  );

  return response;
}

export const config = {
  matcher: [
    {
      // Pages only. Exclude API routes, Next internals, and static files.
      // Do not use a broad "any dot" exclusion: publication slugs may contain
      // dots.
      source: '/((?!api|_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt|rss.xml|.*\\.(?:css|js|map|json|xml|txt|ico|png|jpe?g|gif|svg|webp|avif|pdf|woff2?|ttf|otf|mp4|webm|zip)$).*)',
      missing: [
        // Prefetch requests would inflate pageviews. Next exposes these to the
        // matcher even though it strips them from the proxy request object.
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'next-router-segment-prefetch' },
        { type: 'header', key: 'purpose' },
      ],
    },
  ],
};
