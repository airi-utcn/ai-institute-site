'use strict';

const { dayFor } = require('./hash');

const DEFAULT_DAYS = 30;
const MAX_DAYS = 365;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Parse the `days` query parameter used by the admin report endpoint.
 * Missing/empty values use the default; anything else must be a whole number
 * within the supported range.
 */
function parseReportDays(value, { defaultDays = DEFAULT_DAYS, maxDays = MAX_DAYS } = {}) {
  if (value === undefined || value === null || value === '') return defaultDays;

  let days;
  if (typeof value === 'number') {
    days = value;
  } else if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    days = Number(value.trim());
  } else {
    throw new RangeError(`days must be an integer between 1 and ${maxDays}`);
  }

  if (!Number.isInteger(days) || days < 1 || days > maxDays) {
    throw new RangeError(`days must be an integer between 1 and ${maxDays}`);
  }
  return days;
}

/**
 * Build the inclusive report-day range ending on the configured timezone's
 * "today". Arithmetic happens on UTC midnights so DST never changes the list.
 */
function buildDayRange(days, now = new Date(), timeZone = 'UTC') {
  const to = dayFor(now, timeZone);
  const end = Date.parse(`${to}T00:00:00.000Z`);
  const dates = [];

  for (let offset = days - 1; offset >= 0; offset -= 1) {
    dates.push(new Date(end - offset * DAY_MS).toISOString().slice(0, 10));
  }

  return {
    days,
    from: dates[0],
    to,
    dates,
    timezone: timeZone,
  };
}

module.exports = {
  DEFAULT_DAYS,
  MAX_DAYS,
  buildDayRange,
  parseReportDays,
};
