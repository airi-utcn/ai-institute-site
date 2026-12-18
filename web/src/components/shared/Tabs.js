"use client";

import { forwardRef } from "react";
import { handleTabListKeyDown } from "@/lib/tabKeyboard";

const VARIANTS = {
  pill: {
    base: "flex items-center gap-2 px-4 py-2 rounded-lg font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-gray-900",
    active: "bg-blue-600 text-white shadow-lg",
    inactive:
      "bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600",
    countActive: "bg-white/20",
    countInactive: "bg-gray-300 dark:bg-gray-600",
  },
  underline: {
    base: "flex items-center gap-2 px-5 py-3 text-sm font-medium border-b-2 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500",
    active: "border-primary-600 text-primary-600 dark:border-accent-400 dark:text-accent-400",
    inactive:
      "border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300 hover:border-gray-300 dark:hover:border-gray-600",
    countActive: "bg-primary-100 dark:bg-primary-900/40 text-primary-700 dark:text-primary-300",
    countInactive: "bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400",
  },
  segmented: {
    base: "flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-2 text-sm font-semibold transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-gray-900",
    active: "bg-white text-gray-900 shadow-sm dark:bg-gray-800 dark:text-white",
    inactive: "text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white",
    countActive: "bg-primary-50 text-primary-700 dark:bg-primary-900/30 dark:text-primary-300",
    countInactive: "bg-gray-200/70 text-gray-700 dark:bg-gray-800 dark:text-gray-300",
  },
  subtle: {
    base: "px-3 py-1.5 text-sm rounded-full transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500",
    active: "bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 font-medium",
    inactive: "text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800",
    countActive: "bg-white/60 dark:bg-blue-900/50 text-blue-800 dark:text-blue-200",
    countInactive: "bg-gray-200/70 dark:bg-gray-800",
  },
  uppercase: {
    base: "px-5 sm:px-6 py-2.5 rounded-xl font-bold text-xs sm:text-sm uppercase tracking-wider transition-all duration-200 flex items-center gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500",
    active: "bg-blue-600 text-white shadow-md",
    inactive:
      "text-gray-600 dark:text-gray-300 hover:text-black dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-800",
    countActive: "bg-white/20",
    countInactive: "bg-gray-200/70 dark:bg-gray-800",
  },
  outline: {
    base: "px-4 py-1.5 text-xs font-semibold rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500",
    active: "bg-blue-600 text-white",
    inactive: "text-gray-600 dark:text-gray-300 hover:text-blue-600 dark:hover:text-blue-400",
    countActive: "bg-white/20",
    countInactive: "bg-gray-200/70 dark:bg-gray-800",
  },
};

export function TabList({ label, className = "", children, ...props }) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className={className}
      {...props}
    >
      {children}
    </div>
  );
}

/**
 * Accessible tab button. Works with any TabList container and delegates
 * ArrowLeft/ArrowRight/Home/End handling to `lib/tabKeyboard`.
 */
export const TabButton = forwardRef(function TabButton(
  {
    active = false,
    value,
    idPrefix = "tabs",
    panelId,
    onSelect,
    onClick,
    onKeyDown,
    icon: Icon,
    label,
    count,
    showCountWhenZero = false,
    countZeroText,
    variant = "pill",
    className = "",
    activeClassName,
    inactiveClassName,
    countClassName,
    children,
    ...props
  },
  ref
) {
  const styles = VARIANTS[variant] || VARIANTS.pill;
  const resolvedPanelId = panelId || `${idPrefix}-tabpanel`;
  const resolvedLabel = label ?? children;

  const handleClick = (event) => {
    onClick?.(event);
    onSelect?.(value);
  };

  const handleKeyDown = (event) => {
    onKeyDown?.(event);
    if (onSelect) handleTabListKeyDown(event, onSelect);
  };

  const showCount =
    count !== undefined &&
    count !== null &&
    (showCountWhenZero || count > 0);

  return (
    <button
      ref={ref}
      type="button"
      role="tab"
      id={`${idPrefix}-tab-${value}`}
      data-tab-id={value}
      aria-selected={active}
      aria-controls={resolvedPanelId}
      tabIndex={active ? 0 : -1}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      className={`${styles.base} ${active ? (activeClassName || styles.active) : (inactiveClassName || styles.inactive)} ${className}`.trim()}
      {...props}
    >
      {Icon && <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />}
      <span>{resolvedLabel}</span>
      {showCount && (
        <span
          className={`text-xs px-1.5 py-0.5 rounded-full font-semibold ${
            active ? styles.countActive : styles.countInactive
          } ${countClassName || ""}`.trim()}
        >
          {count === 0 && countZeroText !== undefined ? countZeroText : count}
        </span>
      )}
    </button>
  );
});

export default TabButton;
