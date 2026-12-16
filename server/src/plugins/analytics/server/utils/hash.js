'use strict';

const { createHmac } = require('node:crypto');

const FALLBACK_SECRET = 'analytics-insecure-dev-secret';
const SESSION_BUCKET_MS = 30 * 60 * 1000;

function secretValue(secret) {
  return typeof secret === 'string' && secret.length ? secret : FALLBACK_SECRET;
}

function hmac(secret, ...parts) {
  return createHmac('sha256', secretValue(secret))
    .update(parts.map((part) => String(part ?? '')).join('\n'))
    .digest('hex');
}

function dayFor(date, timeZone = 'UTC') {
  const value = date instanceof Date ? date : new Date(date);
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(value);
    const fields = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return `${fields.year}-${fields.month}-${fields.day}`;
  } catch {
    return value.toISOString().slice(0, 10);
  }
}

function visitorHash(secret, day, ip, userAgent) {
  return hmac(secret, 'visitor', day, ip, userAgent);
}

function sessionHash(secret, occurredAt, ip, userAgent) {
  const value = occurredAt instanceof Date ? occurredAt : new Date(occurredAt);
  const bucket = Math.floor(value.getTime() / SESSION_BUCKET_MS);
  return hmac(secret, 'session', bucket, ip, userAgent);
}

module.exports = {
  FALLBACK_SECRET,
  SESSION_BUCKET_MS,
  dayFor,
  sessionHash,
  visitorHash,
};
