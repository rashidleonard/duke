import type { Session } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

import { isConfigured, supabase } from './supabase';

type AuthState = { session: Session | null; loading: boolean; error: string | null };

const AuthContext = createContext<AuthState>({ session: null, loading: true, error: null });

/**
 * No sign-in screen for now: each device gets a guest (anonymous) Supabase account
 * the first time the app opens, and keeps it. Row level security still applies,
 * so a device only sees its own events.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ session: null, loading: true, error: null });

  useEffect(() => {
    let cancelled = false;

    (async () => {
      if (!isConfigured) {
        setState({ session: null, loading: false, error: 'Supabase is not configured. Check mobile/.env.' });
        return;
      }
      const { data } = await supabase.auth.getSession();
      if (data.session) {
        if (!cancelled) setState({ session: data.session, loading: false, error: null });
        return;
      }
      const { data: anon, error } = await supabase.auth.signInAnonymously();
      if (cancelled) return;
      setState({
        session: anon.session,
        loading: false,
        error: error
          ? `Could not start a guest session: ${error.message}. Turn on anonymous sign-ins in Supabase (Authentication > Sign In / Providers).`
          : null,
      });
    })();

    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) setState({ session, loading: false, error: null });
    });
    return () => {
      cancelled = true;
      data.subscription.unsubscribe();
    };
  }, []);

  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
