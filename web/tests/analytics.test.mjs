import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildEvent,
  getClientIp,
  isExcludedPath,
  isPrefetch,
  shouldTrack,
} from '../src/lib/analytics/track.js';

function headers(entries = {}) {
  return new Headers(entries);
}

test('shouldTrack keeps ordinary page views', () => {
  assert.equal(shouldTrack({
    method: 'GET',
    pathname: '/research/projects',
    headers: headers({ 'user-agent': 'Mozilla/5.0' }),
    cookies: {},
  }), true);
});

test('shouldTrack rejects non-page and opted-out requests', () => {
  const base = {
    method: 'GET',
    pathname: '/research/projects',
    headers: headers(),
    cookies: {},
  };

  assert.equal(shouldTrack({ ...base, enabled: false }), false);
  assert.equal(shouldTrack({ ...base, method: 'POST' }), false);
  assert.equal(shouldTrack({ ...base, pathname: '/login' }), false);
  assert.equal(shouldTrack({ ...base, pathname: '/api/equipment' }), false);
  assert.equal(shouldTrack({ ...base, headers: headers({ dnt: '1' }) }), false);
  assert.equal(shouldTrack({ ...base, headers: headers({ 'sec-gpc': '1' }) }), false);
  assert.equal(shouldTrack({ ...base, cookies: { airi_preview: 'x' } }), false);
  assert.equal(shouldTrack({
    ...base,
    headers: headers({ 'next-router-prefetch': '1' }),
  }), false);
  assert.equal(shouldTrack({
    ...base,
    headers: headers({ purpose: 'prefetch' }),
  }), false);
});

test('shouldTrack counts signed-in public visitors but skips preview sessions', () => {
  const base = {
    method: 'GET',
    pathname: '/research/projects',
    headers: headers(),
    cookies: {},
  };

  assert.equal(shouldTrack({ ...base, cookies: { airi_session: 'x' } }), true);
  assert.equal(shouldTrack({ ...base, cookies: { airi_session: '' } }), true);
  assert.equal(shouldTrack({ ...base, cookies: { airi_preview: 'x' } }), false);
});

test('shouldTrack respects configured path exclusions', () => {
  assert.equal(shouldTrack({
    method: 'GET',
    pathname: '/search/results',
    headers: headers(),
    cookies: {},
    excludedPaths: ['/search'],
  }), false);
  assert.equal(shouldTrack({
    method: 'GET',
    pathname: '/searchable',
    headers: headers(),
    cookies: {},
    excludedPaths: ['/search'],
  }), true);
});

test('path and prefetch helpers handle prefix boundaries', () => {
  assert.equal(isExcludedPath('/search', ['/search']), true);
  assert.equal(isExcludedPath('/search/results', ['/search']), true);
  assert.equal(isExcludedPath('/searchable', ['/search']), false);
  assert.equal(isPrefetch(headers({ 'next-router-segment-prefetch': '1' })), true);
  assert.equal(isPrefetch(headers({ purpose: 'prefetch' })), true);
  assert.equal(isPrefetch(headers({ purpose: 'navigation' })), false);
});

test('getClientIp takes the first forwarded address', () => {
  assert.equal(getClientIp(headers({
    'x-forwarded-for': '203.0.113.10, 10.0.0.1',
  })), '203.0.113.10');
  assert.equal(getClientIp(headers({
    'x-forwarded-for': '203.0.113.10:443',
  })), '203.0.113.10');
  assert.equal(getClientIp(headers({
    'x-forwarded-for': '[2001:db8::1]:443',
  })), '2001:db8::1');
  assert.equal(getClientIp(headers({ 'x-real-ip': '198.51.100.4' })), '198.51.100.4');
});

test('buildEvent maps request headers without adding browser identifiers', () => {
  const event = buildEvent({
    pathname: '/research/projects',
    search: '?utm_source=chatgpt.com',
    headers: headers({
      referer: 'https://chatgpt.com/',
      'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
      'accept-language': 'en-US,en;q=0.9',
      'sec-ch-ua-mobile': '?0',
      'sec-ch-ua-platform': '"Linux"',
      'x-forwarded-for': '203.0.113.10',
      'sec-fetch-dest': 'document',
    }),
    cookies: { NEXT_LOCALE: 'en', airi_session: '' },
    now: new Date('2026-12-11T10:00:00.000Z'),
  });

  assert.match(event.id, /^[0-9a-f-]{36}$/);
  assert.equal(event.occurredAt, '2026-12-11T10:00:00.000Z');
  assert.equal(event.path, '/research/projects');
  assert.equal(event.query, '?utm_source=chatgpt.com');
  assert.equal(event.referrer, 'https://chatgpt.com/');
  assert.equal(event.ip, '203.0.113.10');
  assert.equal(event.language, 'en-US,en;q=0.9');
  assert.equal(event.mobile, false);
  assert.equal(event.platform, 'Linux');
  // Existing language preferences are not read for analytics; the Accept-Language
  // header is enough and keeps the collector free of cookie-derived data.
  assert.equal(Object.hasOwn(event, 'locale'), false);
  assert.equal(event.isRsc, false);
  assert.equal(Object.hasOwn(event, 'cookie'), false);
});

test('buildEvent marks RSC navigations', () => {
  const event = buildEvent({
    pathname: '/people',
    headers: headers({
      accept: 'text/x-component',
      'sec-fetch-dest': 'empty',
    }),
  });

  assert.equal(event.isRsc, true);
});
