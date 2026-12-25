import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db, onUserDataMutated } from '@/database/db';
import { ensureDatabaseSeeded } from '@/database/seed';
import {
  habitRepository,
  taskRepository,
} from '@/repositories';
import { createId } from '@/utils/cn';
import { calculateHabitStats } from '@/utils/habits';
import { backupService } from '@/services/backupService';
import {
  clearGistConfig,
  decryptPayloadText,
  encryptPayloadText,
  gistSyncService,
  saveGistConfig,
} from '@/services/gistSyncService';
import { revisionService } from '@/services/revisionService';
import { settingsService } from '@/services/settingsService';
import {
  shouldAutoMoveTaskToTodayOnStart,
  startTimerForTask,
} from '@/services/taskTimerService';
import {
  computeElapsedMs,
  triggerBrowserNotification,
  useTimerStore,
} from '@/stores/timerStore';

describe('IndexedDB Persistence, Seeding & Services', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
    await ensureDatabaseSeeded();
    await useTimerStore.getState().reset();
  });

  it('starts the showcase with examples and no personal progress', async () => {
    expect(db.name).toBe('devsprint-generic-showcase-v2');
    expect((await db.settings.get('default'))?.userName).toBe('Developer');
    expect(await db.roadmapDays.count()).toBe(7);
    const tasks = await db.tasks.toArray();
    expect(tasks.length).toBeGreaterThan(0);
    expect(tasks.every((task) => task.status === 'pending' && task.actualMinutes === 0)).toBe(true);
    expect(await db.studySessions.count()).toBe(0);
    expect(await db.dsaProblems.count()).toBe(0);
    expect(await db.notes.count()).toBe(0);
    expect((await db.activeTimer.get('active'))?.status).toBe('idle');
  });

  it('seeds idempotently without overwriting existing completed task progress', async () => {
    const firstTask = await db.tasks.get('rm-day-001-dsa');
    expect(firstTask).toBeDefined();

    await taskRepository.setTaskStatus('rm-day-001-dsa', 'completed');
    await ensureDatabaseSeeded();

    const afterReseed = await db.tasks.get('rm-day-001-dsa');
    expect(afterReseed?.status).toBe('completed');
    expect(await db.roadmapDays.count()).toBe(7);
  });

  it('shifts roadmap dates when preparation startDate changes while preserving completed tasks', async () => {
    await taskRepository.setTaskStatus('rm-day-001-dsa', 'completed');
    await settingsService.updateSettings({ startDate: '2026-12-21' });

    const day1 = await db.roadmapDays.get('day-001');
    const task1 = await db.tasks.get('rm-day-001-dsa');
    expect(day1?.date).toBe('2026-12-21');
    expect(task1?.scheduledDate).toBe('2026-12-21');
    expect(task1?.status).toBe('completed');
  });

  it('schedules spaced repetition without duplicates and advances intervals on revision', async () => {
    const first = await revisionService.scheduleForEntity({
      entityType: 'dsa',
      entityId: 'dsa-kadane',
      title: "Kadane's Algorithm",
      category: 'DSA · Arrays',
    });
    expect(first.created).toBe(true);
    expect(first.entry.intervalDays).toBe(1);

    const dup = await revisionService.scheduleForEntity({
      entityType: 'dsa',
      entityId: 'dsa-kadane',
      title: "Kadane's Algorithm",
      category: 'DSA · Arrays',
    });
    expect(dup.created).toBe(false);

    const revised = await revisionService.markAsRevised(first.entry.id, 4, 'Clean O(N)');
    expect(revised?.stepIndex).toBe(1);
    expect(revised?.intervalDays).toBe(3);
    expect(revised?.history).toHaveLength(1);
  });

  it('computes study timer elapsed ms via timestamps and records session once', async () => {
    const store = useTimerStore.getState();
    await store.hydrate();
    await store.configure({ mode: 'stopwatch', targetMs: null, category: 'DSA' });
    await store.start();

    const runningState = useTimerStore.getState().timer;
    expect(runningState.status).toBe('running');
    const simulatedFutureMs = (runningState.startedAtMs ?? Date.now()) + 120_000;
    expect(computeElapsedMs(runningState, simulatedFutureMs)).toBeGreaterThanOrEqual(120_000);

    // Force accumulated >= 60s so stopAndSave records a session
    await db.activeTimer.update('active', { accumulatedMs: 120_000 });
    await useTimerStore.getState().hydrate();
    const saved = await useTimerStore.getState().stopAndSave('Test focus');
    expect(saved).not.toBeNull();
    expect(saved?.durationMinutes).toBeGreaterThanOrEqual(2);

    // Calling stopAndSave again should not duplicate
    const second = await useTimerStore.getState().stopAndSave();
    expect(second).toBeNull();
  });

  it('validates, exports, and restores JSON backup cleanly', async () => {
    await taskRepository.setTaskStatus('rm-day-002-dsa', 'completed');
    const payload = await backupService.createBackupPayload();
    const json = JSON.stringify(payload);

    const preview = backupService.validateAndPreview(json);
    expect(preview.valid).toBe(true);
    expect(preview.counts?.completedTasks).toBeGreaterThanOrEqual(1);

    await backupService.resetAllData();
    const resetTask = await db.tasks.get('rm-day-002-dsa');
    expect(resetTask?.status).toBe('pending');

    await backupService.importBackup(payload, 'replace');
    const restoredTask = await db.tasks.get('rm-day-002-dsa');
    expect(restoredTask?.status).toBe('completed');
  });

  it('encrypts and decrypts backup payload text with AES-GCM passphrase', async () => {
    const sample = JSON.stringify({ hello: 'DevSprint', count: 112 });
    const encrypted = await encryptPayloadText(sample, 'my-secret-pass');
    expect(encrypted).toContain('"encrypted": true');
    expect(encrypted).not.toContain('DevSprint');

    const decrypted = await decryptPayloadText(encrypted, 'my-secret-pass');
    expect(decrypted).toBe(sample);

    await expect(decryptPayloadText(encrypted, 'wrong-pass')).rejects.toThrow();
  });

  it('uses ServiceWorkerRegistration.showNotification when available for Android Chrome support', async () => {
    const showNotification = vi.fn().mockResolvedValue(undefined);
    const origNotification = globalThis.Notification;
    Object.defineProperty(globalThis, 'Notification', {
      configurable: true,
      value: { permission: 'granted' },
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        getRegistration: vi.fn().mockResolvedValue({ showNotification }),
      },
    });

    await triggerBrowserNotification('Test Title', 'Test Body');
    expect(showNotification).toHaveBeenCalledWith(
      'Test Title',
      expect.objectContaining({ body: 'Test Body', tag: 'devsprint-timer' })
    );

    Object.defineProperty(globalThis, 'Notification', {
      configurable: true,
      value: origNotification,
    });
  });

  it('triggers mutation listener on user edits but suppresses during seed and backup import', async () => {
    let mutationCount = 0;
    const unsub = onUserDataMutated(() => {
      mutationCount += 1;
    });

    // Seeding and backup import must not trigger auto-push mutations
    await ensureDatabaseSeeded();
    const payload = await backupService.createBackupPayload();
    await backupService.importBackup(payload, 'merge');
    expect(mutationCount).toBe(0);

    // Real user edit must trigger mutation listener once committed
    await taskRepository.setTaskStatus('rm-day-003-dsa', 'completed');
    expect(mutationCount).toBeGreaterThanOrEqual(1);

    unsub();
  });

  it('tracks daily habit multi-counts, streaks, and deletion without losing consistency', async () => {
    const now = new Date().toISOString();
    const habit = {
      id: createId('habit'),
      title: 'Evening Walk',
      description: '',
      category: 'Health & Fitness',
      color: '#10B981',
      icon: 'heart' as const,
      frequency: 'daily' as const,
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
      targetPerDay: 2,
      reminderTime: '',
      startDate: '2026-12-10',
      subSteps: [],
      archived: false,
      isSeeded: false,
      createdAt: now,
      updatedAt: now,
    };
    await habitRepository.saveHabit(habit);

    await habitRepository.upsertLog({ habit, date: '2026-12-12', count: 2 });
    const partial = await habitRepository.upsertLog({ habit, date: '2026-12-13', count: 1 });
    expect(partial.completed).toBe(false);

    const completed = await habitRepository.upsertLog({ habit, date: '2026-12-13', count: 2 });
    expect(completed.completed).toBe(true);

    const allLogs = await db.habitLogs.where('habitId').equals(habit.id).toArray();
    const stats = calculateHabitStats(habit, allLogs, '2026-12-13');
    expect(stats.currentStreak).toBe(2);
    expect(stats.totalCompletions).toBe(2);

    await habitRepository.deleteHabit(habit.id);
    expect(await db.habits.get(habit.id)).toBeUndefined();
    expect(await db.habitLogs.where('habitId').equals(habit.id).count()).toBe(0);
  });

  it('moves any previously in-progress study task back to pending when another task becomes in_progress', async () => {
    const t1 = await taskRepository.createCustomTask({
      dayNumber: null,
      scheduledDate: '2026-12-15',
      originalDate: '2026-12-15',
      title: 'Task One',
      description: '',
      subtopics: [],
      category: 'DSA',
      priority: 'high',
      status: 'pending',
      estimatedMinutes: 60,
      actualMinutes: 0,
      notes: '',
      resourceUrls: [],
      subtasks: [],
      linkedSyllabusIds: [],
    });
    const t2 = await taskRepository.createCustomTask({
      dayNumber: null,
      scheduledDate: '2026-12-15',
      originalDate: '2026-12-15',
      title: 'Task Two',
      description: '',
      subtopics: [],
      category: 'Development',
      priority: 'medium',
      status: 'pending',
      estimatedMinutes: 60,
      actualMinutes: 0,
      notes: '',
      resourceUrls: [],
      subtasks: [],
      linkedSyllabusIds: [],
    });
    const t3 = await taskRepository.createCustomTask({
      dayNumber: null,
      scheduledDate: '2026-12-15',
      originalDate: '2026-12-15',
      title: 'Task Three',
      description: '',
      subtopics: [],
      category: 'CS',
      priority: 'low',
      status: 'completed',
      estimatedMinutes: 30,
      actualMinutes: 30,
      notes: '',
      resourceUrls: [],
      subtasks: [],
      linkedSyllabusIds: [],
    });

    await taskRepository.setTaskStatus(t1.id, 'in_progress');
    expect((await db.tasks.get(t1.id))?.status).toBe('in_progress');

    // Start Task Two without completing Task One -> Task One moves to pending; Task Three stays completed
    await taskRepository.setTaskStatus(t2.id, 'in_progress');
    expect((await db.tasks.get(t1.id))?.status).toBe('pending');
    expect((await db.tasks.get(t2.id))?.status).toBe('in_progress');
    expect((await db.tasks.get(t3.id))?.status).toBe('completed');
  });

  it('keeps linked task in_progress when stopped early and auto-completes only when timer finishes', async () => {
    await taskRepository.setTaskStatus('rm-day-001-dsa', 'in_progress');

    useTimerStore.setState({
      timer: {
        id: 'active',
        status: 'running',
        mode: 'custom',
        category: 'DSA',
        taskId: 'rm-day-001-dsa',
        startedAtMs: Date.now() - 60_000,
        accumulatedMs: 0,
        targetMs: 120_000,
        notes: '',
        sessionToken: createId('sess-tok'),
        autoCompleteTask: true,
      },
      completionTriggeredToken: null,
    });

    const earlySession = await useTimerStore.getState().stopAndSave();
    expect(earlySession?.durationMinutes).toBe(1);
    expect((await db.tasks.get('rm-day-001-dsa'))?.status).toBe('in_progress');

    useTimerStore.setState({
      timer: {
        id: 'active',
        status: 'running',
        mode: 'custom',
        category: 'DSA',
        taskId: 'rm-day-001-dsa',
        startedAtMs: Date.now() - 60_000,
        accumulatedMs: 0,
        targetMs: 60_000,
        notes: '',
        sessionToken: createId('sess-tok'),
        autoCompleteTask: true,
      },
      completionTriggeredToken: null,
    });
    await db.activeTimer.put(useTimerStore.getState().timer);

    const completed = await useTimerStore.getState().checkTargetCompletion();
    expect(completed?.durationMinutes).toBe(1);
    expect((await db.tasks.get('rm-day-001-dsa'))?.status).toBe('completed');
    expect(await db.studySessions.count()).toBe(2);
  });

  it('includes activeTimer in backups/sync hooks and deduplicates sessions by sessionToken across devices', async () => {
    let mutations = 0;
    const unsub = onUserDataMutated(() => {
      mutations++;
    });

    // Clear activeTimer so hydrate writes DEFAULT_TIMER silently without triggering auto-push
    await db.activeTimer.clear();
    const mutationsBeforeHydrate = mutations;
    await useTimerStore.getState().hydrate();
    expect(mutations).toBe(mutationsBeforeHydrate);

    const token = createId('sess-tok');
    await useTimerStore.getState().configure({
      mode: 'custom',
      category: 'DSA',
      taskId: 'rm-day-001-dsa',
      targetMs: 1_800_000,
      autoCompleteTask: true,
    });
    await useTimerStore.getState().start();
    expect(mutations).toBeGreaterThan(mutationsBeforeHydrate);

    // Export backup payload from Device A and import into Device B (fresh DB)
    const activeBeforeBackup = await db.activeTimer.get('active');
    expect(activeBeforeBackup?.status).toBe('running');
    const payload = await backupService.createBackupPayload();
    expect(payload.data.activeTimer?.[0]?.status).toBe('running');

    // Simulate Device B already completing & syncing the same sessionToken before Device A stops
    await db.studySessions.put({
      id: createId('sess'),
      date: '2026-12-15',
      category: 'DSA',
      durationMinutes: 30,
      startedAt: new Date(Date.now() - 1_800_000).toISOString(),
      endedAt: new Date().toISOString(),
      mode: 'custom',
      taskId: 'rm-day-001-dsa',
      taskTitle: 'C++ basics, functions and references',
      notes: '',
      isManual: false,
      sessionToken: useTimerStore.getState().timer.sessionToken ?? token,
      createdAt: new Date().toISOString(),
    });
    useTimerStore.setState((s) => ({
      timer: {
        ...s.timer,
        startedAtMs: Date.now() - 120_000,
      },
    }));

    const duplicateAttempt = await useTimerStore.getState().stopAndSave();
    expect(duplicateAttempt).toBeNull();
    expect(await db.studySessions.count()).toBe(1);
    expect((await db.activeTimer.get('active'))?.status).toBe('idle');

    // Verify backup restore hydrates activeTimer back cleanly
    await db.delete();
    await db.open();
    await ensureDatabaseSeeded();
    await backupService.importBackup(payload, 'merge');
    await useTimerStore.getState().hydrate();
    expect(useTimerStore.getState().timer.status).toBe('running');
    expect(useTimerStore.getState().timer.taskId).toBe('rm-day-001-dsa');
    unsub();
  });

  it('attributes timer sessions before 6:00 AM to Monday for Monday tasks and Tuesday for Tuesday tasks', async () => {
    // 2026-12-14T20:00:00.000Z = 01:30 AM IST on Tuesday 2026-12-15
    const lateNightMs = new Date('2026-12-14T20:00:00.000Z').getTime();
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(lateNightMs);
    try {
      // 1) Monday task ('rm-day-001-dsa', scheduledDate 2026-12-14) finished at 01:30 AM Tue -> recorded on Monday 2026-12-14
      useTimerStore.setState({
        timer: {
          id: 'active',
          status: 'running',
          mode: 'custom',
          category: 'DSA',
          taskId: 'rm-day-001-dsa',
          startedAtMs: lateNightMs - 60_000,
          accumulatedMs: 0,
          targetMs: 120_000,
          notes: '',
          sessionToken: createId('sess-tok'),
          autoCompleteTask: false,
        },
        completionTriggeredToken: null,
      });
      const monSession = await useTimerStore.getState().stopAndSave();
      expect(monSession?.date).toBe('2026-12-14');

      // 2) Tuesday task ('rm-day-002-dsa', scheduledDate 2026-12-15) finished at 01:30 AM Tue -> recorded on Tuesday 2026-12-15
      useTimerStore.setState({
        timer: {
          id: 'active',
          status: 'running',
          mode: 'custom',
          category: 'DSA',
          taskId: 'rm-day-002-dsa',
          startedAtMs: lateNightMs - 60_000,
          accumulatedMs: 0,
          targetMs: 120_000,
          notes: '',
          sessionToken: createId('sess-tok'),
          autoCompleteTask: false,
        },
        completionTriggeredToken: null,
      });
      const tueSession = await useTimerStore.getState().stopAndSave();
      expect(tueSession?.date).toBe('2026-12-15');
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('caps countdown sessions at targetMs, suppresses stale overnight alerts, and stops timer when task is marked completed', async () => {
    // Case A: Countdown started at 23:00 Dec 15 for 90m, laptop slept 9h24m until 08:24 Dec 16
    const startMs = new Date('2026-12-15T23:00:00+05:30').getTime();
    const wakeMs = new Date('2026-12-16T08:24:00+05:30').getTime();
    const spy = vi.spyOn(Date, 'now').mockReturnValue(wakeMs);
    const notifSpy = vi.fn();
    vi.stubGlobal('Notification', notifSpy);
    try {
      await db.settings.update('default', {
        timerPreferences: {
          pomodoroMinutes: 25,
          focusMinutes: 50,
          shortBreakMinutes: 5,
          longBreakMinutes: 15,
          soundEnabled: false,
          notificationsEnabled: true,
        },
      });

      useTimerStore.setState({
        timer: {
          id: 'active',
          status: 'running',
          mode: 'custom',
          category: 'DSA',
          taskId: 'rm-day-002-dsa', // scheduledDate 2026-12-15
          startedAtMs: startMs,
          accumulatedMs: 0,
          targetMs: 90 * 60_000,
          notes: '',
          sessionToken: createId('sess-tok'),
          autoCompleteTask: true,
        },
        completionTriggeredToken: null,
      });
      await db.activeTimer.put(useTimerStore.getState().timer);

      const session = await useTimerStore.getState().checkTargetCompletion();
      // Must log 90m (never 9h24m!) and credit 2026-12-15 (when countdown actually ended at 00:30 AM Dec 16 < 6 AM)
      expect(session?.durationMinutes).toBe(90);
      expect(session?.date).toBe('2026-12-15');
      // Must NOT trigger stale notification 9h later
      expect(notifSpy).not.toHaveBeenCalled();

      // Case B: Completing a task manually while its timer is running stops & saves actual elapsed immediately
      spy.mockRestore();
      const manualDoneMs = Date.now();
      const manualStartMs = manualDoneMs - 88 * 60_000;

      useTimerStore.setState({
        timer: {
          id: 'active',
          status: 'running',
          mode: 'custom',
          category: 'Development',
          taskId: 'rm-day-003-dev',
          startedAtMs: manualStartMs,
          accumulatedMs: 0,
          targetMs: 90 * 60_000,
          notes: '',
          sessionToken: createId('sess-tok'),
          autoCompleteTask: true,
        },
        completionTriggeredToken: null,
      });

      await taskRepository.setTaskStatus('rm-day-003-dev', 'completed');

      expect(useTimerStore.getState().timer.status).toBe('idle');
      const day3Sessions = await db.studySessions.where('taskId').equals('rm-day-003-dev').toArray();
      expect(day3Sessions).toHaveLength(1);
      expect(day3Sessions[0].durationMinutes).toBe(88);
    } finally {
      spy.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('merges activeTimer by newest updatedAt so stale running snapshots never overwrite a paused timer', async () => {
    const localPaused = {
      id: 'active' as const,
      status: 'paused' as const,
      mode: 'custom' as const,
      category: 'DSA' as const,
      taskId: 'rm-day-001-dsa',
      startedAtMs: null,
      accumulatedMs: 70 * 60_000,
      targetMs: 90 * 60_000,
      notes: '',
      sessionToken: 'tok-local',
      autoCompleteTask: true,
      updatedAt: '2026-12-21T16:30:00.000Z',
    };
    await db.activeTimer.put(localPaused);

    const staleRunningPayload = await backupService.createBackupPayload();
    staleRunningPayload.data.activeTimer = [
      {
        ...localPaused,
        status: 'running',
        startedAtMs: Date.parse('2026-12-21T15:20:00.000Z'),
        accumulatedMs: 0,
        updatedAt: '2026-12-21T15:20:00.000Z',
      },
    ];
    await backupService.importBackup(staleRunningPayload, 'merge');
    expect((await db.activeTimer.get('active'))?.status).toBe('paused');
    expect((await db.activeTimer.get('active'))?.updatedAt).toBe('2026-12-21T16:30:00.000Z');

    // Legacy snapshot without updatedAt must also not overwrite a timestamped local timer
    const legacyRunningPayload = await backupService.createBackupPayload();
    legacyRunningPayload.data.activeTimer = [
      {
        ...localPaused,
        status: 'running',
        startedAtMs: Date.parse('2026-12-21T15:20:00.000Z'),
        accumulatedMs: 0,
        updatedAt: undefined,
      },
    ];
    await backupService.importBackup(legacyRunningPayload, 'merge');
    expect((await db.activeTimer.get('active'))?.status).toBe('paused');

    // Newer remote paused snapshot SHOULD overwrite an older local running timer
    await db.activeTimer.put({
      ...localPaused,
      status: 'running',
      startedAtMs: Date.parse('2026-12-21T15:20:00.000Z'),
      accumulatedMs: 0,
      updatedAt: '2026-12-21T15:20:00.000Z',
    });
    const newerPausedPayload = await backupService.createBackupPayload();
    newerPausedPayload.data.activeTimer = [
      {
        ...localPaused,
        updatedAt: '2026-12-21T17:00:00.000Z',
      },
    ];
    await backupService.importBackup(newerPausedPayload, 'merge');
    expect((await db.activeTimer.get('active'))?.status).toBe('paused');
    expect((await db.activeTimer.get('active'))?.updatedAt).toBe('2026-12-21T17:00:00.000Z');
  });

  it('refuses to auto-complete when persisted db.activeTimer is already paused', async () => {
    const token = createId('sess-tok');
    const pausedInDb = {
      id: 'active' as const,
      status: 'paused' as const,
      mode: 'custom' as const,
      category: 'DSA' as const,
      taskId: 'rm-day-001-dsa',
      startedAtMs: null,
      accumulatedMs: 70 * 60_000,
      targetMs: 90 * 60_000,
      notes: '',
      sessionToken: token,
      autoCompleteTask: true,
      updatedAt: new Date().toISOString(),
    };
    await db.activeTimer.put(pausedInDb);

    // Simulate stale in-memory store still believing timer is running past targetMs
    useTimerStore.setState({
      timer: {
        ...pausedInDb,
        status: 'running',
        startedAtMs: Date.now() - 120 * 60_000,
        accumulatedMs: 0,
      },
      completionTriggeredToken: null,
    });

    const result = await useTimerStore.getState().checkTargetCompletion();
    expect(result).toBeNull();
    expect(useTimerStore.getState().timer.status).toBe('paused');
    expect(await db.studySessions.count()).toBe(0);
    expect((await db.tasks.get('rm-day-001-dsa'))?.status).not.toBe('completed');
  });

  it('retries flushAutoPush when a previous push is still in flight instead of dropping the update', async () => {
    let resolveFirstFetch!: (res: Response) => void;
    let fetchCalls = 0;

    const mockFetch = vi.fn(async () => {
      fetchCalls += 1;
      if (fetchCalls === 1) {
        return new Promise<Response>((resolve) => {
          resolveFirstFetch = resolve;
        });
      }
      return new Response(
        JSON.stringify({
          id: 'gist-123',
          updated_at: new Date().toISOString(),
          html_url: 'https://gist.github.com/gist-123',
          files: {},
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    vi.stubGlobal('fetch', mockFetch);
    saveGistConfig({
      token: 'ghp_test_token',
      gistId: 'gist-123',
      passphrase: '',
      autoPullOnLoad: true,
      autoPushOnChange: true,
      lastSyncedAt: null,
    });

    try {
      const firstPush = gistSyncService.flushAutoPush();
      // Give createBackupPayload() a moment to enter fetch()
      await vi.waitFor(() => {
        expect(fetchCalls).toBe(1);
      });

      const secondSynced = new Promise<void>((resolve) => {
        void gistSyncService.flushAutoPush(resolve);
      });

      resolveFirstFetch(
        new Response(
          JSON.stringify({
            id: 'gist-123',
            updated_at: new Date().toISOString(),
            html_url: 'https://gist.github.com/gist-123',
            files: {},
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

      expect(await firstPush).toBe(true);
      await secondSynced;
      expect(fetchCalls).toBe(2);
    } finally {
      clearGistConfig();
      vi.unstubAllGlobals();
    }
  });

  it('auto-moves overdue tasks to today when starting their timer while keeping pre-6am grace yesterday tasks', async () => {
    // 2026-12-25 11:30 AM IST -> overdue cutoff is 2026-12-25; past task from 2026-12-18 must auto-move to 2026-12-25
    const dec25Morning = new Date('2026-12-25T11:30:00+05:30').getTime();
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(dec25Morning);
    try {
      const dec18Task = await db.tasks.where('scheduledDate').equals('2026-12-18').first();
      expect(dec18Task).toBeDefined();
      if (!dec18Task) return;

      expect(
        shouldAutoMoveTaskToTodayOnStart(dec18Task, 'Asia/Kolkata', new Date(dec25Morning))
      ).toBe(true);

      // Before 6:00 AM on Dec 25 (e.g. 1:30 AM), Dec 24 is still in grace window and must NOT move
      const dec25LateNight = new Date('2026-12-25T01:30:00+05:30').getTime();
      expect(
        shouldAutoMoveTaskToTodayOnStart(
          { status: 'pending', scheduledDate: '2026-12-24' },
          'Asia/Kolkata',
          new Date(dec25LateNight)
        )
      ).toBe(false);

      const res = await startTimerForTask(dec18Task, {
        minutes: 60,
        autoCompleteTask: true,
        timezone: 'Asia/Kolkata',
      });

      expect(res.movedToToday).toBe(true);
      expect(res.previousScheduledDate).toBe('2026-12-18');
      expect(res.targetScheduledDate).toBe('2026-12-25');

      const updated = await db.tasks.get(dec18Task.id);
      expect(updated?.scheduledDate).toBe('2026-12-25');
      expect(updated?.status).toBe('in_progress');
      expect(updated?.originalDate).toBe('2026-12-18');
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('keeps completed tasks completed by default when running an extra timer and logs extra study minutes', async () => {
    await taskRepository.setTaskStatus('rm-day-001-dsa', 'completed');
    const completedTask = await db.tasks.get('rm-day-001-dsa');
    expect(completedTask?.status).toBe('completed');
    if (!completedTask) return;

    const startRes = await startTimerForTask(completedTask, {
      minutes: 30,
      autoCompleteTask: true,
      reopenCompletedTask: false,
      timezone: 'Asia/Kolkata',
    });

    expect(startRes.keptCompleted).toBe(true);
    expect(startRes.movedToToday).toBe(false);
    expect((await db.tasks.get('rm-day-001-dsa'))?.status).toBe('completed');

    // Simulate 10m extra practice and stopAndSave — must NOT be discarded by post-completion guard
    useTimerStore.setState((s) => ({
      timer: {
        ...s.timer,
        startedAtMs: Date.now() - 10 * 60_000,
      },
    }));
    const saved = await useTimerStore.getState().stopAndSave();
    expect(saved?.durationMinutes).toBe(10);
    expect((await db.tasks.get('rm-day-001-dsa'))?.status).toBe('completed');
    expect((await db.tasks.get('rm-day-001-dsa'))?.actualMinutes).toBe(10);
  });
});
