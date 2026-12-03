export default function VisitPeriod({ startDate, endDate, locale, className, showLabel = false, label = "Visit period" }) {
  if (!startDate || !endDate) return null;

  const start = new Date(startDate);
  const end = new Date(endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return null;

  const formatter = new Intl.DateTimeFormat(locale === "ro" ? "ro-RO" : "en-GB", {
    dateStyle: "medium",
    timeZone: "UTC",
  });

  return (
    <span className={className}>
      <span className={showLabel ? "font-medium" : "sr-only"}>{label} </span>
      <time dateTime={startDate} className="whitespace-nowrap">{formatter.format(start)}</time>
      {start.getTime() !== end.getTime() && (
        <>
          {" – "}
          <time dateTime={endDate} className="whitespace-nowrap">{formatter.format(end)}</time>
        </>
      )}
    </span>
  );
}
