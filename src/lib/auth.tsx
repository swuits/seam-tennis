import { Session } from '@supabase/supabase-js';
import { createContext, ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import { supabase, webBaseUrl } from './supabase';

interface AuthValue {
  session: Session | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, displayName: string) => Promise<'signedIn' | 'confirmEmail'>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  /** True after opening a password-reset link: ask for a new password. */
  recovering: boolean;
  setPassword: (password: string) => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

const friendly = (message: string): string => {
  if (/invalid login/i.test(message)) return 'That email and password do not match.';
  if (/already registered/i.test(message)) return 'An account with that email already exists. Try signing in.';
  if (/password/i.test(message) && /6/.test(message)) return 'Passwords need at least 6 characters.';
  if (/rate limit/i.test(message)) return 'Too many attempts. Wait a minute and try again.';
  return message;
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [recovering, setRecovering] = useState(false);
  const [loading, setLoading] = useState(Boolean(supabase));

  useEffect(() => {
    if (!supabase) return;
    supabase.auth
      .getSession()
      .then(({ data }) => setSession(data.session))
      .finally(() => setLoading(false));
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      setSession(next);
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const value = useMemo<AuthValue>(() => {
    const client = () => {
      if (!supabase) throw new Error('Accounts are not available in this build.');
      return supabase;
    };
    return {
      session,
      loading,
      signIn: async (email, password) => {
        const { error } = await client().auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw new Error(friendly(error.message));
      },
      signUp: async (email, password, displayName) => {
        const { data, error } = await client().auth.signUp({
          email: email.trim(),
          password,
          options: { data: { display_name: displayName.trim() } },
        });
        if (error) throw new Error(friendly(error.message));
        return data.session ? 'signedIn' : 'confirmEmail';
      },
      signOut: async () => {
        // Only this device: signing out of the phone must not sign out the iPad. Works offline too.
        const { error } = await client().auth.signOut({ scope: 'local' });
        if (error) throw new Error(friendly(error.message));
      },
      resetPassword: async (email) => {
        const { error } = await client().auth.resetPasswordForEmail(email.trim(), { redirectTo: `${webBaseUrl()}/auth` });
        if (error) throw new Error(friendly(error.message));
      },
      recovering,
      setPassword: async (password) => {
        const { error } = await client().auth.updateUser({ password });
        if (error) throw new Error(friendly(error.message));
        setRecovering(false);
      },
    };
  }, [session, loading, recovering]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
