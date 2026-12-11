const bucharestDate = new Intl.DateTimeFormat("en", {
  timeZone: "Europe/Bucharest",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function readDeadline(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : "";
}

function readApplicationUrl(value) {
  const url = typeof value === "string" ? value.trim() : "";
  if (!/^https?:\/\//i.test(url) || /[\s\\]/.test(url)) return "";

  try {
    const parsed = new URL(url);
    return parsed.username || parsed.password ? "" : parsed.href;
  } catch {
    return "";
  }
}

export function groupCareerNews(articles, now = new Date()) {
  const parts = Object.fromEntries(bucharestDate.formatToParts(now).map(({ type, value }) => [type, value]));
  const today = `${parts.year}-${parts.month}-${parts.day}`;
  const open = [];
  const withoutDeadline = [];
  const archive = [];

  for (const article of articles) {
    const deadline = readDeadline(article.applicationDeadline);
    const expired = deadline && deadline < today;
    const entry = {
      ...article,
      applicationDeadline: deadline,
      applicationUrl: expired ? "" : readApplicationUrl(article.applicationUrl),
    };

    if (expired) archive.push(entry);
    else if (deadline) open.push(entry);
    else withoutDeadline.push(entry);
  }

  open.sort((a, b) => a.applicationDeadline.localeCompare(b.applicationDeadline));
  archive.sort((a, b) => b.applicationDeadline.localeCompare(a.applicationDeadline));
  return { open, withoutDeadline, archive };
}
