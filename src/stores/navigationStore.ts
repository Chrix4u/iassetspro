import { REPAIRS_PILOT_MARKER } from '@/lib/installation-profile';
// No React import needed — startTransition does not affect Zustand set() calls
import { create } from 'zustand';
import type { PageName } from '@/types';
import { api } from '@/lib/api';

interface NavigationState {
  currentPage: PageName;
  pageParams: Record<string, string>;
  sidebarOpen: boolean;
  mobileSidebarOpen: boolean;
  enabledModules: Set<string> | null; // null = not loaded yet (non-core modules stay hidden)
  fetchModules: () => Promise<void>;
  refreshModules: () => Promise<void>; // force re-fetch, bypasses cache
  navigate: (page: PageName, params?: Record<string, string>, replace?: boolean) => void;
  goBack: () => void;
  toggleSidebar: () => void;
  toggleMobileSidebar: () => void;
  setMobileSidebarOpen: (open: boolean) => void;
}

// ============================================================================
// Browser history integration
// ============================================================================

function pushNavState(page: PageName, params: Record<string, string>, replace = false) {
  const url = buildUrl(page, params);
  const state = { [HISTORY_STATE_KEY]: true, page, params };

  if (replace) {
    window.history.replaceState(state, '', url);
  } else {
    window.history.pushState(state, '', url);
  }
}

function buildUrl(page: PageName, params: Record<string, string>): string {
  const base = `#/${page}`;
  const qs = new URLSearchParams(params).toString();
  return qs ? `${base}?${qs}` : base;
}

function parseHash(): { page: PageName; params: Record<string, string> } | null {
  const hash = window.location.hash; // e.g. #/dashboard?id=123
  if (!hash || hash === '#' || hash === '#/') {
    return null;
  }
  // Remove leading #/
  const path = hash.replace(/^#\/?/, '');
  const [pagePart, queryPart] = path.split('?');
  const page = pagePart as PageName;
  const params: Record<string, string> = {};
  if (queryPart) {
    const qs = new URLSearchParams(queryPart);
    qs.forEach((v, k) => { params[k] = v; });
  }
  return { page, params };
}

export const useNavigationStore = create<NavigationState>((set, get) => ({
  currentPage: 'dashboard',
  pageParams: {},
  sidebarOpen: true,
  mobileSidebarOpen: false,
  enabledModules: null,

  fetchModules: async () => {
    // Avoid duplicate fetches if already loaded
    if (get().enabledModules !== null) return;
    await get().refreshModules();
  },

  refreshModules: async () => {
    // Force re-fetch from API (bypasses cache). Module provisioning belongs to
    // deployment/admin workflows; ordinary users must not call admin-only setup routes.
    try {
      const res = await api.get<any[]>('/api/modules');
      if (res.success && Array.isArray(res.data)) {
        const enabled = new Set<string>();
        if(res.data.some((m:any)=>m.installationProfile==='repairs-pilot'))enabled.add(REPAIRS_PILOT_MARKER);
        res.data.forEach((m: any) => {
          const licensed = m.isCore || m.isLicensed === true;
          const operational = m.isCore || m.isOperational === true || (m.isOperational === undefined && m.isEnabled === true && m.isActive === true);
          if (licensed && operational) enabled.add(String(m.code).toLowerCase());
        });
        set({ enabledModules: enabled });
      } else {
        set({ enabledModules: new Set<string>() });
      }
    } catch {
      // Fail closed: an unavailable module registry must never reveal optional modules.
      set({ enabledModules: new Set<string>() });
    }
  },

  navigate: (page, params = {}, replace = false) => {
    set({ currentPage: page, pageParams: params, mobileSidebarOpen: false });
    pushNavState(page, params, replace);
  },

  goBack: () => {
    // Always use browser history.back() — the popstate guard will
    // prevent closing the tab/webview by pushing forward to dashboard.
    window.history.back();
  },

  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),

  toggleMobileSidebar: () => set((s) => ({ mobileSidebarOpen: !s.mobileSidebarOpen })),

  setMobileSidebarOpen: (open) => set({ mobileSidebarOpen: open }),
}));

