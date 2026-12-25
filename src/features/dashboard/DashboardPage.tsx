import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Briefcase,
  CalendarClock,
  CheckCircle2,
  Clock,
  Code2,
  Flame,
  FolderGit2,
  Layers,
  Mic,
  Play,
  RefreshCw,
  Target,
  Trophy,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CATEGORY_COLORS, MONTH_DEFINITIONS, STUDY_CATEGORIES } from '@/constants';
import {
  useBacklogCutoffDate,
  useDsaProblems,
  useHabitLogs,
  useHabits,
  useJobApplications,
  useMockInterviews,
  useProjects,
  useProjectTasks,
  useRevisions,
  useRoadmapDays,
  useSettings,
  useStudySessions,
  useSyllabusTopics,
  useTasks,
} from '@/hooks/useAppData';
import { taskRepository } from '@/repositories';
import { useAppStore } from '@/stores/appStore';
import { addDaysToDateStr, formatDateDisplay, formatMinutesToHours } from '@/utils/date';
import { isHabitScheduledOnDate } from '@/utils/habits';
import {
  calculateProjectsProgress,
  calculateRoadmapCompletion,
  calculateStudyStreaks,
  calculateSyllabusProgress,
  calculateTotalCompletedStudyHours,
  calculateTotalPlannedHours,
  getPlannedMinutesForDate,
  getPreparationTimelineState,
  getStudyDistributionByCategory,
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
  ProgressBar,
  StatCard,
} from '@/components/ui';
import { StudyHeatmap } from '@/components/charts/StudyHeatmap';

