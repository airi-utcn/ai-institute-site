/**
 * Single source of truth for date-based project lifecycle.
 *
 * Strapi `date` fields are calendar dates (`YYYY-MM-DD`), not instants, so all
 * comparisons are done on UTC calendar days. That keeps server and client
 * rendering in agreement regardless of the viewer's timezone.
 *
 * An end date is inclusive: a project is still running on its end date and
 * only becomes ended/archived the following day.
 */

const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})/;

/**
 * Convert a date-like value to a comparable UTC day number (ms at UTC
 * midnight), or null when the value is missing or invalid.
 *
 * @param {string|Date|null|undefined} value
 * @returns {number|null}
 */
function toUtcDay(value) {
  if (value === null || value === undefined || value === '') return null;

  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate());
  }

  const raw = String(value).trim();
  if (!raw) return null;

  const match = DATE_ONLY_PATTERN.exec(raw);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const stamp = Date.UTC(year, month - 1, day);
    const parsed = new Date(stamp);
    // Reject overflowing dates such as 2026-02-31 instead of silently rolling
    // them into the next month.
    if (
      parsed.getUTCFullYear() !== year ||
      parsed.getUTCMonth() !== month - 1 ||
      parsed.getUTCDate() !== day
    ) {
      return null;
    }
    return stamp;
  }

  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate());
}

/**
 * @param {number|null} day
 * @returns {Date|null}
 */
function toDate(day) {
  return day === null ? null : new Date(day);
}

/**
 * Whether a project's end date is in the past. The end date itself is
 * inclusive, so this returns false for the whole end day.
 *
 * @param {string|Date|null|undefined} endDate
 * @param {Date} [nowInput]
 * @returns {boolean}
 */
export function isProjectEnded(endDate, nowInput = new Date()) {
  const end = toUtcDay(endDate);
  if (end === null) return false;
  const now = toUtcDay(nowInput) ?? toUtcDay(new Date());
  return now !== null && now > end;
}

/**
 * Whether a project is archived/ended. Accepts raw Strapi entries and
 * transformed project objects; an explicit `isArchived` flag wins.
 *
 * @param {Object} project
 * @param {Date} [nowInput]
 * @returns {boolean}
 */
export function isProjectArchived(project, nowInput = new Date()) {
  if (!project) return false;
  const attributes = project?.attributes ?? project ?? {};
  if (typeof attributes.isArchived === 'boolean') {
    return attributes.isArchived;
  }
  return isProjectEnded(attributes.endDate, nowInput);
}

/**
 * Derive project phase/status from start and end dates.
 *
 * Status logic:
 * - planned: today is before the start date
 * - ongoing: today is between start and end (inclusive), or only one date is set
 * - ended: today is after the end date
 * - unknown: no valid date information
 *
 * @param {string|Date|null} startDate - Project start date
 * @param {string|Date|null} endDate - Project end date
 * @param {Date} [nowInput] - Optional current date for deterministic tests
 * @returns {{status: 'planned'|'ongoing'|'ended'|'unknown', start: Date|null, end: Date|null, color: 'blue'|'green'|'gray'}}
 */
export function getProjectPhase(startDate, endDate, nowInput = new Date()) {
  const now = toUtcDay(nowInput) ?? toUtcDay(new Date());
  const start = toUtcDay(startDate);
  const end = toUtcDay(endDate);

  if (end !== null && now !== null && now > end) {
    return {
      status: 'ended',
      start: toDate(start),
      end: toDate(end),
      color: 'gray',
    };
  }

  if (start !== null && now !== null && now < start) {
    return {
      status: 'planned',
      start: toDate(start),
      end: toDate(end),
      color: 'blue',
    };
  }

  if (start !== null || end !== null) {
    return {
      status: 'ongoing',
      start: toDate(start),
      end: toDate(end),
      color: 'green',
    };
  }

  return {
    status: 'unknown',
    start: null,
    end: null,
    color: 'gray',
  };
}

/**
 * Get CSS classes for a phase badge. Accepts either a status string or a
 * phase object returned by `getProjectPhase`, so callers can't accidentally
 * pass the wrong shape.
 *
 * @param {'planned'|'ongoing'|'ended'|'unknown'|{status?: string}|undefined} phase
 * @returns {string} Tailwind CSS classes
 */
export function getPhaseColorClasses(phase) {
  const status = typeof phase === 'string' ? phase : phase?.status;
  const colorMap = {
    planned: 'bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-100 dark:ring-1 dark:ring-blue-300/40',
    ongoing: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/25 dark:text-emerald-100 dark:ring-1 dark:ring-emerald-300/40',
    ended: 'bg-slate-200 text-slate-800 dark:bg-slate-500/25 dark:text-slate-100 dark:ring-1 dark:ring-slate-300/40',
    archived: 'bg-orange-100 text-orange-800 dark:bg-orange-500/25 dark:text-orange-100 dark:ring-1 dark:ring-orange-300/40',
    unknown: 'bg-gray-100 text-gray-800 dark:bg-gray-500/20 dark:text-gray-100 dark:ring-1 dark:ring-gray-300/35',
  };

  return colorMap[status] || colorMap.unknown;
}
