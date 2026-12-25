import { expect, test } from '@playwright/test';

test('generic demo replaces personal timetable, curriculum and projects', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Developer/ })).toBeVisible();
  await expect(page.getByText(/generic seven-day roadmap/)).toBeVisible();
  await page.goto('/roadmap');
  await expect(page.getByText('Sample Learning Roadmap', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'All Sample Days', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Example lesson 1: Explore a new topic', exact: true })
  ).toBeVisible();
  await expect(page.getByText(/C\+\+ basics, functions and references/)).toHaveCount(0);
  await page.goto('/today?date=2026-12-19');
  await expect(page.getByText('Example: learning session', { exact: true })).toBeVisible();
  await expect(page.getByText('Office and travelling', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Add Task', exact: true }).click();
  await page.getByPlaceholder('e.g. Solve 2 LeetCode Graph problems').fill('Visitor example task');
  await page.getByRole('button', { name: 'Create Task', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Visitor example task', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Visitor example task', exact: true })).toBeVisible();

  // Verify Daily Planner Present badge and compact Daily Habits tick-list sync
  await page.goto('/today');
  await expect(page.getByText('Present', { exact: true })).toBeVisible();
  await expect(page.getByText('Example: daily learning check-in', { exact: true })).toBeVisible();
  const habitCheckbox = page.getByLabel('Toggle Example: daily learning check-in');
  await habitCheckbox.click();
  await expect(habitCheckbox).toBeChecked();
  await page.goto('/today?date=2026-12-14');
  await expect(page.getByText('Present', { exact: true })).toBeHidden();
  await page.goto('/habits');
  await expect(page.getByRole('button', { name: 'Toggle Example: daily learning check-in' })).toHaveClass(
    /bg-emerald-500/
  );

  // Verify Settings Daily Timetable Delete & Add Slot controls
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Remove Example: short break' }).click();
  await expect(page.getByRole('button', { name: 'Remove Example: short break' })).toBeHidden();
  await page.getByRole('button', { name: 'Add Slot' }).click();
  await expect(page.getByRole('button', { name: 'Remove New activity' })).toBeVisible();
  await page.getByRole('button', { name: 'Save Now' }).click();
  await expect(page.getByText('Settings saved')).toBeVisible();
  await page.goto('/today?date=2026-12-14');
  await expect(page.getByText('Example: short break')).toBeHidden();
  await expect(page.getByText('New activity')).toBeVisible();

  await page.goto('/projects');
  await expect(page.getByText('Reading List', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Weather Cards', { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/Cook Track|TaskForge|PulseAPI/)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('auto-moves overdue task to today on timer start, warns on completed task play, and lists all overdue tasks', async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => consoleErrors.push(err.message));

  await page.goto('/today');
  await expect(page.getByText('Daily Planner & Timetable')).toBeVisible({ timeout: 15000 });

  const pastDate = (daysBack: number) => {
    const dt = new Date(Date.now() - daysBack * 86_400_000);
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(dt);
  };

  // Seed 8 past pending tasks (> 6) so all overdue items are verified cleanly
  for (let i = 1; i <= 8; i++) {
    await page.getByRole('button', { name: 'Add Task' }).click();
    await page.getByPlaceholder('e.g. Solve 2 LeetCode Graph problems').fill(`Overdue E2E Item ${i}`);
    await page.locator('form input[type="date"]').fill(pastDate(i + 1));
    await page.getByRole('button', { name: 'Create Task' }).click();
  }

  // All 8 overdue items must be visible in Overdue Pending Tasks (not cut off at 6)
  await expect(page.getByText('Overdue E2E Item 1')).toBeVisible();
  await expect(page.getByText('Overdue E2E Item 8')).toBeVisible();

  // Navigate to that past date in Daily Planner and start timer via Play button -> must bring onto Today
  await page.goto(`/today?date=${pastDate(3)}`);
  const targetCard = page
    .locator('div', { hasText: 'Overdue E2E Item 2' })
    .filter({
      has: page.getByLabel('Status for Overdue E2E Item 2'),
    })
    .last();
  await expect(targetCard).toBeVisible();
  await targetCard.getByRole('button', { name: 'Start timer' }).click();
  await expect(
    page.getByText(/Starting this timer will automatically bring this task onto Today/i)
  ).toBeVisible();
  await page.getByRole('button', { name: /Start \d+m Timer/i }).click();
  await expect(page).toHaveURL(/\/timer$/);
  await page.getByRole('button', { name: 'Discard' }).click();

  // Verify Overdue E2E Item 2 is now on Today's Daily Planner
  await page.goto('/today');
  await expect(page.getByRole('heading', { name: 'Overdue E2E Item 2' })).toBeVisible();

  // Complete that task, click Play again -> must show Task Already Completed warning
  await page.getByLabel('Status for Overdue E2E Item 2').selectOption('completed');
  await expect(page.getByLabel('Status for Overdue E2E Item 2')).toHaveValue('completed');

  const completedCard = page
    .locator('div', { hasText: 'Overdue E2E Item 2' })
    .filter({
      has: page.getByLabel('Status for Overdue E2E Item 2'),
    })
    .last();
  await completedCard.getByRole('button', { name: 'Start timer' }).click();
  await expect(page.getByRole('heading', { name: 'Task Already Completed' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Warning: You already completed this task.');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByLabel('Status for Overdue E2E Item 2')).toHaveValue('completed');

  expect(consoleErrors).toEqual([]);
});
