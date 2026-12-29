import type { Session } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

import { clearKey } from '@/lib/automation';
import { leaveLastPerson } from '@/lib/last-person';
import { forgetPush } from '@/lib/push';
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
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (!session) forgetThread();
      // Only a real sign-out: a payment text can start the app on a locked phone, where the session can't be read yet.
      if (event === 'SIGNED_OUT') {
        void clearKey().catch(() => undefined);
        void forgetPush().catch(() => undefined);
      }
      if (session) void leaveLastPerson(session.user.id).catch(() => undefined);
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
