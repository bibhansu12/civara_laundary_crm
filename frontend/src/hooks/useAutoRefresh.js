import { useEffect } from 'react';
import { useStore } from '../context/StoreContext';

/** Pick up changes made on other devices while this page is open and visible. */
export function useAutoRefresh(enabled = true, seconds = 30) {
  const { refresh } = useStore();
  useEffect(() => {
    if (!enabled) return undefined;
    refresh();
    const timer = setInterval(() => { if (!document.hidden) refresh(); }, seconds * 1000);
    return () => clearInterval(timer);
  }, [enabled, refresh, seconds]);
}
