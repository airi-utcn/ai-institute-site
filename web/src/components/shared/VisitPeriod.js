import { formatMediumDate, parseDate } from "@/lib/formatDate";

export default function VisitPeriod({ startDate, endDate, locale, className, showLabel = false, label = "Visit period" }) {
  if (!startDate || !endDate) return null;

  const start = parseDate(startDate);
  const end = parseDate(endDate);
  if (!start || !end || end < start) return null;

  return (
    <span className={className}>
      <span className={showLabel ? "font-medium" : "sr-only"}>{label} </span>
      <time dateTime={startDate} className="whitespace-nowrap">{formatMediumDate(start, { locale })}</time>
      {start.getTime() !== end.getTime() && (
        <>
          {" – "}
          <time dateTime={endDate} className="whitespace-nowrap">{formatMediumDate(end, { locale })}</time>
        </>
      )}
    </span>
  );
}
