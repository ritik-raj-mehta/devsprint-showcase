import { useState } from 'react';
import {
  Archive,
  BookOpen,
  Check,
  CheckCircle2,
  Code2,
  Coffee,
  Droplets,
  Dumbbell,
  Edit3,
  Flame,
  Heart,
  Minus,
  Moon,
  Play,
  Plus,
  Sun,
  Trash2,
} from 'lucide-react';
import { HABIT_CATEGORIES, HABIT_COLOR_PRESETS } from '@/constants';
import type { HabitIconName, HabitLog, HabitRecord, HabitSubStep } from '@/types';
import { createId } from '@/utils/cn';
import type { calculateHabitStats } from '@/utils/habits';
import {
  Badge,
  Button,
  Card,
  Input,
  Modal,
  ProgressBar,
  Select,
  Textarea,
} from '@/components/ui';

export const HABIT_ICON_OPTIONS: { name: HabitIconName; label: string; Icon: typeof Sun }[] = [
  { name: 'sun', label: 'Sun', Icon: Sun },
  { name: 'dumbbell', label: 'Gym', Icon: Dumbbell },
  { name: 'code', label: 'Code', Icon: Code2 },
  { name: 'droplets', label: 'Water', Icon: Droplets },
  { name: 'book', label: 'Book', Icon: BookOpen },
  { name: 'moon', label: 'Night', Icon: Moon },
  { name: 'flame', label: 'Streak', Icon: Flame },
  { name: 'heart', label: 'Health', Icon: Heart },
  { name: 'check', label: 'Check', Icon: CheckCircle2 },
  { name: 'coffee', label: 'Break', Icon: Coffee },
];

export const WEEKDAY_CHIPS = [
  { idx: 1, label: 'Mon' },
  { idx: 2, label: 'Tue' },
  { idx: 3, label: 'Wed' },
  { idx: 4, label: 'Thu' },
  { idx: 5, label: 'Fri' },
  { idx: 6, label: 'Sat' },
  { idx: 0, label: 'Sun' },
];

export function renderHabitIcon(iconName: HabitIconName, className = 'h-4 w-4') {
  const Icon = HABIT_ICON_OPTIONS.find((i) => i.name === iconName)?.Icon ?? CheckCircle2;
  return <Icon className={className} />;
}

export const EMPTY_HABIT = (today: string): HabitRecord => ({
  id: '',
  title: '',
  description: '',
  category: 'Health & Fitness',
  color: '#6366F1',
  icon: 'check',
  frequency: 'daily',
  daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
  targetPerDay: 1,
  reminderTime: '',
  startDate: today,
  subSteps: [],
  archived: false,
  isSeeded: false,
  createdAt: '',
  updatedAt: '',
});

export interface HabitDailyCardProps {
  habit: HabitRecord;
  log?: HabitLog;
  stats?: ReturnType<typeof calculateHabitStats>;
  onToggleOrIncrement: (delta?: number) => void;
  onToggleSubStep: (stepId: string) => void;
  onStartGuidedTimer: () => void;
  onOpenNote: () => void;
  onEdit: () => void;
  onArchive: () => void;
  onDelete: () => void;
}

