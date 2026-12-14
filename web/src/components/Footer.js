"use client";

import Image from "next/image";
import Link from "next/link";
import LogoLight from "../../public/media/Logos/LogoLight.svg";
import LogoDark from "../../public/media/Logos/LogoDark.svg";
import EUT_Logo from '../../public/media/Logos/EUT_Logo.png';
import { useTheme } from "@/components/ThemeProvider";
import { useGlobalData } from "@/context/LocaleContext";
import { resolveFooterLinks } from "@/lib/footer";
import {
  FaLink,
  FaLinkedin,
  FaFlickr,
  FaYoutube,
  FaGithub,
  FaMicrosoft,
  FaWhatsapp,
  FaInstagram,
  FaFacebook,
  FaMastodon,
  FaTelegram,
  FaDiscord,
  FaResearchgate,
  FaOrcid,
  FaRss,
} from "react-icons/fa";
import { SiHuggingface, SiX, SiBluesky, SiThreads, SiGooglescholar } from "react-icons/si";

const SOCIAL_ICONS = {
  LinkedIn: FaLinkedin,
  Flickr: FaFlickr,
  YouTube: FaYoutube,
  GitHub: FaGithub,
  "Hugging Face": SiHuggingface,
  "Microsoft Teams": FaMicrosoft,
  WhatsApp: FaWhatsapp,
  Instagram: FaInstagram,
  Facebook: FaFacebook,
  X: SiX,
  Bluesky: SiBluesky,
  Mastodon: FaMastodon,
  Threads: SiThreads,
  Telegram: FaTelegram,
  Discord: FaDiscord,
  ResearchGate: FaResearchgate,
  ORCID: FaOrcid,
  "Google Scholar": SiGooglescholar,
  RSS: FaRss,
  Other: FaLink,
};

export default function Footer({ footerData: customFooterData }) {
  const { isDark } = useTheme();
  const globalData = useGlobalData();
  const footer = customFooterData || globalData?.footer || {};
  const { quickLinks, socialLinks, contactEmail, contactEmailHref, mapUrl, eutUrl, eertisUrl } = resolveFooterLinks(footer);

  const copyrightText = (footer.copyright || '© {year} Artificial Intelligence Research Institute. All rights reserved.')
    .replace('{year}', new Date().getFullYear());

  return (
    <footer className="bg-white dark:bg-gray-950 border-t border-gray-200 dark:border-gray-800 mt-auto">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className={`grid grid-cols-1 ${quickLinks.length ? "md:grid-cols-3" : "md:grid-cols-2"} gap-10 text-center`}>
          {/* Logo & Social */}
          <div className="flex flex-col items-center gap-6">
            <Link href="/" prefetch={false} aria-label="Home">
              <Image
                src={isDark ? LogoDark : LogoLight}
                alt="AI Institute Logo"
                width={140}
                height={140}
                priority
              />
            </Link>

            <a
              href={eutUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="EUT+"
            >
              <Image
                src={EUT_Logo}
                alt="EUT+ Logo"
                width={140}
                height={140}
                priority
              />
            </a>

            {socialLinks.length > 0 && (
              <ul className="flex flex-wrap justify-center gap-3">
                {socialLinks.map((link) => {
                  const Icon = SOCIAL_ICONS[link.platform] || FaLink;
                  return (
                    <li key={link.id ?? link.href}>
                      <a
                        href={link.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-10 h-10 rounded-lg bg-gray-100 dark:bg-gray-800 flex items-center justify-center text-primary-600 dark:text-primary-400 hover:bg-primary-100 dark:hover:bg-primary-900/40 transition-colors"
                        aria-label={link.label}
                      >
                        <Icon aria-hidden="true" className="w-5 h-5" />
                      </a>
                    </li>
                  );
                })}
              </ul>
            )}

            <a
              href={eertisUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-10 items-center rounded-lg bg-gray-100 px-4 text-sm font-medium text-primary-600 transition-colors hover:bg-primary-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 dark:bg-gray-800 dark:text-primary-400 dark:hover:bg-primary-900/40 dark:focus-visible:outline-primary-400"
            >
              EERTIS
            </a>
          </div>

          {/* Contact Info */}
          <div className="flex flex-col items-center gap-4 text-center">
            <h3 className="font-semibold text-gray-900 dark:text-white">
              {footer.contactTitle || 'Contact'}
            </h3>
            <a
              href={mapUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-start gap-3 text-sm text-muted hover:text-primary-600 dark:hover:text-primary-400 transition-colors"
            >
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-5 h-5 flex-shrink-0 mt-0.5 text-primary-600 dark:text-primary-400">
                <path d="M12 2C8.134 2 5 5.134 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.866-3.134-7-7-7zm0 9.5A2.5 2.5 0 1 1 12 6a2.5 2.5 0 0 1 0 5.5z" />
              </svg>
              <span>
                {footer.addressLine1 || 'Strada Observatorului 2'}<br />
                {footer.addressLine2 || 'Cluj-Napoca 400347, Romania'}
              </span>
            </a>
            <a
              href={contactEmailHref}
              className="flex items-center gap-3 text-sm text-muted hover:text-primary-600 dark:hover:text-primary-400 transition-colors"
            >
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-5 h-5 text-primary-600 dark:text-primary-400">
                <path d="M20 4H4c-1.1 0-2 .9-2 2v12a2 2 0 0 0 2 2h16c1.1 0 2-.9 2-2V6a2 2 0 0 0-2-2zM4 8l8 5 8-5v2l-8 5-8-5V8z" />
              </svg>
              <span className="[overflow-wrap:anywhere]">{contactEmail}</span>
            </a>
          </div>

          {/* Quick Links */}
          {quickLinks.length > 0 && (
            <div className="flex min-w-0 flex-col items-center gap-4 text-center">
              <h3 className="font-semibold text-gray-900 dark:text-white">
                {footer.quickLinksTitle || 'Quick Links'}
              </h3>
              <ul className="space-y-2 text-center [overflow-wrap:anywhere]">
                {quickLinks.map((link) => (
                  <li key={link.id ?? link.href}>
                    <a
                      href={link.href}
                      target={link.external ? "_blank" : undefined}
                      rel={link.external ? "noopener noreferrer" : undefined}
                      className="text-sm text-muted hover:text-primary-600 dark:hover:text-primary-400 transition-colors"
                    >
                      {link.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>

      {/* Copyright */}
      <div className="border-t border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-900">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-4 text-center">
          <p className="text-sm text-muted">
            {copyrightText}
          </p>
        </div>
      </div>
    </footer>
  );
}
