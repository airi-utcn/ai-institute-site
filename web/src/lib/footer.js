const DEFAULT_EMAIL = "AIRI@campus.utcluj.ro";
const DEFAULT_MAP_URL = "https://www.google.com/maps/dir//Laboratoarele+UTC-N+Strada+Observatorului+2+Cluj-Napoca+400347";
const DEFAULT_EUT_URL = "https://www.univ-tech.eu/";
const DEFAULT_EERTIS_URL = "https://eertis.eu/errf-2600-000l-5098";

const DEFAULT_SOCIAL_LINKS = [
  { platform: "LinkedIn", label: "LinkedIn", href: "https://www.linkedin.com/company/109110973/" },
  { platform: "Flickr", label: "Flickr", href: "https://www.flickr.com/photos/203870795@N08/albums/" },
  { platform: "YouTube", label: "YouTube", href: "https://www.youtube.com/@AIRiAIInstitute" },
  { platform: "GitHub", label: "GitHub", href: "https://github.com/airi-utcn" },
  { platform: "Hugging Face", label: "Hugging Face", href: "https://huggingface.co/airi-utcn" },
  {
    platform: "Microsoft Teams",
    label: "Teams",
    href: "https://teams.microsoft.com/l/team/19%3Aszfgc22nAXHGONImN0qiCl6KXYy5SgcUt36u-nw0uq81%40thread.tacv2/conversations?groupId=ce932cfd-0971-42ca-a27d-bf21074712b9&tenantId=a6eb79fa-c4a9-4cce-818d-b85274d15305",
  },
];

// Platforms an editor can pick in Strapi without a default site link.
const EXTRA_SOCIAL_PLATFORMS = [
  "WhatsApp",
  "Instagram",
  "Facebook",
  "X",
  "Bluesky",
  "Mastodon",
  "Threads",
  "Telegram",
  "Discord",
  "ResearchGate",
  "ORCID",
  "Google Scholar",
  "RSS",
];

const KNOWN_SOCIAL_PLATFORMS = new Set([
  ...DEFAULT_SOCIAL_LINKS.map(({ platform }) => platform),
  ...EXTRA_SOCIAL_PLATFORMS,
]);

const text = (value) => typeof value === "string" ? value.trim() : "";

function readUrl(value, allowInternal = false) {
  const href = text(value);
  if (!href || /[\s\\]/.test(href)) return null;
  if (allowInternal && href.startsWith("/") && !href.startsWith("//")) {
    return { href, external: false };
  }
  if (!/^https?:\/\//i.test(href)) return null;

  try {
    const url = new URL(href);
    if (url.username || url.password) return null;
    return { href, external: true, hostname: url.hostname };
  } catch {
    return null;
  }
}

function readQuickLink(link) {
  const url = readUrl(link?.url, true);
  const label = text(link?.label);
  if (!url || !label) return null;
  return { id: link.id, href: url.href, label, external: url.external };
}

function readSocialLink(link) {
  const url = readUrl(link?.url);
  if (!url) return null;

  const platform = KNOWN_SOCIAL_PLATFORMS.has(link.platform) ? link.platform : "Other";
  return {
    id: link.id,
    href: url.href,
    label: text(link.label) || (platform === "Other" ? url.hostname : platform),
    platform,
  };
}

function resolveLinks(items, hidden, fallback, readLink) {
  if (hidden === true) return [];
  const links = Array.isArray(items) ? items.map(readLink).filter(Boolean) : [];
  return links.length ? links : fallback;
}

export function resolveFooterLinks(footer = {}) {
  const fallbackQuickLinks = [
    { href: "/research/projects", label: footer.quickLinkProjects || "Projects" },
    { href: "/about/sitemap", label: footer.quickLinkSitemap || "Sitemap" },
    { href: "/about/calendar", label: footer.roomsLabel || footer.quickLinkRooms || "Calendar" },
    {
      href: "https://didatec-my.sharepoint.com/:f:/g/personal/airi_campus_utcluj_ro/IgBfIIZeG9p5SJ_Pde6NBWT5AU_tSajIkfRPaloVwavKIJ4",
      label: footer.quickLinkDissemination || "Dissemination Materials",
      external: true,
    },
    { href: "/contact", label: footer.quickLinkContactUs || "Contact Us" },
  ];
  const email = text(footer.contactEmail);
  const contactEmail = /^[^\s@?#,;]+@[^\s@?#,;]+$/.test(email) ? email : DEFAULT_EMAIL;

  return {
    quickLinks: resolveLinks(footer.quickLinks, footer.hideQuickLinks, fallbackQuickLinks, readQuickLink),
    socialLinks: resolveLinks(footer.socialLinks, footer.hideSocialLinks, DEFAULT_SOCIAL_LINKS, readSocialLink),
    contactEmail,
    contactEmailHref: `mailto:${encodeURIComponent(contactEmail).replace("%40", "@")}`,
    mapUrl: readUrl(footer.mapUrl)?.href || DEFAULT_MAP_URL,
    eutUrl: readUrl(footer.eutUrl)?.href || DEFAULT_EUT_URL,
    eertisUrl: readUrl(footer.eertisUrl)?.href || DEFAULT_EERTIS_URL,
  };
}
