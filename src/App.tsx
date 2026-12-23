import { ensureShowcaseDemo } from '@/database/showcaseDemo';
import { useEffect, useState } from 'react';
import { AppRouter } from '@/app/router/AppRouter';
import { onUserDataMutated } from '@/database/db';
import { ensureDatabaseSeeded } from '@/database/seed';
import { gistSyncService } from '@/services/gistSyncService';
import { applyThemeToDocument, settingsService } from '@/services/settingsService';
import { useTimerStore } from '@/stores/timerStore';

export function App() {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let initialSyncSettled = false;

    void (async () => {
      try {
        await ensureDatabaseSeeded();
        await ensureShowcaseDemo();
        const settings = await settingsService.getSettings();
        applyThemeToDocument(settings.theme, settings.accentColor);
        await useTimerStore.getState().hydrate();

        if (active) setReady(true);

        // Wait briefly for initial Cloud Sync pull before checking stale timer completion
        try {
          const pullPromise = gistSyncService.pullAndMergeIfNewer(true).then((res) => {
            if (res.updated) {
              return useTimerStore.getState().hydrate();
            }
          });
          await Promise.race([
            pullPromise,
            new Promise((resolve) => setTimeout(resolve, 2500)),
          ]);
        } finally {
          initialSyncSettled = true;
          void useTimerStore.getState().checkTargetCompletion();
        }
      } catch (err) {
        initialSyncSettled = true;
        console.error('Failed to initialize DevSprint database:', err);
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to initialize local database');
        }
      }
    })();

    // Background target completion polling when timer is running anywhere in the app
    const interval = setInterval(() => {
      if (!initialSyncSettled) return;
      void useTimerStore.getState().checkTargetCompletion();
    }, 1000);

    // Hands-free debounced auto-push when local data changes, and auto-pull when tab refocuses
    const unsubscribeMutations = onUserDataMutated(() => {
      gistSyncService.scheduleAutoPush();
    });
    const pullAndRefreshTimer = () => {
      void gistSyncService.pullAndMergeIfNewer(false).then((res) => {
        if (res.updated) {
          void useTimerStore.getState().hydrate();
        }
      });
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        pullAndRefreshTimer();
      } else {
        gistSyncService.flushIfPending();
      }
    };
    const onPageHide = () => {
      gistSyncService.flushIfPending();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', pullAndRefreshTimer);
    window.addEventListener('pagehide', onPageHide);

    return () => {
      active = false;
      clearInterval(interval);
      unsubscribeMutations();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', pullAndRefreshTimer);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, []);

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg p-6 text-center text-text-primary">
        <div className="max-w-md rounded-2xl border border-red-500/40 bg-bg-surface p-6 space-y-3">
          <h1 className="text-lg font-bold">Database Initialization Error</h1>
          <p className="text-sm text-text-secondary">{error}</p>
        </div>
      </div>
    );
  }

  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg text-text-secondary">
        <div className="flex flex-col items-center gap-3">
          <img src="./icons/logo.svg" alt="DevSprint" className="h-12 w-12 rounded-xl" />
          <p className="text-sm font-medium">Loading DevSprint workspace...</p>
        </div>
      </div>
    );
  }

  return <AppRouter />;
}

export default App;
