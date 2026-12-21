import Link from "next/link";

/**
 * A link whose `::after` pseudo-element stretches over the nearest positioned
 * ancestor, turning a whole card into one click target while keeping the
 * accessible name anchored to the link text (usually the card title).
 *
 * Parent cards should be `relative` and add a `focus-within` ring so focus
 * traces the whole card. The link suppresses its own outline to avoid a
 * doubled focus indicator.
 */
export function StretchedLink({
  href,
  children,
  className = "",
  ariaLabel,
  ...props
}) {
  const hrefString = String(href || "");
  const isExternal = /^https?:\/\//i.test(hrefString);
  const isNativeAnchor = isExternal || hrefString.startsWith("#");
  const linkClasses = `after:absolute after:inset-0 after:z-10 after:content-[''] focus-visible:outline-none ${className}`.trim();

  if (isNativeAnchor) {
    return (
      <a
        href={href}
        aria-label={ariaLabel}
        className={linkClasses}
        target={isExternal ? (props.target ?? "_blank") : undefined}
        rel={isExternal ? (props.rel ?? "noopener noreferrer") : undefined}
        {...props}
      >
        {children}
      </a>
    );
  }

  return (
    <Link href={href} aria-label={ariaLabel} className={linkClasses} {...props}>
      {children}
    </Link>
  );
}

/**
 * An invisible absolute link covering its `relative` parent. Useful when the
 * card already has text content and no natural title link.
 */
export function CardOverlayLink({ href, ariaLabel, className = "", ...props }) {
  const hrefString = String(href || "");
  const isExternal = /^https?:\/\//i.test(hrefString);
  const overlayClasses = `absolute inset-0 z-10 rounded-[inherit] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500 dark:focus-visible:ring-primary-400 ${className}`.trim();

  if (isExternal) {
    return (
      <a
        href={href}
        aria-label={ariaLabel}
        className={overlayClasses}
        target={props.target ?? "_blank"}
        rel={props.rel ?? "noopener noreferrer"}
        {...props}
      />
    );
  }

  return (
    <Link href={href} aria-label={ariaLabel} className={overlayClasses} {...props} />
  );
}

export default StretchedLink;
