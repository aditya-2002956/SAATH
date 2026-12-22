import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { clearContactsCache } from '../features/sos/contactsService';
import { stopTracking } from '../features/sos/tracker';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

type AuthContextValue = {
  session: Session | null;
  isLoading: boolean;
  isConfigured: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (displayName: string, email: string, password: string) => Promise<boolean>;
  resetPassword: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const didResolveSession = useRef(false);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setIsLoading(false);
      return;
    }

    let mounted = true;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      didResolveSession.current = true;
      if (mounted) {
        setSession(nextSession);
        setIsLoading(false);
      }
    });

    void supabase.auth.getSession().then(({ data, error }) => {
      if (!mounted || didResolveSession.current) return;
      if (error) console.warn('Could not restore the sign-in session:', error.message);
      setSession(data.session);
      setIsLoading(false);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    setSession(data.session);
  }, []);

  const signUp = useCallback(async (displayName: string, email: string, password: string) => {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { display_name: displayName.trim() } },
    });
    if (error) throw error;
    setSession(data.session);
    return !data.session;
  }, []);

  const resetPassword = useCallback(async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email);
    if (error) throw error;
  }, []);

  const signOut = useCallback(async () => {
    const userId = session?.user.id;
    const savedAlert = await AsyncStorage.getItem('saath.activeAlert');
    if (savedAlert) {
      try {
        if (JSON.parse(savedAlert)?.status === 'active') {
          throw new Error('End or cancel the active SOS before signing out so its status is not hidden.');
        }
      } catch (error) {
        if (error instanceof Error && error.message.startsWith('End or cancel')) throw error;
      }
    }
    const { error } = await supabase.auth.signOut();
    if (error) throw error;

    stopTracking();
    await Promise.all([
      clearContactsCache(userId).catch(() => {}),
      AsyncStorage.removeItem('saath.activeAlert').catch(() => {}),
    ]);
    setSession(null);
  }, [session?.user.id]);

  const value = useMemo(
    () => ({ session, isLoading, isConfigured: isSupabaseConfigured, signIn, signUp, resetPassword, signOut }),
    [session, isLoading, signIn, signUp, resetPassword, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider.');
  return context;
}
