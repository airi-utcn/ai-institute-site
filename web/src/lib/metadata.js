export const SITE_ORIGIN = 'https://airi.utcluj.ro';

export const RSS_ALTERNATE = {
  'application/rss+xml': '/rss.xml',
};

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
