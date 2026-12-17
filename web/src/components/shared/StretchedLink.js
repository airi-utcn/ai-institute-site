import Link from "next/link";

/**
 * A link whose `::after` pseudo-element stretches over the nearest positioned
 * ancestor, turning a whole card into one click target while keeping the
 * accessible name anchored to the link text (or `ariaLabel`).
 *
 * Parent cards should be `relative` and can add `focus-within:ring-2` if the
 * focus ring should trace the whole card.
 */
export function StretchedLink({
  href,
  children,
  className = "",
  ariaLabel,
  ...props
}) {
  return (
    <Link
      href={href}
      aria-label={ariaLabel}
      className={`after:absolute after:inset-0 after:z-10 after:content-[''] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-2 dark:focus-visible:ring-primary-400 ${className}`.trim()}
      {...props}
    >
      {children}
    </Link>
  );
}

/**
 * An invisible absolute link covering its `relative` parent. Useful when the
 * card already has text content and no natural title link.
 */
export function CardOverlayLink({ href, ariaLabel, className = "", ...props }) {
  return (
    <Link
      href={href}
      aria-label={ariaLabel}
      className={`absolute inset-0 z-10 rounded-[inherit] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500 dark:focus-visible:ring-primary-400 ${className}`.trim()}
      {...props}
    />
  );
}

export default StretchedLink;
