'use client';

const AUTH_CHANNEL_NAME = 'airi_auth_channel';
const AUTH_STORAGE_KEY = 'airi_auth_sync_event';
const AUTH_FINGERPRINT_KEY = 'airi_auth_fingerprint';
const AUTH_DOM_EVENT = 'airi:auth-changed';
const VERIFY_DEDUPE_MS = 400;
let signOutRedirectInFlight = false;

export function buildSessionFingerprint(status) {
  if (!status || !status.authenticated || !status.user) {
    return 'anon';
  }
  const email = String(status.user.email || '').trim().toLowerCase();
  const name = String(status.user.name || '').trim();
  return `auth:${email}:${name}`;
}

export function broadcastAuthChange(
  type = 'SIGNED_OUT',
  extra = {},
  { notifyCurrentTab = true } = {},
) {
  if (typeof window === 'undefined') return;
  const payload = { type, ...extra, ts: Date.now() };

  if (type === 'SIGNED_OUT') {
    try {
      window.localStorage.setItem(AUTH_FINGERPRINT_KEY, 'anon');
    } catch {
      // Ignore storage errors
    }
  }

  if (notifyCurrentTab) {
    try {
      window.dispatchEvent(new CustomEvent(AUTH_DOM_EVENT, { detail: payload }));
    } catch {
      // Ignore
    }
  }

  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(AUTH_CHANNEL_NAME);
      channel.postMessage(payload);
      channel.close();
    }
  } catch {
    // Ignore if BroadcastChannel is unavailable
  }

  try {
    window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore private-browsing storage errors
  }
}

export function syncSessionFingerprint(status) {
  if (typeof window === 'undefined' || !status) return;
  const nextFp = buildSessionFingerprint(status);
  let prevFp = null;
  try {
    prevFp = window.localStorage.getItem(AUTH_FINGERPRINT_KEY);
    window.localStorage.setItem(AUTH_FINGERPRINT_KEY, nextFp);
  } catch {
    return;
  }

  // Broadcast cross-tab change whenever an OIDC 302 redirect or background cookie change switches session state
  if (prevFp !== null && prevFp !== nextFp) {
    if (!status.authenticated) {
      broadcastAuthChange('SIGNED_OUT', { fingerprint: nextFp });
    } else {
      broadcastAuthChange('SESSION_CHANGED', {
        fingerprint: nextFp,
        user: status.user,
      });
    }
  } else if (prevFp === null && status.authenticated) {
    // First authenticated landing after OIDC redirect when no prior fingerprint was stored
    broadcastAuthChange('SESSION_CHANGED', {
      fingerprint: nextFp,
      user: status.user,
    });
  }
}

export async function fetchSessionStatus(signal, { broadcastIfChanged = true } = {}) {
  try {
    const response = await fetch('/api/auth/session', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      credentials: 'same-origin',
      signal,
    });
    if (!response.ok) {
      const anon = { authenticated: false, user: null };
      if (broadcastIfChanged) syncSessionFingerprint(anon);
      return anon;
    }
    const data = await response.json().catch(() => null);
    const status = {
      authenticated: Boolean(data?.authenticated && data?.user),
      user: data?.user || null,
    };
    if (broadcastIfChanged) {
      syncSessionFingerprint(status);
    }
    return status;
  } catch {
    return null;
  }
}

export async function performClientSignOut({ redirectTo = '/' } = {}) {
  const willRedirect = typeof window !== 'undefined' && Boolean(redirectTo);
  if (willRedirect) {
    signOutRedirectInFlight = true;
  }

  try {
    await fetch('/api/auth/signout', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'x-airi-signout': 'json',
      },
      cache: 'no-store',
      credentials: 'same-origin',
    });
  } catch {
    // Even if network hiccups, broadcast locally and navigate if requested
  }

  broadcastAuthChange(
    'SIGNED_OUT',
    { fingerprint: 'anon' },
    { notifyCurrentTab: !willRedirect },
  );

  if (willRedirect) {
    setTimeout(() => {
      signOutRedirectInFlight = false;
    }, 3000);
    window.location.replace(redirectTo);
  }
}

