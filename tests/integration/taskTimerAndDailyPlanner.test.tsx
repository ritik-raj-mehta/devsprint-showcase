import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { TaskTimerModal } from '@/components/shared/TaskTimerModal';
import { db } from '@/database/db';
import { ensureDatabaseSeeded } from '@/database/seed';
import { DailyPlannerPage } from '@/features/daily-planner/DailyPlannerPage';
import { taskRepository } from '@/repositories';
import { useTimerStore } from '@/stores/timerStore';
import type { StudyTask } from '@/types';
import { addDaysToDateStr, getTodayInTimezone } from '@/utils/date';

describe('TaskTimerModal & DailyPlanner Overdue List UI', () => {
  beforeEach(async () => {
    vi.useRealTimers();
    await db.delete();
    await db.open();
    await ensureDatabaseSeeded();
    await useTimerStore.getState().reset();
  });

  it('shows warning when starting timer on a completed task and keeps it completed unless reopened', async () => {
    const user = userEvent.setup();
    await taskRepository.setTaskStatus('rm-day-001-dsa', 'completed');
    const completedTask = (await db.tasks.get('rm-day-001-dsa')) as StudyTask;
    const onClose = vi.fn();

    render(
      <MemoryRouter initialEntries={['/today']}>
        <Routes>
          <Route
            path="/today"
            element={<TaskTimerModal task={completedTask} onClose={onClose} />}
          />
          <Route path="/timer" element={<div>Timer Page</div>} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByRole('heading', { name: 'Task Already Completed' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Warning: You already completed this task.'
    );

    // Clicking Cancel dismisses without starting timer
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(useTimerStore.getState().timer.status).toBe('idle');
    expect((await db.tasks.get('rm-day-001-dsa'))?.status).toBe('completed');

    // Re-open, acknowledge warning, and start extra session without reopening
    onClose.mockReset();
    render(
      <MemoryRouter initialEntries={['/today']}>
        <Routes>
          <Route
            path="/today"
            element={<TaskTimerModal task={completedTask} onClose={onClose} />}
          />
          <Route path="/timer" element={<div>Timer Page</div>} />
        </Routes>
      </MemoryRouter>
    );

    await user.click(screen.getAllByRole('button', { name: 'Start Timer Anyway' })[0]);
    const reopenCheckbox = screen.getByRole('checkbox', { name: /Reopen task as In Progress/i });
    expect(reopenCheckbox).not.toBeChecked();

    await user.click(screen.getByRole('button', { name: /Start \d+m Timer/i }));
    await waitFor(() => {
      expect(useTimerStore.getState().timer.status).toBe('running');
    });
    expect((await db.tasks.get('rm-day-001-dsa'))?.status).toBe('completed');
    expect(useTimerStore.getState().timer.allowPostCompletion).toBe(true);
  });

  it('auto-moves an overdue pending task onto Today when starting its timer via TaskTimerModal', async () => {
    const user = userEvent.setup();
    const today = getTodayInTimezone('Asia/Kolkata');
    const twoDaysAgo = addDaysToDateStr(today, -2);

    const overdueTask = await taskRepository.createCustomTask({
      dayNumber: null,
      scheduledDate: twoDaysAgo,
      originalDate: twoDaysAgo,
      title: 'Overdue Task From Two Days Ago',
      description: 'Finish DP practice',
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

    const onClose = vi.fn();
    render(
      <MemoryRouter initialEntries={[`/today?date=${twoDaysAgo}`]}>
        <Routes>
          <Route path="/today" element={<TaskTimerModal task={overdueTask} onClose={onClose} />} />
          <Route path="/timer" element={<div>Timer Page</div>} />
        </Routes>
      </MemoryRouter>
    );

    expect(
      screen.getByText(/Starting this timer will automatically bring this task onto Today/i)
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Start 60m Timer' }));

    await waitFor(async () => {
      const updated = await db.tasks.get(overdueTask.id);
      expect(updated?.scheduledDate).toBe(today);
      expect(updated?.status).toBe('in_progress');
    });
  });

  it('renders ALL overdue pending tasks on DailyPlannerPage without truncating at 6', async () => {
    const today = getTodayInTimezone('Asia/Kolkata');
    const createdIds: string[] = [];

    for (let i = 2; i <= 11; i++) {
      const date = addDaysToDateStr(today, -i);
      const t = await taskRepository.createCustomTask({
        dayNumber: null,
        scheduledDate: date,
        originalDate: date,
        title: `Backlog Verification Item #${i - 1}`,
        description: '',
        subtopics: [],
        category: 'Development',
        priority: 'medium',
        status: 'pending',
        estimatedMinutes: 45,
        actualMinutes: 0,
        notes: '',
        resourceUrls: [],
        subtasks: [],
        linkedSyllabusIds: [],
      });
      createdIds.push(t.id);
    }

    render(
      <MemoryRouter initialEntries={[`/today?date=${today}`]}>
        <Routes>
          <Route path="/today" element={<DailyPlannerPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Backlog Verification Item #10')).toBeInTheDocument();
    });

    for (let n = 1; n <= 10; n++) {
      expect(screen.getByText(`Backlog Verification Item #${n}`)).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: `Start timer for Backlog Verification Item #${n}` })
      ).toBeInTheDocument();
    }

    expect(createdIds).toHaveLength(10);
  });
});
