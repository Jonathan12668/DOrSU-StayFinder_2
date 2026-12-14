import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [profileError, setProfileError] = useState('');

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
      setProfile(null);
      setProfileError('Your account has been suspended. Contact an administrator.');
      await supabase.auth.signOut();
      return null;
    }

    setProfile(data);
    setProfileError(data ? '' : 'Your account profile is unavailable.');
    return data;
  }, []);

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
        setSession(data.session);
        await refreshProfile(data.session?.user);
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
      setSession(nextSession);
      if (nextSession?.user) {
        refreshProfile(nextSession.user);
      } else {
        setProfile(null);
        setProfileError('');
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [refreshProfile]);

  const value = useMemo(() => ({
    session,
    user: session?.user || null,
    profile,
    profileError,
    loading,
    configured: isSupabaseConfigured,
    refreshProfile,
    signOut: () => supabase?.auth.signOut(),
  }), [session, profile, profileError, loading, refreshProfile]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
