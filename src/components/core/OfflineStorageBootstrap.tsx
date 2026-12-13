'use client';

import { formatUiDateTime } from '@/lib/date-display';
import { useEffect, useMemo, useState } from 'react';
import { createLogger } from '@/lib/logger';
import { OfflineQueueStorage } from '@/lib/offline-queue-storage';
import { useOfflineSync } from '@/hooks/useOfflineSync';
import { useAuthStore } from '@/stores/authStore';
import {
  OFFLINE_CACHE_STATE_EVENT,
  type OfflineCacheStateEventDetail,
} from '@/lib/api';

const logger = createLogger('offlineStorageBootstrap');
const CLIENT_BUILD_VERSION = process.env.NEXT_PUBLIC_BUILD_VERSION || 'local';
const BUILD_VERSION_CHECK_INTERVAL_MS = 60_000;

function isComparableBuildVersion(value: unknown): value is string {
  return typeof value === 'string'
    && value.length > 0
    && value !== 'unknown'
    && value !== 'local';
}

export async function registerCoreServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (
    typeof window === 'undefined' ||
    !('serviceWorker' in navigator) ||
    process.env.NODE_ENV === 'development'
  ) {
    return null;
  }

  const workerUrl = `/sw.js?v=${encodeURIComponent(CLIENT_BUILD_VERSION)}`;
  const registration = await navigator.serviceWorker.register(workerUrl, { scope: '/' });

  // Do not rely on the browser's periodic service-worker update interval. Check
  // on each app bootstrap so a newly deployed shell/cache version is discovered
  // promptly; the worker's skipWaiting/claim flow then evicts the prior cache.
  await registration.update().catch(() => undefined);
  return registration;
}

/**
 * Mount the replay engine only after the auth store has established a current
 * user. This avoids treating the login screen as a sync failure while still
 * making replay a platform concern instead of a particular Repairs page.
 */
export function OfflineReplayRuntime() {
  useOfflineSync();
  return null;
}

/**
 * Initializes shared offline platform services as soon as the app hydrates and
 * keeps an explicit, persistent indicator whenever any work-order section is
 * being displayed from a cached snapshot rather than a live server response.
 */
