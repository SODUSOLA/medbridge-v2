import { useEffect, useState } from 'react';

export type Page = 'overview' | 'demand' | 'inventory' | 'procurement' | 'network' | 'signals' | 'impact' | 'settings';
export const PAGES: Page[] = ['overview', 'demand', 'inventory', 'procurement', 'network', 'signals', 'impact', 'settings'];

export interface Route { page: Page; params: Record<string, string> }

/*
 * Routing keeps the current view in memory and mirrors only the page name to a plain hash (#demand),
 * so links stay bookmarkable while working inside sandboxed hosts. Deep-link params live in memory.
 * `settings` is mirrored as #app-settings to avoid colliding with host-reserved hash names.
 */
const toHash = (p: Page) => (p === 'settings' ? 'app-settings' : p);
const fromHash = (h: string): Page | null => {
  const name = h.replace(/^#\/?/, '').split(/[?/]/)[0];
  if (name === 'app-settings') return 'settings';
  return PAGES.includes(name as Page) ? (name as Page) : null;
};

let current: Route = (() => {
  try {
    return { page: fromHash(window.location.hash) ?? 'overview', params: {} };
  } catch {
    return { page: 'overview', params: {} };
  }
})();
const listeners = new Set<(r: Route) => void>();

function emit() {
  listeners.forEach((l) => l(current));
}

export function navigate(page: Page, params: Record<string, string> = {}) {
  current = { page, params };
  try {
    const h = `#${toHash(page)}`;
    if (window.location.hash !== h) history.replaceState(null, '', h);
  } catch { /* hash sync is optional */ }
  emit();
  try { window.scrollTo({ top: 0 }); } catch { /* ignore */ }
}

export function useRoute(): Route {
  const [r, setR] = useState<Route>(current);
  useEffect(() => {
    const l = (x: Route) => setR(x);
    listeners.add(l);
    const onHash = () => {
      const p = fromHash(window.location.hash);
      if (p && p !== current.page) { current = { page: p, params: {} }; emit(); }
    };
    window.addEventListener('hashchange', onHash);
    return () => { listeners.delete(l); window.removeEventListener('hashchange', onHash); };
  }, []);
  return r;
}
