import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { loadAll } from '../api/load.js';
import { setPeople } from '../lib/people.js';

const TABLES = ['messages', 'tasks', 'topics', 'topic_members', 'notifications', 'projects', 'project_members', 'components', 'profiles', 'project_invites'];

// Loads the user's data, keeps it fresh through Supabase Realtime and reloads
// whenever the app comes back to the foreground (iOS suspends the websocket).
export function useLiveData(userId) {
  const [state, setState] = useState({ status: 'idle' });
  const [live, setLive] = useState('connecting'); // connecting | live | offline
  const timer = useRef(null);
  const running = useRef(false);
  const again = useRef(false);

  const reload = useCallback(async () => {
    if (!userId) return;
    if (running.current) { again.current = true; return; } // coalesce bursts of events
    running.current = true;
    try {
      do {
        again.current = false;
        const data = await loadAll(userId);
        setPeople(data.people);
        setState({ status: 'ready', data, at: Date.now() });
      } while (again.current);
    } catch (e) {
      setState(prev => (prev.status === 'ready' ? { ...prev, stale: e.message || String(e) } : { status: 'error', error: e.message || String(e) }));
    } finally {
      running.current = false;
    }
  }, [userId]);

  const reloadSoon = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(reload, 120);
  }, [reload]);

  useEffect(() => {
    if (!userId) { setState({ status: 'idle' }); return undefined; }
    setState({ status: 'loading' });
    reload();

    let channel = supabase.channel('fd-live-' + userId);
    for (const table of TABLES) channel = channel.on('postgres_changes', { event: '*', schema: 'public', table }, reloadSoon);
    channel.subscribe(status => {
      if (status === 'SUBSCRIBED') { setLive('live'); reloadSoon(); } // catch up anything missed while connecting
      else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') setLive('offline');
    });

    const onWake = () => { if (document.visibilityState === 'visible') reloadSoon(); };
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('online', reloadSoon);
    window.addEventListener('focus', onWake);
    return () => {
      clearTimeout(timer.current);
      supabase.removeChannel(channel);
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('online', reloadSoon);
      window.removeEventListener('focus', onWake);
    };
  }, [userId, reload, reloadSoon]);

  return { state, setState, reload: reloadSoon, live };
}
