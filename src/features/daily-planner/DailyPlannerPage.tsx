import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import {
  AlertTriangle,
  ArrowRightLeft,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coffee,
  Dumbbell,
  Edit3,
  ExternalLink,
  ListChecks,
  Play,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { STUDY_CATEGORIES } from '@/constants';
import { db } from '@/database/db';
import { useLiveQuery } from '@/hooks/useLiveQuery';
import {
  useBacklogCutoffDate,
  useHabitLogs,
  useHabits,
  useRoadmapDays,
  useSettings,
  useStudySessions,
  useTasks,
} from '@/hooks/useAppData';
import { PostponeTaskModal } from '@/components/shared/PostponeTaskModal';
import { TaskTimerModal } from '@/components/shared/TaskTimerModal';
import { habitRepository, routineRepository, taskRepository } from '@/repositories';
import { useAppStore } from '@/stores/appStore';
import type {
  HabitLog,
  HabitRecord,
  StudyCategory,
  StudyTask,
  TaskPriority,
  TaskStatus,
} from '@/types';
import { createId } from '@/utils/cn';
import {
  addDaysToDateStr,
  formatDateDisplay,
  formatMinutesToHours,
  formatReadableDate,
  formatTimeDisplay,
  getDayOfWeekIndex,
  isValidISODate,
  isWeekendDate,
} from '@/utils/date';
import { calculateHabitStats, isHabitScheduledOnDate } from '@/utils/habits';
import { getPlannedMinutesForDate, isTaskBacklogOverdue } from '@/utils/progress';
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
  Textarea,
} from '@/components/ui';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';

const customTaskSchema = z.object({
  title: z.string().min(2, 'Title must be at least 2 characters'),
  description: z.string().optional().default(''),
  category: z.enum(['DSA', 'Development', 'Project', 'CS', 'Interview', 'Career']),
  priority: z.enum(['low', 'medium', 'high', 'critical']),
  estimatedMinutes: z.coerce.number().int().min(5).max(600),
  scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  subtasksText: z.string().optional().default(''),
  notes: z.string().optional().default(''),
});

type CustomTaskForm = z.infer<typeof customTaskSchema>;

const STATUS_BADGE: Record<TaskStatus, { label: string; variant: 'default' | 'accent' | 'success' | 'warning' | 'danger' }> = {
  pending: { label: 'Pending', variant: 'warning' },
  in_progress: { label: 'In Progress', variant: 'accent' },
  completed: { label: 'Completed', variant: 'success' },
  skipped: { label: 'Skipped', variant: 'default' },
  postponed: { label: 'Postponed', variant: 'danger' },
};

const PRIORITY_BADGE: Record<TaskPriority, 'default' | 'accent' | 'warning' | 'danger'> = {
  low: 'default',
  medium: 'accent',
  high: 'warning',
  critical: 'danger',
};

