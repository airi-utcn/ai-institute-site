import Link from "next/link";
import { FaUser } from "react-icons/fa";

/**
 * Byline used by article catalog cards, spotlight and article detail pages.
 */
export default function ArticleAuthor({
  author,
  authorLabel = "By",
  textClassName = "",
}) {
  if (!author?.name) return null;

  const content = (
    <span className={`inline-flex items-center gap-1.5 ${textClassName}`.trim()}>
      <FaUser className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>
        {authorLabel} <span className="font-semibold">{author.name}</span>
        {author.title ? <span className="font-normal"> · {author.title}</span> : null}
      </span>
    </span>
  );

  if (!author.slug) return content;

  return (
    <Link
      href={`/people/${encodeURIComponent(author.slug)}`}
      className="inline-flex min-h-6 items-center py-0.5 transition-colors hover:text-current"
    >
      {content}
    </Link>
  );
}