export function DashboardPage() {
  const navigate = useNavigate();
  const settings = useSettings();
  const roadmapDays = useRoadmapDays();
  const tasks = useTasks();
  const dsaProblems = useDsaProblems();
  const syllabusTopics = useSyllabusTopics();
  const projects = useProjects();
  const projectTasks = useProjectTasks();
  const sessions = useStudySessions();
  const revisions = useRevisions();
  const mockInterviews = useMockInterviews();
  const jobs = useJobApplications();
  const habits = useHabits();
  const habitLogs = useHabitLogs();
  const { addToast } = useAppStore();

  const { today, backlogCutoffDate, isBeforeBacklogCutoff } = useBacklogCutoffDate(
    settings.timezone
  );
  const timeline = getPreparationTimelineState(today, settings);

  const roadmapProgress = useMemo(() => calculateRoadmapCompletion(tasks), [tasks]);
  const devProgress = useMemo(
    () => calculateSyllabusProgress(syllabusTopics, 'dev'),
    [syllabusTopics]
  );
  const projectProgress = useMemo(
    () => calculateProjectsProgress(projects, projectTasks),
    [projects, projectTasks]
  );

  const totalPlannedHours = useMemo(() => calculateTotalPlannedHours(settings), [settings]);
  const completedHours = useMemo(() => calculateTotalCompletedStudyHours(sessions), [sessions]);

  const dsaSolvedCount = useMemo(
    () => dsaProblems.filter(isDsaProblemCountedAsSolved).length,
    [dsaProblems]
  );

  const completedMocks = useMemo(
    () => mockInterviews.filter((m) => m.status === 'completed').length,
    [mockInterviews]
  );

  const submittedApps = useMemo(
    () => jobs.filter((j) => j.status !== 'Saved').length,
    [jobs]
  );

  const streaks = useMemo(
    () => calculateStudyStreaks(sessions, tasks, today, settings.timezone),
    [sessions, tasks, today, settings.timezone]
  );

  const todayPlannedMinutes = getPlannedMinutesForDate(today, settings);
  const todayActualMinutes = useMemo(
    () =>
      sessions
        .filter((s) => s.date === today)
        .reduce((acc, s) => acc + s.durationMinutes, 0),
    [sessions, today]
  );

  const todayPendingTasks = useMemo(
    () =>
      tasks.filter(
        (t) =>
          t.scheduledDate === today &&
          t.status !== 'completed' &&
          t.status !== 'skipped'
      ),
    [tasks, today]
  );

  const yesterdayDate = addDaysToDateStr(today, -1);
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
        .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate)),
    [tasks, backlogCutoffDate]
  );

  const upcomingRevisions = useMemo(
    () =>
      revisions
        .filter((r) => r.status === 'pending')
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
        .slice(0, 5),
    [revisions]
  );

  const upcomingMilestones = useMemo(() => {
    const milestoneDays = roadmapDays.filter((d) => d.milestoneNote && d.date >= today);
    const pendingProjectMilestones = projectTasks.filter(
      (pt) => pt.kind === 'milestone' && !pt.completed
    );
    return {
      roadmap: milestoneDays.slice(0, 3),
      projects: pendingProjectMilestones.slice(0, 3),
    };
  }, [roadmapDays, projectTasks, today]);

  // Weekly study hours (16 weeks)
  const weeklyChartData = useMemo(() => {
    const map = new Map<number, number>();
    for (const s of sessions) {
      const dayMatch = roadmapDays.find((d) => d.date === s.date);
      if (dayMatch) {
        map.set(dayMatch.weekNumber, (map.get(dayMatch.weekNumber) ?? 0) + s.durationMinutes);
      }
    }
    return Array.from({ length: Math.ceil(settings.totalDays / 7) }, (_, idx) => {
      const week = idx + 1;
      const actualHours = Math.round(((map.get(week) ?? 0) / 60) * 10) / 10;
      return {
        name: `W${week}`,
        actual: actualHours,
        planned: 7,
      };
    });
  }, [sessions, roadmapDays, settings.totalDays]);

  // Subject distribution
  const distributionData = useMemo(() => {
    const dist = getStudyDistributionByCategory(sessions);
    return STUDY_CATEGORIES.map((cat) => ({
      name: cat,
      minutes: dist[cat],
      hours: Math.round((dist[cat] / 60) * 10) / 10,
      color: CATEGORY_COLORS[cat],
    })).filter((d) => d.minutes > 0);
  }, [sessions]);

  const greetingHour = new Date().getHours();
  const greetingText =
    greetingHour < 12 ? 'Good morning' : greetingHour < 17 ? 'Good afternoon' : 'Good evening';

  const quickCompleteTask = async (taskId: string, title: string) => {
    await taskRepository.setTaskStatus(taskId, 'completed');
    addToast({
      title: 'Task completed',
      description: title,
      variant: 'success',
      actionLabel: 'Undo',
      onAction: () => {
        void taskRepository.setTaskStatus(taskId, 'pending');
      },
    });
  };

  return (
    <div className="space-y-6">
      <Card className="p-4 space-y-1">
        <p className="text-sm font-semibold text-text-primary">Welcome to DevSprint Showcase</p>
        <p className="text-sm text-text-secondary">
          Explore a generic seven-day roadmap with five days of fictional example progress, then add your own tasks, projects, and notes. Changes are saved
          only in this browser. Personalize your name and start date in Settings &amp; Backup.
        </p>
      </Card>
      {/* Hero Banner */}
      <Card className="p-5 sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-text-secondary">
                {formatDateDisplay(today, settings.dateFormat)} · {settings.timezone}
              </span>
              {timeline.phase === 'upcoming' && (
                <Badge variant="accent">
                  Preparation starts in {timeline.daysUntilStart} day
                  {timeline.daysUntilStart === 1 ? '' : 's'} (
                  {formatDateDisplay(settings.startDate, settings.dateFormat)})
                </Badge>
              )}
              {timeline.phase === 'active' && (
                <Badge variant="accent">
                  Day {timeline.currentDay} of {settings.totalDays} · Week {timeline.currentWeek} of
                  16 · Month {timeline.currentMonth} of 4
                </Badge>
              )}
              {timeline.phase === 'completed' && (
                <Badge variant="success">
                  Example Roadmap Completed (+{timeline.daysPastEnd} days continuous prep)
                </Badge>
              )}
            </div>

            <h1 className="text-xl font-bold tracking-tight text-text-primary sm:text-2xl">
              {greetingText}, {settings.userName}
            </h1>
            <p className="text-sm text-text-secondary">
              {timeline.phase === 'upcoming'
                ? 'Warm up early or configure your Day 1 checklist before the example week begins.'
                : timeline.phase === 'active'
                  ? `${timeline.daysRemaining} days remaining in your example learning week.`
                  : 'Sprint timeline finished — keep logging DSA, mock interviews, and applications.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Button onClick={() => navigate('/timer')} size="lg">
              <Play className="h-4 w-4" />
              <span>Continue Studying</span>
            </Button>
            <Link to="/today">
              <Button variant="outline" size="lg">
                <span>Open Daily Planner</span>
                <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
          </div>
        </div>
      </Card>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        <StatCard
          label="Roadmap Progress"
          value={`${roadmapProgress.percentage}%`}
          subtext={`${roadmapProgress.completed} / ${roadmapProgress.total} roadmap tasks`}
          progress={roadmapProgress.percentage}
          icon={<Target className="h-4 w-4" />}
        />
        <StatCard
          label="Study Hours"
          value={`${completedHours}h`}
          subtext={`of ${totalPlannedHours}h planned (${formatMinutesToHours(todayActualMinutes)} today / ${formatMinutesToHours(todayPlannedMinutes)})`}
          progress={totalPlannedHours > 0 ? (completedHours / totalPlannedHours) * 100 : 0}
          icon={<Clock className="h-4 w-4" />}
        />
        <StatCard
          label="DSA Problems"
          value={`${dsaSolvedCount} / ${settings.dsaGoal}`}
          subtext={`Target ${settings.dsaTargetMin}–${settings.dsaTargetMax} (${settings.dsaLanguage})`}
          progress={settings.dsaGoal > 0 ? (dsaSolvedCount / settings.dsaGoal) * 100 : 0}
          icon={<Code2 className="h-4 w-4" />}
        />
        <StatCard
          label="Study Streak"
          value={`${streaks.currentStreak}d`}
          subtext={`Longest streak: ${streaks.longestStreak} day${streaks.longestStreak === 1 ? '' : 's'}`}
          icon={<Flame className="h-4 w-4" />}
          accentClass="text-amber-500"
        />
        <StatCard
          label="Web Dev Syllabus"
          value={`${devProgress.percentage}%`}
          subtext={`${devProgress.completed} / ${devProgress.total} topics mastered`}
          progress={devProgress.percentage}
          icon={<Layers className="h-4 w-4" />}
        />
        <StatCard
          label="Projects"
          value={`${projectProgress.percentage}%`}
          subtext={`${projectProgress.completedTasks} / ${projectProgress.totalTasks} checklist items`}
          progress={projectProgress.percentage}
          icon={<FolderGit2 className="h-4 w-4" />}
          accentClass="text-emerald-500"
        />
        <StatCard
          label="Mock Interviews"
          value={`${completedMocks} / ${settings.mockInterviewTarget}`}
          subtext="Target: 5+ simulated interviews"
          progress={
            settings.mockInterviewTarget > 0
              ? (completedMocks / settings.mockInterviewTarget) * 100
              : 0
          }
          icon={<Mic className="h-4 w-4" />}
        />
        <StatCard
          label="Job Applications"
          value={`${submittedApps} / ${settings.jobApplicationTarget}`}
          subtext={`${jobs.filter((j) => j.status === 'Saved').length} saved · ${jobs.filter((j) => j.interviewDate >= today).length} interviews`}
          progress={
            settings.jobApplicationTarget > 0
              ? (submittedApps / settings.jobApplicationTarget) * 100
              : 0
          }
          icon={<Briefcase className="h-4 w-4" />}
        />
      </div>

      {/* Today's Daily Habits Quick Strip */}
      {(() => {
        const todayHabits = habits.filter((h) => isHabitScheduledOnDate(h, today));
        if (todayHabits.length === 0) return null;
        const doneHabits = todayHabits.filter((h) =>
          habitLogs.some((l) => l.habitId === h.id && l.date === today && l.completed)
        ).length;
        const pct = Math.round((doneHabits / todayHabits.length) * 100);
        return (
          <Card className="p-4">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1 flex-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-text-primary">
                    Today&apos;s Daily Habits ({doneHabits} / {todayHabits.length} completed)
                  </span>
                  <span className="text-text-muted tabular-nums">{pct}%</span>
                </div>
                <ProgressBar
                  value={pct}
                  colorClass={pct === 100 ? 'bg-emerald-500' : 'bg-accent'}
                />
              </div>
              <Link to="/habits" className="shrink-0">
                <Button size="sm" variant="outline">
                  Open Habits Tracker
                </Button>
              </Link>
            </div>
          </Card>
        );
      })()}

      {/* Today's Pending Tasks + Overdue + Upcoming Revisions */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Today's Pending */}
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-accent" />
              Today&apos;s Pending ({todayPendingTasks.length})
            </CardTitle>
            <Link to="/today" className="text-xs font-medium text-accent hover:underline">
              View Day
            </Link>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {todayPendingTasks.length === 0 ? (
              <EmptyState
                icon={<Trophy className="h-5 w-5" />}
                title={timeline.phase === 'upcoming' ? 'No tasks scheduled today' : 'All caught up today'}
                description={
                  timeline.phase === 'upcoming'
                    ? 'Start date is upcoming. Add custom warm-up tasks in Daily Planner or explore Day 1.'
                    : 'Every task scheduled for today has been handled.'
                }
                action={
                  <Link to="/roadmap">
                    <Button size="sm" variant="outline">
                      Browse Roadmap
                    </Button>
                  </Link>
                }
              />
            ) : (
              todayPendingTasks.slice(0, 5).map((task) => (
                <div
                  key={task.id}
                  className="flex items-start justify-between gap-2 rounded-lg border border-border bg-bg p-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <Badge variant="accent">{task.category}</Badge>
                      <span className="text-[11px] text-text-muted">{task.estimatedMinutes}m</span>
                    </div>
                    <p className="mt-1 truncate text-sm font-medium text-text-primary">
                      {task.title}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => quickCompleteTask(task.id, task.title)}
                  >
                    Done
                  </Button>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        {/* Overdue Tasks */}
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-red-500" />
              Overdue Tasks ({overdueTasks.length})
            </CardTitle>
            <Link to="/roadmap" className="text-xs font-medium text-accent hover:underline">
              Roadmap
            </Link>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {overdueTasks.length === 0 ? (
              <EmptyState
                icon={<CheckCircle2 className="h-5 w-5 text-emerald-500" />}
                title="Zero overdue tasks"
                description={
                  yesterdayGraceTasks.length > 0
                    ? `${yesterdayGraceTasks.length} task${yesterdayGraceTasks.length === 1 ? '' : 's'} from yesterday stay in grace until 6:00 AM before entering backlog.`
                    : 'You have no backlog of unfinished past tasks.'
                }
                action={
                  yesterdayGraceTasks.length > 0 ? (
                    <Link to={`/today?date=${yesterdayDate}`}>
                      <Button size="sm" variant="outline">
                        Open Yesterday&apos;s Tasks
                      </Button>
                    </Link>
                  ) : undefined
                }
              />
            ) : (
              overdueTasks.slice(0, 5).map((task) => (
                <div
                  key={task.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-red-500/25 bg-red-500/5 p-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-text-primary">{task.title}</p>
                    <p className="text-xs text-red-400">
                      Due {formatDateDisplay(task.scheduledDate, settings.dateFormat)} ·{' '}
                      {task.category}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => taskRepository.updateTask(task.id, { scheduledDate: today })}
                  >
                    Move Today
                  </Button>
                </div>
              ))
            )}
            {overdueTasks.length > 5 && (
              <Link
                to="/today"
                className="block pt-1 text-center text-xs font-medium text-accent hover:underline"
              >
                View all {overdueTasks.length} overdue tasks in Daily Planner &rarr;
              </Link>
            )}
          </CardContent>
        </Card>

        {/* Upcoming Revisions & Milestones */}
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <RefreshCw className="h-4 w-4 text-amber-500" />
              Upcoming Revisions ({upcomingRevisions.length})
            </CardTitle>
            <Link to="/revision" className="text-xs font-medium text-accent hover:underline">
              Revision Queue
            </Link>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {upcomingRevisions.length === 0 ? (
              <div className="space-y-3">
                <p className="text-xs text-text-secondary">
                  No spaced-repetition revisions queued yet. Flag any DSA problem or topic for
                  Day 1/3/7/15 review.
                </p>
                <div className="rounded-lg border border-border bg-bg p-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-text-primary">
                    <CalendarClock className="h-3.5 w-3.5 text-accent" />
                    <span>Next Roadmap Milestones</span>
                  </div>
                  <ul className="mt-2 space-y-1.5 text-xs text-text-secondary">
                    {(upcomingMilestones.roadmap.length > 0
                      ? upcomingMilestones.roadmap.map((m) => ({
                          id: m.id,
                          label: `Day ${m.dayNumber}: ${m.milestoneNote}`,
                        }))
                      : MONTH_DEFINITIONS.slice(0, 3).map((m) => ({
                          id: String(m.monthNumber),
                          label: `M${m.monthNumber}: ${m.milestone}`,
                        }))
                    ).map((item) => (
                      <li key={item.id} className="truncate">
                        • {item.label}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : (
              upcomingRevisions.map((rev) => (
                <div
                  key={rev.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border bg-bg p-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-text-primary">{rev.title}</p>
                    <p className="text-xs text-text-muted">
                      Due {formatDateDisplay(rev.dueDate, settings.dateFormat)} · Day{' '}
                      {rev.intervalDays} cycle
                    </p>
                  </div>
                  <Badge variant={rev.dueDate <= today ? 'warning' : 'outline'}>
                    {rev.dueDate <= today ? 'Due' : 'Scheduled'}
                  </Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Weekly Study Hours</CardTitle>
            <Link to="/analytics" className="text-xs font-medium text-accent hover:underline">
              Full Analytics
            </Link>
          </CardHeader>
          <CardContent>
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={weeklyChartData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" vertical={false} />
                  <XAxis dataKey="name" tick={{ fill: 'var(--text-muted)', fontSize: 11 }} />
                  <YAxis tick={{ fill: 'var(--text-muted)', fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-color)',
                      borderRadius: '8px',
                      color: 'var(--text-primary)',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="planned" name="Planned (h)" fill="var(--bg-elevated)" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="actual" name="Actual (h)" fill="var(--accent)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Subject-Wise Study Distribution</CardTitle>
          </CardHeader>
          <CardContent>
            {distributionData.length === 0 ? (
              <EmptyState
                icon={<Clock className="h-5 w-5" />}
                title="No study sessions yet"
                description="Start the study timer or log a manual study session to see real distribution."
              />
            ) : (
              <div className="space-y-3">
                <div className="h-44 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={distributionData}
                        dataKey="hours"
                        nameKey="name"
                        innerRadius={42}
                        outerRadius={68}
                        paddingAngle={3}
                      >
                        {distributionData.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-color)',
                          borderRadius: '8px',
                          fontSize: '12px',
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="grid grid-cols-2 gap-1.5 text-xs">
                  {distributionData.map((item) => (
                    <div key={item.name} className="flex items-center justify-between gap-1">
                      <span className="flex items-center gap-1.5 truncate text-text-secondary">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        {item.name}
                      </span>
                      <span className="font-medium text-text-primary tabular-nums">
                        {item.hours}h
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Upcoming Milestones & Activity Heatmap */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Study Activity Heatmap</CardTitle>
          </CardHeader>
          <CardContent>
            <StudyHeatmap
              startDate={settings.startDate}
              totalDays={settings.totalDays}
              sessions={sessions}
              tasks={tasks}
              dateFormat={settings.dateFormat}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Upcoming Milestones</CardTitle>
            <Link to="/projects" className="text-xs font-medium text-accent hover:underline">
              Projects
            </Link>
          </CardHeader>
          <CardContent className="space-y-3">
            {MONTH_DEFINITIONS.map((m) => {
              const monthDays = roadmapDays.filter((d) => d.monthNumber === m.monthNumber);
              const dayNums = new Set(monthDays.map((d) => d.dayNumber));
              const monthTasks = tasks.filter((t) => t.dayNumber !== null && dayNums.has(t.dayNumber));
              const completed = monthTasks.filter((t) => t.status === 'completed').length;
              const pct = monthTasks.length ? Math.round((completed / monthTasks.length) * 100) : 0;
              return (
                <div key={m.monthNumber} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-text-primary truncate pr-2">
                      M{m.monthNumber}: {m.milestone}
                    </span>
                    <span className="text-text-muted tabular-nums">{pct}%</span>
                  </div>
                  <ProgressBar value={pct} />
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