export function DailyPlannerPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const settings = useSettings();
  const tasks = useTasks();
  const roadmapDays = useRoadmapDays();
  const sessions = useStudySessions();
  const habits = useHabits();
  const habitLogs = useHabitLogs();
  const { addToast } = useAppStore();

  const { today, backlogCutoffDate, isBeforeBacklogCutoff } = useBacklogCutoffDate(
    settings.timezone
  );
  const yesterdayDate = addDaysToDateStr(today, -1);
  const paramDate = searchParams.get('date');
  const selectedDate = paramDate && isValidISODate(paramDate) ? paramDate : today;

  const setSelectedDate = (date: string) => {
    setSearchParams({ date });
  };

  const routineCompletionsRaw = useLiveQuery(
    () => db.routineCompletions.where('date').equals(selectedDate).toArray(),
    [selectedDate]
  );

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<StudyTask | null>(null);
  const [timerLaunchTask, setTimerLaunchTask] = useState<StudyTask | null>(null);
  const [postponeTask, setPostponeTask] = useState<StudyTask | null>(null);
  const [rescheduleTargetDate, setRescheduleTargetDate] = useState(addDaysToDateStr(selectedDate, 1));
  const [moveAllOpen, setMoveAllOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  const habitLogMap = useMemo(() => {
    const m = new Map<string, HabitLog>();
    for (const l of habitLogs) {
      m.set(`${l.habitId}::${l.date}`, l);
    }
    return m;
  }, [habitLogs]);

  const scheduledHabits = useMemo(
    () =>
      habits
        .filter((h) => !h.archived && isHabitScheduledOnDate(h, selectedDate))
        .sort(
          (a, b) =>
            a.reminderTime.localeCompare(b.reminderTime) || a.title.localeCompare(b.title)
        ),
    [habits, selectedDate]
  );

  const habitStatsMap = useMemo(() => {
    const m = new Map<string, ReturnType<typeof calculateHabitStats>>();
    for (const h of scheduledHabits) {
      m.set(h.id, calculateHabitStats(h, habitLogs, today));
    }
    return m;
  }, [scheduledHabits, habitLogs, today]);

  const completedHabitsCount = useMemo(
    () => scheduledHabits.filter((h) => habitLogMap.get(`${h.id}::${selectedDate}`)?.completed).length,
    [scheduledHabits, habitLogMap, selectedDate]
  );
  const habitsCompletionPct =
    scheduledHabits.length > 0
      ? Math.round((completedHabitsCount / scheduledHabits.length) * 100)
      : 0;

  const toggleOrIncrementHabit = async (habit: HabitRecord, delta?: number) => {
    const existing = habitLogMap.get(`${habit.id}::${selectedDate}`);
    const curCount = existing?.count ?? 0;

    if (habit.targetPerDay === 1 && delta === undefined) {
      const nextCount = curCount >= 1 ? 0 : 1;
      await habitRepository.upsertLog({
        habit,
        date: selectedDate,
        count: nextCount,
        completedStepIds: nextCount >= 1 ? habit.subSteps.map((s) => s.id) : [],
      });
      return;
    }

    const nextCount = Math.max(0, curCount + (delta ?? 1));
    await habitRepository.upsertLog({ habit, date: selectedDate, count: nextCount });
  };

  const dayMeta = useMemo(
    () => roadmapDays.find((d) => d.date === selectedDate),
    [roadmapDays, selectedDate]
  );

  const dayTasks = useMemo(
    () =>
      tasks
        .filter((t) => t.scheduledDate === selectedDate)
        .sort((a, b) => Number(a.isCustom) - Number(b.isCustom)),
    [tasks, selectedDate]
  );

  const yesterdayGraceTasks = useMemo(
    () =>
      isBeforeBacklogCutoff
        ? tasks.filter(
            (t) =>
              t.scheduledDate === yesterdayDate &&
              (t.status === 'pending' || t.status === 'in_progress' || t.status === 'postponed')
          )
        : [],
    [isBeforeBacklogCutoff, tasks, yesterdayDate]
  );

  const overdueTasks = useMemo(
    () =>
      tasks
        .filter((t) => isTaskBacklogOverdue(t, backlogCutoffDate))
        .sort(
          (a, b) =>
            a.scheduledDate.localeCompare(b.scheduledDate) ||
            Number(a.isCustom) - Number(b.isCustom) ||
            a.title.localeCompare(b.title)
        ),
    [tasks, backlogCutoffDate]
  );

  const daySessions = useMemo(
    () => sessions.filter((s) => s.date === selectedDate),
    [sessions, selectedDate]
  );

  const plannedMinutes = getPlannedMinutesForDate(selectedDate, settings);
  // Count strictly study sessions recorded on selectedDate so completing an overdue task on a later day never backdates hours
  const actualSessionMinutes = daySessions.reduce((acc, s) => acc + s.durationMinutes, 0);
  const remainingMinutes = Math.max(0, plannedMinutes - actualSessionMinutes);

  const completedTasksCount = dayTasks.filter((t) => t.status === 'completed').length;
  const dailyCompletionPct =
    dayTasks.length > 0 ? Math.round((completedTasksCount / dayTasks.length) * 100) : 0;

  // Routine schedule slots (kept separate from study calculations)
  const scheduleSlots = useMemo(() => {
    const isWknd = isWeekendDate(selectedDate);
    const dow = getDayOfWeekIndex(selectedDate);
    const base = isWknd ? settings.weekendSchedule : settings.weekdaySchedule;
    return base.filter((slot) => {
      if (slot.id.includes('gym')) {
        return settings.gymSchedule.enabledDays.includes(dow);
      }
      return true;
    });
  }, [selectedDate, settings]);

  const timetableStudyMinutes = useMemo(
    () =>
      scheduleSlots
        .filter((slot) => slot.type === 'study')
        .reduce((sum, slot) => sum + (Number(slot.durationMinutes) || 0), 0),
    [scheduleSlots]
  );

  const routineMap = useMemo(() => {
    const m = new Map<string, boolean>();
    for (const rc of routineCompletionsRaw ?? []) {
      m.set(rc.slotId, rc.completed);
    }
    return m;
  }, [routineCompletionsRaw]);

  const form = useForm<CustomTaskForm>({
    resolver: zodResolver(customTaskSchema),
    defaultValues: {
      title: '',
      description: '',
      category: 'Development',
      priority: 'medium',
      estimatedMinutes: 60,
      scheduledDate: selectedDate,
      subtasksText: '',
      notes: '',
    },
  });

  useEffect(() => {
    form.setValue('scheduledDate', selectedDate);
    setRescheduleTargetDate(addDaysToDateStr(selectedDate, 1));
  }, [selectedDate, form]);

  const handleCreateCustomTask = form.handleSubmit(async (values) => {
    const subtasks = (values.subtasksText ?? '')
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((title) => ({ id: createId('sub'), title, completed: false }));

    await taskRepository.createCustomTask({
      dayNumber: null,
      scheduledDate: values.scheduledDate,
      originalDate: values.scheduledDate,
      title: values.title,
      description: values.description ?? '',
      subtopics: subtasks.map((s) => s.title),
      category: values.category,
      priority: values.priority,
      status: 'pending',
      estimatedMinutes: values.estimatedMinutes,
      actualMinutes: 0,
      notes: values.notes ?? '',
      resourceUrls: [],
      subtasks,
      linkedSyllabusIds: [],
    });

    form.reset({
      title: '',
      description: '',
      category: 'Development',
      priority: 'medium',
      estimatedMinutes: 60,
      scheduledDate: selectedDate,
      subtasksText: '',
      notes: '',
    });
    setAddModalOpen(false);
    addToast({ title: 'Custom task added', variant: 'success' });
  });

  const handleStatusChange = async (task: StudyTask, nextStatus: TaskStatus) => {
    if (nextStatus === 'postponed' && task.status !== 'postponed') {
      setPostponeTask(task);
      return;
    }
    const prevStatus = task.status;
    await taskRepository.setTaskStatus(task.id, nextStatus);
    if (nextStatus === 'completed' && prevStatus !== 'completed') {
      addToast({
        title: 'Task marked completed',
        description: task.title,
        variant: 'success',
        actionLabel: 'Undo',
        onAction: () => {
          void taskRepository.setTaskStatus(task.id, prevStatus);
        },
      });
    }
  };

  const handleToggleSubtask = async (task: StudyTask, subId: string) => {
    const nextSubs = task.subtasks.map((s) =>
      s.id === subId ? { ...s, completed: !s.completed } : s
    );
    await taskRepository.updateTask(task.id, { subtasks: nextSubs });
  };

  const handleSaveTaskEdits = async () => {
    if (!editingTask) return;
    await taskRepository.updateTask(editingTask.id, {
      title: editingTask.title,
      description: editingTask.description,
      category: editingTask.category,
      priority: editingTask.priority,
      status: editingTask.status,
      estimatedMinutes: editingTask.estimatedMinutes,
      actualMinutes: editingTask.actualMinutes,
      scheduledDate: editingTask.scheduledDate,
      notes: editingTask.notes,
    });
    setEditingTask(null);
    addToast({ title: 'Task updated', variant: 'success' });
  };

  const handleMoveUnfinished = async () => {
    const unfinished = dayTasks.filter(
      (t) => t.status === 'pending' || t.status === 'in_progress' || t.status === 'postponed'
    );
    await Promise.all(
      unfinished.map((t) =>
        taskRepository.updateTask(t.id, {
          scheduledDate: rescheduleTargetDate,
          status: t.status === 'postponed' ? 'pending' : t.status,
        })
      )
    );
    setMoveAllOpen(false);
    addToast({
      title: `Moved ${unfinished.length} task${unfinished.length === 1 ? '' : 's'}`,
      description: `Rescheduled to ${formatDateDisplay(rescheduleTargetDate, settings.dateFormat)}`,
      variant: 'success',
    });
  };

  const handleLaunchTimer = (task: StudyTask) => {
    setTimerLaunchTask(task);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Daily Planner & Timetable"
        subtitle={
          dayMeta
            ? `${dayMeta.title} (${formatReadableDate(selectedDate)}) — ${dayMeta.focusSummary}`
            : `${formatReadableDate(selectedDate)} (${isWeekendDate(selectedDate) ? 'Weekend 5h target' : 'Weekday 3h target'})`
        }
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => setSelectedDate(today)}>
              Today
            </Button>
            <Button variant="outline" size="sm" onClick={() => setMoveAllOpen(true)}>
              <ArrowRightLeft className="h-3.5 w-3.5" />
              <span>Move Unfinished</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setResetConfirmOpen(true)}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset Day</span>
            </Button>
            <Button size="sm" onClick={() => setAddModalOpen(true)}>
              <Plus className="h-4 w-4" />
              <span>Add Task</span>
            </Button>
          </>
        }
      />

      {/* Date Navigation Bar */}
      <Card className="p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="icon"
              onClick={() => setSelectedDate(addDaysToDateStr(selectedDate, -1))}
              aria-label="Previous day"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-text-muted hidden sm:block" />
              <Input
                type="date"
                value={selectedDate}
                onChange={(e) => {
                  if (isValidISODate(e.target.value)) setSelectedDate(e.target.value);
                }}
                aria-label="Select planner date"
                className="w-[155px]"
              />
            </div>
            <Button
              variant="outline"
              size="icon"
              onClick={() => setSelectedDate(addDaysToDateStr(selectedDate, 1))}
              aria-label="Next day"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
            {selectedDate === today && <Badge variant="success">Present</Badge>}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="text-text-secondary">
              Study Progress:{' '}
              <strong className="text-text-primary tabular-nums">
                {completedTasksCount}/{dayTasks.length} tasks ({dailyCompletionPct}%)
              </strong>
            </span>
            <span className="text-text-secondary">
              Logged:{' '}
              <strong className="text-text-primary tabular-nums">
                {formatMinutesToHours(actualSessionMinutes)}
              </strong>{' '}
              / {formatMinutesToHours(plannedMinutes)}
            </span>
            <Badge variant={remainingMinutes === 0 ? 'success' : 'accent'}>
              {remainingMinutes === 0
                ? 'Daily study target reached'
                : `${formatMinutesToHours(remainingMinutes)} remaining`}
            </Badge>
          </div>
        </div>
        <div className="mt-3">
          <ProgressBar
            value={actualSessionMinutes}
            max={plannedMinutes}
            colorClass={remainingMinutes === 0 ? 'bg-emerald-500' : 'bg-accent'}
          />
        </div>
        {dayMeta?.practicalProject && (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-accent/25 bg-accent-soft px-3 py-2 text-xs text-text-primary">
            <ListChecks className="h-4 w-4 text-accent shrink-0" />
            <span>
              <strong>Practical Project:</strong> {dayMeta.practicalProject}
            </span>
          </div>
        )}
      </Card>

      {/* Main Split: Tasks + Timetable */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Study Tasks */}
        <div className="space-y-4 lg:col-span-7">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-text-primary">
              Academic & Study Tasks ({dayTasks.length})
            </h2>
            <span className="text-xs text-text-muted">
              Routine items stay separate on the timetable
            </span>
          </div>

          {dayTasks.length === 0 ? (
            <EmptyState
              icon={<ListChecks className="h-6 w-6" />}
              title="No tasks scheduled for this date"
              description="This date is outside the sample roadmap or tasks were rescheduled. Add a custom study task to stay on track."
              action={
                <Button onClick={() => setAddModalOpen(true)}>
                  <Plus className="h-4 w-4" />
                  Add Custom Task
                </Button>
              }
            />
          ) : (
            <div className="space-y-3">
              {dayTasks.map((task) => {
                const badge = STATUS_BADGE[task.status];
                return (
                  <Card key={task.id} className="p-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() =>
                            handleStatusChange(
                              task,
                              task.status === 'completed' ? 'pending' : 'completed'
                            )
                          }
                          aria-label={
                            task.status === 'completed'
                              ? `Mark ${task.title} pending`
                              : `Mark ${task.title} completed`
                          }
                          className={`mt-0.5 flex h-6 w-6 min-h-[24px] min-w-[24px] shrink-0 items-center justify-center rounded-md border transition-colors ${
                            task.status === 'completed'
                              ? 'border-emerald-500 bg-emerald-500 text-white'
                              : 'border-border bg-bg hover:border-accent'
                          }`}
                        >
                          {task.status === 'completed' && <Check className="h-3.5 w-3.5" />}
                        </button>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge variant="accent">{task.category}</Badge>
                            <Badge variant={PRIORITY_BADGE[task.priority]}>{task.priority}</Badge>
                            <Badge variant={badge.variant}>{badge.label}</Badge>
                            {task.isCustom && <Badge variant="outline">Custom</Badge>}
                          </div>

                          <h3
                            className={`mt-1.5 text-sm font-semibold ${
                              task.status === 'completed'
                                ? 'line-through text-text-muted'
                                : 'text-text-primary'
                            }`}
                          >
                            {task.title}
                          </h3>

                          {task.description && (
                            <p className="mt-1 text-xs text-text-secondary leading-relaxed">
                              {task.description}
                            </p>
                          )}

                          <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-text-muted">
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Clock className="h-3.5 w-3.5" />
                              Est {task.estimatedMinutes}m · Actual {task.actualMinutes}m
                            </span>
                            {task.resourceUrls.map((res) => (
                              <a
                                key={res.url}
                                href={res.url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-accent hover:underline"
                              >
                                <span>{res.label}</span>
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            ))}
                          </div>

                          {task.subtasks.length > 0 && (
                            <div className="mt-3 space-y-1.5 border-t border-border-subtle pt-2.5">
                              {task.subtasks.map((sub) => (
                                <label
                                  key={sub.id}
                                  className="flex items-center gap-2 text-xs text-text-secondary cursor-pointer min-h-[28px]"
                                >
                                  <input
                                    type="checkbox"
                                    checked={sub.completed}
                                    onChange={() => handleToggleSubtask(task, sub.id)}
                                    className="h-4 w-4 rounded border-border accent-indigo-500"
                                  />
                                  <span className={sub.completed ? 'line-through text-text-muted' : ''}>
                                    {sub.title}
                                  </span>
                                </label>
                              ))}
                            </div>
                          )}

                          {task.notes && (
                            <p className="mt-2 rounded-md bg-bg px-2.5 py-1.5 text-xs text-text-secondary border border-border-subtle">
                              Note: {task.notes}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 sm:flex-col sm:items-end">
                        <Select
                          value={task.status}
                          onChange={(e) =>
                            handleStatusChange(task, e.target.value as TaskStatus)
                          }
                          aria-label={`Status for ${task.title}`}
                          className="h-8 w-auto text-xs px-2"
                        >
                          <option value="pending">Pending</option>
                          <option value="in_progress">In Progress</option>
                          <option value="completed">Completed</option>
                          <option value="skipped">Skipped</option>
                          <option value="postponed">Postponed</option>
                        </Select>

                        <div className="flex items-center gap-1">
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => handleLaunchTimer(task)}
                            title={
                              task.status === 'completed'
                                ? 'Task completed — click to view warning / start extra session'
                                : 'Start study timer for this task'
                            }
                            aria-label="Start timer"
                          >
                            <Play
                              className={`h-3.5 w-3.5 ${
                                task.status === 'completed' ? 'text-amber-400' : 'text-accent'
                              }`}
                            />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => setEditingTask({ ...task })}
                            title="Edit or reschedule task"
                            aria-label="Edit task"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </Button>
                          {task.isCustom && (
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() => taskRepository.deleteTask(task.id)}
                              title="Delete custom task"
                              aria-label="Delete custom task"
                            >
                              <Trash2 className="h-3.5 w-3.5 text-red-500" />
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}

          {/* Grace Period Banner (12:00 AM – 5:59 AM before yesterday flips to backlog) */}
          {selectedDate === today && yesterdayGraceTasks.length > 0 && (
            <Card className="border-amber-500/30 bg-amber-500/5">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-amber-400">
                  <Clock className="h-4 w-4" />
                  Still Open from Yesterday ({yesterdayGraceTasks.length} · Grace until 6:00 AM)
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {yesterdayGraceTasks.map((t) => (
                  <div
                    key={t.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-bg p-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-text-primary truncate">{t.title}</p>
                      <p className="text-text-muted">
                        Scheduled {formatDateDisplay(t.scheduledDate, settings.dateFormat)} ·
                        Completing before 6:00 AM credits yesterday
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleLaunchTimer(t)}
                      >
                        <Play className="h-3 w-3 text-accent" />
                        <span>Timer</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void handleStatusChange(t, 'completed')}
                      >
                        Done
                      </Button>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {/* Overdue Queue — shows ALL pending/in-progress/postponed past tasks without truncation */}
          {overdueTasks.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-red-400">
                  <AlertTriangle className="h-4 w-4" />
                  Overdue Pending Tasks ({overdueTasks.length})
                </CardTitle>
                <span className="text-[11px] text-text-muted">
                  All {overdueTasks.length} shown · Play starts timer on Today
                </span>
              </CardHeader>
              <CardContent className="space-y-2">
                {overdueTasks.map((t) => {
                  const badge = STATUS_BADGE[t.status];
                  return (
                    <div
                      key={t.id}
                      className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-lg border border-border bg-bg p-2.5 text-xs"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="accent">{t.category}</Badge>
                          <Badge variant={badge.variant}>{badge.label}</Badge>
                        </div>
                        <p className="font-medium text-text-primary">{t.title}</p>
                        <p className="text-text-muted tabular-nums">
                          Scheduled {formatDateDisplay(t.scheduledDate, settings.dateFormat)} · Est{' '}
                          {t.estimatedMinutes}m
                          {t.actualMinutes > 0 ? ` · Actual ${t.actualMinutes}m` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleLaunchTimer(t)}
                          title="Start study timer and bring task to Today"
                          aria-label={`Start timer for ${t.title}`}
                        >
                          <Play className="h-3 w-3 text-accent" />
                          <span>Play</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            taskRepository.updateTask(t.id, {
                              scheduledDate: selectedDate,
                              status: 'pending',
                            })
                          }
                        >
                          Pull Here
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          )}
        </div>

        {/* Daily Timetable (Routine vs Study Blocks) */}
        <div className="space-y-4 lg:col-span-5">
          <Card>
            <CardHeader>
              <CardTitle>
                {isWeekendDate(selectedDate)
                  ? `Weekend Timetable (${timetableStudyMinutes}m Study)`
                  : `Weekday Timetable (${timetableStudyMinutes}m Study)`}
              </CardTitle>
              <Badge variant="outline">{settings.timeFormat.toUpperCase()}</Badge>
            </CardHeader>
            <CardContent className="space-y-2">
              {scheduleSlots.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border bg-bg p-3 text-center text-xs text-text-muted">
                  No timetable slots configured. Add slots in Settings &rarr; Daily Timetable.
                </p>
              ) : (
                scheduleSlots.map((slot) => {
                const isStudy = slot.type === 'study';
                const checked = routineMap.get(slot.id) ?? false;
                return (
                  <div
                    key={slot.id}
                    className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-xs ${
                      isStudy
                        ? 'border-accent/35 bg-accent-soft/60'
                        : 'border-border bg-bg'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {!isStudy ? (
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            routineRepository.toggleSlot(selectedDate, slot.id, e.target.checked)
                          }
                          aria-label={`Mark ${slot.title} routine item`}
                          className="h-4 w-4 rounded border-border accent-emerald-500 shrink-0"
                        />
                      ) : (
                        <Clock className="h-4 w-4 text-accent shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p
                          className={`font-medium truncate ${
                            checked && !isStudy
                              ? 'line-through text-text-muted'
                              : 'text-text-primary'
                          }`}
                        >
                          {slot.title}
                        </p>
                        <p className="text-[11px] text-text-muted tabular-nums">
                          {formatTimeDisplay(slot.startTime, settings.timeFormat)} –{' '}
                          {formatTimeDisplay(slot.endTime, settings.timeFormat)} ({slot.durationMinutes}m)
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0">
                      {isStudy ? (
                        <Badge variant="accent">{slot.category ?? 'Study'}</Badge>
                      ) : slot.id.includes('gym') ? (
                        <Badge variant="outline">
                          <Dumbbell className="h-3 w-3" /> Routine
                        </Badge>
                      ) : (
                        <Badge variant="outline">
                          <Coffee className="h-3 w-3" /> Routine
                        </Badge>
                      )}
                    </div>
                  </div>
                );
              })
              )}
              <p className="pt-1 text-[11px] text-text-muted">
                Note: Gym, office, meals, and sleep are tracked strictly as daily routine blocks and
                never inflate study-hour or academic roadmap completion metrics.
              </p>
            </CardContent>
          </Card>

          {/* Compact Daily Habits Checklist (same clean tick-list style as Timetable) */}
          <Card>
            <CardHeader>
              <CardTitle>
                Daily Habits ({completedHabitsCount}/{scheduledHabits.length})
              </CardTitle>
              <div className="flex items-center gap-2">
                {scheduledHabits.length > 0 && (
                  <Badge variant={habitsCompletionPct === 100 ? 'success' : 'outline'}>
                    {habitsCompletionPct}%
                  </Badge>
                )}
                <Link to="/habits" className="text-xs font-medium text-accent hover:underline">
                  Manage
                </Link>
              </div>
            </CardHeader>
            <CardContent className="space-y-2">
              {scheduledHabits.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border bg-bg p-3 text-center text-xs text-text-muted">
                  No habits scheduled for this day. Manage them on Daily Habits.
                </p>
              ) : (
                scheduledHabits.map((habit) => {
                  const log = habitLogMap.get(`${habit.id}::${selectedDate}`);
                  const count = log?.count ?? 0;
                  const done = log?.completed ?? false;
                  const streak = habitStatsMap.get(habit.id)?.currentStreak ?? 0;
                  const metaParts = [
                    habit.reminderTime ? formatTimeDisplay(habit.reminderTime, settings.timeFormat) : '',
                    habit.description || '',
                    streak > 0 ? `${streak}d streak` : '',
                  ].filter(Boolean);

                  return (
                    <div
                      key={habit.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border bg-bg px-3 py-2.5 text-xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {habit.targetPerDay === 1 ? (
                          <input
                            type="checkbox"
                            checked={done}
                            onChange={() => void toggleOrIncrementHabit(habit)}
                            aria-label={`Toggle ${habit.title}`}
                            className="h-4 w-4 rounded border-border accent-emerald-500 shrink-0"
                          />
                        ) : (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => void toggleOrIncrementHabit(habit, -1)}
                              aria-label={`Decrease ${habit.title}`}
                              className="flex h-6 w-6 items-center justify-center rounded border border-border bg-bg-surface text-xs font-bold text-text-secondary hover:border-accent"
                            >
                              -
                            </button>
                            <span className="min-w-[30px] text-center text-[11px] font-semibold tabular-nums text-text-primary">
                              {count}/{habit.targetPerDay}
                            </span>
                            <button
                              type="button"
                              onClick={() => void toggleOrIncrementHabit(habit, 1)}
                              aria-label={`Increase ${habit.title}`}
                              className={`flex h-6 w-6 items-center justify-center rounded border text-xs font-bold ${
                                done
                                  ? 'border-emerald-500 bg-emerald-500 text-white'
                                  : 'border-border bg-bg-surface text-text-secondary hover:border-accent'
                              }`}
                            >
                              +
                            </button>
                          </div>
                        )}
                        <div className="min-w-0">
                          <p
                            className={`font-medium truncate ${
                              done ? 'line-through text-text-muted' : 'text-text-primary'
                            }`}
                          >
                            {habit.title}
                          </p>
                          {metaParts.length > 0 && (
                            <p className="text-[11px] text-text-muted truncate">
                              {metaParts.join(' · ')}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="shrink-0">
                        <Badge variant={done ? 'success' : 'outline'}>{habit.category}</Badge>
                      </div>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>

          {daySessions.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Recorded Study Sessions ({daySessions.length})</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {daySessions.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between rounded-lg border border-border bg-bg p-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-text-primary truncate">
                        {s.category} {s.taskTitle ? `· ${s.taskTitle}` : ''}
                      </p>
                      <p className="text-text-muted">
                        {s.mode} · {s.isManual ? 'Manual log' : 'Timer'}
                      </p>
                    </div>
                    <Badge variant="success">{s.durationMinutes}m</Badge>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      {/* Add Custom Task Modal */}
      <Modal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        title="Add Custom Study Task"
        description="Create a custom study task for your daily planner."
      >
        <form onSubmit={handleCreateCustomTask} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-medium text-text-secondary">Title</label>
            <Input {...form.register('title')} placeholder="e.g. Solve 2 LeetCode Graph problems" />
            {form.formState.errors.title && (
              <p className="mt-1 text-xs text-red-500">{form.formState.errors.title.message}</p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-text-secondary">Category</label>
              <Select {...form.register('category')}>
                {STUDY_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-text-secondary">Priority</label>
              <Select {...form.register('priority')}>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-text-secondary">
                Est. Minutes
              </label>
              <Input type="number" {...form.register('estimatedMinutes')} />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-text-secondary">
              Scheduled Date
            </label>
            <Input type="date" {...form.register('scheduledDate')} />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-text-secondary">
              Description
            </label>
            <Textarea {...form.register('description')} placeholder="Optional task details..." />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-text-secondary">
              Subtasks (one per line)
            </label>
            <Textarea
              {...form.register('subtasksText')}
              placeholder={'Read problem statement\nWrite C++ optimal solution\nNote time/space complexity'}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setAddModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Create Task</Button>
          </div>
        </form>
      </Modal>

      {/* Edit / Reschedule Task Modal */}
      <Modal
        open={Boolean(editingTask)}
        onClose={() => setEditingTask(null)}
        title="Edit / Reschedule Task"
      >
        {editingTask && (
          <div className="space-y-3.5">
            <div>
              <label className="mb-1 block text-xs font-medium text-text-secondary">Title</label>
              <Input
                value={editingTask.title}
                onChange={(e) => setEditingTask({ ...editingTask, title: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Category
                </label>
                <Select
                  value={editingTask.category}
                  onChange={(e) =>
                    setEditingTask({
                      ...editingTask,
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
                  Priority
                </label>
                <Select
                  value={editingTask.priority}
                  onChange={(e) =>
                    setEditingTask({
                      ...editingTask,
                      priority: e.target.value as TaskPriority,
                    })
                  }
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Reschedule
                </label>
                <Input
                  type="date"
                  value={editingTask.scheduledDate}
                  onChange={(e) =>
                    setEditingTask({ ...editingTask, scheduledDate: e.target.value })
                  }
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Est. Min
                </label>
                <Input
                  type="number"
                  value={editingTask.estimatedMinutes}
                  onChange={(e) =>
                    setEditingTask({
                      ...editingTask,
                      estimatedMinutes: Number(e.target.value) || 0,
                    })
                  }
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Actual Min
                </label>
                <Input
                  type="number"
                  value={editingTask.actualMinutes}
                  onChange={(e) =>
                    setEditingTask({
                      ...editingTask,
                      actualMinutes: Number(e.target.value) || 0,
                    })
                  }
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-text-secondary">Notes</label>
              <Textarea
                value={editingTask.notes}
                onChange={(e) => setEditingTask({ ...editingTask, notes: e.target.value })}
                placeholder="Reflections, blockers, or key takeaways..."
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setEditingTask(null)}>
                Cancel
              </Button>
              <Button onClick={handleSaveTaskEdits}>Save Changes</Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Move Unfinished Modal */}
      <Modal
        open={moveAllOpen}
        onClose={() => setMoveAllOpen(false)}
        title="Move Unfinished Tasks"
        description="Reschedule all pending/in-progress/postponed tasks from this day to another date."
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-text-secondary">
              Target Date
            </label>
            <Input
              type="date"
              value={rescheduleTargetDate}
              onChange={(e) => setRescheduleTargetDate(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setMoveAllOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleMoveUnfinished}>Move Tasks</Button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={resetConfirmOpen}
        onClose={() => setResetConfirmOpen(false)}
        onConfirm={async () => {
          await taskRepository.resetDayProgress(selectedDate);
          setResetConfirmOpen(false);
          addToast({ title: 'Day progress reset', variant: 'warning' });
        }}
        title="Reset Day Progress?"
        description={`This will reset task statuses, subtasks, and routine checkmarks on ${formatDateDisplay(selectedDate, settings.dateFormat)} back to pending.`}
        confirmLabel="Reset Day"
      />

      <TaskTimerModal
        task={timerLaunchTask}
        onClose={() => setTimerLaunchTask(null)}
      />

      <PostponeTaskModal
        task={postponeTask}
        today={today}
        dateFormat={settings.dateFormat}
        onClose={() => setPostponeTask(null)}
      />
    </div>
  );
}
