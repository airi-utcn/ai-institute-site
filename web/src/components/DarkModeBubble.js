"use client";

import { useTheme } from "@/components/ThemeProvider";
import { useLocale } from "@/context/LocaleContext";

export default function DarkModeBubble() {
  const { toggleTheme } = useTheme();
  const locale = useLocale();
  const label = locale === "ro" ? "Comută tema" : "Toggle color theme";

  return (
    <button
      type="button"
      onClick={toggleTheme}
      className="fixed bottom-6 right-6 z-50 w-12 h-12 rounded-full bg-gray-900 dark:bg-accent-400 text-white dark:text-gray-900 shadow-lg flex items-center justify-center transition-all duration-300 hover:scale-110 hover:shadow-xl focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-offset-2 motion-reduce:transform-none"
      aria-label={label}
      title={label}
    >
      <span className="text-lg dark:hidden" aria-hidden="true">🌙</span>
      <span className="hidden text-lg dark:block" aria-hidden="true">🌞</span>
    </button>
  );
}