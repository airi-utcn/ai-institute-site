import { escapeRegExp, parseSearchTerms } from "@/lib/searchText";

/**
 * Highlight all search terms inside a piece of text.
 *
 * Accepts either a raw `highlight` query or already-parsed `terms`.
 */
export default function HighlightText({
  text = "",
  highlight = "",
  terms,
  markClassName = "bg-yellow-200 dark:bg-yellow-900/50 text-inherit px-1 rounded-sm",
}) {
  const raw = text === null || text === undefined ? "" : String(text);
  if (!raw) return raw;

  const resolvedTerms = Array.isArray(terms) && terms.length
    ? terms
    : parseSearchTerms(highlight);

  if (!resolvedTerms.length) return raw;

  const pattern = resolvedTerms
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp)
    .join("|");

  if (!pattern) return raw;

  const splitRegex = new RegExp(`(${pattern})`, "gi");
  const testRegex = new RegExp(`^(?:${pattern})$`, "i");
  const parts = raw.split(splitRegex);

  return (
    <>
      {parts.map((part, index) =>
        part && testRegex.test(part) ? (
          <mark key={`${part}-${index}`} className={markClassName}>
            {part}
          </mark>
        ) : (
          part
        )
      )}
    </>
  );
}
