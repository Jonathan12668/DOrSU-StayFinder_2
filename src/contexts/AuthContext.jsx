import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import SessionSwitchModal from '../components/SessionSwitchModal';
import {
  broadcastSession,
  getPageUserId,
  getTabId,
  setPageUserId,
  subscribeSession,
  SESSION_MISMATCH_EVENT,
} from '../lib/sessionSync';

const AuthContext = createContext(null);

function displayLabel(user) {
  if (!user) return '';
  return (user.user_metadata?.full_name || user.email || '').trim();
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [profileError, setProfileError] = useState('');
  const [sessionSwitch, setSessionSwitch] = useState(null);

  const initializedRef = useRef(false);
  const prevUserIdRef = useRef(null);
  const selfLogoutRef = useRef(0);

  const redirectToLogin = useCallback(() => {
    const path = `${window.location.pathname}${window.location.search}`;
    if (path.startsWith('/login') || path.startsWith('/register')) return;
    window.location.href = `/login?next=${encodeURIComponent(path)}`;
  }, []);

  const refreshProfile = useCallback(async (user) => {
    if (!user || !supabase) {
      setProfile(null);
      setProfileError('');
      return null;
    }

    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();

    if (error) {
      setProfile(null);
      setProfileError(error.message);
      return null;
    }

    // Suspended accounts are signed out immediately in the app so a
    // still-valid JWT cannot keep browsing protected pages. (Server-side
    // RLS still governs API access; see docs/ADMIN_SECURITY_AUDIT.md.)
    if (data && data.account_status === 'suspended') {
      selfLogoutRef.current = Date.now();
      setProfile(null);
      setProfileError('Your account has been suspended. Contact an administrator.');
      await supabase.auth.signOut();
      return null;
    }

    setProfile(data);
    setProfileError(data ? '' : 'Your account profile is unavailable.');
    return data;
  }, []);

  // Applies a session coming from getSession() or onAuthStateChange,
  // detecting cross-tab switches/logouts so this tab never silently
  // adopts another tab's account (or keeps showing data after logout).
  const applySession = useCallback((nextSession) => {
    const nextId = nextSession?.user?.id || null;
    const prevId = prevUserIdRef.current;

    if (!initializedRef.current) {
      initializedRef.current = true;
      prevUserIdRef.current = nextId;
      if (nextId && !getPageUserId()) setPageUserId(nextId);
      setSession(nextSession);
      if (nextId) refreshProfile(nextSession.user);
      else { setProfile(null); setProfileError(''); }
      return;
    }

    // Another tab signed in as a DIFFERENT user: keep the old profile on
    // screen behind the modal, don't refresh to the new account, and let
    // the page-session guard block any writes until the user chooses.
    if (prevId && nextId && nextId !== prevId) {
      prevUserIdRef.current = nextId;
      setSession(nextSession);
      setSessionSwitch((current) => current || {
        userId: nextId,
        label: displayLabel(nextSession.user),
      });
      return;
    }

    // Someone signed out (possibly in another tab).
    if (prevId && !nextId) {
      const selfInitiated = Date.now() - selfLogoutRef.current < 5000;
      prevUserIdRef.current = null;
      setPageUserId(null);
      setSessionSwitch(null);
      setSession(null);
      setProfile(null);
      setProfileError('');
      if (!selfInitiated) redirectToLogin();
      return;
    }

    // Fresh login in this tab (or first tab after being logged out).
    if (!prevId && nextId) {
      prevUserIdRef.current = nextId;
      setPageUserId(nextId);
      broadcastSession('login', { userId: nextId, label: displayLabel(nextSession.user) });
    }

    setSession(nextSession);
    if (nextId) {
      refreshProfile(nextSession.user);
    } else {
      setProfile(null);
      setProfileError('');
    }
  }, [refreshProfile, redirectToLogin]);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setLoading(false);
      return undefined;
    }

    let active = true;

    async function initialize() {
      try {
        const { data, error } = await supabase.auth.getSession();
        if (error) throw error;
        if (!active) return;
        applySession(data.session);
      } catch (error) {
        if (active) {
          setSession(null);
          setProfile(null);
          setProfileError(error.message || 'Unable to restore your session.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    initialize();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      applySession(nextSession);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [applySession]);

  // BroadcastChannel / storage fallback: react to other tabs even if this
  // tab's supabase-js storage sync is delayed.
  useEffect(() => subscribeSession((message) => {
    if (message.tabId === getTabId()) return;
    const currentId = prevUserIdRef.current;

    if (message.type === 'logout' && currentId) {
      if (Date.now() - selfLogoutRef.current < 5000) return;
      prevUserIdRef.current = null;
      setPageUserId(null);
      setSessionSwitch(null);
      setSession(null);
      setProfile(null);
      setProfileError('');
      redirectToLogin();
      return;
    }

    if (message.type === 'login' && message.userId && currentId && message.userId !== currentId) {
      setSessionSwitch((current) => ({
        userId: message.userId,
        label: message.label || current?.label || '',
      }));
    }
  }), [redirectToLogin]);

  // Fired by assertPageSession() when a write is attempted after a switch.
  useEffect(() => {
    const handler = (event) => {
      setSessionSwitch((current) => current || {
        userId: event.detail?.userId || null,
        label: event.detail?.label || '',
      });
    };
    window.addEventListener(SESSION_MISMATCH_EVENT, handler);
    return () => window.removeEventListener(SESSION_MISMATCH_EVENT, handler);
  }, []);

  const continueAsSwitchedUser = useCallback(() => {
    // Re-baseline the page-load user id, then reload as the server session user.
    setPageUserId(null);
    window.location.reload();
  }, []);

  const loginAgainAfterSwitch = useCallback(async () => {
    selfLogoutRef.current = Date.now();
    setPageUserId(null);
    setSessionSwitch(null);
    try {
      await supabase?.auth.signOut();
    } catch { /* already signed out */ }
    broadcastSession('logout');
    window.location.href = '/login';
  }, []);

  const signOut = useCallback(async () => {
    selfLogoutRef.current = Date.now();
    const result = await supabase?.auth.signOut();
    broadcastSession('logout');
    return result;
  }, []);

  const value = useMemo(() => ({
    session,
    user: session?.user || null,
    profile,
    profileError,
    loading,
    configured: isSupabaseConfigured,
    refreshProfile,
    signOut,
    sessionSwitch,
    continueAsSwitchedUser,
    loginAgainAfterSwitch,
  }), [session, profile, profileError, loading, refreshProfile, signOut, sessionSwitch, continueAsSwitchedUser, loginAgainAfterSwitch]);

  return (
    <AuthContext.Provider value={value}>
      {children}
      {sessionSwitch && (
        <SessionSwitchModal
          label={sessionSwitch.label}
          onContinue={continueAsSwitchedUser}
          onLoginAgain={loginAgainAfterSwitch}
        />
      )}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
