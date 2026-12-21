"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useLocale } from "@/context/LocaleContext";

const LANGUAGES = [
  { code: "en", name: "English", flag: "🇬🇧" },
  { code: "ro", name: "Română", flag: "🇷🇴" },
  { code: "fr", name: "Français", flag: "🇫🇷" },
  { code: "de", name: "Deutsch", flag: "🇩🇪" },
  { code: "es", name: "Español", flag: "🇪🇸" },
  { code: "it", name: "Italiano", flag: "🇮🇹" },
  { code: "el", name: "Ελληνικά", flag: "🇬🇷" },
  { code: "tr", name: "Türkçe", flag: "🇹🇷" },
  { code: "bg", name: "Български", flag: "🇧🇬" },
  { code: "lv", name: "Latviešu", flag: "🇱🇻" },
  { code: "zh", name: "简体中文", flag: "🇨🇳" }
];

export default function LanguageSwitcher({ compact = false }) {
  const locale = useLocale();
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const dropdownRef = useRef(null);
  const triggerRef = useRef(null);
  const optionRefs = useRef([]);
  const listboxId = useId();

  const currentLang = LANGUAGES.find((l) => l.code === locale) || LANGUAGES[0];
  const selectLabel = locale === "ro" ? "Selectați limba" : "Select language";
  const listboxLabel = locale === "ro" ? "Limbi disponibile" : "Languages";

  const applyLocale = (nextLocale) => {
    document.cookie = `NEXT_LOCALE=${nextLocale}; path=/; max-age=31536000; SameSite=Lax`;
    window.location.reload();
  };

  const handleLanguageChange = (e) => {
    applyLocale(e.target.value);
  };

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (!isOpen) return undefined;
    const selectedIndex = Math.max(0, LANGUAGES.findIndex((l) => l.code === locale));
    setActiveIndex(selectedIndex);
    const frame = window.requestAnimationFrame(() => {
      optionRefs.current[selectedIndex]?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isOpen, locale]);

  const handleCompactSelect = (nextLocale) => {
    setIsOpen(false);
    applyLocale(nextLocale);
  };

  const focusOption = (index) => {
    const nextIndex = (index + LANGUAGES.length) % LANGUAGES.length;
    setActiveIndex(nextIndex);
    optionRefs.current[nextIndex]?.focus();
  };

  const handleTriggerKeyDown = (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
      }
    } else if (e.key === "Escape" && isOpen) {
      setIsOpen(false);
    }
  };

  const handleOptionKeyDown = (e, index) => {
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        focusOption(index + 1);
        break;
      case "ArrowUp":
        e.preventDefault();
        focusOption(index - 1);
        break;
      case "Home":
        e.preventDefault();
        focusOption(0);
        break;
      case "End":
        e.preventDefault();
        focusOption(LANGUAGES.length - 1);
        break;
      case "Enter":
      case " ":
        e.preventDefault();
        handleCompactSelect(LANGUAGES[index].code);
        break;
      case "Escape":
        e.preventDefault();
        setIsOpen(false);
        triggerRef.current?.focus();
        break;
      case "Tab":
        e.preventDefault();
        setIsOpen(false);
        triggerRef.current?.focus();
        break;
      default:
        break;
    }
  };

  if (compact) {
    // Compact: collapsed shows flag, expanded reveals language name.
    return (
      <div ref={dropdownRef} className="relative inline-block">
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setIsOpen((open) => !open)}
          onKeyDown={handleTriggerKeyDown}
          className={`flex items-center gap-1 rounded-md px-2 py-1 transition-colors hover:bg-gray-100 dark:hover:bg-gray-800 ${
            isOpen ? "min-w-[6.5rem] " : "min-w-0"
          }`}
          aria-label={`${selectLabel}: ${currentLang.name}`}
          aria-haspopup="listbox"
          aria-expanded={isOpen}
          aria-controls={isOpen ? listboxId : undefined}
        >
          <span className="text-base leading-none" aria-hidden="true">{currentLang.flag}</span>
          <span
            className={`text-xs font-medium text-gray-700 dark:text-gray-300 transition-all duration-150 ${
              isOpen ? "inline opacity-100" : "hidden opacity-0"
            }`}
          >
            {currentLang.name}
          </span>
          <span className="text-gray-400 text-xs" aria-hidden="true">▾</span>
        </button>

        {isOpen && (
          <ul
            id={listboxId}
            role="listbox"
            aria-label={listboxLabel}
            className="absolute left-0 mt-1 w-36 rounded-md bg-white dark:bg-gray-900 shadow-lg border border-gray-200 dark:border-gray-800 py-1 z-50 animate-fadeIn"
          >
            {LANGUAGES.map((lang, index) => {
              const selected = lang.code === locale;
              return (
                <li
                  key={lang.code}
                  ref={(node) => { optionRefs.current[index] = node; }}
                  role="option"
                  aria-selected={selected}
                  tabIndex={index === activeIndex ? 0 : -1}
                  onClick={() => handleCompactSelect(lang.code)}
                  onKeyDown={(e) => handleOptionKeyDown(e, index)}
                  onFocus={() => setActiveIndex(index)}
                  className={`flex items-center gap-2 px-3 py-1.5 text-xs cursor-pointer hover:bg-primary-50 dark:hover:bg-primary-950/40 hover:text-primary-600 dark:hover:text-primary-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500 transition-colors ${
                    selected
                      ? "font-semibold text-primary-600 dark:text-primary-400 bg-primary-50/50 dark:bg-primary-950/20"
                      : "text-gray-700 dark:text-gray-300"
                  }`}
                >
                  <span className="text-base leading-none" aria-hidden="true">{lang.flag}</span>
                  <span>{lang.name}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  }

  return (
    <div className="relative inline-block text-left">
      <div className="flex items-center gap-1.5 border border-gray-200 dark:border-gray-800 rounded-md px-2 py-1 bg-white/50 dark:bg-gray-900/50 focus-within:ring-2 focus-within:ring-primary-500 focus-within:ring-offset-1 dark:focus-within:ring-offset-gray-950">
        <span className="text-base leading-none" aria-hidden="true">{currentLang.flag}</span>
        <label htmlFor="language-select" className="sr-only">
          {selectLabel}
        </label>
        <select
          id="language-select"
          value={locale}
          onChange={handleLanguageChange}
          className="bg-transparent text-sm text-gray-700 dark:text-gray-300 focus:outline-none cursor-pointer pr-1"
        >
          {LANGUAGES.map((lang) => (
            <option
              key={lang.code}
              value={lang.code}
              className="bg-white dark:bg-gray-900 text-gray-900 dark:text-white"
            >
              {lang.name}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
