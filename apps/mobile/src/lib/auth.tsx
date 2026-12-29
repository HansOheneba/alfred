import type { Session } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

import { supabase } from '@/lib/supabase';
import { forgetThread } from '@/lib/thread-cache';

/** While held, a session stays hidden so someone who forgot their password can set a new one before the app opens. */
type AuthState = { session: Session | null; loading: boolean; hold: (held: boolean) => void };

const AuthContext = createContext<AuthState>({ session: null, loading: true, hold: () => undefined });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ session: Session | null; loading: boolean }>({ session: null, loading: true });
  const [held, hold] = useState(false);

  useEffect(() => {
    let live = true;
    supabase.auth
      .getSession()
      .then(({ data }) => live && setState({ session: data.session, loading: false }))
      .catch(() => live && setState({ session: null, loading: false }));
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) forgetThread();
      if (live) setState({ session, loading: false });
    });
    return () => {
      live = false;
      data.subscription.unsubscribe();
    };
  }, []);

  return <AuthContext.Provider value={{ session: held ? null : state.session, loading: state.loading, hold }}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  return useContext(AuthContext);
}
