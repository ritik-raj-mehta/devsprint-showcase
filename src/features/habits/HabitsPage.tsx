import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Archive,
  ArchiveRestore,
  BarChart3,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Flame,
  Pause,
  Play,
  Plus,
  SkipForward,
  Sparkles,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { HABIT_CATEGORIES } from '@/constants';
import { useHabitLogs, useHabits, useSettings } from '@/hooks/useAppData';
import { habitRepository } from '@/repositories';
import { useAppStore } from '@/stores/appStore';
import { playCompletionTone, triggerBrowserNotification } from '@/stores/timerStore';
import type { HabitLog, HabitRecord } from '@/types';
import { createId } from '@/utils/cn';
import {
  addDaysToDateStr,
  formatDateDisplay,
  formatReadableDate,
  formatStopwatch,
  getDayOfWeekName,
  getMonthCalendarCells,
  getTodayInTimezone,
  getWeekDatesContaining,
  isValidISODate,
} from '@/utils/date';
import { calculateHabitStats, isHabitScheduledOnDate } from '@/utils/habits';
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
  ProgressBar,
  Select,
  StatCard,
} from '@/components/ui';
import {
  EMPTY_HABIT,
  HabitDailyCard,
  HabitFormModal,
  HabitNoteModal,
} from './HabitDailyCard';

interface RoutinePlayerState {
  habit: HabitRecord;
  date: string;
  stepIndex: number;
  running: boolean;
  stepStartedAtMs: number | null;
  accumulatedMs: number;
  completedStepIds: string[];
}

