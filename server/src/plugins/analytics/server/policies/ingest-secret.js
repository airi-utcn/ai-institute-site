'use strict';

const { timingSafeEqual } = require('node:crypto');

function equal(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * The ingest route is only reachable from the internal Docker network (nginx
 * blocks /strapi/api). The shared secret is a second line of defence and keeps
 * a compromised web container from being able to write arbitrary rows.
 */
module.exports = async (ctx, config, { strapi }) => {
  const expected = strapi.plugin('analytics').config('ingestSecret');
  if (!expected) return false;
  return equal(ctx.request.headers['x-analytics-secret'], expected);
};
