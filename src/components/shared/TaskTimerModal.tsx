import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, CalendarArrowUp, CheckCircle2, Clock, Play } from 'lucide-react';
import { Badge, Button, Input, Modal } from '@/components/ui';
import { useBacklogCutoffDate, useSettings } from '@/hooks/useAppData';
import {
  shouldAutoMoveTaskToTodayOnStart,
  startTimerForTask,
} from '@/services/taskTimerService';
import { useAppStore } from '@/stores/appStore';
import { useTimerStore } from '@/stores/timerStore';
import type { StudyTask } from '@/types';
import { formatDateDisplay } from '@/utils/date';

const PRESET_MINUTES = [15, 25, 45, 60, 90, 120];

export interface TaskTimerModalProps {
  task: StudyTask | null;
  onClose: () => void;
}

export function TaskTimerModal({ task, onClose }: TaskTimerModalProps) {
  const navigate = useNavigate();
  const settings = useSettings();
  const { today } = useBacklogCutoffDate(settings.timezone);
  const addToast = useAppStore((s) => s.addToast);
  const { timer } = useTimerStore();

  const [minutes, setMinutes] = useState<number>(45);
  const [autoCompleteTask, setAutoCompleteTask] = useState<boolean>(true);
  const [completedWarningConfirmed, setCompletedWarningConfirmed] = useState<boolean>(false);
  const [reopenCompleted, setReopenCompleted] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);

  useEffect(() => {
    if (!task) return;
    setMinutes(Math.max(1, Math.min(360, task.estimatedMinutes || 45)));
    setAutoCompleteTask(task.status !== 'completed');
    setCompletedWarningConfirmed(false);
    setReopenCompleted(false);
    setSubmitting(false);
  }, [task]);

  if (!task) return null;

  const isCompletedTask = task.status === 'completed';
  const showCompletedWarning = isCompletedTask && !completedWarningConfirmed;
  const willMoveToToday = shouldAutoMoveTaskToTodayOnStart(
    task,
    settings.timezone,
    new Date(),
    reopenCompleted
  );
  const isAnotherTimerActive = timer.status !== 'idle';
  const safeMinutes = Math.max(1, Math.min(360, Math.round(minutes) || 1));

  const beginTaskTimer = async (stopExistingFirst: boolean) => {
    setSubmitting(true);
    try {
      const result = await startTimerForTask(task, {
        minutes: safeMinutes,
        autoCompleteTask,
        stopExistingFirst,
        reopenCompletedTask: reopenCompleted,
        timezone: settings.timezone,
      });

      const fromDate = formatDateDisplay(result.previousScheduledDate, settings.dateFormat);
      const description = result.keptCompleted
        ? `${task.title} remains marked Completed; extra study time will be logged.`
        : result.movedToToday
          ? `Moved from ${fromDate} to Today and started.${autoCompleteTask ? ' Will auto-complete when timer finishes.' : ''}`
          : autoCompleteTask
            ? `${task.title} will auto-complete when the timer finishes.`
            : `${task.title} is now In Progress.`;

      addToast({
        title: `Started ${safeMinutes}m timer`,
        description,
        variant: 'success',
      });
      onClose();
      navigate('/timer');
    } finally {
      setSubmitting(false);
    }
  };

  if (showCompletedWarning) {
    const completedDate = task.completedAt
      ? formatDateDisplay(task.completedAt.slice(0, 10), settings.dateFormat)
      : null;

    return (
      <Modal
        open={Boolean(task)}
        onClose={onClose}
        title="Task Already Completed"
        description="This task has already been finished. Review this warning before starting another timer."
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-border bg-bg p-3">
            <div className="flex flex-wrap items-center gap-1.5 mb-1">
              <Badge variant="accent">{task.category}</Badge>
              <Badge variant="success">Completed</Badge>
              <Badge variant="outline">
                Est {task.estimatedMinutes}m · Actual {task.actualMinutes}m
              </Badge>
            </div>
            <p className="text-sm font-semibold text-text-primary">{task.title}</p>
            {completedDate && (
              <p className="mt-1 text-xs text-text-muted">Completed on {completedDate}</p>
            )}
          </div>

          <div
            role="alert"
            className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-text-secondary space-y-1.5"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-500" />
              <div className="space-y-1">
                <p className="font-semibold text-amber-600 dark:text-amber-300">
                  Warning: You already completed this task.
                </p>
                <p className="leading-relaxed text-text-secondary">
                  Are you sure you want to start the timer again? If you proceed, you can keep it
                  marked Completed to log extra revision practice, or choose to reopen it.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setCompletedWarningConfirmed(true)}
            >
              <Play className="h-4 w-4" />
              <span>Start Timer Anyway</span>
            </Button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open={Boolean(task)}
      onClose={onClose}
      title="Start Task Timer"
      description="Set how long you want to study this task. You can pause, resume, stop early, or complete it manually anytime."
      maxWidth="max-w-md"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void beginTaskTimer(isAnotherTimerActive);
        }}
        className="space-y-4"
      >
        <div className="rounded-xl border border-border bg-bg p-3">
          <div className="flex flex-wrap items-center gap-1.5 mb-1">
            <Badge variant="accent">{task.category}</Badge>
            <Badge variant="outline">Est {task.estimatedMinutes}m</Badge>
            {isCompletedTask && <Badge variant="success">Completed</Badge>}
            {willMoveToToday && (
              <Badge variant="danger">
                Overdue · {formatDateDisplay(task.scheduledDate, settings.dateFormat)}
              </Badge>
            )}
          </div>
          <p className="text-sm font-semibold text-text-primary">{task.title}</p>
        </div>

        {willMoveToToday && (
          <div className="rounded-xl border border-indigo-500/35 bg-indigo-500/10 p-3 text-xs text-text-secondary flex items-start gap-2">
            <CalendarArrowUp className="h-4 w-4 shrink-0 mt-0.5 text-indigo-500 dark:text-indigo-400" />
            <p>
              Scheduled for{' '}
              <strong className="text-text-primary">
                {formatDateDisplay(task.scheduledDate, settings.dateFormat)}
              </strong>
              . Starting this timer will automatically bring this task onto Today (
              <strong className="text-text-primary">
                {formatDateDisplay(today, settings.dateFormat)}
              </strong>
              ).
            </p>
          </div>
        )}

        {isCompletedTask && (
          <label className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={reopenCompleted}
              onChange={(e) => {
                const checked = e.target.checked;
                setReopenCompleted(checked);
                setAutoCompleteTask(checked);
              }}
              className="mt-0.5 h-4 w-4 rounded border-border accent-accent"
            />
            <div className="space-y-0.5 text-xs">
              <span className="font-medium text-text-primary">
                Reopen task as In Progress
              </span>
              <p className="text-text-muted">
                Leave unchecked to keep this task Completed while logging extra practice minutes.
              </p>
            </div>
          </label>
        )}

        {isAnotherTimerActive && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-300 space-y-2">
            <div className="flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-400" />
              <p>
                Another study timer is currently <strong>{timer.status}</strong>. Only one timer can
                run at a time. You can open it or stop &amp; save it to start this task.
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                onClose();
                navigate('/timer');
              }}
            >
              Open Active Timer
            </Button>
          </div>
        )}

        <div className="space-y-2">
          <label
            htmlFor="task-timer-duration-input"
            className="block text-xs font-medium text-text-secondary"
          >
            Timer Duration (minutes)
          </label>
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-text-muted shrink-0" />
            <Input
              id="task-timer-duration-input"
              type="number"
              min={1}
              max={360}
              value={minutes}
              onChange={(e) => setMinutes(Number(e.target.value) || 1)}
            />
          </div>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {PRESET_MINUTES.map((preset) => (
              <Button
                key={preset}
                type="button"
                size="sm"
                variant={safeMinutes === preset ? 'primary' : 'outline'}
                onClick={() => setMinutes(preset)}
              >
                {preset}m
              </Button>
            ))}
          </div>
        </div>

        {(!isCompletedTask || reopenCompleted) && (
          <label className="flex items-start gap-2.5 rounded-xl border border-border bg-bg p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={autoCompleteTask}
              onChange={(e) => setAutoCompleteTask(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-border accent-accent"
            />
            <div className="space-y-0.5 text-xs">
              <span className="font-medium text-text-primary flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                Mark task Done automatically when timer finishes
              </span>
              <p className="text-text-muted">
                Stopping early logs your studied minutes without completing the task. You can also
                mark it Done manually anytime.
              </p>
            </div>
          </label>
        )}

        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" disabled={submitting}>
            <Play className="h-4 w-4" />
            <span>
              {isAnotherTimerActive
                ? `Stop & Save Active, Start ${safeMinutes}m`
                : `Start ${safeMinutes}m Timer`}
            </span>
          </Button>
        </div>
      </form>
    </Modal>
  );
}
