import { create } from 'zustand';
import { db, withMutationTrackingSuppressed } from '@/database/db';
import { onTaskCompleted, taskRepository } from '@/repositories';
import { gistSyncService } from '@/services/gistSyncService';
import type { ActiveTimerState, StudyCategory, StudySession, TimerMode } from '@/types';
import { createId } from '@/utils/cn';
import { resolveAttributionDateForTask } from '@/utils/date';

const savedTokens = new Set<string>();
const STALE_NOTIFICATION_THRESHOLD_MS = 5 * 60_000;

export function playCompletionTone(): void {
  try {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const freqs = [523.25, 659.25, 783.99];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = f;
      gain.gain.setValueAtTime(0.001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.14 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.36);
    });
  } catch {
    // Ignore audio context blocks
  }
}

export async function triggerBrowserNotification(title: string, body: string): Promise<void> {
  if (typeof Notification === 'undefined') return;
  if (Notification.permission !== 'granted') return;

  const options: NotificationOptions = {
    body,
    icon: './icons/icon-192.png',
    badge: './icons/icon-192.png',
    tag: 'devsprint-timer',
  };

  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, options);
        return;
      }
    }
  } catch {
    // Fall back to window Notification constructor
  }

  try {
    new Notification(title, options);
  } catch {
    // Ignore environments restricting Notification constructor (e.g. Android without SW)
  }
}

export function getModeDurationMinutes(
  mode: TimerMode,
  customMinutes: number,
  prefs: { pomodoroMinutes: number; focusMinutes: number; shortBreakMinutes: number; longBreakMinutes: number }
): number | null {
  switch (mode) {
    case 'stopwatch':
      return null;
    case 'pomodoro':
      return prefs.pomodoroMinutes;
    case 'focus50':
      return prefs.focusMinutes;
    case 'short_break':
      return prefs.shortBreakMinutes;
    case 'long_break':
      return prefs.longBreakMinutes;
    case 'custom':
      return Math.max(1, customMinutes);
  }
}

export function computeElapsedMs(timer: ActiveTimerState, nowMs = Date.now()): number {
  const runningDelta =
    timer.status === 'running' && timer.startedAtMs !== null ? Math.max(0, nowMs - timer.startedAtMs) : 0;
  return timer.accumulatedMs + runningDelta;
}

interface TimerStoreState {
  timer: ActiveTimerState;
  initialized: boolean;
  customMinutes: number;
  completionTriggeredToken: string | null;
  hydrate: () => Promise<void>;
  setCustomMinutes: (mins: number) => void;
  configure: (
    patch: Partial<
      Pick<
        ActiveTimerState,
        'mode' | 'category' | 'taskId' | 'notes' | 'targetMs' | 'autoCompleteTask' | 'allowPostCompletion'
      >
    >
  ) => Promise<void>;
  start: () => Promise<void>;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  reset: () => Promise<void>;
  stopAndSave: (
    overrideNotes?: string,
    options?: { completedTarget?: boolean; endedAtMs?: number }
  ) => Promise<StudySession | null>;
  checkTargetCompletion: () => Promise<StudySession | null>;
}

const DEFAULT_TIMER: ActiveTimerState = {
  id: 'active',
  mode: 'pomodoro',
  status: 'idle',
  startedAtMs: null,
  accumulatedMs: 0,
  targetMs: 25 * 60_000,
  category: 'DSA',
  taskId: null,
  notes: '',
  sessionToken: null,
  autoCompleteTask: false,
  allowPostCompletion: false,
};