export function HabitsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const settings = useSettings();
  const habits = useHabits();
  const logs = useHabitLogs();
  const { addToast } = useAppStore();

  const today = getTodayInTimezone(settings.timezone);
  const [view, setView] = useState<'today' | 'grid' | 'stats' | 'archived'>('today');
  const [selectedDate, setSelectedDate] = useState(() => {
    const paramDate = searchParams.get('date');
    return paramDate && isValidISODate(paramDate) ? paramDate : today;
  });
  const [categoryFilter, setCategoryFilter] = useState('all');

  // Create / Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [draft, setDraft] = useState<HabitRecord>(() => EMPTY_HABIT(today));

  // Weekly grid week anchor & calendar month cursor
  const [gridAnchorDate, setGridAnchorDate] = useState(today);
  const [statsHabitId, setStatsHabitId] = useState<string>('all');
  const [calMonthDate, setCalMonthDate] = useState(today);

  // Note modal per habit-day
  const [noteModal, setNoteModal] = useState<{ habit: HabitRecord; date: string; text: string } | null>(
    null
  );

  // Guided Routine Player
  const [player, setPlayer] = useState<RoutinePlayerState | null>(null);
  const [, setPlayerTick] = useState(0);

  const logMap = useMemo(() => {
    const m = new Map<string, HabitLog>();
    for (const l of logs) {
      m.set(`${l.habitId}::${l.date}`, l);
    }
    return m;
  }, [logs]);

  const activeHabits = useMemo(
    () =>
      habits
        .filter((h) => !h.archived)
        .sort((a, b) => a.reminderTime.localeCompare(b.reminderTime) || a.title.localeCompare(b.title)),
    [habits]
  );

  const archivedHabits = useMemo(() => habits.filter((h) => h.archived), [habits]);

  const scheduledForDate = useMemo(() => {
    return activeHabits.filter((h) => {
      if (categoryFilter !== 'all' && h.category !== categoryFilter) return false;
      return isHabitScheduledOnDate(h, selectedDate);
    });
  }, [activeHabits, categoryFilter, selectedDate]);

  const futureHabits = useMemo(
    () => activeHabits.filter((h) => h.startDate && h.startDate > selectedDate),
    [activeHabits, selectedDate]
  );

  const todayStats = useMemo(() => {
    const scheduledToday = activeHabits.filter((h) => isHabitScheduledOnDate(h, selectedDate));
    const completedToday = scheduledToday.filter(
      (h) => logMap.get(`${h.id}::${selectedDate}`)?.completed
    ).length;
    const pct = scheduledToday.length
      ? Math.round((completedToday / scheduledToday.length) * 100)
      : 0;
    return { total: scheduledToday.length, completed: completedToday, pct };
  }, [activeHabits, logMap, selectedDate]);

  const habitStatsMap = useMemo(() => {
    const m = new Map<string, ReturnType<typeof calculateHabitStats>>();
    for (const h of activeHabits) {
      m.set(h.id, calculateHabitStats(h, logs, today));
    }
    return m;
  }, [activeHabits, logs, today]);

  const overallSummary = useMemo(() => {
    let bestStreak = 0;
    let avgRate = 0;
    let totalDone = 0;
    for (const h of activeHabits) {
      const st = habitStatsMap.get(h.id);
      if (st) {
        if (st.currentStreak > bestStreak) bestStreak = st.currentStreak;
        avgRate += st.completionRate30d;
        totalDone += st.totalCompletions;
      }
    }
    return {
      bestStreak,
      avgRate: activeHabits.length ? Math.round(avgRate / activeHabits.length) : 0,
      totalDone,
    };
  }, [activeHabits, habitStatsMap]);

  // Weekly 14-day chart
  const weeklyTrendChart = useMemo(() => {
    return Array.from({ length: 14 }, (_, idx) => {
      const d = addDaysToDateStr(today, idx - 13);
      const list = activeHabits.filter((h) =>
        statsHabitId === 'all' ? isHabitScheduledOnDate(h, d) : h.id === statsHabitId && isHabitScheduledOnDate(h, d)
      );
      const done = list.filter((h) => logMap.get(`${h.id}::${d}`)?.completed).length;
      const pct = list.length ? Math.round((done / list.length) * 100) : 0;
      return {
        date: formatDateDisplay(d, settings.dateFormat).slice(0, 5),
        completed: done,
        pct,
      };
    });
  }, [activeHabits, logMap, statsHabitId, today, settings.dateFormat]);

  // Guided Routine Player timer loop
  useEffect(() => {
    if (!player || !player.running) return;
    const id = setInterval(() => {
      setPlayerTick((n) => n + 1);
      setPlayer((prev) => {
        if (!prev || !prev.running) return prev;
        const step = prev.habit.subSteps[prev.stepIndex];
        if (!step) return prev;
        const elapsedMs =
          prev.accumulatedMs +
          (prev.stepStartedAtMs !== null ? Date.now() - prev.stepStartedAtMs : 0);
        if (elapsedMs < step.durationSeconds * 1000) return prev;

        // Step completed!
        if (settings.timerPreferences.soundEnabled) playCompletionTone();
        const nextCompletedSteps = Array.from(new Set([...prev.completedStepIds, step.id]));
        const nextIndex = prev.stepIndex + 1;

        if (nextIndex >= prev.habit.subSteps.length) {
          if (settings.timerPreferences.notificationsEnabled) {
            void triggerBrowserNotification(
              `${prev.habit.title} Complete`,
              'All routine steps finished!'
            );
          }
          void habitRepository.upsertLog({
            habit: prev.habit,
            date: prev.date,
            count: prev.habit.targetPerDay,
            completedStepIds: nextCompletedSteps,
          });
          addToast({
            title: `Routine completed: ${prev.habit.title}`,
            variant: 'success',
          });
          return null;
        }

        if (settings.timerPreferences.notificationsEnabled) {
          void triggerBrowserNotification(
            'Next Routine Step',
            `Up next: ${prev.habit.subSteps[nextIndex].title}`
          );
        }
        return {
          ...prev,
          stepIndex: nextIndex,
          stepStartedAtMs: Date.now(),
          accumulatedMs: 0,
          completedStepIds: nextCompletedSteps,
        };
      });
    }, 500);
    return () => clearInterval(id);
  }, [player, settings.timerPreferences, addToast]);

  const toggleOrIncrementHabit = async (habit: HabitRecord, date: string, delta?: number) => {
    const existing = logMap.get(`${habit.id}::${date}`);
    const curCount = existing?.count ?? 0;

    if (habit.targetPerDay === 1 && delta === undefined) {
      const nextCount = curCount >= 1 ? 0 : 1;
      await habitRepository.upsertLog({
        habit,
        date,
        count: nextCount,
        completedStepIds: nextCount >= 1 ? habit.subSteps.map((s) => s.id) : [],
      });
      return;
    }

    const nextCount = Math.max(0, curCount + (delta ?? 1));
    await habitRepository.upsertLog({ habit, date, count: nextCount });
  };

  const toggleSubStep = async (habit: HabitRecord, date: string, stepId: string) => {
    const existing = logMap.get(`${habit.id}::${date}`);
    const currentSteps = existing?.completedStepIds ?? [];
    const exists = currentSteps.includes(stepId);
    const nextSteps = exists
      ? currentSteps.filter((id) => id !== stepId)
      : [...currentSteps, stepId];
    const allDone = habit.subSteps.length > 0 && nextSteps.length >= habit.subSteps.length;
    await habitRepository.upsertLog({
      habit,
      date,
      count: allDone ? Math.max(1, existing?.count ?? 0) : existing?.count ?? 0,
      completedStepIds: nextSteps,
    });
  };

  const startGuidedRoutine = (habit: HabitRecord, date: string) => {
    if (habit.subSteps.length === 0) return;
    const existing = logMap.get(`${habit.id}::${date}`);
    setPlayer({
      habit,
      date,
      stepIndex: 0,
      running: true,
      stepStartedAtMs: Date.now(),
      accumulatedMs: 0,
      completedStepIds: existing?.completedStepIds ?? [],
    });
  };

  useEffect(() => {
    const startHabitId = searchParams.get('startHabit');
    if (!startHabitId || habits.length === 0) return;
    const targetHabit = habits.find((h) => h.id === startHabitId);
    const paramDate = searchParams.get('date');
    const targetDate = paramDate && isValidISODate(paramDate) ? paramDate : today;
    if (targetHabit && targetHabit.subSteps.length > 0) {
      setSelectedDate(targetDate);
      setView('today');
      const existing = logMap.get(`${targetHabit.id}::${targetDate}`);
      setPlayer({
        habit: targetHabit,
        date: targetDate,
        stepIndex: 0,
        running: true,
        stepStartedAtMs: Date.now(),
        accumulatedMs: 0,
        completedStepIds: existing?.completedStepIds ?? [],
      });
    }
    const next = new URLSearchParams(searchParams);
    next.delete('startHabit');
    next.delete('date');
    setSearchParams(next, { replace: true });
  }, [searchParams, habits, logMap, today, setSearchParams]);

  const handleSaveHabit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.title.trim()) return;
    const now = new Date().toISOString();
    const record: HabitRecord = {
      ...draft,
      id: draft.id || createId('habit'),
      title: draft.title.trim(),
      daysOfWeek:
        draft.frequency === 'daily'
          ? [0, 1, 2, 3, 4, 5, 6]
          : draft.daysOfWeek.length > 0
            ? draft.daysOfWeek
            : [1, 2, 3, 4, 5],
      targetPerDay: Math.max(1, draft.targetPerDay),
      createdAt: draft.createdAt || now,
      updatedAt: now,
    };
    await habitRepository.saveHabit(record);
    setModalOpen(false);
    addToast({ title: 'Habit saved', variant: 'success' });
  };

  const weekDates = useMemo(() => getWeekDatesContaining(gridAnchorDate), [gridAnchorDate]);
  const [calYear, calMonth] = calMonthDate.split('-').map(Number);
  const calCells = useMemo(
    () => getMonthCalendarCells(calYear, calMonth - 1),
    [calYear, calMonth]
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Daily Habits & Routine Progression"
        subtitle="Track daily habits, multi-count goals, weekly streaks, and step-by-step timed routines."
        actions={
          <Button
            size="sm"
            onClick={() => {
              setDraft(EMPTY_HABIT(today));
              setModalOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            <span>New Habit</span>
          </Button>
        }
      />

      {/* Top KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard
          label="Selected Day Progress"
          value={`${todayStats.completed} / ${todayStats.total}`}
          subtext={`${todayStats.pct}% habits completed`}
          progress={todayStats.pct}
          icon={<CheckCircle2 className="h-4 w-4" />}
          accentClass="text-emerald-500"
        />
        <StatCard
          label="Top Current Streak"
          value={`${overallSummary.bestStreak}d`}
          subtext={`${activeHabits.length} active habits`}
          icon={<Flame className="h-4 w-4" />}
          accentClass="text-amber-500"
        />
        <StatCard
          label="30-Day Consistency"
          value={`${overallSummary.avgRate}%`}
          subtext="Average across active habits"
          progress={overallSummary.avgRate}
          icon={<BarChart3 className="h-4 w-4" />}
        />
        <StatCard
          label="Total Check-ins"
          value={overallSummary.totalDone}
          subtext="All-time completed habit days"
          icon={<Sparkles className="h-4 w-4" />}
        />
      </div>

      {/* View Switcher */}
      <div className="flex flex-wrap gap-1.5">
        {(
          [
            { id: 'today', label: 'Daily Tracker' },
            { id: 'grid', label: '7-Day Weekly Grid' },
            { id: 'stats', label: 'Calendar & Stats' },
            { id: 'archived', label: `Archived (${archivedHabits.length})` },
          ] as { id: typeof view; label: string }[]
        ).map((tab) => (
          <Button
            key={tab.id}
            size="sm"
            variant={view === tab.id ? 'primary' : 'outline'}
            onClick={() => setView(tab.id)}
          >
            {tab.label}
          </Button>
        ))}
      </div>

      {/* ==================== DAILY TRACKER VIEW ==================== */}
      {view === 'today' && (
        <div className="space-y-4">
          <Card className="p-3 sm:p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="icon"
                  variant="outline"
                  onClick={() => setSelectedDate(addDaysToDateStr(selectedDate, -1))}
                  aria-label="Previous day"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                  className="w-[155px]"
                  aria-label="Select habit date"
                />
                <Button
                  size="icon"
                  variant="outline"
                  onClick={() => setSelectedDate(addDaysToDateStr(selectedDate, 1))}
                  aria-label="Next day"
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setSelectedDate(today)}>
                  Today
                </Button>
              </div>

              <div className="flex items-center gap-2">
                <Select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  aria-label="Filter habits by category"
                  className="sm:w-48"
                >
                  <option value="all">All Categories</option>
                  {HABIT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
            <div className="mt-3 space-y-1">
              <div className="flex justify-between text-xs text-text-secondary">
                <span>{formatReadableDate(selectedDate)}</span>
                <span className="tabular-nums font-semibold">
                  {todayStats.completed}/{todayStats.total} ({todayStats.pct}%)
                </span>
              </div>
              <ProgressBar
                value={todayStats.pct}
                colorClass={todayStats.pct === 100 ? 'bg-emerald-500' : 'bg-accent'}
              />
            </div>
          </Card>

          {scheduledForDate.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="h-6 w-6" />}
              title="No habits scheduled for this day"
              description="Create a new daily or weekday habit, or switch to another date."
              action={
                <Button
                  onClick={() => {
                    setDraft(EMPTY_HABIT(selectedDate));
                    setModalOpen(true);
                  }}
                >
                  <Plus className="h-4 w-4" />
                  Add Daily Habit
                </Button>
              }
            />
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {scheduledForDate.map((habit) => (
                <HabitDailyCard
                  key={habit.id}
                  habit={habit}
                  log={logMap.get(`${habit.id}::${selectedDate}`)}
                  stats={habitStatsMap.get(habit.id)}
                  onToggleOrIncrement={(delta) => void toggleOrIncrementHabit(habit, selectedDate, delta)}
                  onToggleSubStep={(stepId) => void toggleSubStep(habit, selectedDate, stepId)}
                  onStartGuidedTimer={() => startGuidedRoutine(habit, selectedDate)}
                  onOpenNote={() =>
                    setNoteModal({
                      habit,
                      date: selectedDate,
                      text: logMap.get(`${habit.id}::${selectedDate}`)?.notes ?? '',
                    })
                  }
                  onEdit={() => {
                    setDraft({ ...habit });
                    setModalOpen(true);
                  }}
                  onArchive={() => void habitRepository.saveHabit({ ...habit, archived: true })}
                  onDelete={() => void habitRepository.deleteHabit(habit.id)}
                />
              ))}
            </div>
          )}

          {futureHabits.length > 0 && (
            <Card className="p-4">
              <p className="text-xs font-semibold text-text-secondary mb-2">
                Upcoming Scheduled Habits (Future Start Dates)
              </p>
              <div className="flex flex-wrap gap-2">
                {futureHabits.map((h) => (
                  <Badge key={h.id} variant="outline">
                    {h.title} — starts {formatDateDisplay(h.startDate, settings.dateFormat)}
                  </Badge>
                ))}
              </div>
            </Card>
          )}
        </div>
      )}

      {/* ==================== 7-DAY WEEKLY GRID VIEW ==================== */}
      {view === 'grid' && (
        <Card>
          <CardHeader>
            <CardTitle>7-Day Habit Completion Grid</CardTitle>
            <div className="flex items-center gap-1.5">
              <Button
                size="icon"
                variant="outline"
                onClick={() => setGridAnchorDate(addDaysToDateStr(gridAnchorDate, -7))}
                aria-label="Previous week"
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setGridAnchorDate(today)}>
                This Week
              </Button>
              <Button
                size="icon"
                variant="outline"
                onClick={() => setGridAnchorDate(addDaysToDateStr(gridAnchorDate, 7))}
                aria-label="Next week"
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <div className="min-w-[620px] space-y-2">
              <div className="grid grid-cols-[200px_repeat(7,minmax(0,1fr))] gap-2 border-b border-border pb-2 text-center text-xs font-semibold text-text-muted">
                <div className="text-left">Habit</div>
                {weekDates.map((d) => (
                  <div key={d} className={d === today ? 'text-accent' : ''}>
                    <div>{getDayOfWeekName(d, true)}</div>
                    <div className="text-[10px] font-normal">
                      {formatDateDisplay(d, settings.dateFormat).slice(0, 5)}
                    </div>
                  </div>
                ))}
              </div>

              {activeHabits.map((habit) => (
                <div
                  key={habit.id}
                  className="grid grid-cols-[200px_repeat(7,minmax(0,1fr))] items-center gap-2 rounded-lg border border-border bg-bg px-3 py-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: habit.color }}
                    />
                    <span className="truncate text-xs font-medium text-text-primary">
                      {habit.title}
                    </span>
                  </div>

                  {weekDates.map((d) => {
                    const scheduled = isHabitScheduledOnDate(habit, d);
                    const log = logMap.get(`${habit.id}::${d}`);
                    const done = log?.completed ?? false;
                    const count = log?.count ?? 0;

                    if (!scheduled) {
                      return (
                        <div
                          key={d}
                          className="mx-auto flex h-9 w-9 items-center justify-center rounded-lg text-[11px] text-text-muted/40"
                        >
                          —
                        </div>
                      );
                    }

                    return (
                      <button
                        key={d}
                        type="button"
                        onClick={() => toggleOrIncrementHabit(habit, d)}
                        aria-label={`${habit.title} on ${d}`}
                        style={
                          done
                            ? { backgroundColor: habit.color, borderColor: habit.color }
                            : undefined
                        }
                        className={`mx-auto flex h-9 w-9 items-center justify-center rounded-lg border text-xs font-semibold transition-colors ${
                          done
                            ? 'text-white'
                            : count > 0
                              ? 'border-amber-500/50 bg-amber-500/15 text-amber-400'
                              : 'border-border bg-bg-surface text-text-muted hover:border-accent'
                        }`}
                      >
                        {done ? (
                          <Check className="h-4 w-4" />
                        ) : habit.targetPerDay > 1 && count > 0 ? (
                          count
                        ) : (
                          ''
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* ==================== CALENDAR & PROGRESSION STATS VIEW ==================== */}
      {view === 'stats' && (
        <div className="space-y-4">
          <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <CalendarDays className="h-4 w-4 text-accent" />
              <span className="text-sm font-semibold text-text-primary">Habit Analytics Filter</span>
            </div>
            <Select
              value={statsHabitId}
              onChange={(e) => setStatsHabitId(e.target.value)}
              aria-label="Select habit for analytics"
              className="sm:w-64"
            >
              <option value="all">All Active Habits</option>
              {activeHabits.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.title}
                </option>
              ))}
            </Select>
          </Card>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Monthly Habit Calendar */}
            <Card>
              <CardHeader>
                <CardTitle>Monthly Completion Calendar</CardTitle>
                <div className="flex items-center gap-1">
                  <Button
                    size="icon"
                    variant="outline"
                    onClick={() => {
                      const d = new Date(Date.UTC(calYear, calMonth - 2, 1));
                      setCalMonthDate(
                        `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`
                      );
                    }}
                    aria-label="Previous month"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <span className="text-xs font-medium px-2">
                    {calYear}-{String(calMonth).padStart(2, '0')}
                  </span>
                  <Button
                    size="icon"
                    variant="outline"
                    onClick={() => {
                      const d = new Date(Date.UTC(calYear, calMonth, 1));
                      setCalMonthDate(
                        `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`
                      );
                    }}
                    aria-label="Next month"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-text-muted pb-1">
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
                    <div key={d}>{d}</div>
                  ))}
                </div>
                <div className="grid grid-cols-7 gap-1">
                  {calCells.map((cell) => {
                    const list = activeHabits.filter((h) =>
                      statsHabitId === 'all'
                        ? isHabitScheduledOnDate(h, cell.date)
                        : h.id === statsHabitId && isHabitScheduledOnDate(h, cell.date)
                    );
                    const done = list.filter((h) => logMap.get(`${h.id}::${cell.date}`)?.completed)
                      .length;
                    const ratio = list.length > 0 ? done / list.length : 0;

                    return (
                      <button
                        key={cell.date}
                        type="button"
                        onClick={() => {
                          setSelectedDate(cell.date);
                          setView('today');
                        }}
                        title={`${formatDateDisplay(cell.date, settings.dateFormat)}: ${done}/${list.length}`}
                        className={`h-11 rounded-lg border text-xs flex flex-col items-center justify-center ${
                          !cell.inCurrentMonth ? 'opacity-40' : ''
                        } ${
                          ratio === 1 && list.length > 0
                            ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-400 font-semibold'
                            : ratio > 0
                              ? 'border-amber-500/40 bg-amber-500/15 text-amber-400'
                              : cell.date === today
                                ? 'border-accent bg-accent-soft/40 text-accent font-semibold'
                                : 'border-border bg-bg text-text-secondary'
                        }`}
                      >
                        <span>{cell.date.slice(8, 10)}</span>
                        {list.length > 0 && (
                          <span className="text-[9px] leading-none">
                            {done}/{list.length}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </CardContent>
            </Card>

            {/* 14-day Trend Chart */}
            <Card>
              <CardHeader>
                <CardTitle>14-Day Completion Rate (%)</CardTitle>
              </CardHeader>
              <CardContent className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={weeklyTrendChart}
                    margin={{ top: 8, right: 8, left: -20, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" vertical={false} />
                    <XAxis dataKey="date" tick={{ fill: 'var(--text-muted)', fontSize: 11 }} />
                    <YAxis domain={[0, 100]} tick={{ fill: 'var(--text-muted)', fontSize: 11 }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-color)',
                        borderRadius: '8px',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="pct" name="Completion %" fill="var(--accent)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </div>

          {/* Per-Habit Leaderboard */}
          <Card>
            <CardHeader>
              <CardTitle>Habit-by-Habit Streaks & Progression</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {activeHabits.map((h) => {
                const st = habitStatsMap.get(h.id);
                return (
                  <div
                    key={h.id}
                    className="flex flex-col gap-2 rounded-xl border border-border bg-bg p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className="h-3 w-3 rounded-full shrink-0"
                        style={{ backgroundColor: h.color }}
                      />
                      <div>
                        <p className="text-sm font-semibold text-text-primary">{h.title}</p>
                        <p className="text-xs text-text-muted">
                          Current: {st?.currentStreak ?? 0}d · Best: {st?.longestStreak ?? 0}d ·
                          Total: {st?.totalCompletions ?? 0} days
                        </p>
                      </div>
                    </div>
                    <div className="w-full sm:w-44 space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-text-secondary">30d Rate</span>
                        <span className="font-semibold tabular-nums">
                          {st?.completionRate30d ?? 0}%
                        </span>
                      </div>
                      <ProgressBar value={st?.completionRate30d ?? 0} />
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </div>
      )}

      {/* ==================== ARCHIVED VIEW ==================== */}
      {view === 'archived' &&
        (archivedHabits.length === 0 ? (
          <EmptyState
            icon={<Archive className="h-6 w-6" />}
            title="No archived habits"
            description="Archived habits keep all their historical streak & completion data without cluttering today's list."
          />
        ) : (
          <div className="space-y-2.5">
            {archivedHabits.map((h) => (
              <Card key={h.id} className="p-4 flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-text-primary">{h.title}</h3>
                  <p className="text-xs text-text-muted">{h.category}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => habitRepository.saveHabit({ ...h, archived: false })}
                  >
                    <ArchiveRestore className="h-3.5 w-3.5" />
                    <span>Restore</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => habitRepository.deleteHabit(h.id)}
                  >
                    Delete
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        ))}

      <HabitFormModal
        open={modalOpen}
        draft={draft}
        onChange={setDraft}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSaveHabit}
      />

      <HabitNoteModal
        noteModal={noteModal}
        onChangeText={(text) =>
          setNoteModal((prev) => (prev ? { ...prev, text } : null))
        }
        onClose={() => setNoteModal(null)}
        onSave={async () => {
          if (!noteModal) return;
          const existing = logMap.get(`${noteModal.habit.id}::${noteModal.date}`);
          await habitRepository.upsertLog({
            habit: noteModal.habit,
            date: noteModal.date,
            count: existing?.count ?? 0,
            notes: noteModal.text,
          });
          setNoteModal(null);
          addToast({ title: 'Habit note saved', variant: 'success' });
        }}
      />

      {/* ==================== GUIDED ROUTINE PLAYER MODAL ==================== */}
      <Modal
        open={Boolean(player)}
        onClose={() => setPlayer(null)}
        title={player ? `Guided Routine — ${player.habit.title}` : 'Guided Routine'}
        maxWidth="max-w-md"
      >
        {player &&
          (() => {
            const step = player.habit.subSteps[player.stepIndex];
            if (!step) return null;
            const elapsedMs =
              player.accumulatedMs +
              (player.running && player.stepStartedAtMs !== null
                ? Date.now() - player.stepStartedAtMs
                : 0);
            const remainingSec = Math.max(
              0,
              Math.ceil((step.durationSeconds * 1000 - elapsedMs) / 1000)
            );

            return (
              <div className="space-y-4 text-center">
                <Badge variant="accent">
                  Step {player.stepIndex + 1} of {player.habit.subSteps.length}
                </Badge>
                <h3 className="text-lg font-bold text-text-primary">{step.title}</h3>
                <div className="rounded-2xl border border-border bg-bg py-6 font-mono text-4xl font-bold tabular-nums text-text-primary">
                  {formatStopwatch(remainingSec)}
                </div>
                <ProgressBar
                  value={step.durationSeconds - remainingSec}
                  max={step.durationSeconds}
                />
                <div className="flex items-center justify-center gap-2">
                  <Button
                    variant="secondary"
                    onClick={() =>
                      setPlayer((p) => {
                        if (!p) return null;
                        if (p.running) {
                          const add =
                            p.stepStartedAtMs !== null ? Date.now() - p.stepStartedAtMs : 0;
                          return {
                            ...p,
                            running: false,
                            stepStartedAtMs: null,
                            accumulatedMs: p.accumulatedMs + add,
                          };
                        }
                        return { ...p, running: true, stepStartedAtMs: Date.now() };
                      })
                    }
                  >
                    {player.running ? (
                      <>
                        <Pause className="h-4 w-4" />
                        <span>Pause</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-4 w-4" />
                        <span>Resume</span>
                      </>
                    )}
                  </Button>
                  <Button
                    onClick={async () => {
                      const nextSteps = Array.from(
                        new Set([...player.completedStepIds, step.id])
                      );
                      const nextIdx = player.stepIndex + 1;
                      if (nextIdx >= player.habit.subSteps.length) {
                        await habitRepository.upsertLog({
                          habit: player.habit,
                          date: player.date,
                          count: player.habit.targetPerDay,
                          completedStepIds: nextSteps,
                        });
                        setPlayer(null);
                        addToast({
                          title: `Routine completed: ${player.habit.title}`,
                          variant: 'success',
                        });
                        return;
                      }
                      setPlayer({
                        ...player,
                        stepIndex: nextIdx,
                        stepStartedAtMs: Date.now(),
                        accumulatedMs: 0,
                        running: true,
                        completedStepIds: nextSteps,
                      });
                    }}
                  >
                    <SkipForward className="h-4 w-4" />
                    <span>
                      {player.stepIndex + 1 >= player.habit.subSteps.length
                        ? 'Finish Routine'
                        : 'Next Step'}
                    </span>
                  </Button>
                </div>
              </div>
            );
          })()}
      </Modal>
    </div>
  );
}
