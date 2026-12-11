'use strict';

const net = require('node:net');
const { randomUUID } = require('node:crypto');
const Bowser = require('bowser');

const { dayFor, sessionHash, visitorHash } = require('./hash');
const { classifyBot } = require('./bots');

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g;

function clean(value, maxLength = 255) {
  if (typeof value !== 'string') return '';
  return value.replace(CONTROL_CHARS, '').trim().slice(0, maxLength);
}

function normalizePath(value) {
  const raw = clean(value, 1024);
  if (!raw || !raw.startsWith('/')) return '';
  const withoutQuery = raw.split(/[?#]/, 1)[0];
  let path = withoutQuery.replace(/\/{2,}/g, '/');
  if (path.length > 512) return '';
  if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
  return path || '/';
}

function sectionForPath(path) {
  const withoutLeadingSlash = path.replace(/^\/+/, '');
  if (!withoutLeadingSlash) return 'home';
  return clean(withoutLeadingSlash.split('/')[0], 100) || 'home';
}

function parseUtm(search) {
  const result = {
    utm_source: '',
    utm_medium: '',
    utm_campaign: '',
  };

  if (typeof search !== 'string' || !search) return result;
  const raw = search.startsWith('?') ? search.slice(1) : search;
  const params = new URLSearchParams(raw.split('#', 1)[0]);

  for (const key of Object.keys(result)) {
    result[key] = clean(params.get(key) || '', 100);
  }

  return result;
}

function hostFromUrl(value) {
  try {
    const parsed = new URL(value);
    return parsed.hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return '';
  }
}

function normalizeReferrer(referrer, siteHost) {
  const raw = clean(referrer, 2048);
  if (!raw) return '';

  try {
    const parsed = new URL(raw);
    if (!/^https?:$/i.test(parsed.protocol)) return '';
    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
    if (!host) return '';
    if (siteHost && host === siteHost) return '';
    return clean(host, 255);
  } catch {
    return '';
  }
}

function normalizeLanguage(value) {
  const raw = clean(value, 64);
  if (!raw || raw === '*') return '';
  const primary = raw.split(',')[0].split(';')[0].trim().toLowerCase().split('-')[0];
  return /^[a-z]{2,3}$/.test(primary) ? primary : '';
}

function normalizeIp(value) {
  let ip = clean(value, 64);
  if (!ip) return '';
  if (ip.startsWith('[')) {
    const end = ip.indexOf(']');
    if (end > 0) ip = ip.slice(1, end);
  } else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(ip)) {
    ip = ip.split(':')[0];
  }
  return net.isIP(ip) ? ip : '';
}

function parseOccurredAt(value, now) {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return now;
  const future_limit = now.getTime() + 5 * 60 * 1000;
  const past_limit = now.getTime() - 10 * 60 * 1000;
  if (parsed.getTime() > future_limit || parsed.getTime() < past_limit) return now;
  return parsed;
}

function normalizeBrowserName(name) {
  const value = clean(name, 50).toLowerCase();
  if (!value) return 'Other';
  if (value.includes('edge')) return 'Edge';
  if (value.includes('samsung')) return 'Samsung Internet';
  if (value.includes('opera')) return 'Opera';
  if (value.includes('firefox')) return 'Firefox';
  if (value.includes('internet explorer') || value === 'ie') return 'IE';
  if (value.includes('chrome')) return 'Chrome';
  if (value.includes('safari')) return 'Safari';
  return clean(name, 50) || 'Other';
}

function normalizeOsName(name) {
  const value = clean(name, 50).toLowerCase();
  if (!value) return 'Other';
  if (value.includes('windows')) return 'Windows';
  if (value.includes('mac')) return 'macOS';
  if (value.includes('ios')) return 'iOS';
  if (value.includes('android')) return 'Android';
  if (value.includes('chrome os')) return 'Chrome OS';
  if (value.includes('linux')) return 'Linux';
  return clean(name, 50) || 'Other';
}

function parseUserAgent(userAgent, hints = {}) {
  let parsed = {};
  try {
    parsed = Bowser.parse(userAgent || '') || {};
  } catch {
    parsed = {};
  }

  const platform = clean(hints.platform, 50).toLowerCase();
  let device = clean(parsed.platform?.type, 20).toLowerCase() || 'unknown';

  if (hints.mobile === true) {
    device = 'mobile';
  } else if (platform.includes('android') && device === 'desktop') {
    device = 'tablet';
  } else if (platform.includes('ios') && device === 'desktop') {
    device = 'tablet';
  }

  if (!['desktop', 'mobile', 'tablet', 'tv', 'console', 'embedded'].includes(device)) {
    device = 'unknown';
  }

  return {
    device,
    browser: normalizeBrowserName(parsed.browser?.name),
    os: normalizeOsName(parsed.os?.name),
  };
}

function normalizeEvent(raw, context = {}) {
  if (!raw || typeof raw !== 'object') return null;

  const path = normalizePath(raw.path);
  if (!path) return null;

  const now = context.now instanceof Date ? context.now : new Date();
  const occurredAt = parseOccurredAt(raw.occurredAt, now);
  const timezone = context.timezone || 'UTC';
  const day = dayFor(occurredAt, timezone);
  const ip = normalizeIp(raw.ip);
  const userAgent = clean(raw.userAgent, 1024);
  const bot = (context.classifyBot || classifyBot)(userAgent);
  const siteHost = context.siteHost || hostFromUrl(context.siteUrl);
  const locale = normalizeLanguage(raw.locale) || normalizeLanguage(raw.language);
  const userAgentParts = parseUserAgent(userAgent, {
    mobile: raw.mobile === true,
    platform: raw.platform,
  });

  return {
    event_id: clean(raw.id, 64) || randomUUID(),
    occurred_at: occurredAt,
    day,
    path,
    section: sectionForPath(path),
    referrer_host: normalizeReferrer(raw.referrer, siteHost),
    ...parseUtm(raw.query),
    country: (context.countryForIp || (() => ''))(ip) || '',
    device: bot.isBot ? 'unknown' : userAgentParts.device,
    browser: bot.isBot ? 'Other' : userAgentParts.browser,
    os: bot.isBot ? 'Other' : userAgentParts.os,
    locale,
    visitor_hash: visitorHash(context.hashSecret, day, ip, userAgent),
    session_hash: sessionHash(context.hashSecret, occurredAt, ip, userAgent),
    is_bot: bot.isBot === true,
    bot_name: clean(bot.name, 100),
    bot_category: clean(bot.category, 30),
    is_rsc: raw.isRsc === true,
  };
}

module.exports = {
  clean,
  hostFromUrl,
  normalizeEvent,
  normalizeIp,
  normalizeLanguage,
  normalizePath,
  normalizeReferrer,
  parseOccurredAt,
  parseUserAgent,
  parseUtm,
  sectionForPath,
};
