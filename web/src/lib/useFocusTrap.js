import { useEffect, useRef } from "react";

export const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "textarea:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

export function getFocusableElements(container) {
  if (!container) return [];
  return Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR)).filter(
    (element) => element.offsetParent !== null || element === document.activeElement
  );
}

/**
 * Shared modal/dialog focus management.
 *
 * - Moves focus into the dialog on open (initialFocusRef or first focusable).
 * - Keeps Tab/Shift+Tab inside the container.
 * - Restores focus to the opener on close.
 * - Locks body scroll while active.
 * - Calls `onEscape` when Escape is pressed; `onKeyDown` receives all other
 *   keys so dialogs like the gallery can add ArrowLeft/ArrowRight handling.
 */
export function useFocusTrap({
  active,
  containerRef,
  initialFocusRef,
  onEscape,
  onKeyDown,
  lockScroll = true,
  stopPropagationOnEscape = false,
  restoreFocus = true,
}) {
  const onEscapeRef = useRef(onEscape);
  const onKeyDownRef = useRef(onKeyDown);
  onEscapeRef.current = onEscape;
  onKeyDownRef.current = onKeyDown;

  useEffect(() => {
    if (!active) return undefined;

    const container = containerRef?.current;
    const previouslyFocused = document.activeElement;
    const previousOverflow = document.body.style.overflow;

    if (lockScroll) document.body.style.overflow = "hidden";

    const initialTarget =
      initialFocusRef?.current || getFocusableElements(container)[0] || container;
    initialTarget?.focus?.();

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        if (stopPropagationOnEscape) event.stopPropagation();
        onEscapeRef.current?.(event);
        return;
      }

      if (onKeyDownRef.current?.(event)) return;
      if (event.key !== "Tab") return;

      const focusable = getFocusableElements(container);
      if (!focusable.length) {
        event.preventDefault();
        container?.focus?.();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const current = document.activeElement;

      if (event.shiftKey) {
        if (current === first || !container?.contains(current)) {
          event.preventDefault();
          last.focus();
        }
      } else if (current === last || !container?.contains(current)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      if (lockScroll) document.body.style.overflow = previousOverflow;
      if (restoreFocus && previouslyFocused instanceof HTMLElement) {
        previouslyFocused.focus();
      }
    };
  }, [active, containerRef, initialFocusRef, lockScroll, restoreFocus, stopPropagationOnEscape]);
}
