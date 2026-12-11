/**
 * Pure helpers for the server-side pageview collector.
 *
 * The proxy runs on the server, so none of this is shipped to the browser.
 * Keeping the decision logic here makes it testable without booting Next.js.
 */

export const DEFAULT_EXCLUDED_PATHS = ['/login', '/api', '/_next'];

function headerValue(headers, name) {
  if (!headers) return '';
  if (typeof headers.get === 'function') return headers.get(name) || '';
  const key = Object.keys(headers).find((candidate) => candidate.toLowerCase() === name);
  return key ? String(headers[key] ?? '') : '';
}

function cookieValue(cookies, name) {
  if (!cookies) return '';
  if (typeof cookies.get === 'function') return cookies.get(name)?.value || '';
  return cookies[name] ? String(cookies[name]) : '';
}

function hasCookie(cookies, name) {
  if (!cookies) return false;
  if (typeof cookies.has === 'function') return cookies.has(name);
  return Object.prototype.hasOwnProperty.call(cookies, name);
}

export function isPrefetch(headers) {
  if (headerValue(headers, 'next-router-prefetch')) return true;
  if (headerValue(headers, 'next-router-segment-prefetch')) return true;
  return /(?:^|,)\s*prefetch\s*(?:,|$)/i.test(headerValue(headers, 'purpose'));
}

export function isExcludedPath(pathname, excludedPaths = []) {
  return excludedPaths.some((entry) => {
    if (!entry) return false;
    const prefix = entry.endsWith('/') ? entry.slice(0, -1) : entry;
    return pathname === prefix || pathname.startsWith(`${prefix}/`);
  });
}

export function shouldTrack({
  method = 'GET',
  pathname = '/',
  headers,
  cookies,
  enabled = true,
  excludedPaths = [],
} = {}) {
  if (!enabled) return false;
  if (String(method).toUpperCase() !== 'GET') return false;
  if (!pathname || !pathname.startsWith('/')) return false;
  if (isExcludedPath(pathname, [...DEFAULT_EXCLUDED_PATHS, ...excludedPaths])) return false;
  if (isPrefetch(headers)) return false;

  // Honour browser-level opt-outs. Both headers are voluntary hints, but there
  // is no reason to ignore them for aggregate traffic.
  if (headerValue(headers, 'dnt') === '1') return false;
  if (headerValue(headers, 'sec-gpc') === '1') return false;

  // Do not mix editors, logged-in users, or preview sessions into public
  // traffic. The preview cookie is HttpOnly, so only the server can see it.
  if (hasCookie(cookies, 'airi_session')) return false;
  if (hasCookie(cookies, 'airi_preview')) return false;

  return true;
}

export function getClientIp(headers) {
  const forwarded = headerValue(headers, 'x-forwarded-for');
  const first = forwarded.split(',')[0].trim();
  const raw = first || headerValue(headers, 'x-real-ip') || headerValue(headers, 'cf-connecting-ip');
  return stripPort(raw);
}

function stripPort(value) {
  let ip = String(value || '').trim();
  if (!ip) return '';
  if (ip.startsWith('[')) {
    const end = ip.indexOf(']');
    if (end > 0) ip = ip.slice(1, end);
  } else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(ip)) {
    ip = ip.split(':')[0];
  }
  return ip;
}

function randomId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export function buildEvent({ pathname = '/', search = '', headers, cookies, now = new Date() } = {}) {
  const accept = headerValue(headers, 'accept');
  const destination = headerValue(headers, 'sec-fetch-dest');

  return {
    id: randomId(),
    occurredAt: now.toISOString(),
    path: pathname,
    query: search,
    referrer: headerValue(headers, 'referer') || headerValue(headers, 'referrer'),
    userAgent: headerValue(headers, 'user-agent'),
    ip: getClientIp(headers),
    language: headerValue(headers, 'accept-language'),
    mobile: headerValue(headers, 'sec-ch-ua-mobile') === '?1',
    platform: headerValue(headers, 'sec-ch-ua-platform').replace(/"/g, ''),
    locale: cookieValue(cookies, 'NEXT_LOCALE'),
    isRsc: headerValue(headers, 'rsc') === '1'
      || /text\/x-component/i.test(accept)
      || destination === 'empty',
  };
}
