"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  normalizeLaboratoryTab,
  parseLaboratoryTab,
  serializeLaboratoryTab,
} from "./laboratoryUrlState";

const LABORATORY_DETAIL_PATH = /\/research\/laboratories\/[^/]+\/?$/;

/**
 * Keeps the selected laboratory detail tab in the URL.
 *
 * Uses the native history API instead of router navigation so changing a tab
 * does not trigger a server round trip. Next 16 patches pushState/replaceState
 * to copy its internal router state and sync useSearchParams when given a
 * plain state object.
 */
export function useLaboratoryTab(initialTab = "overview") {
  const [tab, setTabState] = useState(() => normalizeLaboratoryTab(initialTab));
  const tabRef = useRef(tab);
  tabRef.current = tab;

  const normalizedInitial = normalizeLaboratoryTab(initialTab);
  const lastInitialRef = useRef(normalizedInitial);

  // Adopt new server-provided params (manual URL edit or an external link to
  // the same route). Our own history writes do not re-render the server page.
  useEffect(() => {
    if (normalizedInitial === lastInitialRef.current) return;
    lastInitialRef.current = normalizedInitial;
    tabRef.current = normalizedInitial;
    setTabState(normalizedInitial);
  }, [normalizedInitial]);

  const writeUrl = useCallback((next, push) => {
    if (typeof window === "undefined") return;
    if (!LABORATORY_DETAIL_PATH.test(window.location.pathname)) return;

    const params = new URLSearchParams(window.location.search);
    params.delete("tab");
    serializeLaboratoryTab(next).forEach((value, key) => params.set(key, value));

    const query = params.toString();
    const url = `${window.location.pathname}${query ? `?${query}` : ""}${
      window.location.hash
    }`;
    const current = `${window.location.pathname}${window.location.search}${
      window.location.hash
    }`;

    if (current === url) return;

    const method = push ? "pushState" : "replaceState";
    // Next 16 patches history.pushState/replaceState: passing a plain object
    // makes it copy its internal router state and sync useSearchParams with the
    // new URL. Passing window.history.state would look like an internal call
    // and skip that sync.
    window.history[method]({}, "", url);
  }, []);

  const setTab = useCallback(
    (nextTab) => {
      const next = normalizeLaboratoryTab(nextTab);
      if (next === tabRef.current) return;
      tabRef.current = next;
      setTabState(next);
      writeUrl(next, true);
    },
    [writeUrl]
  );

  // Canonicalize the initial URL once (drop invalid or default tab params).
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!LABORATORY_DETAIL_PATH.test(window.location.pathname)) return;

    const params = new URLSearchParams(window.location.search);
    const current = params.toString();
    params.delete("tab");
    serializeLaboratoryTab(tabRef.current).forEach((value, key) =>
      params.set(key, value)
    );

    const next = params.toString();
    if (next === current) return;

    const url = `${window.location.pathname}${next ? `?${next}` : ""}${
      window.location.hash
    }`;
    window.history.replaceState({}, "", url);
  }, []);

  // Keep the client state in sync when the user traverses history entries.
  useEffect(() => {
    const handlePopState = () => {
      if (!LABORATORY_DETAIL_PATH.test(window.location.pathname)) return;

      const next = parseLaboratoryTab(window.location.search);
      tabRef.current = next;
      setTabState(next);
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  return [tab, setTab];
}
