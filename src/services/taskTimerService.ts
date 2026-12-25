import { db } from '@/database/db';
import { taskRepository } from '@/repositories';
import { useTimerStore } from '@/stores/timerStore';
import type { StudyTask } from '@/types';
import { getBacklogCutoffDate, getTodayInTimezone } from '@/utils/date';

export interface StartTaskTimerOptions {
  minutes: number;
  autoCompleteTask: boolean;
  stopExistingFirst?: boolean;
  /** Only applies if task.status === 'completed'; defaults to false so completed tasks stay completed unless explicitly reopened. */
  reopenCompletedTask?: boolean;
  timezone?: string;
}

export interface StartTaskTimerResult {
  movedToToday: boolean;
  previousScheduledDate: string;
  targetScheduledDate: string;
  keptCompleted: boolean;
}

/**
 * Past unfinished tasks strictly before backlogCutoffDate automatically move to today's
 * Daily Planner when the user starts their timer, while preserving the 6:00 AM grace period
 * for yesterday's tasks between midnight and 5:59 AM.
 */
export function shouldAutoMoveTaskToTodayOnStart(
  task: Pick<StudyTask, 'status' | 'scheduledDate'>,
  timezone = 'Asia/Kolkata',
  nowInput: Date | string = new Date(),
  reopenCompletedTask = false
): boolean {
  if (task.status === 'completed' && !reopenCompletedTask) {
    return false;
  }
  const backlogCutoffDate = getBacklogCutoffDate(timezone, nowInput);
  if (!backlogCutoffDate) return false;
  return task.scheduledDate < backlogCutoffDate;
}

/**
 * Starts a custom focus timer for a StudyTask, automatically rescheduling overdue past work
 * to today and setting non-completed tasks to In Progress without silently reopening completed tasks.
 */
export async function startTimerForTask(
  task: StudyTask,
  options: StartTaskTimerOptions
): Promise<StartTaskTimerResult> {
  const settings = await db.settings.get('default');
  const timezone = options.timezone ?? settings?.timezone ?? 'Asia/Kolkata';
  const today = getTodayInTimezone(timezone);
  const safeMinutes = Math.max(1, Math.min(360, Math.round(options.minutes) || 1));

  const { setCustomMinutes, configure, start, stopAndSave } = useTimerStore.getState();

  if (options.stopExistingFirst) {
    await stopAndSave();
  }

  const isCompleted = task.status === 'completed';
  const reopen = Boolean(isCompleted && options.reopenCompletedTask);
  const movedToToday = shouldAutoMoveTaskToTodayOnStart(task, timezone, new Date(), reopen);

  const shouldUpdateTask = !isCompleted || reopen || movedToToday;
  if (shouldUpdateTask) {
    await taskRepository.updateTask(task.id, {
      ...(!isCompleted || reopen ? { status: 'in_progress' } : {}),
      ...(movedToToday ? { scheduledDate: today } : {}),
    });
  }

  const keptCompleted = isCompleted && !reopen;
  const effectiveAutoComplete = keptCompleted ? false : options.autoCompleteTask;

  setCustomMinutes(safeMinutes);
  await configure({
    mode: 'custom',
    category: task.category,
    taskId: task.id,
    targetMs: safeMinutes * 60_000,
    autoCompleteTask: effectiveAutoComplete,
    allowPostCompletion: keptCompleted,
  });
  await start();

  return {
    movedToToday,
    previousScheduledDate: task.scheduledDate,
    targetScheduledDate: movedToToday ? today : task.scheduledDate,
    keptCompleted,
  };
}
