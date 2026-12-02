"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  normalizePeopleState,
  parsePeopleState,
  serializePeopleState,
} from "./peopleUrlState";

const PEOPLE_PATH = /\/people\/?$/;

const normalizeState = (state) => normalizePeopleState(state);

/**
 * Keeps the People directory filters in the URL.
 *
 * Uses the native history API instead of router navigation so changing a tab
 * does not trigger a server round trip. `window.history.state` is preserved so
 * Next's own router state is not overwritten.
 */
export function usePeopleUrlState(initialState) {
  const [state, setState] = useState(() => normalizeState(initialState));
  const stateRef = useRef(state);
  stateRef.current = state;

  const initialKey = serializePeopleState(normalizeState(initialState)).toString();
  const lastInitialKey = useRef(initialKey);

  // Adopt new server-provided params (manual URL edit or an external link to
  // the same route). Our own history writes do not re-render the server page.
  useEffect(() => {
    if (initialKey === lastInitialKey.current) return;
    lastInitialKey.current = initialKey;

    const next = normalizeState(initialState);
    stateRef.current = next;
    setState(next);
  }, [initialKey, initialState]);

  const update = useCallback((patch, { push = false } = {}) => {
    const next = normalizeState({ ...stateRef.current, ...patch });
    stateRef.current = next;
    setState(next);

    if (typeof window === "undefined") return;
    if (!PEOPLE_PATH.test(window.location.pathname)) return;

    const params = new URLSearchParams(window.location.search);
    ["section", "tab", "category", "q", "view", "sort"].forEach((key) =>
      params.delete(key)
    );
    serializePeopleState(next).forEach((value, key) => params.set(key, value));

    const query = params.toString();
    const url = `${window.location.pathname}${query ? `?${query}` : ""}${
      window.location.hash
    }`;
    const current = `${window.location.pathname}${window.location.search}${
      window.location.hash
    }`;

    if (current === url) return;

    const method = push ? "pushState" : "replaceState";
    window.history[method](window.history.state, "", url);
  }, []);

  // Canonicalize the initial URL once (drop invalid/empty filter params).
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!PEOPLE_PATH.test(window.location.pathname)) return;

    const params = new URLSearchParams(window.location.search);
    const current = params.toString();
    ["section", "tab", "category", "q", "view", "sort"].forEach((key) =>
      params.delete(key)
    );
    serializePeopleState(stateRef.current).forEach((value, key) =>
      params.set(key, value)
    );

    const next = params.toString();
    if (next === current) return;

    const url = `${window.location.pathname}${next ? `?${next}` : ""}${
      window.location.hash
    }`;
    window.history.replaceState(window.history.state, "", url);
  }, []);

  // Keep the client state in sync when the user traverses history entries
  // created by `push`.
  useEffect(() => {
    const handlePopState = () => {
      if (!PEOPLE_PATH.test(window.location.pathname)) return;

      const next = parsePeopleState(window.location.search);
      stateRef.current = next;
      setState(next);
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  return [state, update];
}
