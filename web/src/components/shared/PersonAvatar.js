"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Person avatar with initials fallback.
 *
 * The default `alt=""` is intentional: in almost every usage the person's name
 * is rendered right next to the avatar, so announcing it again would repeat
 * the name to screen-reader users. Pass `alt` explicitly when the avatar
 * stands alone.
 */

export function getPersonInitials(name = "") {
  return String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase())
    .slice(0, 2)
    .join("");
}

export default function PersonAvatar({
  person,
  src,
  srcSet,
  name,
  alt = "",
  size = null,
  sizes,
  className = "",
  imgClassName = "",
  initialsClassName = "",
  loading = "lazy",
  priority = false,
  decoding = "async",
  fallbackImage = null,
  width,
  height,
  ...props
}) {
  const displayName = name || person?.name || "";
  const imageSrc =
    src ||
    person?.image ||
    (typeof person?.portrait === "string" ? person.portrait : person?.portrait?.url) ||
    fallbackImage ||
    "";
  const imageSrcSet =
    srcSet ||
    person?.imageSrcSet ||
    person?.portrait?.srcSet ||
    undefined;
  const initials = getPersonInitials(displayName) || "?";
  const imageKey = `${imageSrc}|${imageSrcSet || ""}`;
  const [failedImageKey, setFailedImageKey] = useState(null);
  const imgRef = useRef(null);
  const showImage = Boolean(imageSrc) && failedImageKey !== imageKey;

  // If an image already failed before hydration attached onError, catch it on
  // mount so the initials fallback still appears.
  useEffect(() => {
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth === 0) {
      setFailedImageKey(imageKey);
    }
  }, [imageKey]);

  const style = size ? { width: size, height: size } : undefined;

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden ${className}`.trim()}
      style={style}
      aria-hidden={alt ? undefined : true}
    >
      {showImage ? (
        <img
          ref={imgRef}
          src={imageSrc}
          srcSet={imageSrcSet}
          sizes={sizes || (size ? `${size}px` : undefined)}
          alt={alt}
          width={width ?? (size || undefined)}
          height={height ?? (size || undefined)}
          loading={priority ? "eager" : loading}
          fetchPriority={priority ? "high" : undefined}
          decoding={decoding}
          onError={() => setFailedImageKey(imageKey)}
          className={`h-full w-full object-cover ${imgClassName}`.trim()}
          {...props}
        />
      ) : (
        <span
          aria-hidden="true"
          className={`flex h-full w-full items-center justify-center bg-gradient-to-br from-primary-500 to-primary-700 text-white font-bold dark:from-primary-600 dark:to-accent-500 ${initialsClassName}`.trim()}
        >
          {initials}
        </span>
      )}
    </span>
  );
}