export function OfflineStorageBootstrap() {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const [cachedEndpoints, setCachedEndpoints] = useState<Record<string, string>>({});
  const [serverBuildVersion, setServerBuildVersion] = useState<string | null>(null);
  // A service-worker lifecycle event is not proof of a release change.
  // Derive the warning from the latest verified server build only.
  const updateAvailable = isComparableBuildVersion(CLIENT_BUILD_VERSION)
    && isComparableBuildVersion(serverBuildVersion)
    && serverBuildVersion !== CLIENT_BUILD_VERSION;

  useEffect(() => {
    void OfflineQueueStorage.getBackend()
      .then((backend) => {
        logger.info('Offline storage initialized', { backend });
      })
      .catch((error: unknown) => {
        logger.error('Offline storage initialization failed', {
          error: error instanceof Error ? error.message : String(error),
        });
      });

    let disposed = false;
    let latestCheck = 0;
    const checkBuildVersion = async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      const check = ++latestCheck;
      try {
        const response = await fetch('/api/health', {
          method: 'GET',
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        });
        if (!response.ok) return;
        const payload = await response.json() as { buildVersion?: unknown };
        const deployed = payload?.buildVersion;
        if (!isComparableBuildVersion(deployed) || disposed || check !== latestCheck) return;
        // Matching builds also replace previous mismatch evidence (e.g. after
        // a rollback). Out-of-order checks cannot resurrect an older warning.
        setServerBuildVersion(deployed);
      } catch {
        // Advisory only; resource/auth workflows continue independently.
      }
    };
    const handleControllerChange = () => {
      // Activation and claim also occur after a successful refresh or worker
      // reinstall. Recheck the deployment instead of asserting it changed.
      // Never auto-reload: a technician may have unsaved work.
      void checkBuildVersion();
    };
    const handleOnline = () => void checkBuildVersion();

    void checkBuildVersion();
    const buildVersionTimer = window.setInterval(
      () => void checkBuildVersion(),
      BUILD_VERSION_CHECK_INTERVAL_MS,
    );
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') void checkBuildVersion();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('online', handleOnline);

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);
    }

    void registerCoreServiceWorker()
      .then((registration) => {
        if (registration) {
          logger.info('CORE service worker registered', { scope: registration.scope });
        }
      })
      .catch((error: unknown) => {
        logger.error('CORE service worker registration failed', {
          error: error instanceof Error ? error.message : String(error),
        });
      });

    // Long-lived plant-floor tabs may stay open across multiple deployments.
    // Ask the browser to check for a new worker periodically instead of waiting
    // for its implementation-defined update interval.
    const serviceWorkerUpdateTimer = window.setInterval(() => {
      if (!('serviceWorker' in navigator)) return;
      void navigator.serviceWorker.getRegistration('/')
        .then((registration) => registration?.update())
        .catch(() => undefined);
    }, 5 * 60 * 1000);

    const handleCacheState = (event: Event) => {
      const detail = (event as CustomEvent<OfflineCacheStateEventDetail>).detail;
      if (!detail?.endpoint) return;

      setCachedEndpoints((previous) => {
        if (detail.cached) {
          return {
            ...previous,
            [detail.endpoint]: detail.cachedAt || new Date().toISOString(),
          };
        }

        if (!(detail.endpoint in previous)) return previous;
        const next = { ...previous };
        delete next[detail.endpoint];
        return next;
      });
    };

    window.addEventListener(OFFLINE_CACHE_STATE_EVENT, handleCacheState);
    document.documentElement.dataset.offlineCacheListenerReady = 'true';
    return () => {
      delete document.documentElement.dataset.offlineCacheListenerReady;
      disposed = true;
      window.clearInterval(buildVersionTimer);
      window.clearInterval(serviceWorkerUpdateTimer);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener(OFFLINE_CACHE_STATE_EVENT, handleCacheState);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
      }
    };
  }, []);

  const oldestCachedAt = useMemo(() => {
    const timestamps = Object.values(cachedEndpoints)
      .map((value) => Date.parse(value))
      .filter(Number.isFinite);
    if (timestamps.length === 0) return null;
    return formatUiDateTime(Math.min(...timestamps));
  }, [cachedEndpoints]);

  const staleSectionCount = Object.keys(cachedEndpoints).length;

  return (
    <>
      {isAuthenticated ? <OfflineReplayRuntime /> : null}
      {updateAvailable ? (
        <div
          role="status"
          aria-live="polite"
          data-testid="app-update-banner"
          className="fixed left-1/2 top-4 z-[110] flex w-[min(94vw,46rem)] -translate-x-1/2 items-center justify-between gap-3 rounded-xl border border-sky-300 bg-sky-50 px-4 py-3 text-sm text-sky-950 shadow-lg dark:border-sky-800 dark:bg-sky-950 dark:text-sky-100"
        >
          <div className="min-w-0">
            <strong>A different iAssetsPro version is available.</strong>{' '}
            Refresh to load the currently deployed version.
            {serverBuildVersion ? (
              <span className="ml-1 text-xs opacity-70">
                ({CLIENT_BUILD_VERSION.slice(0, 8)} → {serverBuildVersion.slice(0, 8)})
              </span>
            ) : null}
          </div>
          <button
            type="button"
            className="shrink-0 rounded-md border border-sky-400 bg-white px-3 py-1.5 font-medium text-sky-800 hover:bg-sky-100 dark:bg-sky-900 dark:text-sky-100"
            onClick={() => window.location.reload()}
          >
            Refresh now
          </button>
        </div>
      ) : null}
      {staleSectionCount > 0 ? (
        <div
          role="status"
          aria-live="polite"
          data-testid="offline-cached-data-banner"
          className="fixed bottom-4 left-1/2 z-[100] w-[min(94vw,44rem)] -translate-x-1/2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 shadow-lg dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100"
        >
          <strong>Cached work-order data is being shown.</strong>{' '}
          {staleSectionCount} section{staleSectionCount === 1 ? '' : 's'} may be stale
          {oldestCachedAt ? ` (oldest snapshot ${oldestCachedAt})` : ''}. Live server data will replace each
          section after it refreshes successfully.
        </div>
      ) : null}
    </>
  );
}