export function subscribeToAuthSync({
  onSignedOut,
  onSignedIn,
  onSessionChanged,
  getCurrentEmail,
  verifyOnRestore = true,
} = {}) {
  if (typeof window === 'undefined') return () => {};

  let lastVerifyAt = 0;
  let verifyInFlight = false;

  const notifySessionUser = (user) => {
    if (onSessionChanged) {
      onSessionChanged(user);
    } else {
      onSignedIn?.(user);
    }
  };

  const handlePayload = (payload) => {
    if (signOutRedirectInFlight || !payload || typeof payload !== 'object') return;
    if (payload.type === 'SIGNED_OUT') {
      onSignedOut?.();
    } else if (payload.type === 'SIGNED_IN' || payload.type === 'SESSION_CHANGED') {
      if (payload.user) {
        const currentEmail = String(getCurrentEmail?.() || '').trim().toLowerCase();
        const incomingEmail = String(payload.user.email || '').trim().toLowerCase();
        if (!currentEmail) {
          onSignedIn?.(payload.user);
        } else if (incomingEmail && incomingEmail !== currentEmail) {
          notifySessionUser(payload.user);
        } else {
          // Same email, or caller doesn't track getCurrentEmail (e.g. Navbar)
          if (!getCurrentEmail) {
            notifySessionUser(payload.user);
          }
        }
      } else {
        onSignedIn?.(null);
      }
    }
  };

  const onDomEvent = (event) => {
    handlePayload(event?.detail);
  };

  const onStorage = (event) => {
    if (event.key !== AUTH_STORAGE_KEY || !event.newValue) return;
    try {
      handlePayload(JSON.parse(event.newValue));
    } catch {
      // Ignore malformed storage data
    }
  };

  let channel = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(AUTH_CHANNEL_NAME);
      channel.onmessage = (event) => handlePayload(event?.data);
    }
  } catch {
    channel = null;
  }

  const verifyLiveSession = async () => {
    if (signOutRedirectInFlight || !verifyOnRestore || verifyInFlight) return;
    const now = Date.now();
    if (now - lastVerifyAt < VERIFY_DEDUPE_MS) return;
    lastVerifyAt = now;
    verifyInFlight = true;

    try {
      const status = await fetchSessionStatus(undefined, { broadcastIfChanged: true });
      if (!status) return;
      const currentEmail = String(getCurrentEmail?.() || '').trim().toLowerCase();

      if (!status.authenticated) {
        if (!getCurrentEmail || currentEmail) {
          onSignedOut?.();
        }
        return;
      }

      const liveEmail = String(status.user?.email || '').trim().toLowerCase();
      if (!currentEmail) {
        onSignedIn?.(status.user);
      } else if (liveEmail && liveEmail !== currentEmail) {
        notifySessionUser(status.user);
      }
    } finally {
      verifyInFlight = false;
    }
  };

  const onPageShow = (event) => {
    if (event?.persisted) {
      signOutRedirectInFlight = false;
    }
    verifyLiveSession();
  };

  const onFocus = () => {
    verifyLiveSession();
  };

  const onVisibilityChange = () => {
    if (typeof document !== 'undefined' && !document.hidden) {
      verifyLiveSession();
    }
  };

  window.addEventListener(AUTH_DOM_EVENT, onDomEvent);
  window.addEventListener('storage', onStorage);
  window.addEventListener('pageshow', onPageShow);
  window.addEventListener('focus', onFocus);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  return () => {
    window.removeEventListener(AUTH_DOM_EVENT, onDomEvent);
    window.removeEventListener('storage', onStorage);
    window.removeEventListener('pageshow', onPageShow);
    window.removeEventListener('focus', onFocus);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
    if (channel) {
      try {
        channel.close();
      } catch {
        // Ignore
      }
    }
  };
}
