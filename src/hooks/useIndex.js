import { useCallback, useEffect, useRef, useState } from 'react';
import { clearChunks, fetchDatabase } from '../lib/api.js';

const REFRESH_MS = 30 * 60 * 1000;

export function useIndex() {
  const [state, setState] = useState({ status: 'loading' });
  const [tick, setTick] = useState(0);
  const started = useRef(0);
  const reload = useCallback(() => setTick(n => n + 1), []);

  useEffect(() => {
    const visible = () => {
      if (!document.hidden && Date.now() - started.current >= REFRESH_MS) reload();
    };
    const timer = setInterval(visible, REFRESH_MS);
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('online', reload);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('online', reload);
    };
  }, [reload]);

  useEffect(() => {
    let alive = true;
    started.current = Date.now();
    if (tick) setState(s => ({ ...s, refreshing: true }));
    fetchDatabase(tick > 0).then(result => {
      if (!alive) return;
      clearChunks();
      setState({ status: 'ready', ...result, checkedAt: result.offline ? null : Date.now() });
    }).catch(error => {
      if (!alive) return;
      setState(s => s.status === 'ready'
        ? { ...s, refreshing: false, refreshError: error.message, offline: true }
        : { status: 'error', error: error.message });
    });
    return () => { alive = false; };
  }, [tick]);
  return { ...state, reload };
}
