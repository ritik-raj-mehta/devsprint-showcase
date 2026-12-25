import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  Edit3,
  ExternalLink,
  Filter,
  ListChecks,
  Play,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { MONTH_DEFINITIONS, STUDY_CATEGORIES } from '@/constants';
import {
  useBacklogCutoffDate,
  useDsaProblems,
  useProjects,
  useRoadmapDays,
  useSettings,
  useStudySessions,
  useTasks,
} from '@/hooks/useAppData';
import { PostponeTaskModal } from '@/components/shared/PostponeTaskModal';
import { TaskTimerModal } from '@/components/shared/TaskTimerModal';
import { taskRepository } from '@/repositories';
import { revisionService } from '@/services/revisionService';
import { useAppStore } from '@/stores/appStore';
import type { StudyCategory, StudyTask, TaskPriority, TaskStatus } from '@/types';
import { createId } from '@/utils/cn';
import { formatDateDisplay } from '@/utils/date';
import {
  getPlannedMinutesForDate,
  isDsaProblemCountedAsSolved,
  isTaskBacklogOverdue,
} from '@/utils/progress';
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

type RoadmapViewMode = 'overview' | 'week' | 'days112' | 'daily' | 'timeline' | 'gantt';
type StatusTab = 'all' | 'completed' | 'pending' | 'overdue';

const PRIORITY_BADGE: Record<TaskPriority, 'default' | 'accent' | 'warning' | 'danger'> = {
  low: 'default',
  medium: 'accent',
  high: 'warning',
  critical: 'danger',
};

