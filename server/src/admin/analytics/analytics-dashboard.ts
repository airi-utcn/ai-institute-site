export interface AnalyticsRange {
  days: number;
  from: string;
  to: string;
  timezone: string;
}

export interface AnalyticsTotals {
  pageviews: number;
  humanPageviews: number;
  botPageviews: number;
  aiBotPageviews: number;
  humanVisitors: number;
  humanSessions: number;
}

export interface AnalyticsSeriesPoint {
  day: string;
  humanPageviews: number;
  humanVisitors: number;
  botPageviews: number;
  aiBotPageviews: number;
}

export interface AnalyticsPageRow {
  path: string;
  pageviews: number;
  visitors: number;
  sessions: number;
}

export interface BreakdownRow {
  label: string;
  pageviews: number;
  visitors: number;
}

export interface ReferrerRow {
  host: string;
  pageviews: number;
  visitors: number;
}

export interface CountryRow {
  country: string;
  pageviews: number;
  visitors: number;
}

export interface LanguageRow {
  locale: string;
  pageviews: number;
  visitors: number;
}

export interface CampaignRow {
  source: string;
  medium: string;
  campaign: string;
  pageviews: number;
  visitors: number;
}

export interface BotCategoryRow {
  category: string;
  pageviews: number;
}

export interface BotCrawlerRow {
  name: string;
  category: string;
  pageviews: number;
  paths: number;
}

export interface BotPageRow {
  path: string;
  pageviews: number;
}

export interface AnalyticsReport {
  generatedAt: string;
  range: AnalyticsRange;
  totals: AnalyticsTotals;
  series: AnalyticsSeriesPoint[];
  human: {
    pages: AnalyticsPageRow[];
    referrers: ReferrerRow[];
    countries: CountryRow[];
    devices: BreakdownRow[];
    browsers: BreakdownRow[];
    os: BreakdownRow[];
    languages: LanguageRow[];
    campaigns: CampaignRow[];
  };
  bots: {
    pageviews: number;
    aiPageviews: number;
    categories: BotCategoryRow[];
    crawlers: BotCrawlerRow[];
    pages: BotPageRow[];
  };
}

export const RANGE_OPTIONS = [
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
  { value: "365", label: "Last 12 months" },
];

export const DEFAULT_RANGE_DAYS = "30";

const BOT_CATEGORY_LABELS: Record<string, string> = {
  ai: "AI crawlers",
  search: "Search engines",
  social: "Link previews & social",
  monitor: "Uptime monitoring",
  other: "Other bots",
};

const BOT_CATEGORY_SHORT_LABELS: Record<string, string> = {
  ai: "AI",
  search: "Search",
  social: "Social",
  monitor: "Uptime",
  other: "Other",
};

const LABELS: Record<string, string> = {
  desktop: "Desktop",
  mobile: "Mobile",
  tablet: "Tablet",
  tv: "TV",
  console: "Console",
  embedded: "Embedded",
  unknown: "Unknown",
  Other: "Other",
  Windows: "Windows",
  macOS: "macOS",
  iOS: "iOS",
  Android: "Android",
  Linux: "Linux",
  "Chrome OS": "Chrome OS",
  Chrome: "Chrome",
  Safari: "Safari",
  Firefox: "Firefox",
  Edge: "Edge",
  Opera: "Opera",
  IE: "Internet Explorer",
  "Samsung Internet": "Samsung Internet",
};

function safeNumber(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

export function formatNumber(value: number): string {
  return safeNumber(value).toLocaleString("en-US");
}

/** Compact percentage for summary cards and bot share hints. */
export function formatPercent(part: number, total: number): string {
  const numerator = safeNumber(part);
  const denominator = safeNumber(total);
  if (denominator <= 0 || numerator <= 0) return "0%";
  const percent = Math.min(100, (numerator / denominator) * 100);
  if (percent >= 10) return `${Math.round(percent)}%`;
  return `${Math.round(percent * 10) / 10}%`;
}

/** CSS width for a proportional bar, preserving a visible minimum. */
export function barWidth(value: number, max: number): string {
  const current = safeNumber(value);
  const ceiling = safeNumber(max);
  if (current <= 0 || ceiling <= 0) return "0%";
  return `${Math.max(2, Math.min(100, Math.round((current / ceiling) * 100)))}%`;
}

export function botCategoryLabel(category: string): string {
  if (!category) return "Other bots";
  return BOT_CATEGORY_LABELS[category] || humanize(category);
}

export function botCategoryShortLabel(category: string): string {
  if (!category) return "Other";
  return BOT_CATEGORY_SHORT_LABELS[category] || humanize(category);
}

export function humanize(value: string): string {
  const text = String(value || "").replace(/[_-]+/g, " ").trim();
  if (!text) return "";
  return text[0].toUpperCase() + text.slice(1);
}

export function displayLabel(value: string): string {
  if (!value) return "Unknown";
  return LABELS[value] || humanize(value);
}

export function campaignLabel(row: CampaignRow): string {
  return [row.source, row.medium, row.campaign].map((part) => part.trim()).filter(Boolean).join(" / ");
}

let regionNames: Intl.DisplayNames | null | undefined;
let languageNames: Intl.DisplayNames | null | undefined;

function displayNames(kind: "region" | "language"): Intl.DisplayNames | null {
  if (typeof Intl.DisplayNames !== "function") return null;
  try {
    return new Intl.DisplayNames(["en"], { type: kind });
  } catch {
    return null;
  }
}

export function countryName(code: string): string {
  const value = String(code || "").trim().toUpperCase();
  if (!value) return "Unknown";
  if (regionNames === undefined) regionNames = displayNames("region");
  try {
    return regionNames?.of(value) || value;
  } catch {
    return value;
  }
}

export function languageName(code: string): string {
  const value = String(code || "").trim().toLowerCase();
  if (!value) return "Unknown";
  if (languageNames === undefined) languageNames = displayNames("language");
  try {
    const name = languageNames?.of(value);
    return name ? `${name} (${value.toUpperCase()})` : value.toUpperCase();
  } catch {
    return value.toUpperCase();
  }
}

export function formatDay(day: string): string {
  const value = String(day || "");
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!value || Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export function chartScale(maxValue: number): {
  max: number;
  ticks: number[];
} {
  const value = Math.max(0, safeNumber(maxValue));
  if (value <= 4) return { max: 4, ticks: [4, 3, 2, 1, 0] };

  const rawStep = value / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const residual = rawStep / magnitude;
  const nice = residual <= 1 ? 1 : residual <= 2 ? 2 : residual <= 5 ? 5 : 10;
  const step = nice * magnitude;
  const top = Math.ceil(value / step) * step;
  const ticks: number[] = [];
  for (let tick = top; tick >= 0; tick -= step) {
    ticks.push(Math.round(tick * 1000) / 1000);
  }
  return { max: top, ticks };
}
