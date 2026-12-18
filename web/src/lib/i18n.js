/**
 * Small locale helpers shared by server and client components.
 *
 * The site does not need a full i18n framework, but components should avoid
 * duplicating `locale === "ro" ? ... : ...` checks and template substitution.
 */

export function isRomanian(locale) {
  return String(locale || "en").toLowerCase().startsWith("ro");
}

export function localized(locale, { en, ro, fallback }) {
  const value = isRomanian(locale) ? ro : en;
  return value ?? fallback ?? en;
}

export function formatTemplate(template, values = {}) {
  if (!template) return "";
  return String(template).replace(/\{(\w+)\}/g, (match, key) =>
    Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : match
  );
}

/**
 * Build a translator from a nested dictionary of `{ en, ro }` values or plain
 * per-locale dictionaries:
 *
 *   const t = createTranslator({ en: { title: "..." }, ro: { title: "..." } }, locale);
 *   t("title", "Fallback");
 */
export function createTranslator(dictionaries = {}, locale = "en") {
  const table = isRomanian(locale)
    ? dictionaries.ro || {}
    : dictionaries.en || dictionaries;

  return function translate(key, fallback = key) {
    const value = key.split(".").reduce((current, part) => {
      if (current && typeof current === "object" && part in current) return current[part];
      return undefined;
    }, table);
    return value ?? fallback;
  };
}
