"use client";

import { useState, useRef, useEffect, useId, useMemo } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from 'next/link';
import Image from 'next/image';
import { FaBars, FaTimes, FaSearch, FaRss, FaSignOutAlt } from 'react-icons/fa';
import EUT_Logo from '../../public/media/Logos/EUT_WideLogo.png';
import LanguageSwitcher from "./LanguageSwitcher";
import ThemeLogo from "./ThemeLogo";
import { useGlobalData } from "@/context/LocaleContext";
import {
  fetchSessionStatus,
  performClientSignOut,
  subscribeToAuthSync,
} from "@/lib/auth/clientSignOut";

import {
  matchesAllTerms,
  parseSearchTerms,
  scoreItem,
} from "@/lib/searchText";

const getBasePath = () => {
  if (typeof window === 'undefined') return '';
  const fromNext = window.__NEXT_DATA__?.assetPrefix;
  if (fromNext) return fromNext;
  const firstSegment = window.location.pathname.split('/')[1] || '';
  if (/staging/i.test(firstSegment)) return `/${firstSegment}`;
  return '';
};

const isExternalRoute = (route) => /^https?:\/\//i.test(route || '');

function SearchSuggestions({ id, suggestions, onSelect, activeIndex = -1, onActiveIndexChange }) {
  if (!suggestions?.length) {
    return (
      <div
        id={id}
        role="status"
        className="absolute z-50 mt-2 w-full overflow-hidden rounded-lg border border-gray-200 bg-white shadow-lg dark:border-gray-700 dark:bg-gray-900"
      >
        <div className="px-3 py-2 text-xs text-gray-500 dark:text-gray-400">No quick matches.</div>
      </div>
    );
  }

  return (
    <ul
      id={id}
      role="listbox"
      aria-label="Search suggestions"
      className="absolute z-50 mt-2 w-full overflow-hidden rounded-lg border border-gray-200 bg-white shadow-lg dark:border-gray-700 dark:bg-gray-900"
    >
      {suggestions.map((item, index) => (
        <li
          key={`${item.route}::${item.title}`}
          id={`${id}-option-${index}`}
          role="option"
          aria-selected={index === activeIndex}
          onMouseDown={(event) => event.preventDefault()}
          onMouseEnter={() => onActiveIndexChange?.(index)}
          onClick={() => onSelect(item)}
          className={`cursor-pointer border-b border-gray-100 px-3 py-2 text-left last:border-b-0 dark:border-gray-800 ${
            index === activeIndex
              ? 'bg-gray-100 dark:bg-gray-800'
              : 'hover:bg-gray-50 dark:hover:bg-gray-800'
          }`}
        >
          <p className="truncate text-sm font-medium text-gray-900 dark:text-gray-100">{item.title}</p>
          <p className="truncate text-xs text-gray-500 dark:text-gray-400">{item.route}</p>
        </li>
      ))}
    </ul>
  );
}