export function RoadmapPage() {
  const navigate = useNavigate();
  const settings = useSettings();
  const roadmapDays = useRoadmapDays();
  const tasks = useTasks();
  const sessions = useStudySessions();
  const dsaProblems = useDsaProblems();
  const projects = useProjects();
  const { addToast } = useAppStore();

  const { today, backlogCutoffDate } = useBacklogCutoffDate(settings.timezone);

  const [viewMode, setViewMode] = useState<RoadmapViewMode>('overview');
  const [statusTab, setStatusTab] = useState<StatusTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<StudyCategory | 'all'>('all');
  const [priorityFilter, setPriorityFilter] = useState<TaskPriority | 'all'>('all');
  const [expandedMonths, setExpandedMonths] = useState<Record<number, boolean>>({
    1: true,
    2: false,
    3: false,
    4: false,
  });
  const [selectedWeek, setSelectedWeek] = useState<number>(1);
  const [expandedTaskIds, setExpandedTaskIds] = useState<Record<string, boolean>>({});

  // Edit / Create task modal state
  const [editingTask, setEditingTask] = useState<StudyTask | null>(null);
  const [timerLaunchTask, setTimerLaunchTask] = useState<StudyTask | null>(null);
  const [postponeTask, setPostponeTask] = useState<StudyTask | null>(null);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDesc, setNewTaskDesc] = useState('');
  const [newTaskCategory, setNewTaskCategory] = useState<StudyCategory>('Development');
  const [newTaskPriority, setNewTaskPriority] = useState<TaskPriority>('medium');
  const [newTaskMinutes, setNewTaskMinutes] = useState(60);
  const [newTaskDate, setNewTaskDate] = useState(today);
  const [newTaskDayNum, setNewTaskDayNum] = useState<number | null>(null);
  const [newTaskSubtasks, setNewTaskSubtasks] = useState('');

  const tasksByDate = useMemo(() => {
    const map = new Map<string, StudyTask[]>();
    for (const t of tasks) {
      const list = map.get(t.scheduledDate) ?? [];
      list.push(t);
      map.set(t.scheduledDate, list);
    }
    return map;
  }, [tasks]);

  const tasksByDayNumber = useMemo(() => {
    const map = new Map<number, StudyTask[]>();
    for (const t of tasks) {
      if (t.dayNumber !== null) {
        const list = map.get(t.dayNumber) ?? [];
        list.push(t);
        map.set(t.dayNumber, list);
      }
    }
    return map;
  }, [tasks]);

  const sessionMinutesByDate = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of sessions) {
      map.set(s.date, (map.get(s.date) ?? 0) + s.durationMinutes);
    }
    return map;
  }, [sessions]);

  const dsaSolvedCount = useMemo(
    () => dsaProblems.filter(isDsaProblemCountedAsSolved).length,
    [dsaProblems]
  );

  const matchesTaskFilters = (t: StudyTask): boolean => {
    const q = searchQuery.trim().toLowerCase();
    if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;
    if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
    if (statusTab === 'completed' && t.status !== 'completed') return false;
    if (statusTab === 'pending' && t.status !== 'pending' && t.status !== 'in_progress') {
      return false;
    }
    if (statusTab === 'overdue' && !isTaskBacklogOverdue(t, backlogCutoffDate)) {
      return false;
    }
    if (
      q &&
      !t.title.toLowerCase().includes(q) &&
      !t.description.toLowerCase().includes(q) &&
      !t.subtopics.some((s) => s.toLowerCase().includes(q)) &&
      !t.notes.toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  };

  const filteredTasks = useMemo(() => {
    return tasks
      .filter(matchesTaskFilters)
      .sort(
        (a, b) =>
          a.scheduledDate.localeCompare(b.scheduledDate) ||
          (a.dayNumber ?? 999) - (b.dayNumber ?? 999)
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, categoryFilter, priorityFilter, statusTab, searchQuery, backlogCutoffDate]);

  const filteredDays = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return roadmapDays.filter((day) => {
      const dayTasks = tasksByDayNumber.get(day.dayNumber) ?? [];
      const customOnDate = (tasksByDate.get(day.date) ?? []).filter((t) => t.dayNumber === null);
      const combined = [...dayTasks, ...customOnDate];
      if (
        q &&
        (day.focusSummary.toLowerCase().includes(q) ||
          (day.practicalProject ?? '').toLowerCase().includes(q) ||
          (day.milestoneNote ?? '').toLowerCase().includes(q) ||
          `day ${day.dayNumber}`.includes(q))
      ) {
        return true;
      }
      if (
        statusTab === 'all' &&
        categoryFilter === 'all' &&
        priorityFilter === 'all' &&
        !q
      ) {
        return true;
      }
      return combined.some(matchesTaskFilters);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roadmapDays, tasksByDayNumber, tasksByDate, searchQuery, statusTab, categoryFilter, priorityFilter, backlogCutoffDate]);

  const weekSummaries = useMemo(() => {
    return Array.from({ length: Math.ceil(settings.totalDays / 7) }, (_, idx) => {
      const weekNum = idx + 1;
      const days = roadmapDays.filter((d) => d.weekNumber === weekNum);
      const dayNums = new Set(days.map((d) => d.dayNumber));
      const weekTasks = tasks.filter((t) => t.dayNumber !== null && dayNums.has(t.dayNumber));
      const completed = weekTasks.filter((t) => t.status === 'completed').length;
      const plannedHours = Math.round(
        days.reduce((acc, d) => acc + getPlannedMinutesForDate(d.date, settings), 0) / 60
      );
      const actualMinutes = days.reduce(
        (acc, d) => acc + (sessionMinutesByDate.get(d.date) ?? 0),
        0
      );
      const actualHours = Math.round((actualMinutes / 60) * 10) / 10;
      const startDate = days[0]?.date ?? '';
      const endDate = days[days.length - 1]?.date ?? '';
      const status =
        weekTasks.length > 0 && completed === weekTasks.length
          ? 'Completed'
          : endDate && endDate < today && completed < weekTasks.length
            ? 'Needs Catch-up'
            : startDate <= today && today <= endDate
              ? 'Active Week'
              : 'Upcoming';
      const monthNumber = Math.min(4, Math.ceil(weekNum / 4));
      return {
        weekNum,
        monthNumber,
        days,
        startDate,
        endDate,
        totalTasks: weekTasks.length,
        completedTasks: completed,
        percentage: weekTasks.length ? Math.round((completed / weekTasks.length) * 100) : 0,
        plannedHours,
        actualHours,
        status,
        milestone:
          days.find((d) => d.milestoneNote)?.milestoneNote ??
          days.find((d) => d.practicalProject)?.practicalProject ??
          '',
      };
    });
  }, [roadmapDays, tasks, settings, sessionMinutesByDate, today]);

  const monthSummaries = useMemo(() => {
    return MONTH_DEFINITIONS.map((m) => {
      const weeks = weekSummaries.filter((w) => w.monthNumber === m.monthNumber);
      const totalTasks = weeks.reduce((acc, w) => acc + w.totalTasks, 0);
      const completedTasks = weeks.reduce((acc, w) => acc + w.completedTasks, 0);
      const plannedHours = weeks.reduce((acc, w) => acc + w.plannedHours, 0);
      const actualHours = Math.round(weeks.reduce((acc, w) => acc + w.actualHours, 0) * 10) / 10;
      const startDate = weeks[0]?.startDate ?? '';
      const endDate = weeks[weeks.length - 1]?.endDate ?? '';
      const percentage = totalTasks ? Math.round((completedTasks / totalTasks) * 100) : 0;
      const status =
        totalTasks > 0 && completedTasks === totalTasks
          ? 'Completed'
          : startDate <= today && today <= endDate
            ? 'In Progress'
            : endDate < today
              ? 'Behind'
              : 'Upcoming';
      return {
        ...m,
        weeks,
        startDate,
        endDate,
        totalTasks,
        completedTasks,
        percentage,
        plannedHours,
        actualHours,
        status,
      };
    });
  }, [weekSummaries, today]);

  const handleTaskStatusChange = async (task: StudyTask, nextStatus: TaskStatus) => {
    if (nextStatus === 'postponed' && task.status !== 'postponed') {
      setPostponeTask(task);
      return;
    }
    const prev = task.status;
    await taskRepository.setTaskStatus(task.id, nextStatus);
    if (nextStatus === 'completed' && prev !== 'completed') {
      addToast({
        title: 'Task completed',
        description: task.title,
        variant: 'success',
        actionLabel: 'Undo',
        onAction: () => {
          void taskRepository.setTaskStatus(task.id, prev);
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
    addToast({ title: 'Roadmap task updated', variant: 'success' });
  };

  const openAddTaskForDate = (date: string, dayNumber: number | null = null) => {
    setNewTaskTitle('');
    setNewTaskDesc('');
    setNewTaskCategory('Development');
    setNewTaskPriority('medium');
    setNewTaskMinutes(60);
    setNewTaskDate(date);
    setNewTaskDayNum(dayNumber);
    setNewTaskSubtasks('');
    setAddModalOpen(true);
  };

  const handleCreateCustomTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle.trim()) return;
    const subtasks = newTaskSubtasks
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((title) => ({ id: createId('sub'), title, completed: false }));

    await taskRepository.createCustomTask({
      dayNumber: newTaskDayNum,
      scheduledDate: newTaskDate,
      originalDate: newTaskDate,
      title: newTaskTitle.trim(),
      description: newTaskDesc.trim(),
      subtopics: subtasks.map((s) => s.title),
      category: newTaskCategory,
      priority: newTaskPriority,
      status: 'pending',
      estimatedMinutes: newTaskMinutes,
      actualMinutes: 0,
      notes: '',
      resourceUrls: [],
      subtasks,
      linkedSyllabusIds: [],
    });
    setAddModalOpen(false);
    addToast({ title: 'Task added to roadmap', variant: 'success' });
  };

  const handleLaunchTimer = (task: StudyTask) => {
    setTimerLaunchTask(task);
  };

  const handleScheduleRevision = async (task: StudyTask) => {
    const res = await revisionService.scheduleForEntity({
      entityType: 'custom',
      entityId: task.id,
      title: task.title,
      category: task.category,
      notes: task.description,
    });
    addToast({
      title: res.created ? 'Scheduled for spaced repetition' : 'Already queued in revisions',
      description: `Due ${formatDateDisplay(res.entry.dueDate, settings.dateFormat)}`,
      variant: res.created ? 'success' : 'default',
    });
  };

  const renderTaskRow = (t: StudyTask, showDayBadge = false) => {
    const isExpanded = expandedTaskIds[t.id] ?? false;
    return (
      <div
        key={t.id}
        className="rounded-lg border border-border bg-bg p-3 text-xs space-y-2"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={() =>
                handleTaskStatusChange(t, t.status === 'completed' ? 'pending' : 'completed')
              }
              aria-label={`Toggle completion for ${t.title}`}
              className={`mt-0.5 flex h-5 w-5 min-h-[20px] min-w-[20px] shrink-0 items-center justify-center rounded border transition-colors ${
                t.status === 'completed'
                  ? 'border-emerald-500 bg-emerald-500 text-white'
                  : 'border-border bg-bg-surface hover:border-accent'
              }`}
            >
              {t.status === 'completed' && <Check className="h-3 w-3" />}
            </button>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                {showDayBadge && t.dayNumber !== null && (
                  <Badge variant="outline">Day {t.dayNumber}</Badge>
                )}
                <Badge variant="accent">{t.category}</Badge>
                <Badge variant={PRIORITY_BADGE[t.priority]}>{t.priority}</Badge>
                {t.isCustom && <Badge variant="outline">Custom</Badge>}
                <span className="text-[11px] text-text-muted tabular-nums">
                  {t.estimatedMinutes}m est · {t.actualMinutes}m actual
                </span>
              </div>

              <button
                type="button"
                onClick={() =>
                  setExpandedTaskIds((prev) => ({ ...prev, [t.id]: !isExpanded }))
                }
                className={`mt-1 text-left text-sm font-semibold block hover:text-accent transition-colors ${
                  t.status === 'completed' ? 'line-through text-text-muted' : 'text-text-primary'
                }`}
              >
                {t.title}
              </button>

              {t.subtopics.length > 0 && !isExpanded && (
                <p className="mt-0.5 text-[11px] text-text-secondary truncate">
                  {t.subtopics.join(' · ')}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1 shrink-0">
            <Select
              value={t.status}
              onChange={(e) => handleTaskStatusChange(t, e.target.value as TaskStatus)}
              aria-label={`Status for ${t.title}`}
              className="h-8 w-auto text-xs px-2"
            >
              <option value="pending">Pending</option>
              <option value="in_progress">In Progress</option>
              <option value="completed">Completed</option>
              <option value="skipped">Skipped</option>
              <option value="postponed">Postponed</option>
            </Select>
            <Button
              size="icon"
              variant="ghost"
              onClick={() => handleLaunchTimer(t)}
              title={
                t.status === 'completed'
                  ? 'Task completed — click to view warning / start extra session'
                  : 'Start study timer for this task'
              }
              aria-label="Start timer"
            >
              <Play
                className={`h-3.5 w-3.5 ${
                  t.status === 'completed' ? 'text-amber-400' : 'text-accent'
                }`}
              />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              onClick={() => handleScheduleRevision(t)}
              title="Schedule spaced repetition revision"
              aria-label="Schedule revision"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              onClick={() => setEditingTask({ ...t })}
              title="Edit / reschedule task"
              aria-label="Edit task"
            >
              <Edit3 className="h-3.5 w-3.5" />
            </Button>
            {t.isCustom && (
              <Button
                size="icon"
                variant="ghost"
                onClick={() => taskRepository.deleteTask(t.id)}
                title="Delete custom task"
                aria-label="Delete custom task"
              >
                <Trash2 className="h-3.5 w-3.5 text-red-500" />
              </Button>
            )}
          </div>
        </div>

        {isExpanded && (
          <div className="border-t border-border-subtle pt-2.5 pl-7 space-y-2">
            {t.description && <p className="text-xs text-text-secondary">{t.description}</p>}
            {t.subtasks.length > 0 && (
              <div className="space-y-1">
                {t.subtasks.map((sub) => (
                  <label
                    key={sub.id}
                    className="flex items-center gap-2 text-xs text-text-secondary cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={sub.completed}
                      onChange={() => handleToggleSubtask(t, sub.id)}
                      className="h-4 w-4 accent-indigo-500"
                    />
                    <span className={sub.completed ? 'line-through text-text-muted' : ''}>
                      {sub.title}
                    </span>
                  </label>
                ))}
              </div>
            )}
            {t.resourceUrls.length > 0 && (
              <div className="flex flex-wrap gap-3">
                {t.resourceUrls.map((res) => (
                  <a
                    key={res.url}
                    href={res.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-accent hover:underline"
                  >
                    <span>{res.label}</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                ))}
              </div>
            )}
            {t.notes && (
              <p className="rounded bg-bg-surface p-2 text-xs text-text-secondary border border-border-subtle">
                Note: {t.notes}
              </p>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sample Learning Roadmap"
        subtitle={`All ${roadmapDays.length} days (${formatDateDisplay(settings.startDate, settings.dateFormat)} – ${formatDateDisplay(settings.endDate, settings.dateFormat)}) · View, complete, edit, reschedule & add tasks directly`}
        actions={
          <>
            {viewMode === 'overview' && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setExpandedMonths({ 1: true, 2: true, 3: true, 4: true })}
                >
                  Expand All
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setExpandedMonths({ 1: false, 2: false, 3: false, 4: false })}
                >
                  Collapse All
                </Button>
              </>
            )}
            <Button size="sm" onClick={() => openAddTaskForDate(today, null)}>
              <Plus className="h-4 w-4" />
              <span>Add Task</span>
            </Button>
          </>
        }
      />

      {/* View Switcher & Status Tabs */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'overview', label: '4-Month Overview' },
              { id: 'week', label: 'Week-wise (7 Days)' },
              { id: 'days112', label: 'All Sample Days' },
              { id: 'daily', label: 'Task List' },
              { id: 'timeline', label: 'Timeline' },
              { id: 'gantt', label: 'Gantt View' },
            ] as { id: RoadmapViewMode; label: string }[]
          ).map((tab) => (
            <Button
              key={tab.id}
              size="sm"
              variant={viewMode === tab.id ? 'primary' : 'outline'}
              onClick={() => setViewMode(tab.id)}
            >
              {tab.label}
            </Button>
          ))}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'completed', label: 'Completed' },
              { id: 'pending', label: 'Pending' },
              { id: 'overdue', label: 'Overdue' },
            ] as { id: StatusTab; label: string }[]
          ).map((st) => (
            <Button
              key={st.id}
              size="sm"
              variant={statusTab === st.id ? 'secondary' : 'ghost'}
              onClick={() => {
                setStatusTab(st.id);
                if (st.id !== 'all' && viewMode === 'overview') {
                  setViewMode('daily');
                }
              }}
            >
              {st.label}
            </Button>
          ))}
        </div>
      </div>

      {/* Search & Filters */}
      <Card className="p-3 sm:p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <div className="relative sm:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
            <Input
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (e.target.value && viewMode === 'overview') setViewMode('days112');
              }}
              placeholder="Search any day, week, topic, subtopic, or note..."
              className="pl-9"
            />
          </div>
          <Select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as StudyCategory | 'all')}
            aria-label="Filter by category"
          >
            <option value="all">All Categories</option>
            {STUDY_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
          <Select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as TaskPriority | 'all')}
            aria-label="Filter by priority"
          >
            <option value="all">All Priorities</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </Select>
        </div>
      </Card>

      {/* OVERVIEW: 4 Expandable Months & Weeks */}
      {viewMode === 'overview' && (
        <div className="space-y-4">
          {monthSummaries.map((m) => {
            const expanded = expandedMonths[m.monthNumber] ?? false;
            return (
              <Card key={m.monthNumber}>
                <button
                  type="button"
                  onClick={() =>
                    setExpandedMonths((prev) => ({
                      ...prev,
                      [m.monthNumber]: !expanded,
                    }))
                  }
                  className="flex w-full flex-col gap-3 p-4 sm:p-5 text-left hover:bg-bg-elevated/40 transition-colors rounded-xl"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      {expanded ? (
                        <ChevronDown className="mt-0.5 h-5 w-5 text-text-secondary shrink-0" />
                      ) : (
                        <ChevronRight className="mt-0.5 h-5 w-5 text-text-secondary shrink-0" />
                      )}
                      <div>
                        <h2 className="text-base font-semibold text-text-primary">{m.title}</h2>
                        <p className="mt-0.5 text-xs text-text-secondary">
                          {formatDateDisplay(m.startDate, settings.dateFormat)} –{' '}
                          {formatDateDisplay(m.endDate, settings.dateFormat)} · {m.dsaTargetRange} (
                          {dsaSolvedCount} / {m.dsaCumulativeTarget} solved overall)
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={m.status === 'Completed' ? 'success' : 'accent'}>
                        {m.status}
                      </Badge>
                      <Badge variant="outline">
                        {m.completedTasks}/{m.totalTasks} tasks ({m.percentage}%)
                      </Badge>
                      <Badge variant="outline">
                        {m.actualHours}h / {m.plannedHours}h
                      </Badge>
                    </div>
                  </div>

                  <div className="pl-7 space-y-1.5">
                    <ProgressBar value={m.percentage} />
                    <p className="text-xs text-text-muted">
                      Milestone: {m.milestone} · Plan: DSA {m.allocationHours.DSA}h · Dev{' '}
                      {m.allocationHours.Development}h · Projects {m.allocationHours.Project}h · CS{' '}
                      {m.allocationHours.CS}h · Interview {m.allocationHours.Interview}h
                    </p>
                  </div>
                </button>

                {expanded && (
                  <CardContent className="border-t border-border pt-4">
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      {m.weeks.map((w) => (
                        <div
                          key={w.weekNum}
                          className="rounded-xl border border-border bg-bg p-4 flex flex-col justify-between gap-3"
                        >
                          <div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-semibold text-text-primary">
                                Week {w.weekNum}
                              </span>
                              <Badge
                                variant={
                                  w.status === 'Completed'
                                    ? 'success'
                                    : w.status === 'Active Week'
                                      ? 'accent'
                                      : w.status === 'Needs Catch-up'
                                        ? 'danger'
                                        : 'outline'
                                }
                              >
                                {w.status}
                              </Badge>
                            </div>
                            <p className="mt-0.5 text-xs text-text-muted">
                              {formatDateDisplay(w.startDate, settings.dateFormat)} –{' '}
                              {formatDateDisplay(w.endDate, settings.dateFormat)}
                            </p>
                            {w.milestone && (
                              <p className="mt-2 text-xs text-text-secondary">
                                Focus/Project: {w.milestone}
                              </p>
                            )}
                          </div>

                          <div className="space-y-2">
                            <div className="flex items-center justify-between text-xs text-text-secondary">
                              <span>
                                {w.completedTasks}/{w.totalTasks} tasks ({w.percentage}%)
                              </span>
                              <span>
                                {w.actualHours}h / {w.plannedHours}h
                              </span>
                            </div>
                            <ProgressBar value={w.percentage} />
                            <Button
                              size="sm"
                              variant="outline"
                              className="w-full mt-1"
                              onClick={() => {
                                setSelectedWeek(w.weekNum);
                                setViewMode('week');
                              }}
                            >
                              Open 7-Day Week {w.weekNum}
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* WEEK VIEW: 7-Day Full Interactive Detail */}
      {viewMode === 'week' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-1.5">
            {Array.from({ length: Math.ceil(settings.totalDays / 7) }, (_, idx) => idx + 1).map((w) => (
              <Button
                key={w}
                size="sm"
                variant={selectedWeek === w ? 'primary' : 'outline'}
                onClick={() => setSelectedWeek(w)}
              >
                W{w}
              </Button>
            ))}
          </div>

          {(() => {
            const summary = weekSummaries.find((w) => w.weekNum === selectedWeek);
            if (!summary) return null;
            return (
              <div className="space-y-3">
                <Card className="p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-bold text-text-primary">
                        Week {summary.weekNum} (
                        {formatDateDisplay(summary.startDate, settings.dateFormat)} –{' '}
                        {formatDateDisplay(summary.endDate, settings.dateFormat)})
                      </h2>
                      <p className="text-xs text-text-secondary">
                        {summary.completedTasks}/{summary.totalTasks} tasks completed ·{' '}
                        {summary.actualHours}h / {summary.plannedHours}h study hours
                        {summary.milestone ? ` · ${summary.milestone}` : ''}
                      </p>
                    </div>
                    <Badge variant="accent">{summary.percentage}%</Badge>
                  </div>
                </Card>

                <div className="space-y-3">
                  {summary.days.map((day) => {
                    const roadmapDayTasks = tasksByDayNumber.get(day.dayNumber) ?? [];
                    const customDayTasks = (tasksByDate.get(day.date) ?? []).filter(
                      (t) => t.dayNumber === null
                    );
                    const allDayTasks = [...roadmapDayTasks, ...customDayTasks];
                    const done = allDayTasks.filter((t) => t.status === 'completed').length;
                    return (
                      <Card key={day.id} className="p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-bold text-text-primary">
                                Day {day.dayNumber} · {day.dayOfWeek} (
                                {formatDateDisplay(day.date, settings.dateFormat)})
                              </span>
                              <Badge variant={done === allDayTasks.length ? 'success' : 'outline'}>
                                {done}/{allDayTasks.length}
                              </Badge>
                              {day.practicalProject && (
                                <Badge variant="accent">Project: {day.practicalProject}</Badge>
                              )}
                            </div>
                            <p className="mt-0.5 text-xs text-text-secondary">{day.focusSummary}</p>
                            {day.milestoneNote && (
                              <p className="mt-0.5 text-xs text-emerald-500 font-medium">
                                Milestone: {day.milestoneNote}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => openAddTaskForDate(day.date, day.dayNumber)}
                            >
                              <Plus className="h-3.5 w-3.5" />
                              <span>Add</span>
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => navigate(`/today?date=${day.date}`)}
                            >
                              <Calendar className="h-3.5 w-3.5" />
                              <span>Planner</span>
                            </Button>
                          </div>
                        </div>

                        <div className="space-y-2">
                          {allDayTasks.map((t) => renderTaskRow(t, false))}
                        </div>
                      </Card>
                    );
                  })}
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* ALL 112 DAYS VIEW */}
      {viewMode === 'days112' && (
        <div className="space-y-3">
          {filteredDays.length === 0 ? (
            <EmptyState
              icon={<ListChecks className="h-6 w-6" />}
              title="No days match your filters"
              description="Try clearing search or category/status filters."
            />
          ) : (
            filteredDays.map((day) => {
              const dayTasks = [
                ...(tasksByDayNumber.get(day.dayNumber) ?? []),
                ...(tasksByDate.get(day.date) ?? []).filter((t) => t.dayNumber === null),
              ].filter(matchesTaskFilters);
              const done = dayTasks.filter((t) => t.status === 'completed').length;
              return (
                <Card key={day.id} className="p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline">
                          M{day.monthNumber} · W{day.weekNumber} · Day {day.dayNumber}
                        </Badge>
                        <span className="text-sm font-semibold text-text-primary">
                          {day.dayOfWeek} ({formatDateDisplay(day.date, settings.dateFormat)})
                        </span>
                        <Badge variant={done === dayTasks.length && dayTasks.length > 0 ? 'success' : 'default'}>
                          {done}/{dayTasks.length}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs text-text-secondary">{day.focusSummary}</p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => openAddTaskForDate(day.date, day.dayNumber)}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => navigate(`/today?date=${day.date}`)}
                      >
                        Open Day
                      </Button>
                    </div>
                  </div>
                  <div className="space-y-2">
                    {dayTasks.map((t) => renderTaskRow(t, false))}
                  </div>
                </Card>
              );
            })
          )}
        </div>
      )}

      {/* DAILY TASK VIEW (Filtered Search Results across Roadmap + Custom) */}
      {viewMode === 'daily' && (
        <div className="space-y-2.5">
          {filteredTasks.length === 0 ? (
            <EmptyState
              icon={<Filter className="h-6 w-6" />}
              title="No matching roadmap tasks"
              description="Try clearing your search or status/category filters."
            />
          ) : (
            filteredTasks.map((t) => renderTaskRow(t, true))
          )}
        </div>
      )}

      {/* TIMELINE VIEW */}
      {viewMode === 'timeline' && (
        <Card className="p-4 sm:p-6">
          <div className="relative space-y-5 border-l-2 border-border pl-5">
            {weekSummaries.map((w) => (
              <div key={w.weekNum} className="relative">
                <span
                  className={`absolute -left-[27px] top-1 h-3.5 w-3.5 rounded-full border-2 border-bg-surface ${
                    w.status === 'Completed'
                      ? 'bg-emerald-500'
                      : w.status === 'Active Week'
                        ? 'bg-accent'
                        : 'bg-bg-elevated'
                  }`}
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-text-primary">
                      Week {w.weekNum} · Month {w.monthNumber}
                    </h3>
                    <p className="text-xs text-text-muted">
                      {formatDateDisplay(w.startDate, settings.dateFormat)} –{' '}
                      {formatDateDisplay(w.endDate, settings.dateFormat)} · {w.actualHours}h /{' '}
                      {w.plannedHours}h
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-text-secondary tabular-nums">
                      {w.completedTasks}/{w.totalTasks} tasks ({w.percentage}%)
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setSelectedWeek(w.weekNum);
                        setViewMode('week');
                      }}
                    >
                      Inspect
                    </Button>
                  </div>
                </div>
                {w.milestone && <p className="mt-1 text-xs text-text-secondary">{w.milestone}</p>}
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* GANTT-STYLE ROADMAP */}
      {viewMode === 'gantt' && (
        <Card>
          <CardHeader>
            <CardTitle>Sample Gantt Roadmap</CardTitle>
            <span className="text-xs text-text-muted">Click any week bar to open its 7 days</span>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <div className="min-w-[680px] space-y-2.5">
              <div className="grid grid-cols-[140px_1fr] gap-2 text-[11px] font-semibold text-text-muted pb-1 border-b border-border">
                <div>Track / Week</div>
                <div className="grid grid-cols-[repeat(1,minmax(0,1fr))] gap-1 text-center">
                  {Array.from({ length: Math.ceil(settings.totalDays / 7) }, (_, i) => (
                    <span key={i}>W{i + 1}</span>
                  ))}
                </div>
              </div>

              {weekSummaries.map((w) => (
                <div key={w.weekNum} className="grid grid-cols-[140px_1fr] items-center gap-2 text-xs">
                  <div className="truncate pr-2 font-medium text-text-primary">
                    M{w.monthNumber} · Week {w.weekNum}
                  </div>
                  <div className="grid grid-cols-[repeat(1,minmax(0,1fr))] gap-1">
                    {Array.from({ length: Math.ceil(settings.totalDays / 7) }, (_, colIdx) => {
                      const active = colIdx + 1 === w.weekNum;
                      if (!active) {
                        return <div key={colIdx} className="h-6 rounded bg-bg/40" />;
                      }
                      return (
                        <button
                          key={colIdx}
                          type="button"
                          onClick={() => {
                            setSelectedWeek(w.weekNum);
                            setViewMode('week');
                          }}
                          title={`Week ${w.weekNum}: ${w.percentage}% (${w.completedTasks}/${w.totalTasks})`}
                          className="relative h-6 overflow-hidden rounded bg-accent/25 border border-accent/40 hover:border-accent"
                        >
                          <div
                            className="h-full bg-emerald-500/80"
                            style={{ width: `${w.percentage}%` }}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}

              {/* Project tracks across weeks */}
              <div className="pt-3 border-t border-border space-y-2">
                {projects
                  .filter((p) => p.enabled)
                  .map((p) => {
                    const span = Math.max(1, p.endWeek - p.startWeek + 1);
                    return (
                      <div
                        key={p.id}
                        className="grid grid-cols-[140px_1fr] items-center gap-2 text-xs"
                      >
                        <div className="font-medium text-emerald-400 truncate">{p.name}</div>
                        <div className="grid grid-cols-[repeat(1,minmax(0,1fr))] gap-1">
                          <button
                            type="button"
                            onClick={() => navigate('/projects')}
                            style={{ gridColumn: `${p.startWeek} / span ${span}` }}
                            className="h-6 rounded bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-[10px] text-emerald-400 hover:border-emerald-400"
                          >
                            Weeks {p.startWeek}–{p.endWeek}
                          </button>
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Edit / Reschedule Task Modal */}
      <Modal
        open={Boolean(editingTask)}
        onClose={() => setEditingTask(null)}
        title="Edit / Reschedule Roadmap Task"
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
            <div>
              <label className="mb-1 block text-xs font-medium text-text-secondary">
                Description
              </label>
              <Textarea
                rows={2}
                value={editingTask.description}
                onChange={(e) => setEditingTask({ ...editingTask, description: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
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
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">Status</label>
                <Select
                  value={editingTask.status}
                  onChange={(e) =>
                    setEditingTask({
                      ...editingTask,
                      status: e.target.value as TaskStatus,
                    })
                  }
                >
                  <option value="pending">Pending</option>
                  <option value="in_progress">In Progress</option>
                  <option value="completed">Completed</option>
                  <option value="skipped">Skipped</option>
                  <option value="postponed">Postponed</option>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">Date</label>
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
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setEditingTask(null)}>
                Cancel
              </Button>
              <Button onClick={handleSaveTaskEdits}>Save Changes</Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Add Custom Task Modal */}
      <Modal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        title="Add Task to Roadmap"
      >
        <form onSubmit={handleCreateCustomTask} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-medium text-text-secondary">Title *</label>
            <Input
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              placeholder="e.g. Revise Graph Topological Sort"
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-text-secondary">
                Category
              </label>
              <Select
                value={newTaskCategory}
                onChange={(e) => setNewTaskCategory(e.target.value as StudyCategory)}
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
                value={newTaskPriority}
                onChange={(e) => setNewTaskPriority(e.target.value as TaskPriority)}
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-text-secondary">
                Minutes
              </label>
              <Input
                type="number"
                min={5}
                value={newTaskMinutes}
                onChange={(e) => setNewTaskMinutes(Number(e.target.value) || 30)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-text-secondary">Date</label>
              <Input
                type="date"
                value={newTaskDate}
                onChange={(e) => setNewTaskDate(e.target.value)}
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-text-secondary">
              Description
            </label>
            <Textarea
              rows={2}
              value={newTaskDesc}
              onChange={(e) => setNewTaskDesc(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-text-secondary">
              Subtasks (one per line)
            </label>
            <Textarea
              rows={2}
              value={newTaskSubtasks}
              onChange={(e) => setNewTaskSubtasks(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setAddModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Add Task</Button>
          </div>
        </form>
      </Modal>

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