export function HabitDailyCard({
  habit,
  log,
  stats,
  onToggleOrIncrement,
  onToggleSubStep,
  onStartGuidedTimer,
  onOpenNote,
  onEdit,
  onArchive,
  onDelete,
}: HabitDailyCardProps) {
  const count = log?.count ?? 0;
  const done = log?.completed ?? false;

  return (
    <Card className="p-4 flex flex-col justify-between gap-3">
      <div className="space-y-2.5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white"
              style={{ backgroundColor: habit.color }}
            >
              {renderHabitIcon(habit.icon, 'h-5 w-5')}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant="outline">{habit.category}</Badge>
                {habit.reminderTime && <Badge variant="default">{habit.reminderTime}</Badge>}
                {stats && stats.currentStreak > 0 && (
                  <Badge variant="warning">
                    <Flame className="h-3 w-3" /> {stats.currentStreak}d
                  </Badge>
                )}
              </div>
              <h3
                className={`mt-1 text-sm font-semibold ${
                  done ? 'line-through text-text-muted' : 'text-text-primary'
                }`}
              >
                {habit.title}
              </h3>
              {habit.description && (
                <p className="text-xs text-text-secondary">{habit.description}</p>
              )}
            </div>
          </div>

          {habit.targetPerDay === 1 ? (
            <button
              type="button"
              onClick={() => onToggleOrIncrement()}
              aria-label={`Toggle ${habit.title}`}
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                done
                  ? 'border-emerald-500 bg-emerald-500 text-white'
                  : 'border-border bg-bg hover:border-accent text-text-muted'
              }`}
            >
              <Check className="h-5 w-5" />
            </button>
          ) : (
            <div className="flex items-center gap-1 shrink-0">
              <Button
                size="icon"
                variant="outline"
                onClick={() => onToggleOrIncrement(-1)}
                aria-label={`Decrease ${habit.title}`}
              >
                <Minus className="h-4 w-4" />
              </Button>
              <span className="min-w-[42px] text-center text-xs font-bold tabular-nums">
                {count}/{habit.targetPerDay}
              </span>
              <Button
                size="icon"
                variant={done ? 'primary' : 'outline'}
                onClick={() => onToggleOrIncrement(1)}
                aria-label={`Increase ${habit.title}`}
              >
                <Plus className="h-4 w-4" />
              </Button>
            </div>
          )}
        </div>

        {habit.targetPerDay > 1 && (
          <ProgressBar
            value={count}
            max={habit.targetPerDay}
            colorClass={done ? 'bg-emerald-500' : 'bg-accent'}
          />
        )}

        {habit.subSteps.length > 0 && (
          <div className="space-y-1.5 border-t border-border-subtle pt-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                Routine Steps ({habit.subSteps.length})
              </span>
              <Button size="sm" variant="secondary" onClick={onStartGuidedTimer}>
                <Play className="h-3.5 w-3.5" />
                <span>Start Guided Timer</span>
              </Button>
            </div>
            {habit.subSteps.map((step) => {
              const checked = log?.completedStepIds?.includes(step.id) ?? false;
              return (
                <label
                  key={step.id}
                  className="flex items-center justify-between gap-2 text-xs text-text-secondary cursor-pointer min-h-[28px]"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => onToggleSubStep(step.id)}
                      className="h-4 w-4 accent-emerald-500 shrink-0"
                    />
                    <span className={checked ? 'line-through text-text-muted' : ''}>
                      {step.title}
                    </span>
                  </span>
                  <span className="text-[11px] text-text-muted tabular-nums shrink-0">
                    {Math.round(step.durationSeconds / 60)}m
                  </span>
                </label>
              );
            })}
          </div>
        )}

        {log?.notes && (
          <p className="rounded-lg bg-bg px-2.5 py-1.5 text-xs text-text-secondary border border-border-subtle">
            Note: {log.notes}
          </p>
        )}
      </div>

      <div className="flex items-center justify-between border-t border-border-subtle pt-2.5 text-xs">
        <span className="text-text-muted">
          Best: {stats?.longestStreak ?? 0}d · 30d: {stats?.completionRate30d ?? 0}%
        </span>
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" onClick={onOpenNote}>
            Note
          </Button>
          <Button size="icon" variant="ghost" onClick={onEdit} aria-label={`Edit ${habit.title}`}>
            <Edit3 className="h-4 w-4" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            onClick={onArchive}
            title="Archive habit"
            aria-label={`Archive ${habit.title}`}
          >
            <Archive className="h-4 w-4" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            onClick={onDelete}
            aria-label={`Delete ${habit.title}`}
          >
            <Trash2 className="h-4 w-4 text-red-500" />
          </Button>
        </div>
      </div>
    </Card>
  );
}

export interface HabitFormModalProps {
  open: boolean;
  draft: HabitRecord;
  onChange: (next: HabitRecord) => void;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

export function HabitFormModal({ open, draft, onChange, onClose, onSubmit }: HabitFormModalProps) {
  const [newStepTitle, setNewStepTitle] = useState('');
  const [newStepMinutes, setNewStepMinutes] = useState(5);

  const addDraftSubStep = () => {
    if (!newStepTitle.trim()) return;
    const step: HabitSubStep = {
      id: createId('hs'),
      title: newStepTitle.trim(),
      durationSeconds: Math.max(15, newStepMinutes * 60),
    };
    onChange({ ...draft, subSteps: [...draft.subSteps, step] });
    setNewStepTitle('');
    setNewStepMinutes(5);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={draft.id ? 'Edit Habit' : 'Create Daily Habit'}
      maxWidth="max-w-2xl"
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-text-secondary">Title *</label>
            <Input
              value={draft.title}
              onChange={(e) => onChange({ ...draft, title: e.target.value })}
              placeholder="e.g. Read 10 pages / Morning Mobility"
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-text-secondary">Category</label>
            <Select
              value={draft.category}
              onChange={(e) => onChange({ ...draft, category: e.target.value })}
            >
              {HABIT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-text-secondary">Description</label>
          <Input
            value={draft.description}
            onChange={(e) => onChange({ ...draft, description: e.target.value })}
            placeholder="Optional cue or motivation..."
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-text-secondary">
              Schedule Frequency
            </label>
            <Select
              value={draft.frequency}
              onChange={(e) =>
                onChange({
                  ...draft,
                  frequency: e.target.value as HabitRecord['frequency'],
                })
              }
            >
              <option value="daily">Every day</option>
              <option value="weekdays">Specific weekdays</option>
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-text-secondary">
              Times per Day
            </label>
            <Input
              type="number"
              min={1}
              max={30}
              value={draft.targetPerDay}
              onChange={(e) =>
                onChange({ ...draft, targetPerDay: Math.max(1, Number(e.target.value) || 1) })
              }
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-text-secondary">
              Time Label & Start Date
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              <Input
                type="time"
                value={draft.reminderTime}
                onChange={(e) => onChange({ ...draft, reminderTime: e.target.value })}
                aria-label="Habit time"
              />
              <Input
                type="date"
                value={draft.startDate}
                onChange={(e) => onChange({ ...draft, startDate: e.target.value })}
                aria-label="Habit start date"
              />
            </div>
          </div>
        </div>

        {draft.frequency === 'weekdays' && (
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-text-secondary">Active Weekdays</p>
            <div className="flex flex-wrap gap-1.5">
              {WEEKDAY_CHIPS.map((d) => {
                const active = draft.daysOfWeek.includes(d.idx);
                return (
                  <Button
                    key={d.idx}
                    type="button"
                    size="sm"
                    variant={active ? 'primary' : 'outline'}
                    onClick={() => {
                      const next = active
                        ? draft.daysOfWeek.filter((x) => x !== d.idx)
                        : [...draft.daysOfWeek, d.idx];
                      onChange({ ...draft, daysOfWeek: next });
                    }}
                  >
                    {d.label}
                  </Button>
                );
              })}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-text-secondary">Color</p>
            <div className="flex flex-wrap gap-2">
              {HABIT_COLOR_PRESETS.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  onClick={() => onChange({ ...draft, color: c.hex })}
                  aria-label={c.label}
                  className={`h-8 w-8 rounded-full border-2 transition-transform ${
                    draft.color === c.hex ? 'border-white scale-110' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: c.hex }}
                />
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-medium text-text-secondary">Icon</p>
            <div className="flex flex-wrap gap-1.5">
              {HABIT_ICON_OPTIONS.map((opt) => {
                const Icon = opt.Icon;
                return (
                  <button
                    key={opt.name}
                    type="button"
                    onClick={() => onChange({ ...draft, icon: opt.name })}
                    aria-label={opt.label}
                    className={`flex h-9 w-9 items-center justify-center rounded-lg border ${
                      draft.icon === opt.name
                        ? 'border-accent bg-accent-soft text-accent'
                        : 'border-border bg-bg text-text-secondary'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="space-y-2 border-t border-border pt-3">
          <p className="text-xs font-semibold text-text-primary">
            Timed Routine Sub-Steps (Optional)
          </p>
          {draft.subSteps.map((s, idx) => (
            <div
              key={s.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-border bg-bg px-3 py-2 text-xs"
            >
              <span>
                {idx + 1}. {s.title} ({Math.round(s.durationSeconds / 60)}m)
              </span>
              <button
                type="button"
                onClick={() =>
                  onChange({
                    ...draft,
                    subSteps: draft.subSteps.filter((x) => x.id !== s.id),
                  })
                }
                className="text-red-400 hover:underline"
              >
                Remove
              </button>
            </div>
          ))}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
            <Input
              value={newStepTitle}
              onChange={(e) => setNewStepTitle(e.target.value)}
              placeholder="Sub-step title (e.g. Stretching)"
              className="sm:col-span-2"
            />
            <Input
              type="number"
              min={1}
              max={120}
              value={newStepMinutes}
              onChange={(e) => setNewStepMinutes(Number(e.target.value) || 1)}
              placeholder="Min"
            />
            <Button type="button" variant="outline" onClick={addDraftSubStep}>
              Add Step
            </Button>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">Save Habit</Button>
        </div>
      </form>
    </Modal>
  );
}

export interface HabitNoteModalProps {
  noteModal: { habit: HabitRecord; date: string; text: string } | null;
  onChangeText: (text: string) => void;
  onClose: () => void;
  onSave: () => void;
}

export function HabitNoteModal({ noteModal, onChangeText, onClose, onSave }: HabitNoteModalProps) {
  return (
    <Modal
      open={Boolean(noteModal)}
      onClose={onClose}
      title={noteModal ? `Note: ${noteModal.habit.title}` : 'Habit Note'}
      maxWidth="max-w-md"
    >
      {noteModal && (
        <div className="space-y-4">
          <Textarea
            rows={4}
            value={noteModal.text}
            onChange={(e) => onChangeText(e.target.value)}
            placeholder="Reflections, workout weights, blockers..."
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={onSave}>Save Note</Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
