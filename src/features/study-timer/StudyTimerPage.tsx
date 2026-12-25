import { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CloudDownload,
  Download,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Square,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { STUDY_CATEGORIES } from '@/constants';
import { useSettings, useStudySessions, useTasks } from '@/hooks/useAppData';
import { taskRepository, timerRepository } from '@/repositories';
import { shouldAutoMoveTaskToTodayOnStart } from '@/services/taskTimerService';
import { gistSyncService, loadGistConfig } from '@/services/gistSyncService';
import { settingsService } from '@/services/settingsService';
import { useAppStore } from '@/stores/appStore';
import {
  computeElapsedMs,
  getModeDurationMinutes,
  triggerBrowserNotification,
  useTimerStore,
} from '@/stores/timerStore';
import type { StudyCategory, StudySession, TimerMode } from '@/types';
import { createId } from '@/utils/cn';
import {
  formatDateDisplay,
  formatMinutesToHours,
  formatStopwatch,
  getTodayInTimezone,
} from '@/utils/date';
import { exportStudySessionsCsv } from '@/utils/export';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  Input,
  Modal,
  PageHeader,
  Select,
  Textarea,
} from '@/components/ui';

const MODE_OPTIONS: { id: TimerMode; label: string }[] = [
  { id: 'pomodoro', label: '25m Pomodoro' },
  { id: 'focus50', label: '50m Focus' },
  { id: 'stopwatch', label: 'Stopwatch' },
  { id: 'custom', label: 'Custom' },
  { id: 'short_break', label: 'Short Break' },
  { id: 'long_break', label: 'Long Break' },
];

