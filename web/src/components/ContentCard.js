"use client";

import { motion } from "framer-motion";
import SmartMediaImage from "@/components/shared/SmartMediaImage";
import { StretchedLink } from "@/components/shared/StretchedLink";
import { gridSizes } from "@/lib/media";

/**
 * Reusable content card component for consistent card styling. When `href` is
 * provided the card title is the stretched link, so the whole card is
 * clickable and its accessible name is the title rather than a generic CTA.
 */
export default function ContentCard({
  title,
  headingAs: Heading = "h2",
  description,
  href,
  image,
  imageSrcSet,
  imageAlt,
  focalPoint = null,
  badge,
  badgeVariant = "gray",
  animate = false,
  animationVariants,
  children,
  className = "",
}) {
  const badgeClass = {
    primary: "badge-primary",
    accent: "badge-accent",
    gray: "badge-gray",
  }[badgeVariant] || "badge-gray";

  const cardClasses = href
    ? `card-interactive relative ${className}`
    : `card ${className}`;

  const cardContent = (
    <>
      {image && (
        <SmartMediaImage
          src={image}
          srcSet={imageSrcSet}
          sizes={gridSizes({ columns: 3 })}
          alt={imageAlt || title}
          focalPoint={focalPoint}
          aspectRatio="aspect-video"
          className="rounded-t-2xl"
          loading="lazy"
        />
      )}
      <div className="p-5 sm:p-6">
        {badge && (
          <span className={`${badgeClass} mb-3`}>{badge}</span>
        )}
        {title && (
          <Heading className="heading-3 mb-2">
            {href ? (
              <StretchedLink href={href} className="rounded-sm">
                {title}
              </StretchedLink>
            ) : (
              title
            )}
          </Heading>
        )}
        {description && (
          <p className="text-muted text-sm line-clamp-3">{description}</p>
        )}
        {children}
      </div>
    </>
  );

  const interactiveClasses = href
    ? "relative focus-within:ring-2 focus-within:ring-primary-500 focus-within:ring-offset-2 dark:focus-within:ring-offset-gray-950"
    : "";

  if (href) {
    const linkCard = (
      <article className={`${cardClasses} ${interactiveClasses}`.trim()}>
        {cardContent}
      </article>
    );

    if (animate && animationVariants) {
      return (
        <motion.div variants={animationVariants}>
          {linkCard}
        </motion.div>
      );
    }

    return linkCard;
  }

  if (animate && animationVariants) {
    return (
      <motion.article className={cardClasses} variants={animationVariants}>
        {cardContent}
      </motion.article>
    );
  }

  return (
    <article className={cardClasses}>
      {cardContent}
    </article>
  );
}
