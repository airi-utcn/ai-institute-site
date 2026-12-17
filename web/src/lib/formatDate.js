/**
 * Central SSR-safe date formatting helpers.
 *
 * Always pass an explicit `timeZone` to Intl.DateTimeFormat: without one, the
 * server (usually UTC) and the browser (local time) can render different
 * days/times, which causes React hydration mismatches and inconsistent dates.
 *
 * - Date-only values (news dates, deadlines, publication dates) use UTC.
 * - Event date-times use the institute's local time zone (Europe/Bucharest).
 */

export const SITE_TIME_ZONE = "Europe/Bucharest";
export const DATE_ONLY_TIME_ZONE = "UTC";

export function resolveDateLocale(locale) {
  if (!locale) return "en-US";
  const normalized = String(locale).toLowerCase();
  if (normalized === "ro" || normalized.startsWith("ro-")) return "ro-RO";
  if (normalized === "en" || normalized.startsWith("en-")) return "en-US";
  return locale;
}

export function parseDate(value) {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    const [year, month, day] = value.trim().split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (typeof value === "string" && /^\d{4}-\d{2}$/.test(value.trim())) {
    const [year, month] = value.trim().split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, 1));
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDate(value, options = {}) {
  const {
    locale,
    timeZone = DATE_ONLY_TIME_ZONE,
    fallback = "",
    ...intlOptions
  } = options;
  const date = parseDate(value);
  if (!date) return fallback;
  return new Intl.DateTimeFormat(resolveDateLocale(locale), {
    timeZone,
    ...intlOptions,
  }).format(date);
}

export function formatShortDate(value, options = {}) {
  return formatDate(value, {
    month: "short",
    day: "numeric",
    year: "numeric",
    ...options,
  });
}

export function formatMonthDayYear(value, options = {}) {
  return formatDate(value, {
    month: "long",
    day: "numeric",
    year: "numeric",
    ...options,
  });
}

export function formatMediumDate(value, options = {}) {
  return formatDate(value, {
    dateStyle: "medium",
    ...options,
  });
}

export function formatLongDate(value, options = {}) {
  return formatDate(value, {
    dateStyle: "long",
    ...options,
  });
}

export function formatMonthYear(value, options = {}) {
  return formatDate(value, {
    month: "long",
    year: "numeric",
    ...options,
  });
}

export function formatEventDateTime(value, options = {}) {
  return formatDate(value, {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: SITE_TIME_ZONE,
    ...options,
  });
}
