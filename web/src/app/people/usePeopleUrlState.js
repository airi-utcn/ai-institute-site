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
 * does not trigger a server round trip. Next 16 patches pushState/replaceState
 * to copy its internal router state and sync useSearchParams when given a
 * plain state object.
 */
export function usePeopleUrlState(initialState) {
  const [state, setState] = useState(() => normalizeState(initialState));
  const stateRef = useRef(state);
  stateRef.current = state;

  const urlTimerRef = useRef(null);
  const pendingUrlRef = useRef(null);

  const initialKey = serializePeopleState(normalizeState(initialState)).toString();
  const lastInitialKey = useRef(initialKey);

  // Adopt new server-provided params (manual URL edit or an external link to
  // the same route). Our own history writes do not re-render the server page.
  useEffect(() => {
    if (initialKey === lastInitialKey.current) return;
    lastInitialKey.current = initialKey;

    if (urlTimerRef.current) {
      clearTimeout(urlTimerRef.current);
      urlTimerRef.current = null;
    }
    pendingUrlRef.current = null;

    const next = normalizeState(initialState);
    stateRef.current = next;
    setState(next);
  }, [initialKey, initialState]);

  const writeUrl = useCallback((next, push) => {
    if (typeof window === "undefined") return;
    if (!PEOPLE_PATH.test(window.location.pathname)) return;

    const params = new URLSearchParams(window.location.search);
    ["section", "tab", "category", "q", "view", "sort", "team", "dept", "teamSort"].forEach((key) =>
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
    // Next 16 patches history.pushState/replaceState: passing a plain object
    // makes it copy its internal router state and sync useSearchParams with the
    // new URL. Passing window.history.state would look like an internal call
    // and skip that sync.
    window.history[method]({}, "", url);
  }, []);

  const update = useCallback(
    (patch, { push = false, debounce = 0 } = {}) => {
      const next = normalizeState({ ...stateRef.current, ...patch });
      stateRef.current = next;
      setState(next);

      if (debounce > 0) {
        pendingUrlRef.current = { next, push };
        if (urlTimerRef.current) clearTimeout(urlTimerRef.current);
        urlTimerRef.current = setTimeout(() => {
          const pending = pendingUrlRef.current;
          pendingUrlRef.current = null;
          urlTimerRef.current = null;
          if (pending) writeUrl(pending.next, pending.push);
        }, debounce);
        return;
      }

      if (urlTimerRef.current) {
        clearTimeout(urlTimerRef.current);
        urlTimerRef.current = null;
      }
      pendingUrlRef.current = null;
      writeUrl(next, push);
    },
    [writeUrl]
  );

  useEffect(
    () => () => {
      if (urlTimerRef.current) clearTimeout(urlTimerRef.current);
    },
    []
  );

  // Canonicalize the initial URL once (drop invalid/empty filter params).
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!PEOPLE_PATH.test(window.location.pathname)) return;

    const params = new URLSearchParams(window.location.search);
    const current = params.toString();
    ["section", "tab", "category", "q", "view", "sort", "team", "dept", "teamSort"].forEach((key) =>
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
    window.history.replaceState({}, "", url);
  }, []);

  // Keep the client state in sync when the user traverses history entries
  // created by `push`.
  useEffect(() => {
    const handlePopState = () => {
      if (!PEOPLE_PATH.test(window.location.pathname)) return;

      if (urlTimerRef.current) {
        clearTimeout(urlTimerRef.current);
        urlTimerRef.current = null;
      }
      pendingUrlRef.current = null;

      const next = parsePeopleState(window.location.search);
      stateRef.current = next;
      setState(next);
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  return [state, update];
}
