"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useFocusTrap } from "@/lib/useFocusTrap";
import { createPortal } from "react-dom";
import { FaTimes } from "react-icons/fa";
import { useLocale } from "@/context/LocaleContext";

export default function InfoModal({
  open,
  onClose,
  title,
  children,
  className = "",
}) {
  const locale = useLocale();
  const titleId = useId();
  const panelRef = useRef(null);
  const closeRef = useRef(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useFocusTrap({
    active: open && mounted,
    containerRef: panelRef,
    initialFocusRef: closeRef,
    onEscape: () => onClose?.(),
    stopPropagationOnEscape: true,
  });

  if (!open || !mounted) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`relative flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white text-gray-900 shadow-2xl dark:border-gray-700 dark:bg-slate-900 dark:text-gray-100 ${className}`.trim()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-gray-200 p-5 dark:border-gray-800">
          <h2 id={titleId} className="text-lg font-semibold leading-tight">
            {title}
          </h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-white/10 dark:hover:text-white"
            aria-label={locale === "ro" ? "Închide" : "Close"}
          >
            <FaTimes aria-hidden="true" />
          </button>
        </div>
        <div className="overflow-y-auto p-5">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
