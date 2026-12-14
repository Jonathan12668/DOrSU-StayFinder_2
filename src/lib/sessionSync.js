// Cross-tab session awareness for the SPA.
//
// supabase-js persists the session in localStorage and every tab picks up
// changes automatically — which used to mean logging in as another user in
// one tab silently swapped the account in all other tabs. These helpers let
// AuthContext notify tabs explicitly (BroadcastChannel, with a localStorage
// "storage" event fallback) so other tabs can react: show the "signed in as
// someone else" modal, or redirect to login after a logout elsewhere.
//
// Only non-sensitive values are stored here (tab id, user id, display label).
// Passwords and tokens are never written by this module.

export const SESSION_CHANNEL = 'stayfinder-session';
export const SESSION_STORAGE_KEY = 'sf-session-broadcast';
export const PAGE_USER_KEY = 'sf-page-user-id';
export const TAB_ID_KEY = 'sf-tab-id';
export const SESSION_MISMATCH_EVENT = 'sf-session-mismatch';

const MESSAGE_TYPES = new Set(['login', 'logout']);

export function getTabId() {
  try {
    let tabId = window.sessionStorage.getItem(TAB_ID_KEY);
    if (!tabId) {
      tabId = typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `tab-${Date.now()}-${Math.random()}`;
      window.sessionStorage.setItem(TAB_ID_KEY, tabId);
    }
    return tabId;
  } catch {
    return 'tab-unknown';
  }
}

export function buildSessionMessage(type, tabId, payload = {}, now = Date.now()) {
  return {
    v: 1,
    type,
    tabId: String(tabId || ''),
    ts: now,
    userId: payload.userId || null,
    label: payload.label || '',
  };
}

export function parseSessionMessage(raw) {
  try {
    const message = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!message || message.v !== 1 || !MESSAGE_TYPES.has(message.type) || !message.tabId) {
      return null;
    }
    return {
      v: 1,
      type: message.type,
      tabId: String(message.tabId),
      ts: Number(message.ts) || 0,
      userId: message.userId || null,
      label: String(message.label || ''),
    };
  } catch {
    return null;
  }
}

let channel = null;

function getChannel() {
  if (channel) return channel;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(SESSION_CHANNEL);
    }
  } catch {
    channel = null;
  }
  return channel;
}

export function broadcastSession(type, payload = {}) {
  const message = buildSessionMessage(type, getTabId(), payload);
  try {
    getChannel()?.postMessage(message);
  } catch {
    // BroadcastChannel unsupported/blocked — storage fallback below still works.
  }
  try {
    window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(message));
  } catch {
    // storage may be unavailable (private mode quotas) — BroadcastChannel covers most browsers.
  }
  return message;
}

export function subscribeSession(handler) {
  const onChannelMessage = (event) => {
    const message = parseSessionMessage(event.data);
    if (message) handler(message);
  };
  const onStorage = (event) => {
    if (event.key !== SESSION_STORAGE_KEY || !event.newValue) return;
    const message = parseSessionMessage(event.newValue);
    if (message) handler(message);
  };

  const bc = getChannel();
  try { bc?.addEventListener('message', onChannelMessage); } catch { /* noop */ }
  window.addEventListener('storage', onStorage);

  return () => {
    try { bc?.removeEventListener('message', onChannelMessage); } catch { /* noop */ }
    window.removeEventListener('storage', onStorage);
  };
}

// The user id this page load started as. Set once when the session is first
// known on this load and cleared on Continue/Log-in-again/logout, so a
// reload under a switched account re-baselines it.
export function getPageUserId() {
  try {
    return window.sessionStorage.getItem(PAGE_USER_KEY);
  } catch {
    return null;
  }
}

export function setPageUserId(userId) {
  try {
    if (userId) {
      window.sessionStorage.setItem(PAGE_USER_KEY, userId);
    } else {
      window.sessionStorage.removeItem(PAGE_USER_KEY);
    }
  } catch { /* sessionStorage unavailable — guard falls back to server checks */ }
}