export function StudyTimerPage() {
  const settings = useSettings();
  const tasks = useTasks();
  const sessions = useStudySessions();
  const { addToast } = useAppStore();
  const {
    timer,
    customMinutes,
    setCustomMinutes,
    hydrate,
    configure,
    start,
    pause,
    resume,
    reset,
    stopAndSave,
  } = useTimerStore();

  const [, setTick] = useState(0);
  const [checkingCloudTimer, setCheckingCloudTimer] = useState(false);
  const today = getTodayInTimezone(settings.timezone);

  const [manualOpen, setManualOpen] = useState(false);
  const [editingSession, setEditingSession] = useState<StudySession | null>(null);
  const [expandedHistoryDates, setExpandedHistoryDates] = useState<Record<string, boolean>>({});
  const [manualDate, setManualDate] = useState(today);
  const [manualCategory, setManualCategory] = useState<StudyCategory>('DSA');
  const [manualMinutes, setManualMinutes] = useState(60);
  const [manualNotes, setManualNotes] = useState('');

  useEffect(() => {
    if (timer.status !== 'running') return;
    const id = setInterval(() => setTick((n) => n + 1), 500);
    const onVisible = () => setTick((n) => n + 1);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [timer.status]);

  const elapsedMs = computeElapsedMs(timer);
  const isCountdown = timer.targetMs !== null && timer.mode !== 'stopwatch';
  const remainingMs = isCountdown ? Math.max(0, (timer.targetMs ?? 0) - elapsedMs) : elapsedMs;
  const displaySeconds = isCountdown
    ? Math.ceil(remainingMs / 1000)
    : Math.floor(elapsedMs / 1000);

  const selectableTasks = useMemo(
    () =>
      tasks
        .filter((t) => t.status !== 'completed')
        .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate)),
    [tasks]
  );

  const sortedSessions = useMemo(
    () => [...sessions].sort((a, b) => b.endedAt.localeCompare(a.endedAt)),
    [sessions]
  );

  const todaySessions = useMemo(
    () => sortedSessions.filter((s) => s.date === today),
    [sortedSessions, today]
  );

  const olderSessionGroups = useMemo(() => {
    const byDate = new Map<string, StudySession[]>();
    for (const s of sortedSessions) {
      if (s.date === today) continue;
      const list = byDate.get(s.date) ?? [];
      list.push(s);
      byDate.set(s.date, list);
    }
    return Array.from(byDate.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([date, items]) => ({
        date,
        items,
        totalMinutes: items.reduce((acc, s) => acc + s.durationMinutes, 0),
      }));
  }, [sortedSessions, today]);

  const toggleHistoryDate = (date: string) => {
    setExpandedHistoryDates((prev) => ({ ...prev, [date]: !prev[date] }));
  };

  const todayMinutes = useMemo(
    () =>
      sessions
        .filter((s) => s.date === today)
        .reduce((acc, s) => acc + s.durationMinutes, 0),
    [sessions, today]
  );

  const handleModeSelect = async (mode: TimerMode) => {
    if (timer.status !== 'idle') return;
    const mins = getModeDurationMinutes(mode, customMinutes, settings.timerPreferences);
    await configure({
      mode,
      targetMs: mins !== null ? mins * 60_000 : null,
    });
  };

  const handleStartSession = async () => {
    if (timer.taskId && timer.mode !== 'short_break' && timer.mode !== 'long_break') {
      const linked = tasks.find((t) => t.id === timer.taskId);
      if (linked && linked.status !== 'completed') {
        const shouldMove = shouldAutoMoveTaskToTodayOnStart(linked, settings.timezone);
        await taskRepository.updateTask(linked.id, {
          status: 'in_progress',
          ...(shouldMove ? { scheduledDate: today } : {}),
        });
        if (shouldMove) {
          addToast({
            title: 'Moved overdue task to Today',
            description: `${linked.title} (${formatDateDisplay(linked.scheduledDate, settings.dateFormat)} -> ${formatDateDisplay(today, settings.dateFormat)})`,
            variant: 'success',
          });
        }
      }
    }
    await start();
  };

  const handleStopAndSave = async () => {
    const saved = await stopAndSave();
    if (saved) {
      addToast({
        title: `Recorded ${saved.durationMinutes}m ${saved.category} session`,
        description: timer.taskId
          ? 'Time logged. The linked task was not auto-completed because the timer was stopped early.'
          : undefined,
        variant: 'success',
      });
    } else {
      addToast({
        title: 'Timer stopped',
        description: 'Sessions under 15 seconds or break timers are not logged as study time.',
      });
    }
  };

  const handleCompleteTaskManually = async () => {
    const taskId = timer.taskId;
    if (!taskId) return;
    const saved = await stopAndSave();
    await taskRepository.setTaskStatus(taskId, 'completed');
    const taskTitle = tasks.find((t) => t.id === taskId)?.title ?? 'Linked task';
    addToast({
      title: `Completed: ${taskTitle}`,
      description: saved
        ? `Manually marked Done and recorded ${saved.durationMinutes}m.`
        : 'Manually marked Done.',
      variant: 'success',
    });
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (manualMinutes < 1) return;
    const now = new Date().toISOString();
    await timerRepository.recordSession({
      id: createId('sess'),
      date: manualDate,
      category: manualCategory,
      durationMinutes: manualMinutes,
      startedAt: now,
      endedAt: now,
      mode: 'manual',
      taskId: null,
      taskTitle: null,
      notes: manualNotes.trim(),
      isManual: true,
      createdAt: now,
    });
    setManualNotes('');
    setManualOpen(false);
    addToast({ title: `Logged ${manualMinutes}m manual session`, variant: 'success' });
  };

  const toggleNotifications = async () => {
    if (typeof Notification === 'undefined') {
      addToast({ title: 'Browser notifications not supported here', variant: 'warning' });
      return;
    }
    if (!settings.timerPreferences.notificationsEnabled) {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        addToast({ title: 'Notification permission denied', variant: 'warning' });
        return;
      }
    }
    await settingsService.updateSettings({
      timerPreferences: {
        ...settings.timerPreferences,
        notificationsEnabled: !settings.timerPreferences.notificationsEnabled,
      },
    });
  };

  const hasCloudSync = Boolean(loadGistConfig().token.trim());

  const handleSyncCloudTimer = async () => {
    setCheckingCloudTimer(true);
    try {
      const res = await gistSyncService.syncNow();
      if (res.direction === 'pulled') {
        await hydrate();
        addToast({
          title: 'Synced latest timer & tasks from cloud',
          variant: 'success',
        });
      } else {
        addToast({
          title: 'Cloud timer is up to date',
          variant: 'success',
        });
      }
    } catch (err) {
      addToast({
        title: 'Cloud sync failed',
        description: err instanceof Error ? err.message : 'Check Settings → Cloud Sync',
        variant: 'error',
      });
    } finally {
      setCheckingCloudTimer(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Study Timer"
        subtitle={`Today's recorded focus: ${formatMinutesToHours(todayMinutes)} · Timestamp-accurate across page & tab switches`}
        actions={
          <>
            {hasCloudSync && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => void handleSyncCloudTimer()}
                disabled={checkingCloudTimer}
              >
                <CloudDownload className="h-3.5 w-3.5 text-accent" />
                <span>{checkingCloudTimer ? 'Syncing...' : 'Sync Cloud Timer'}</span>
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => exportStudySessionsCsv(sessions)}
              disabled={sessions.length === 0}
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </Button>
            <Button size="sm" onClick={() => setManualOpen(true)}>
              <Plus className="h-4 w-4" />
              <span>Log Manual Session</span>
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Main Timer Widget */}
        <Card className="p-5 sm:p-6 lg:col-span-7 flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <div className="flex flex-wrap gap-1.5">
              {MODE_OPTIONS.map((m) => (
                <Button
                  key={m.id}
                  size="sm"
                  disabled={timer.status !== 'idle'}
                  variant={timer.mode === m.id ? 'primary' : 'outline'}
                  onClick={() => handleModeSelect(m.id)}
                >
                  {m.label}
                </Button>
              ))}
            </div>

            {timer.mode === 'custom' && timer.status === 'idle' && (
              <div className="flex items-center gap-2 max-w-xs">
                <label className="text-xs font-medium text-text-secondary shrink-0">
                  Minutes:
                </label>
                <Input
                  type="number"
                  min={1}
                  max={360}
                  value={customMinutes}
                  onChange={(e) => {
                    const mins = Number(e.target.value) || 1;
                    setCustomMinutes(mins);
                    void configure({ targetMs: mins * 60_000 });
                  }}
                />
              </div>
            )}

            <div className="rounded-2xl border border-border bg-bg py-8 px-4 text-center">
              <Badge variant={timer.status === 'running' ? 'success' : 'accent'}>
                {timer.status === 'idle'
                  ? 'Ready'
                  : timer.status === 'running'
                    ? 'Running'
                    : 'Paused'}{' '}
                · {timer.mode.replace('_', ' ')}
              </Badge>
              <div className="mt-3 text-5xl sm:text-6xl font-bold tracking-tight text-text-primary tabular-nums font-mono">
                {formatStopwatch(displaySeconds)}
              </div>
              <p className="mt-2 text-xs text-text-muted">
                Category: <strong>{timer.category}</strong>
                {timer.taskId
                  ? ` · Task: ${tasks.find((t) => t.id === timer.taskId)?.title ?? 'Linked'}`
                  : ''}
              </p>
              {timer.taskId && timer.mode !== 'short_break' && timer.mode !== 'long_break' && (
                <div className="mt-2 flex justify-center">
                  <Badge
                    variant={
                      timer.autoCompleteTask && timer.targetMs !== null ? 'success' : 'outline'
                    }
                  >
                    {timer.autoCompleteTask && timer.targetMs !== null
                      ? 'Auto-completes task when timer reaches 00:00'
                      : 'Manual task completion'}
                  </Badge>
                </div>
              )}
            </div>

            {/* Controls */}
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              {timer.status === 'idle' && (
                <Button size="lg" onClick={() => void handleStartSession()}>
                  <Play className="h-4 w-4" />
                  <span>Start Session</span>
                </Button>
              )}
              {timer.status === 'running' && (
                <Button size="lg" variant="secondary" onClick={pause}>
                  <Pause className="h-4 w-4" />
                  <span>Pause</span>
                </Button>
              )}
              {timer.status === 'paused' && (
                <Button size="lg" onClick={resume}>
                  <Play className="h-4 w-4" />
                  <span>Resume</span>
                </Button>
              )}
              {timer.status !== 'idle' && (
                <>
                  <Button size="lg" variant="primary" onClick={handleStopAndSave}>
                    <Square className="h-4 w-4" />
                    <span>Stop &amp; Save</span>
                  </Button>
                  {timer.taskId && (
                    <Button
                      size="lg"
                      variant="outline"
                      onClick={() => void handleCompleteTaskManually()}
                    >
                      <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                      <span>Complete Task Manually</span>
                    </Button>
                  )}
                  <Button size="lg" variant="ghost" onClick={reset}>
                    <RotateCcw className="h-4 w-4" />
                    <span>Discard</span>
                  </Button>
                </>
              )}
            </div>
          </div>

          {/* Session Configuration */}
          <div className="space-y-3 border-t border-border pt-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Study Category
                </label>
                <Select
                  disabled={timer.status !== 'idle'}
                  value={timer.category}
                  onChange={(e) =>
                    configure({ category: e.target.value as StudyCategory })
                  }
                >
                  {STUDY_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Link Roadmap / Study Task
                </label>
                <Select
                  disabled={timer.status !== 'idle'}
                  value={timer.taskId ?? ''}
                  onChange={(e) => {
                    const taskId = e.target.value || null;
                    const linked = tasks.find((t) => t.id === taskId);
                    void configure({
                      taskId,
                      category: linked?.category ?? timer.category,
                    });
                  }}
                >
                  <option value="">No specific task linked</option>
                  {selectableTasks.map((t) => (
                    <option key={t.id} value={t.id}>
                      [{formatDateDisplay(t.scheduledDate, settings.dateFormat)}] {t.title}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            {timer.taskId && (
              <label className="flex items-start gap-2.5 rounded-xl border border-border bg-bg p-3 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  disabled={timer.status !== 'idle' || timer.targetMs === null}
                  checked={Boolean(timer.autoCompleteTask && timer.targetMs !== null)}
                  onChange={(e) => void configure({ autoCompleteTask: e.target.checked })}
                  className="mt-0.5 h-4 w-4 rounded border-border accent-accent"
                />
                <div className="space-y-0.5">
                  <span className="font-medium text-text-primary">
                    Mark linked task Done automatically when countdown finishes
                  </span>
                  <p className="text-text-muted">
                    {timer.targetMs === null
                      ? 'Stopwatch mode counts up and requires manual task completion.'
                      : 'Stopping early only records studied time; you can also click Complete Task Manually anytime.'}
                  </p>
                </div>
              </label>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    settingsService.updateSettings({
                      timerPreferences: {
                        ...settings.timerPreferences,
                        soundEnabled: !settings.timerPreferences.soundEnabled,
                      },
                    })
                  }
                >
                  {settings.timerPreferences.soundEnabled ? (
                    <Volume2 className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <VolumeX className="h-3.5 w-3.5 text-text-muted" />
                  )}
                  <span>Chime {settings.timerPreferences.soundEnabled ? 'On' : 'Off'}</span>
                </Button>
                <Button size="sm" variant="outline" onClick={toggleNotifications}>
                  <Bell className="h-3.5 w-3.5" />
                  <span>
                    Alerts {settings.timerPreferences.notificationsEnabled ? 'On' : 'Off'}
                  </span>
                </Button>
                {settings.timerPreferences.notificationsEnabled && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      void triggerBrowserNotification(
                        'DevSprint Test Alert',
                        'Foreground timer notifications are active on this device.'
                      )
                    }
                  >
                    Test Alert
                  </Button>
                )}
              </div>
              <span className="text-[11px] text-text-muted">
                Elapsed time uses wall-clock timestamps; mobile OS tab suspension may pause alerts
                while keeping elapsed duration accurate.
              </span>
            </div>
          </div>
        </Card>

        {/* Session History */}
        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle>Study Session History ({sortedSessions.length})</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 max-h-[540px] overflow-y-auto">
            {sortedSessions.length === 0 ? (
              <EmptyState
                icon={<Play className="h-5 w-5" />}
                title="No sessions recorded yet"
                description="Complete a Pomodoro/Focus timer or log a manual session to build your study log."
              />
            ) : (
              <>
                {/* Today's sessions shown individually */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-text-primary">
                      Today ({formatDateDisplay(today, settings.dateFormat)})
                    </span>
                    <span className="text-text-muted">
                      {todaySessions.length} {todaySessions.length === 1 ? 'session' : 'sessions'} ·{' '}
                      {formatMinutesToHours(todayMinutes)}
                    </span>
                  </div>
                  {todaySessions.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-border bg-bg/60 px-3 py-3 text-xs text-text-muted">
                      No study sessions logged today yet.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {todaySessions.map((s) => (
                        <SessionHistoryRow
                          key={s.id}
                          session={s}
                          dateLabel={formatDateDisplay(s.date, settings.dateFormat)}
                          onEdit={() => setEditingSession({ ...s })}
                          onDelete={() => void timerRepository.deleteSession(s.id)}
                        />
                      ))}
                    </div>
                  )}
                </div>

                {/* Older dates collapsed date-wise */}
                {olderSessionGroups.length > 0 && (
                  <div className="space-y-2 border-t border-border pt-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-text-secondary">
                        Previous Days ({olderSessionGroups.length})
                      </span>
                      <span className="text-[11px] text-text-muted">Click a date to view</span>
                    </div>
                    <div className="space-y-2">
                      {olderSessionGroups.map((group) => {
                        const isExpanded = Boolean(expandedHistoryDates[group.date]);
                        return (
                          <div
                            key={group.date}
                            className="rounded-lg border border-border bg-bg overflow-hidden"
                          >
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              onClick={() => toggleHistoryDate(group.date)}
                              className="flex w-full min-h-[44px] items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-bg-elevated transition-colors"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                {isExpanded ? (
                                  <ChevronDown className="h-4 w-4 text-text-muted shrink-0" />
                                ) : (
                                  <ChevronRight className="h-4 w-4 text-text-muted shrink-0" />
                                )}
                                <span className="font-semibold text-text-primary">
                                  {formatDateDisplay(group.date, settings.dateFormat)}
                                </span>
                                <Badge variant="outline">
                                  {group.items.length}{' '}
                                  {group.items.length === 1 ? 'session' : 'sessions'}
                                </Badge>
                              </div>
                              <Badge variant="success">
                                {formatMinutesToHours(group.totalMinutes)}
                              </Badge>
                            </button>
                            {isExpanded && (
                              <div className="space-y-2 border-t border-border p-2.5 bg-bg-surface/40">
                                {group.items.map((s) => (
                                  <SessionHistoryRow
                                    key={s.id}
                                    session={s}
                                    dateLabel={formatDateDisplay(s.date, settings.dateFormat)}
                                    onEdit={() => setEditingSession({ ...s })}
                                    onDelete={() => void timerRepository.deleteSession(s.id)}
                                  />
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Manual Session Modal */}
      <Modal open={manualOpen} onClose={() => setManualOpen(false)} title="Log Manual Study Session">
        <form onSubmit={handleManualSubmit} className="space-y-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-text-secondary">Date</label>
              <Input
                type="date"
                value={manualDate}
                onChange={(e) => setManualDate(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-text-secondary">Category</label>
              <Select
                value={manualCategory}
                onChange={(e) => setManualCategory(e.target.value as StudyCategory)}
              >
                {STUDY_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-text-secondary">
                Duration (min)
              </label>
              <Input
                type="number"
                min={1}
                max={720}
                value={manualMinutes}
                onChange={(e) => setManualMinutes(Number(e.target.value) || 0)}
                required
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-text-secondary">Notes</label>
            <Textarea
              value={manualNotes}
              onChange={(e) => setManualNotes(e.target.value)}
              placeholder="What did you cover?"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setManualOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save Session</Button>
          </div>
        </form>
      </Modal>

      {/* Edit Session Modal */}
      <Modal
        open={Boolean(editingSession)}
        onClose={() => setEditingSession(null)}
        title="Edit Study Session"
      >
        {editingSession && (
          <div className="space-y-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">Date</label>
                <Input
                  type="date"
                  value={editingSession.date}
                  onChange={(e) =>
                    setEditingSession({ ...editingSession, date: e.target.value })
                  }
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Category
                </label>
                <Select
                  value={editingSession.category}
                  onChange={(e) =>
                    setEditingSession({
                      ...editingSession,
                      category: e.target.value as StudyCategory,
                    })
                  }
                >
                  {STUDY_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Minutes
                </label>
                <Input
                  type="number"
                  min={1}
                  value={editingSession.durationMinutes}
                  onChange={(e) =>
                    setEditingSession({
                      ...editingSession,
                      durationMinutes: Number(e.target.value) || 1,
                    })
                  }
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-text-secondary">Notes</label>
              <Textarea
                value={editingSession.notes}
                onChange={(e) =>
                  setEditingSession({ ...editingSession, notes: e.target.value })
                }
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setEditingSession(null)}>
                Cancel
              </Button>
              <Button
                onClick={async () => {
                  await timerRepository.recordSession(editingSession);
                  setEditingSession(null);
                  addToast({ title: 'Session updated', variant: 'success' });
                }}
              >
                Save Changes
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

function SessionHistoryRow({
  session,
  dateLabel,
  onEdit,
  onDelete,
}: {
  session: StudySession;
  dateLabel: string;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="flex items-start justify-between gap-2 rounded-lg border border-border bg-bg p-3 text-xs">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="accent">{session.category}</Badge>
          <Badge variant="success">{session.durationMinutes}m</Badge>
          <span className="text-text-muted">{dateLabel}</span>
        </div>
        <p className="mt-1 font-medium text-text-primary truncate">
          {session.taskTitle || (session.isManual ? 'Manual study log' : `${session.mode} focus`)}
        </p>
        {session.notes && <p className="mt-0.5 text-text-secondary">{session.notes}</p>}
      </div>
      <div className="flex items-center gap-1 shrink-0">
        <Button size="sm" variant="ghost" onClick={onEdit}>
          Edit
        </Button>
        <Button size="icon" variant="ghost" onClick={onDelete} aria-label="Delete session">
          <Trash2 className="h-3.5 w-3.5 text-red-500" />
        </Button>
      </div>
    </div>
  );
}
