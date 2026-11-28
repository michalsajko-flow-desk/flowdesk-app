import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.js';

// undefined = still checking, null = signed out, object = session
export function useSession() {
  const [session, setSession] = useState(undefined);
  useEffect(() => {
    let alive = true;
    supabase.auth.getSession().then(({ data }) => { if (alive) setSession(data.session || null); });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => setSession(s || null));
    return () => { alive = false; sub.subscription.unsubscribe(); };
  }, []);
  return session;
}

export const signOut = () => supabase.auth.signOut();
