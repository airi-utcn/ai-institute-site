/**
 * Single source of truth for the public site origin and site-wide metadata
 * defaults. Safe to import from both server and client code.
 */
export const SITE_ORIGIN = "https://airi.utcluj.ro";
export const SITE_NAME = "AIRi @ UTCN";

export const DEFAULT_OG_IMAGE = {
  url: "/homepage/hero5-og.jpg",
  width: 1200,
  height: 630,
  alt: "AIRi @ UTCN – Artificial Intelligence Research Institute at UTCN",
};

export const RSS_ALTERNATE = {
  "application/rss+xml": "/rss.xml",
};