export const useTimerStore = create<TimerStoreState>((set, get) => ({
  timer: DEFAULT_TIMER,
  initialized: false,
  customMinutes: 45,
  completionTriggeredToken: null,

  hydrate: async () => {
    const stored = await db.activeTimer.get('active');
    if (stored) {
      const syncedCustom =
        stored.mode === 'custom' && stored.targetMs !== null
          ? Math.max(1, Math.min(360, Math.round(stored.targetMs / 60_000)))
          : undefined;
      set((state) => ({
        timer: stored,
        initialized: true,
        customMinutes: syncedCustom ?? state.customMinutes,
        completionTriggeredToken: stored.status === 'idle' ? null : state.completionTriggeredToken,
      }));
    } else {
      await withMutationTrackingSuppressed(() => db.activeTimer.put(DEFAULT_TIMER));
      set({ timer: DEFAULT_TIMER, initialized: true, completionTriggeredToken: null });
    }
  },

  setCustomMinutes: (mins) => set({ customMinutes: Math.max(1, Math.min(360, mins)) }),

  configure: async (patch) => {
    const current = get().timer;
    if (current.status !== 'idle') return;
    const next: ActiveTimerState = { ...current, ...patch, updatedAt: new Date().toISOString() };
    set({ timer: next });
    await db.activeTimer.put(next);
  },

  start: async () => {
    const current = get().timer;
    if (current.status === 'running') return;
    const next: ActiveTimerState = {
      ...current,
      status: 'running',
      startedAtMs: Date.now(),
      accumulatedMs: current.status === 'idle' ? 0 : current.accumulatedMs,
      sessionToken: current.sessionToken ?? createId('sess-tok'),
      updatedAt: new Date().toISOString(),
    };
    set({ timer: next, completionTriggeredToken: null });
    await db.activeTimer.put(next);
    void gistSyncService.flushAutoPush();
  },

  pause: async () => {
    const current = get().timer;
    if (current.status !== 'running') return;
    const elapsed = computeElapsedMs(current);
    const next: ActiveTimerState = {
      ...current,
      status: 'paused',
      startedAtMs: null,
      accumulatedMs: elapsed,
      updatedAt: new Date().toISOString(),
    };
    set({ timer: next });
    await db.activeTimer.put(next);
    void gistSyncService.flushAutoPush();
  },

  resume: async () => {
    const current = get().timer;
    if (current.status !== 'paused') return;
    const next: ActiveTimerState = {
      ...current,
      status: 'running',
      startedAtMs: Date.now(),
      updatedAt: new Date().toISOString(),
    };
    set({ timer: next });
    await db.activeTimer.put(next);
    void gistSyncService.flushAutoPush();
  },

  reset: async () => {
    const current = get().timer;
    const next: ActiveTimerState = {
      ...current,
      status: 'idle',
      startedAtMs: null,
      accumulatedMs: 0,
      sessionToken: null,
      autoCompleteTask: false,
      allowPostCompletion: false,
      updatedAt: new Date().toISOString(),
    };
    await db.activeTimer.put(next);
    set({ timer: next, completionTriggeredToken: null });
    void gistSyncService.flushAutoPush();
  },

  stopAndSave: async (overrideNotes, options) => {
    const current = get().timer;
    if (current.status === 'idle' && current.accumulatedMs === 0) return null;

    const nowMs = options?.endedAtMs ?? Date.now();
    const token = current.sessionToken;

    // Reset timer state first so duplicate calls cannot double-save
    const resetTimer: ActiveTimerState = {
      ...current,
      status: 'idle',
      startedAtMs: null,
      accumulatedMs: 0,
      sessionToken: null,
      autoCompleteTask: false,
      allowPostCompletion: false,
      updatedAt: new Date().toISOString(),
    };
    set({ timer: resetTimer, completionTriggeredToken: null });
    await db.activeTimer.put(resetTimer);
    void gistSyncService.flushAutoPush();

    // Do not log breaks as academic study sessions
    if (current.mode === 'short_break' || current.mode === 'long_break') {
      return null;
    }

    const linkedTask = current.taskId ? await db.tasks.get(current.taskId) : undefined;
    const isCountdown = current.targetMs !== null && current.mode !== 'stopwatch';

    let effectiveEndMs = nowMs;
    if (isCountdown && current.targetMs !== null && current.status === 'running' && current.startedAtMs !== null) {
      const remainingToTargetMs = Math.max(0, current.targetMs - current.accumulatedMs);
      const targetReachedAtMs = current.startedAtMs + remainingToTargetMs;
      effectiveEndMs = Math.min(effectiveEndMs, targetReachedAtMs);
    }

    // If the linked task was already marked completed earlier (e.g. from another screen or phone before sleep),
    // never count sleep hours after that completion timestamp — unless the user explicitly confirmed an extra
    // practice session on a completed task.
    if (!current.allowPostCompletion && linkedTask?.status === 'completed' && linkedTask.completedAt) {
      const taskCompletedMs = new Date(linkedTask.completedAt).getTime();
      if (!Number.isNaN(taskCompletedMs)) {
        if (
          current.status === 'running' &&
          current.startedAtMs !== null &&
          current.accumulatedMs === 0 &&
          taskCompletedMs < current.startedAtMs
        ) {
          return null;
        }
        effectiveEndMs = Math.min(effectiveEndMs, taskCompletedMs);
      }
    }

    const rawElapsedMs = computeElapsedMs(current, effectiveEndMs);
    const totalMs =
      isCountdown && current.targetMs !== null
        ? Math.min(rawElapsedMs, current.targetMs)
        : rawElapsedMs;

    if (totalMs < 15_000) {
      // Ignore accidental < 15 second taps
      return null;
    }

    const durationMinutes = Math.max(1, Math.round(totalMs / 60_000));
    const shouldAutoComplete = Boolean(
      options?.completedTarget &&
        current.autoCompleteTask &&
        current.taskId &&
        linkedTask?.status !== 'completed'
    );

    if (token && savedTokens.has(token)) {
      return null;
    }
    if (token) {
      const syncedDuplicate = await db.studySessions
        .filter((s) => s.sessionToken === token)
        .first();
      if (syncedDuplicate) {
        savedTokens.add(token);
        return null;
      }
      savedTokens.add(token);
    }

    const settings = await db.settings.get('default');
    const sessionDate = resolveAttributionDateForTask(
      linkedTask?.scheduledDate,
      settings?.timezone ?? 'Asia/Kolkata',
      new Date(effectiveEndMs)
    );
    const category: StudyCategory = linkedTask?.category ?? current.category;

    const session: StudySession = {
      id: createId('sess'),
      date: sessionDate,
      category,
      durationMinutes,
      startedAt: new Date(effectiveEndMs - totalMs).toISOString(),
      endedAt: new Date(effectiveEndMs).toISOString(),
      mode: current.mode,
      taskId: current.taskId,
      taskTitle: linkedTask?.title ?? null,
      notes: overrideNotes ?? current.notes,
      isManual: false,
      sessionToken: token,
      createdAt: new Date().toISOString(),
    };

    await db.transaction('rw', [db.studySessions, db.tasks], async () => {
      await db.studySessions.put(session);
      if (linkedTask) {
        await db.tasks.update(linkedTask.id, {
          actualMinutes: (linkedTask.actualMinutes || 0) + durationMinutes,
          updatedAt: new Date().toISOString(),
        });
      }
    });

    if (shouldAutoComplete && linkedTask) {
      await taskRepository.setTaskStatus(linkedTask.id, 'completed');
    }

    return session;
  },

  checkTargetCompletion: async () => {
    const { timer, completionTriggeredToken } = get();
    if (timer.status !== 'running' || timer.targetMs === null) return null;
    const elapsed = computeElapsedMs(timer);
    if (elapsed < timer.targetMs) return null;
    if (timer.sessionToken && completionTriggeredToken === timer.sessionToken) return null;

    // Double-check persisted IndexedDB state so a racing pause() or newer synced state cannot auto-complete
    const persisted = await db.activeTimer.get('active');
    if (
      persisted &&
      (persisted.status !== 'running' || persisted.sessionToken !== timer.sessionToken)
    ) {
      set({ timer: persisted, completionTriggeredToken: null });
      return null;
    }

    set({ completionTriggeredToken: timer.sessionToken });
    const linkedTask = timer.taskId ? await db.tasks.get(timer.taskId) : undefined;
    const overdueByMs = elapsed - timer.targetMs;

    // Suppress stale sound/notifications when opening hours later (or if task was already completed elsewhere)
    const shouldNotify =
      overdueByMs <= STALE_NOTIFICATION_THRESHOLD_MS && linkedTask?.status !== 'completed';

    if (shouldNotify) {
      const settings = await db.settings.get('default');
      if (settings?.timerPreferences.soundEnabled) {
        playCompletionTone();
      }
      if (settings?.timerPreferences.notificationsEnabled) {
        await triggerBrowserNotification(
          'DevSprint Timer Complete',
          timer.mode === 'short_break' || timer.mode === 'long_break'
            ? 'Break finished! Ready to jump back in.'
            : `${Math.round(timer.targetMs / 60_000)}m ${timer.category} focus session completed.`
        );
      }
    }

    return get().stopAndSave(undefined, {
      completedTarget: linkedTask?.status !== 'completed',
    });
  },
}));

// Automatically stop and save an active/paused timer whenever its linked task is manually completed
onTaskCompleted(async (taskId, completedAtIso) => {
  const { timer, stopAndSave } = useTimerStore.getState();
  if (timer.status !== 'idle' && timer.taskId === taskId) {
    const parsedMs = new Date(completedAtIso).getTime();
    await stopAndSave(undefined, {
      endedAtMs: Number.isNaN(parsedMs) ? Date.now() : parsedMs,
    });
  }
});