// ============================================================================
// Global popstate listener + history guard for mobile/webview
// ============================================================================

const HISTORY_STATE_KEY = 'eam_nav';

if (typeof window !== 'undefined') {
  // Flag to detect when we just recovered from a guard entry.
  // This prevents the "back to previous page" loop after guard recovery.
  let guardRecoveryPending = false;

  const syncFromHash = () => {
    const parsed = parseHash();
    if (!parsed) return;
    useNavigationStore.setState({
      currentPage: parsed.page,
      pageParams: parsed.params,
    });
  };

  // Hash-only navigation does not fire popstate. Keep the SPA navigation
  // store synchronized when a user or integration changes #/page directly.
  window.addEventListener('hashchange', () => {
    setTimeout(syncFromHash, 0);
  });

  window.addEventListener('popstate', (event) => {
    // If we just pushed forward after hitting the guard, the browser may
    // fire popstate again as it reconciles. Ignore it and stay put.
    if (guardRecoveryPending) {
      guardRecoveryPending = false;
      // Re-push to ensure we stay on dashboard
      window.history.pushState(
        { [HISTORY_STATE_KEY]: true, page: 'dashboard', params: {} },
        '',
        buildUrl('dashboard', {})
      );
      return;
    }

    // Normal app navigation — state has our marker and a page.
    // CRITICAL: React.startTransition does NOT prevent Error #185 for Zustand
    // set() calls — it only affects React's own setState. Using setTimeout(0)
    // defers to the next macrotask, ensuring the store update fires outside
    // any ongoing React render cycle.
    if (event.state?.[HISTORY_STATE_KEY] && event.state?.page) {
      const { page, params } = event.state;
      setTimeout(() => {
        useNavigationStore.setState({
          currentPage: page as PageName,
          pageParams: params || {},
        });
      }, 0);
      return;
    }

    // Browsers can emit popstate with null state for a direct hash change even
    // though the URL already points to a valid in-app route. Preserve that
    // route instead of letting the root-history guard force Dashboard.
    const hashRoute = parseHash();
    if (hashRoute) {
      setTimeout(() => {
        useNavigationStore.setState({
          currentPage: hashRoute.page,
          pageParams: hashRoute.params,
        });
      }, 0);
      window.history.replaceState(
        { [HISTORY_STATE_KEY]: true, page: hashRoute.page, params: hashRoute.params },
        '',
        buildUrl(hashRoute.page, hashRoute.params)
      );
      return;
    }

    // Guard entry or external navigation — we've hit the bottom of app history.
    // Push forward to dashboard to prevent the tab/webview from closing.
    // This is critical for mobile browsers and webviews where pressing back
    // at the root would close the entire tab.
    // CRITICAL: Use setTimeout(0) instead of startTransition — see above.
    setTimeout(() => {
      useNavigationStore.setState({
        currentPage: 'dashboard',
        pageParams: {},
      });
    }, 0);
    window.history.pushState(
      { [HISTORY_STATE_KEY]: true, page: 'dashboard', params: {} },
      '',
      buildUrl('dashboard', {})
    );
    guardRecoveryPending = true;
  });

  // On initial load, restore from URL hash if present.
  // CRITICAL: This setTimeout(0) defers the setState to the next macrotask,
  // ensuring it fires OUTSIDE any ongoing React render cycle. Without this
  // deferral, the synchronous setState during module initialization can
  // interleave with React's concurrent rendering, causing Error #185.
  // This is especially important when the store module is first imported
  // during a render (e.g., during page navigation with dynamic imports).
  setTimeout(() => {
    const initial = parseHash();
    const initPage: PageName = initial?.page || 'dashboard';
    const initParams = initial?.params || {};

    useNavigationStore.setState({
      currentPage: initPage,
      pageParams: initParams,
    });

    // Replace current history entry with proper app state
    pushNavState(initPage, initParams, true);

    // Push a guard entry so there's always a "previous" entry to go back to.
    // This prevents the browser/webview from closing when the user presses
    // the back button while on the first app page (e.g., dashboard).
    window.history.pushState(null, '', window.location.href);
  }, 0);
}
