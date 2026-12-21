import { expect, test } from '@playwright/test';

test('generic demo replaces personal timetable, curriculum and projects', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Developer/ })).toBeVisible();
  await expect(page.getByText(/generic seven-day roadmap/)).toBeVisible();
  await page.goto('/roadmap');
  await expect(page.getByText('Sample Learning Roadmap', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'All Sample Days', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Example lesson 1: Explore a new topic', exact: true })).toBeVisible();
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
