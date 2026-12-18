export const SITE_ORIGIN = 'https://airi.utcluj.ro';
export const SITE_NAME = 'AIRi @ UTCN';
export const DEFAULT_OG_IMAGE = {
  url: '/homepage/hero5-og.jpg',
  width: 1200,
  height: 630,
  alt: 'AIRi @ UTCN – Artificial Intelligence Research Institute at UTCN',
};

export const RSS_ALTERNATE = {
  'application/rss+xml': '/rss.xml',
};

export function openGraphLocale(locale) {
  const value = String(locale || 'en').toLowerCase();
  if (value === 'ro') return 'ro_RO';
  if (value === 'en') return 'en_US';
  return `${value}_${value.toUpperCase()}`;
}

/**
 * Build page-level metadata with its own Open Graph and Twitter tags.
 *
 * Next.js replaces `openGraph`/`twitter` wholesale when a page defines them,
 * so list pages that only set title/description otherwise inherit the
 * homepage's social title, URL, and image.
 */
export function pageMetadata({
  title,
  description,
  path,
  image,
  imageAlt,
  type = 'website',
  locale = 'en',
  robots,
  ...rest
}) {
  const url = path ? new URL(path, SITE_ORIGIN).href : SITE_ORIGIN;
  const images = image
    ? [{ url: image, alt: imageAlt || (typeof title === 'string' ? title : undefined) }]
    : [DEFAULT_OG_IMAGE];

  return {
    title,
    ...(description ? { description } : {}),
    ...(path ? { alternates: canonical(path) } : {}),
    ...(robots ? { robots } : {}),
    ...rest,
    openGraph: {
      type,
      url,
      title,
      ...(description ? { description } : {}),
      siteName: SITE_NAME,
      locale: openGraphLocale(locale),
      images,
    },
    twitter: {
      card: 'summary_large_image',
      title,
      ...(description ? { description } : {}),
      images,
    },
  };
}

/**
 * Build page-level alternates without dropping the site-wide RSS link.
 * Next replaces the whole `alternates` object when a page defines it.
 */
export function canonical(path) {
  return {
    canonical: path,
    types: RSS_ALTERNATE,
  };
}

export function socialMetadata(url, { title, description, image, imageAlt, type }, parent) {
  const images = image ? [{ url: image, alt: imageAlt || title }] : null;

  return {
    openGraph: {
      type,
      url,
      title,
      description,
      siteName: parent.openGraph?.siteName,
      locale: parent.openGraph?.locale,
      images: images ?? parent.openGraph?.images,
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: images ?? parent.twitter?.images,
    },
  };
}