function DesktopDropdown({ link, open, setOpen, items, alignRight = false, active = false }) {
  const menuId = useId();
  const pathname = usePathname();
  const containerRef = useRef(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const pendingFocusRef = useRef(null);

  const isItemActive = (href) => {
    if (!pathname) return false;
    const base = href.split('#')[0];
    return pathname === base || pathname.startsWith(`${base}/`);
  };

  useEffect(() => {
    if (!open) return undefined;

    const handleClickOutside = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open, setOpen]);

  useEffect(() => {
    if (!open || !pendingFocusRef.current) return;
    const links = menuRef.current?.querySelectorAll("a[href]");
    if (!links?.length) return;
    const index = pendingFocusRef.current === "last" ? links.length - 1 : 0;
    pendingFocusRef.current = null;
    links[index]?.focus();
  }, [open]);

  const handleTriggerKeyDown = (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (open) {
        const links = menuRef.current?.querySelectorAll("a[href]");
        if (links?.length) {
          links[event.key === "ArrowDown" ? 0 : links.length - 1]?.focus();
        }
      } else {
        pendingFocusRef.current = event.key === "ArrowDown" ? "first" : "last";
        setOpen(true);
      }
    } else if (event.key === "Escape") {
      setOpen(false);
    }
  };

  const handleMenuKeyDown = (event, index) => {
    const links = Array.from(menuRef.current?.querySelectorAll("a[href]") || []);
    if (!links.length) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      links[(index + 1) % links.length]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      links[(index - 1 + links.length) % links.length]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      links[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      links[links.length - 1]?.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    }
  };

  const handleBlur = (event) => {
    if (!containerRef.current?.contains(event.relatedTarget)) {
      setOpen(false);
    }
  };

  return (
    <li
      ref={containerRef}
      className="relative"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onBlur={handleBlur}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={menuId}
        aria-current={active ? "page" : undefined}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={handleTriggerKeyDown}
        className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-sm font-medium hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
      >
        <span>{link.label}</span>
        <svg
          viewBox="0 0 20 20"
          className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`}
          fill="currentColor"
          aria-hidden="true"
        >
          <path
            fillRule="evenodd"
            d="M5.23 7.21a.75.75 0 011.06.02L10 10.94l3.71-3.71a.75.75 0 111.06 1.06l-4.24 4.24a.75.75 0 01-1.06 0L5.21 8.29a.75.75 0 01.02-1.08z"
            clipRule="evenodd"
          />
        </svg>
      </button>

      <div
        id={menuId}
        ref={menuRef}
        className={`absolute ${alignRight ? 'right-0' : 'left-0'} top-full z-50 ${open ? 'block' : 'hidden'} max-h-[70vh] overflow-auto min-w-56 pt-1`}
      >
        <div className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 shadow-lg overflow-hidden">
          <ul className="py-1">
            {items.map((item, index) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  onClick={() => setOpen(false)}
                  onKeyDown={(event) => handleMenuKeyDown(event, index)}
                  aria-current={isItemActive(item.href) ? 'page' : undefined}
                  className="block px-4 py-2.5 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 focus-visible:bg-gray-100 dark:focus-visible:bg-gray-800 transition-colors"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </li>
  );
}

export default function Navbar({ navbarData: customNavbarData }) {
  const [isOpen, setIsOpen] = useState(false);
  const [authUser, setAuthUser] = useState(null);
  const [signingOut, setSigningOut] = useState(false);
  const router = useRouter();

  const globalData = useGlobalData();
  const nav = customNavbarData || globalData?.navbar || {};

  const [researchOpen, setResearchOpen] = useState(false);
  const [newsOpen, setNewsOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);

  const [researchMobileOpen, setResearchMobileOpen] = useState(false);
  const [newsMobileOpen, setNewsMobileOpen] = useState(false);
  const [aboutMobileOpen, setAboutMobileOpen] = useState(false);

  const pathname = usePathname();
  const [searchExpanded, setSearchExpanded] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchIndex, setSearchIndex] = useState([]);
  const [activeSuggestionIndex, setActiveSuggestionIndex] = useState(-1);
  const searchInputRef = useRef(null);
  const desktopSearchRef = useRef(null);
  const mobileSearchRef = useRef(null);
  const mobileMenuRef = useRef(null);
  const menuToggleRef = useRef(null);
  const navRef = useRef(null);
  const wasMenuOpenRef = useRef(false);
  const desktopSuggestionsId = useId();
  const mobileSuggestionsId = useId();

  useEffect(() => {
    const controller = new AbortController();
    fetchSessionStatus(controller.signal).then((status) => {
      if (controller.signal.aborted || !status) return;
      setAuthUser(status.authenticated ? status.user : null);
    });
    return () => controller.abort();
  }, [pathname]);

  useEffect(() => {
    return subscribeToAuthSync({
      onSignedOut: () => {
        setAuthUser(null);
        setSigningOut(false);
      },
      onSignedIn: (nextUser) => {
        if (nextUser) {
          setAuthUser(nextUser);
        } else {
          fetchSessionStatus(undefined, { broadcastIfChanged: false }).then(
            (status) => {
              if (status) setAuthUser(status.authenticated ? status.user : null);
            }
          );
        }
      },
      onSessionChanged: (nextUser) => {
        if (nextUser) {
          setAuthUser(nextUser);
          router.refresh();
        } else {
          fetchSessionStatus(undefined, { broadcastIfChanged: false }).then(
            (status) => {
              if (status) setAuthUser(status.authenticated ? status.user : null);
              router.refresh();
            }
          );
        }
      },
    });
  }, [router]);

  const handleGlobalSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setAuthUser(null);
    setIsOpen(false);
    await performClientSignOut({ redirectTo: "/" });
  };

  const isNavActive = (href) => {
    if (!pathname) return false;
    if (href === '/') return pathname === '/';
    if (href === '/research') {
      return pathname.startsWith('/research') || pathname.startsWith('/resources');
    }
    if (href === '/news') {
      return pathname.startsWith('/news&events') || pathname.startsWith('/media');
    }
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  const navLinks = [
    { href: '/research', label: nav.navResearch || 'Research' },
    { href: '/engagement', label: nav.navEngagement || 'Engagement' },
    { href: '/people', label: nav.navPeople || 'People' },
    { href: '/news', label: nav.navNews || 'News' },
    { href: '/about', label: nav.navAbout || 'About' },
  ];

  const researchMenu = [
    { href: '/research/departments', label: nav.menuDepartments || 'Departments' },
    { href: '/research/themes', label: nav.menuThemes || 'Research Themes' },
    { href: '/research/projects', label: nav.menuProjects || 'Projects' },
    { href: '/research/laboratories', label: nav.menuLaboratories || 'Laboratories' },
    { href: '/research/results', label: 'AI Made at AIRi' },
    { href: '/research/publications', label: nav.menuPublications || 'Publications' },
    { href: '/resources', label: nav.menuResources || 'Resources' },
  ];

  const newsMenu = [
    { href: '/news&events/news', label: nav.menuNews || 'News' },
    { href: '/news&events/events', label: nav.menuEvents || 'Events' },
    { href: '/news&events/airi-talks', label: nav.menuPodcast || 'AIRi Talks' },
    { href: '/news&events/seminars', label: nav.menuSeminars || 'Seminars' },
    { href: '/news&events/open-project-calls', label: nav.menuCalls || 'Calls for Projects' },
    { href: '/news&events/awards', label: nav.menuAwards || 'Awards' },
    { href: '/news&events/careers', label: nav.menuCareers || 'Careers' },
    { href: '/media', label: nav.menuMedia || 'Media Gallery' },
  ];

  const aboutMenu = [
    { href: '/about#mission', label: nav.menuMission || 'Mission' },
    { href: '/about/leadership', label: nav.menuLeadership || 'Leadership' },
    { href: '/about/sitemap', label: nav.menuSitemap || 'Sitemap' },
    { href: '/search/knowledge-graph', label: nav.knowledgeGraphLabel || 'Knowledge Graph' },
    { href: '/about/reports', label: nav.menuReports || 'Reports' },
    { href: '/about/procedures-regulations', label: nav.menuRegulations || 'Regulations' },
    { href: '/about/guidelines', label: nav.menuGuidelines || 'Guidelines' },
    { href: '/about/virtual-tour', label: nav.menuTour || 'Virtual Tour' },
    { href: '/about/calendar', label: nav.menuRooms || 'Calendar' },
    { href: '/contact', label: nav.menuContact || 'Contact' },
  ];

  const desktopDropdowns = {
    '/research': { open: researchOpen, setOpen: setResearchOpen, items: researchMenu },
    '/news': { open: newsOpen, setOpen: setNewsOpen, items: newsMenu },
    '/about': { open: aboutOpen, setOpen: setAboutOpen, items: aboutMenu },
  };

  useEffect(() => {
    if (searchExpanded && searchInputRef.current) {
      searchInputRef.current.focus();
    }
  }, [searchExpanded]);

  useEffect(() => {
    const base = getBasePath();
    const url = `${base}/api/search-index`;
    const fallbackUrl = `${base}/search-index.json`;

    const loadIndex = async (targetUrl) => {
      const response = await fetch(targetUrl);
      if (!response.ok) return null;
      return response.json();
    };

    loadIndex(url)
      .then(async (data) => {
        if (Array.isArray(data)) return data;
        const fallback = await loadIndex(fallbackUrl);
        return Array.isArray(fallback) ? fallback : [];
      })
      .then((data) => setSearchIndex(data))
      .catch(() => setSearchIndex([]));
  }, []);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setIsOpen(false);
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      const firstFocusable = mobileMenuRef.current?.querySelector(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled])'
      );
      firstFocusable?.focus();
    } else if (wasMenuOpenRef.current) {
      menuToggleRef.current?.focus();
    }
    wasMenuOpenRef.current = isOpen;
  }, [isOpen]);

  useEffect(() => {
    const handlePointerDown = (event) => {
      const target = event.target;
      if (isOpen && navRef.current && !navRef.current.contains(target)) {
        setIsOpen(false);
      }
      if (desktopSearchRef.current?.contains(target)) return;
      if (mobileSearchRef.current?.contains(target)) return;
      setSearchExpanded(false);
    };

    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [isOpen]);

  useEffect(() => {
    setActiveSuggestionIndex(-1);
  }, [searchQuery]);

  const searchSuggestions = useMemo(() => {
    const terms = parseSearchTerms(searchQuery);
    if (!terms.length) return [];

    return searchIndex
      .filter((item) => matchesAllTerms(item, terms))
      .map((item) => ({ ...item, _score: scoreItem(item, terms) }))
      .sort((a, b) => b._score - a._score || a.title.localeCompare(b.title))
      .slice(0, 6);
  }, [searchIndex, searchQuery]);

  const finishSearchInteraction = () => {
    setSearchExpanded(false);
    setSearchQuery('');
    setIsOpen(false);
  };

  const navigateToSearchTarget = (item) => {
    if (!item?.route) return;
    finishSearchInteraction();
    if (isExternalRoute(item.route)) {
      window.open(item.route, '_blank', 'noopener,noreferrer');
      return;
    }
    router.push(item.route);
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      router.push(`/search?q=${encodeURIComponent(searchQuery.trim())}`);
      finishSearchInteraction();
    }
  };

  const handleSearchKeyDown = (e) => {
    if (e.key === "Escape") {
      finishSearchInteraction();
      return;
    }
    if (!searchQuery.trim()) return;
    if (e.key === "ArrowDown") {
      if (!searchSuggestions.length) return;
      e.preventDefault();
      setActiveSuggestionIndex((current) => (current + 1) % searchSuggestions.length);
    } else if (e.key === "ArrowUp") {
      if (!searchSuggestions.length) return;
      e.preventDefault();
      setActiveSuggestionIndex((current) =>
        current <= 0 ? searchSuggestions.length - 1 : current - 1
      );
    } else if (e.key === "Enter" && activeSuggestionIndex >= 0) {
      const selected = searchSuggestions[activeSuggestionIndex];
      if (selected) {
        e.preventDefault();
        navigateToSearchTarget(selected);
      }
    }
  };

  const Arrow = ({ open }) => (
    <svg
      viewBox="0 0 20 20"
      className={`h-5 w-5 transition-transform ${open ? 'rotate-180' : ''}`}
      fill="currentColor"
      aria-hidden
    >
      <path
        fillRule="evenodd"
        d="M5.23 7.21a.75.75 0 011.06.02L10 10.94l3.71-3.71a.75.75 0 111.06 1.06l-4.24 4.24a.75.75 0 01-1.06 0L5.21 8.29a.75.75 0 01.02-1.08z"
        clipRule="evenodd"
      />
    </svg>
  );

  const MobileAccordion = ({ title, open, setOpen, items }) => {
    const panelId = `${title.toLowerCase().replace(/\s+/g, '-')}-mobile-panel`;

    return (
      <li className="px-4 py-1">
        <button
          type="button"
          className="w-full flex items-center justify-between rounded-lg border border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-900 px-4 py-3 text-sm font-medium transition-colors hover:bg-gray-100 dark:hover:bg-gray-800"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls={panelId}
        >
          <span>{title}</span>
          <Arrow open={open} />
        </button>

        <div
          id={panelId}
          aria-hidden={!open}
          className={`overflow-hidden transition-[max-height,opacity,visibility] duration-300 ${
            open ? 'visible max-h-[1000px] opacity-100' : 'invisible max-h-0 opacity-0'
          }`}
        >
          <ul className="mt-1 rounded-lg border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 divide-y divide-gray-100 dark:divide-gray-800 overflow-hidden">
            {items.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={isNavActive(item.href) ? 'page' : undefined}
                  className="block px-4 py-3 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
                  onClick={() => {
                    setIsOpen(false);
                    setOpen(false);
                  }}
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </li>
    );
  };

  return (
    <nav
      ref={navRef}
      className="sticky top-0 z-40 bg-white/95 dark:bg-gray-950/95 backdrop-blur-sm text-gray-900 dark:text-gray-100 border-b border-gray-200 dark:border-gray-800"
      role="navigation"
      aria-label="Main navigation"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 flex justify-between items-center gap-2 h-16">
        <div className="flex min-w-0 md:shrink-0 items-center gap-2 sm:gap-3 lg:gap-3 xl:gap-4">
          <Link href="/" aria-label="Home" className="flex shrink min-w-0 items-center">
            <ThemeLogo
              alt="AIRI Logo"
              width={144}
              height={40}
              eager
              className="h-auto w-28 sm:w-36 object-contain md:h-7 md:w-24 lg:h-9 lg:w-32 xl:h-10 xl:w-36"
            />
          </Link>
          <Link href="https://www.univ-tech.eu/" aria-label="EUT+" className="flex shrink min-w-0 items-center">
            <Image
              src={EUT_Logo}
              alt="EUT+ Logo"
              width={130}
              height={26}
              loading="eager"
              className="h-6 w-auto sm:h-7 md:h-6 lg:h-7 xl:h-8 object-contain"
            />
          </Link>
        </div>

        <button
          ref={menuToggleRef}
          type="button"
          className="md:hidden shrink-0 p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
          onClick={() => setIsOpen(!isOpen)}
          aria-label={isOpen ? "Close menu" : "Open menu"}
          aria-expanded={isOpen}
          aria-controls="mobile-navigation-menu"
        >
          {isOpen ? <FaTimes className="w-5 h-5" aria-hidden="true" /> : <FaBars className="w-5 h-5" aria-hidden="true" />}
        </button>

        <ul className="hidden md:flex items-center gap-1">
          {navLinks.map((link) => {
            const dd = desktopDropdowns[link.href];
            if (dd) {
              return (
                <DesktopDropdown
                  key={link.href}
                  link={link}
                  open={dd.open}
                  setOpen={dd.setOpen}
                  items={dd.items}
                  alignRight={link.href === '/about'}
                  active={isNavActive(link.href)}
                />
              );
            }
            return (
              <li key={link.href}>
                <Link
                  href={link.href}
                  aria-current={isNavActive(link.href) ? 'page' : undefined}
                  className="px-3 py-2 rounded-lg text-sm font-medium hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                >
                  {link.label}
                </Link>
              </li>
            );
          })}

          {/* Search bar / icon */}
          <li className="relative flex items-center ml-2" ref={desktopSearchRef}>
            <div className={`flex items-center transition-all duration-300 ${searchExpanded ? 'w-64' : 'w-auto'}`}>
              {searchExpanded ? (
                <form role="search" aria-label="Site search" onSubmit={handleSearchSubmit} className="flex items-center w-full">
                  <div className="relative flex-1">
                    <input
                      ref={searchInputRef}
                      type="text"
                      role="combobox"
                      aria-label="Search pages"
                      aria-autocomplete="list"
                      aria-expanded={Boolean(searchQuery.trim())}
                      aria-controls={desktopSuggestionsId}
                      aria-activedescendant={
                        activeSuggestionIndex >= 0
                          ? `${desktopSuggestionsId}-option-${activeSuggestionIndex}`
                          : undefined
                      }
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      onKeyDown={handleSearchKeyDown}
                      placeholder={nav.searchPlaceholder || 'Type to search pages…'}
                      className="w-full pl-3 pr-8 py-1.5 text-sm border border-gray-300 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    />
                    <button
                      type="button"
                      onClick={() => { setSearchExpanded(false); setSearchQuery(""); }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
                      aria-label="Close search"
                    >
                      <FaTimes className="w-3.5 h-3.5" />
                    </button>
                    {searchQuery.trim() ? (
                      <SearchSuggestions
                        id={desktopSuggestionsId}
                        suggestions={searchSuggestions}
                        activeIndex={activeSuggestionIndex}
                        onActiveIndexChange={setActiveSuggestionIndex}
                        onSelect={navigateToSearchTarget}
                      />
                    ) : null}
                  </div>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setSearchExpanded(true)}
                  className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                  aria-label="Open search"
                >
                  <FaSearch className="w-4 h-4" />
                </button>
              )}
            </div>
          </li>

          {/* RSS Feed */}
          <li>
            <Link
              href="/rss.xml"
              prefetch={false}
              aria-label="RSS Feed"
              title="Subscribe to RSS Feed"
              className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors inline-flex items-center text-gray-600 hover:text-orange-500 dark:text-gray-400 dark:hover:text-orange-400"
            >
              <FaRss className="w-4 h-4" />
            </Link>
          </li>

          {/* Desktop Language Switcher (compact) */}
          <li className="ml-2">
            <LanguageSwitcher compact />
          </li>

          {/* Site-Wide Institutional Session Indicator & Sign Out */}
          {authUser && (
            <li className="ml-2 flex shrink-0 items-center">
              <div className="inline-flex shrink-0 items-center gap-2 rounded-full border border-primary-200 bg-primary-50/80 pl-1.5 pr-1.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-800/90">
                {authUser.avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={authUser.avatarUrl}
                    alt={authUser.name}
                    className="h-6 w-6 shrink-0 rounded-full object-cover bg-white dark:bg-slate-700 ring-1 ring-primary-400/50"
                  />
                ) : (
                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary-600 text-[10px] font-bold text-white">
                    {(authUser.name || "R").slice(0, 1).toUpperCase()}
                  </span>
                )}
                <span
                  className="whitespace-nowrap font-bold text-gray-900 dark:text-gray-100"
                  title={`${authUser.name}${authUser.email ? ` (${authUser.email})` : ""}`}
                >
                  {authUser.name}
                </span>
                <button
                  type="button"
                  disabled={signingOut}
                  onClick={handleGlobalSignOut}
                  title="Sign out across the entire site"
                  aria-label="Sign out across the entire site"
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-rose-300/75 bg-rose-500 px-2.5 py-1 text-[11.5px] font-extrabold text-white shadow-sm transition-all duration-150 hover:border-rose-200 hover:bg-rose-400 focus:outline-none focus:ring-2 focus:ring-rose-300 disabled:opacity-50 dark:border-rose-300/55 dark:bg-rose-500 dark:text-white dark:hover:border-rose-200 dark:hover:bg-rose-400"
                >
                  <FaSignOutAlt className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>{signingOut ? "Signing out…" : "Sign out"}</span>
                </button>
              </div>
            </li>
          )}
        </ul>
      </div>

      {isOpen && (
        <ul
          id="mobile-navigation-menu"
          ref={mobileMenuRef}
          className="md:hidden flex max-h-[calc(100vh-4rem)] flex-col overflow-y-auto border-t border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 py-2"
        >
          {/* Site-Wide Signed-In Session Card on Phone */}
          {authUser && (
            <li className="px-4 py-2 mb-1">
              <div className="flex items-center justify-between gap-3 rounded-xl border border-primary-200 bg-primary-50/80 p-3 dark:border-slate-700 dark:bg-slate-900">
                <div className="flex min-w-0 items-center gap-2.5">
                  {authUser.avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={authUser.avatarUrl}
                      alt={authUser.name}
                      className="h-9 w-9 shrink-0 rounded-full object-cover bg-white dark:bg-slate-700 ring-2 ring-primary-500/50"
                    />
                  ) : (
                    <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-600 text-xs font-bold text-white">
                      {(authUser.name || "R").slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-gray-900 dark:text-white">
                      {authUser.name}
                    </p>
                    {authUser.email && (
                      <p className="truncate text-xs text-gray-500 dark:text-gray-400">
                        {authUser.email}
                      </p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={signingOut}
                  onClick={handleGlobalSignOut}
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-rose-300/75 bg-rose-500 px-3 py-2 text-xs font-extrabold text-white shadow-sm transition-colors hover:border-rose-200 hover:bg-rose-400 focus:outline-none focus:ring-2 focus:ring-rose-300 disabled:opacity-50 dark:border-rose-300/55 dark:bg-rose-500 dark:text-white dark:hover:border-rose-200 dark:hover:bg-rose-400"
                >
                  <FaSignOutAlt className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{signingOut ? "Signing out…" : "Sign out"}</span>
                </button>
              </div>
            </li>
          )}

          {/* Mobile search bar */}
          <li className="px-4 py-2 mb-2" ref={mobileSearchRef}>
            <form role="search" aria-label="Site search" onSubmit={handleSearchSubmit} className="flex items-center gap-2">
              <div className="relative flex-1">
                <FaSearch className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" aria-hidden="true" />
                <input
                  type="text"
                  role="combobox"
                  aria-label="Search pages"
                  aria-autocomplete="list"
                  aria-expanded={Boolean(searchQuery.trim())}
                  aria-controls={mobileSuggestionsId}
                  aria-activedescendant={
                    activeSuggestionIndex >= 0
                      ? `${mobileSuggestionsId}-option-${activeSuggestionIndex}`
                      : undefined
                  }
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={handleSearchKeyDown}
                  placeholder={nav.searchMobilePlaceholder || 'Search…'}
                  className="w-full pl-10 pr-4 py-2.5 text-sm border border-gray-300 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
                {searchQuery.trim() ? (
                  <SearchSuggestions
                    id={mobileSuggestionsId}
                    suggestions={searchSuggestions}
                    activeIndex={activeSuggestionIndex}
                    onActiveIndexChange={setActiveSuggestionIndex}
                    onSelect={navigateToSearchTarget}
                  />
                ) : null}
              </div>
              <button
                type="submit"
                className="px-4 py-2.5 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 transition-colors"
              >
                {nav.searchButton || 'Search'}
              </button>
            </form>
            <div className="flex gap-2 mt-2 text-xs">
              <Link
                href="/search/chatbot"
                className="text-blue-600 dark:text-blue-400 hover:underline"
                onClick={() => setIsOpen(false)}
              >
                {nav.chatbotLabel || 'Chatbot'}
              </Link>
              <span className="text-gray-400">|</span>
              <Link
                href="/search/knowledge-graph"
                className="text-blue-600 dark:text-blue-400 hover:underline"
                onClick={() => setIsOpen(false)}
              >
                {nav.knowledgeGraphLabel || 'Knowledge Graph'}
              </Link>
            </div>
          </li>

          {/* Mobile Language Switcher */}
          <li className="px-4 py-2 mb-2">
            <div className="w-full">
              <LanguageSwitcher />
            </div>
          </li>

          <MobileAccordion
            title={nav.navResearch || 'Research'}
            open={researchMobileOpen}
            setOpen={setResearchMobileOpen}
            items={researchMenu}
          />
          <li className="px-4 py-1">
            <Link
              href="/engagement"
              aria-current={isNavActive('/engagement') ? 'page' : undefined}
              className="block w-full rounded-lg border border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-900 px-4 py-3 text-sm font-medium transition-colors hover:bg-gray-100 dark:hover:bg-gray-800"
              onClick={() => setIsOpen(false)}
            >
              {nav.navEngagement || 'Engagement'}
            </Link>
          </li>
          <li className="px-4 py-1">
            <Link
              href="/people"
              aria-current={isNavActive('/people') ? 'page' : undefined}
              className="block w-full rounded-lg border border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-900 px-4 py-3 text-sm font-medium transition-colors hover:bg-gray-100 dark:hover:bg-gray-800"
              onClick={() => setIsOpen(false)}
            >
              {nav.navPeople || 'People'}
            </Link>
          </li>
          <MobileAccordion
            title={nav.navNews || 'News'}
            open={newsMobileOpen}
            setOpen={setNewsMobileOpen}
            items={newsMenu}
          />
          <MobileAccordion
            title={nav.navAbout || 'About'}
            open={aboutMobileOpen}
            setOpen={setAboutMobileOpen}
            items={aboutMenu}
          />
          <li className="px-4 py-1">
            <Link
              href="/rss.xml"
              prefetch={false}
              className="flex items-center gap-2 w-full rounded-lg border border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-900 px-4 py-3 text-sm font-medium transition-colors hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-700 dark:text-gray-300"
              onClick={() => setIsOpen(false)}
            >
              <FaRss className="w-4 h-4 text-orange-500" />
              <span>RSS Feed</span>
            </Link>
          </li>
        </ul>
      )}
    </nav>
  );
}
