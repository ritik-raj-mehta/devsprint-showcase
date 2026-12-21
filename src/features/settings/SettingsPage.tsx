import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Cloud,
  CloudDownload,
  CloudUpload,
  Database,
  Download,
  Eye,
  EyeOff,
  HardDrive,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  Unplug,
  Upload,
} from 'lucide-react';
import {
  ACCENT_OPTIONS,
  DEFAULT_WEEKDAY_SCHEDULE,
  DEFAULT_WEEKEND_SCHEDULE,
  STUDY_CATEGORIES,
} from '@/constants';
import { getStorageEstimate, requestPersistentStorage } from '@/database/db';
import {
  useDsaProblems,
  useJobApplications,
  useProjects,
  useSettings,
  useStudySessions,
} from '@/hooks/useAppData';
import { projectRepository } from '@/repositories';
import { backupService, type BackupPreview } from '@/services/backupService';
import {
  clearGistConfig,
  gistSyncService,
  loadGistConfig,
  saveGistConfig,
  type GistSyncConfig,
} from '@/services/gistSyncService';
import { settingsService } from '@/services/settingsService';
import { useAppStore } from '@/stores/appStore';
import { useTimerStore } from '@/stores/timerStore';
import type {
  AccentColor,
  DateFormatOption,
  RoutineBlockType,
  ScheduleSlotTemplate,
  StudyCategory,
  ThemeMode,
  TimeFormatOption,
  UserSettings,
} from '@/types';
import { createId } from '@/utils/cn';
import { formatDateDisplay } from '@/utils/date';
import {
  exportDsaProblemsCsv,
  exportJobApplicationsCsv,
  exportStudySessionsCsv,
} from '@/utils/export';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Modal,
  PageHeader,
  Select,
} from '@/components/ui';

const DAY_CHIPS = [
  { idx: 1, label: 'Mon' },
  { idx: 2, label: 'Tue' },
  { idx: 3, label: 'Wed' },
  { idx: 4, label: 'Thu' },
  { idx: 5, label: 'Fri' },
  { idx: 6, label: 'Sat' },
  { idx: 0, label: 'Sun' },
];

export function SettingsPage() {
  const settings = useSettings();
  const projects = useProjects();
  const sessions = useStudySessions();
  const dsaProblems = useDsaProblems();
  const jobs = useJobApplications();
  const { addToast } = useAppStore();

  const [draft, setDraft] = useState<UserSettings>(settings);
  const [intervalsText, setIntervalsText] = useState(settings.revisionIntervals.join(', '));
  const [storageInfo, setStorageInfo] = useState({
    supported: false,
    usageBytes: 0,
    quotaBytes: 0,
    persisted: false,
  });

  const [preview, setPreview] = useState<BackupPreview | null>(null);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [replaceConfirmed, setReplaceConfirmed] = useState(false);

  const [resetOpen, setResetOpen] = useState(false);
  const [resetText, setResetText] = useState('');

  const [gistConfig, setGistConfig] = useState<GistSyncConfig>(() => loadGistConfig());
  const [showToken, setShowToken] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const [connectedUser, setConnectedUser] = useState<string | null>(null);
  const [scheduleTab, setScheduleTab] = useState<'weekday' | 'weekend'>('weekday');

  useEffect(() => {
    setDraft(settings);
    setIntervalsText(settings.revisionIntervals.join(', '));
  }, [settings]);

  useEffect(() => {
    void (async () => {
      const est = await getStorageEstimate();
      const pers =
        typeof navigator !== 'undefined' && navigator.storage?.persisted
          ? await navigator.storage.persisted().catch(() => false)
          : false;
      setStorageInfo({ ...est, persisted: pers });
    })();
  }, []);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedIntervals = intervalsText
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n) && n > 0);

    await settingsService.updateSettings({
      ...draft,
      revisionIntervals: parsedIntervals.length > 0 ? parsedIntervals : [1, 3, 7, 15],
    });
    addToast({
      title: 'Settings saved',
      description:
        draft.startDate !== settings.startDate
          ? 'Roadmap dates shifted cleanly while preserving completed tasks.'
          : 'All calculations updated immediately.',
      variant: 'success',
    });
  };

  const handleThemeChange = async (theme: ThemeMode) => {
    setDraft((d) => ({ ...d, theme }));
    await settingsService.updateSettings({ theme });
  };

  const handleAccentChange = async (accentColor: AccentColor) => {
    setDraft((d) => ({ ...d, accentColor }));
    await settingsService.updateSettings({ accentColor });
  };

  const handleBackupUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const result = backupService.validateAndPreview(text);
    setPreview(result);
    setReplaceConfirmed(false);
    e.target.value = '';
  };

  const executeImport = async () => {
    if (!preview?.valid || !preview.payload) return;
    if (importMode === 'replace' && !replaceConfirmed) return;
    await backupService.importBackup(preview.payload, importMode);
    await useTimerStore.getState().hydrate();
    setPreview(null);
    addToast({
      title: `Backup imported (${importMode})`,
      description: 'Reloading persisted workspace state.',
      variant: 'success',
    });
  };

  const handleRequestPersistence = async () => {
    const res = await requestPersistentStorage();
    setStorageInfo((s) => ({ ...s, persisted: res.persisted }));
    addToast({
      title: res.persisted
        ? 'Persistent browser storage granted'
        : res.supported
          ? 'Browser declined persistent storage flag (data still saved in IndexedDB)'
          : 'Persistent storage API not supported in this browser',
      variant: res.persisted ? 'success' : 'warning',
    });
  };

  const formatBytes = (bytes: number) => {
    if (bytes === 0) return '0 KB';
    const mb = bytes / (1024 * 1024);
    return mb < 1 ? `${Math.round(bytes / 1024)} KB` : `${mb.toFixed(2)} MB`;
  };

  const activeScheduleKey = scheduleTab === 'weekday' ? 'weekdaySchedule' : 'weekendSchedule';
  const activeSchedule = draft[activeScheduleKey];
  const hasUnsavedScheduleChanges =
    JSON.stringify(draft.weekdaySchedule) !== JSON.stringify(settings.weekdaySchedule) ||
    JSON.stringify(draft.weekendSchedule) !== JSON.stringify(settings.weekendSchedule);

  const handleUpdateScheduleSlot = (idx: number, patch: Partial<ScheduleSlotTemplate>) => {
    setDraft((prev) => {
      const next = [...prev[activeScheduleKey]];
      next[idx] = { ...next[idx], ...patch };
      return { ...prev, [activeScheduleKey]: next };
    });
  };

  const handleAddScheduleSlot = () => {
    const prefix = scheduleTab === 'weekday' ? 'wd' : 'we';
    const lastEnd = activeSchedule[activeSchedule.length - 1]?.endTime ?? '20:00';
    const [hStr, mStr] = lastEnd.split(':');
    const startTotal = (Number(hStr) || 0) * 60 + (Number(mStr) || 0);
    const endTotal = (startTotal + 30) % 1440;
    const fmt = (total: number) =>
      `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
    const newSlot: ScheduleSlotTemplate = {
      id: createId(prefix),
      startTime: lastEnd,
      endTime: fmt(endTotal),
      title: 'New activity',
      type: 'routine',
      durationMinutes: 30,
    };
    setDraft((prev) => ({
      ...prev,
      [activeScheduleKey]: [...prev[activeScheduleKey], newSlot],
    }));
    addToast({
      title: 'Added slot to draft',
      description: 'Edit its details and click Save Configuration to apply.',
    });
  };

  const handleDeleteScheduleSlot = (slot: ScheduleSlotTemplate) => {
    setDraft((prev) => ({
      ...prev,
      [activeScheduleKey]: prev[activeScheduleKey].filter((item) => item.id !== slot.id),
    }));
    addToast({
      title: `Removed "${slot.title || 'slot'}" from draft`,
      description: 'Click Save Configuration to apply.',
    });
  };

  const activeTimetableStudyMins = activeSchedule
    .filter((s) => s.type === 'study')
    .reduce((sum, s) => sum + (Number(s.durationMinutes) || 0), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings & Data Management"
        subtitle="Configure preparation dates, study targets, daily timetable, theme, offline backups, and exports."
      />

      <form onSubmit={handleSaveSettings} className="space-y-5">
        {/* Profile & Preparation Timeline */}
        <Card>
          <CardHeader>
            <CardTitle>Preparation Configuration</CardTitle>
            <Button type="submit" size="sm">
              <Save className="h-4 w-4" />
              <span>Save Configuration</span>
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Your Name
                </label>
                <Input
                  value={draft.userName}
                  onChange={(e) => setDraft({ ...draft, userName: e.target.value })}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Start Date (shifts roadmap safely)
                </label>
                <Input
                  type="date"
                  value={draft.startDate}
                  onChange={(e) => setDraft({ ...draft, startDate: e.target.value })}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Total Duration (Days)
                </label>
                <Input
                  type="number"
                  min={14}
                  max={365}
                  value={draft.totalDays}
                  onChange={(e) =>
                    setDraft({ ...draft, totalDays: Number(e.target.value) || 7 })
                  }
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Computed End Date
                </label>
                <Input value={formatDateDisplay(draft.endDate, draft.dateFormat)} disabled />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Weekday Target (min)
                </label>
                <Input
                  type="number"
                  min={30}
                  max={720}
                  value={draft.weekdayStudyMinutes}
                  onChange={(e) =>
                    setDraft({ ...draft, weekdayStudyMinutes: Number(e.target.value) || 180 })
                  }
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Weekend Target (min)
                </label>
                <Input
                  type="number"
                  min={30}
                  max={720}
                  value={draft.weekendStudyMinutes}
                  onChange={(e) =>
                    setDraft({ ...draft, weekendStudyMinutes: Number(e.target.value) || 300 })
                  }
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  DSA Target Goal
                </label>
                <Input
                  type="number"
                  min={50}
                  max={1000}
                  value={draft.dsaGoal}
                  onChange={(e) => setDraft({ ...draft, dsaGoal: Number(e.target.value) || 235 })}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Mock Interview Target
                </label>
                <Input
                  type="number"
                  min={1}
                  max={50}
                  value={draft.mockInterviewTarget}
                  onChange={(e) =>
                    setDraft({ ...draft, mockInterviewTarget: Number(e.target.value) || 5 })
                  }
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Job App Target
                </label>
                <Input
                  type="number"
                  min={10}
                  max={1000}
                  value={draft.jobApplicationTarget}
                  onChange={(e) =>
                    setDraft({ ...draft, jobApplicationTarget: Number(e.target.value) || 150 })
                  }
                />
              </div>
            </div>

            {/* Regional, Timezone, Revision Intervals & Timer */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 pt-2 border-t border-border">
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Timezone
                </label>
                <Select
                  value={draft.timezone}
                  onChange={(e) => setDraft({ ...draft, timezone: e.target.value })}
                >
                  <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
                  <option value="UTC">UTC</option>
                  <option value="America/New_York">America/New_York</option>
                  <option value="America/Los_Angeles">America/Los_Angeles</option>
                  <option value="Europe/London">Europe/London</option>
                </Select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Date Format
                </label>
                <Select
                  value={draft.dateFormat}
                  onChange={(e) =>
                    setDraft({ ...draft, dateFormat: e.target.value as DateFormatOption })
                  }
                >
                  <option value="DD-MM-YYYY">DD-MM-YYYY</option>
                  <option value="MM-DD-YYYY">MM-DD-YYYY</option>
                  <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                </Select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Time Format
                </label>
                <Select
                  value={draft.timeFormat}
                  onChange={(e) =>
                    setDraft({ ...draft, timeFormat: e.target.value as TimeFormatOption })
                  }
                >
                  <option value="12h">12-hour (AM/PM)</option>
                  <option value="24h">24-hour</option>
                </Select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Revision Intervals (days)
                </label>
                <Input
                  value={intervalsText}
                  onChange={(e) => setIntervalsText(e.target.value)}
                  placeholder="1, 3, 7, 15"
                />
              </div>
            </div>

            {/* Timer Durations */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 pt-2 border-t border-border">
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Pomodoro (min)
                </label>
                <Input
                  type="number"
                  min={5}
                  value={draft.timerPreferences.pomodoroMinutes}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      timerPreferences: {
                        ...draft.timerPreferences,
                        pomodoroMinutes: Number(e.target.value) || 25,
                      },
                    })
                  }
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Focus Session (min)
                </label>
                <Input
                  type="number"
                  min={10}
                  value={draft.timerPreferences.focusMinutes}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      timerPreferences: {
                        ...draft.timerPreferences,
                        focusMinutes: Number(e.target.value) || 50,
                      },
                    })
                  }
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Short Break (min)
                </label>
                <Input
                  type="number"
                  min={1}
                  value={draft.timerPreferences.shortBreakMinutes}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      timerPreferences: {
                        ...draft.timerPreferences,
                        shortBreakMinutes: Number(e.target.value) || 5,
                      },
                    })
                  }
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Long Break (min)
                </label>
                <Input
                  type="number"
                  min={5}
                  value={draft.timerPreferences.longBreakMinutes}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      timerPreferences: {
                        ...draft.timerPreferences,
                        longBreakMinutes: Number(e.target.value) || 15,
                      },
                    })
                  }
                />
              </div>
            </div>

            {/* Gym Schedule & Project Targets */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 pt-2 border-t border-border">
              <div className="space-y-2">
                <p className="text-xs font-medium text-text-secondary">Gym Schedule Days & Time</p>
                <div className="flex flex-wrap gap-1.5">
                  {DAY_CHIPS.map((d) => {
                    const active = draft.gymSchedule.enabledDays.includes(d.idx);
                    return (
                      <Button
                        key={d.idx}
                        type="button"
                        size="sm"
                        variant={active ? 'primary' : 'outline'}
                        onClick={() => {
                          const next = active
                            ? draft.gymSchedule.enabledDays.filter((x) => x !== d.idx)
                            : [...draft.gymSchedule.enabledDays, d.idx];
                          setDraft({
                            ...draft,
                            gymSchedule: { ...draft.gymSchedule, enabledDays: next },
                          });
                        }}
                      >
                        {d.label}
                      </Button>
                    );
                  })}
                </div>
                <div className="grid grid-cols-2 gap-2 pt-1 max-w-xs">
                  <Input
                    type="time"
                    value={draft.gymSchedule.startTime}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        gymSchedule: { ...draft.gymSchedule, startTime: e.target.value },
                      })
                    }
                    aria-label="Gym start time"
                  />
                  <Input
                    type="time"
                    value={draft.gymSchedule.endTime}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        gymSchedule: { ...draft.gymSchedule, endTime: e.target.value },
                      })
                    }
                    aria-label="Gym end time"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-text-secondary">Active Portfolio Projects</p>
                <div className="flex flex-wrap gap-2">
                  {projects.map((p) => (
                    <label
                      key={p.id}
                      className="flex items-center gap-2 rounded-lg border border-border bg-bg px-3 py-1.5 text-xs cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={p.enabled}
                        onChange={() =>
                          projectRepository.saveProject({
                            ...p,
                            enabled: !p.enabled,
                            status: !p.enabled ? 'active' : 'optional',
                          })
                        }
                        className="h-4 w-4 accent-indigo-500"
                      />
                      <span>{p.name}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            {/* Editable Daily Timetable */}
            <div className="space-y-3 pt-3 border-t border-border">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs font-semibold text-text-primary">
                    Daily Timetable ({activeTimetableStudyMins}m Study in {scheduleTab === 'weekday' ? 'Mon–Fri' : 'Sat–Sun'})
                  </p>
                  <div className="flex gap-1">
                    <Button
                      type="button"
                      size="sm"
                      variant={scheduleTab === 'weekday' ? 'primary' : 'outline'}
                      onClick={() => setScheduleTab('weekday')}
                    >
                      Mon–Fri
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={scheduleTab === 'weekend' ? 'primary' : 'outline'}
                      onClick={() => setScheduleTab('weekend')}
                    >
                      Sat–Sun
                    </Button>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleAddScheduleSlot}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Slot</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setDraft({
                        ...draft,
                        weekdaySchedule: DEFAULT_WEEKDAY_SCHEDULE,
                        weekendSchedule: DEFAULT_WEEKEND_SCHEDULE,
                        gymSchedule: {
                          ...draft.gymSchedule,
                          startTime: '07:45',
                          endTime: '08:45',
                        },
                      });
                      addToast({
                        title: 'Reset draft timetable to defaults',
                        description: 'Weekdays 7:30 AM, Weekends 10:00 AM. Click Save Configuration to apply.',
                      });
                    }}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Reset Default Timetable</span>
                  </Button>
                </div>
              </div>

              {hasUnsavedScheduleChanges && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
                  <span>Unsaved timetable changes. Click Save Configuration to apply them.</span>
                  <Button type="submit" size="sm">
                    <Save className="h-3.5 w-3.5" />
                    <span>Save Now</span>
                  </Button>
                </div>
              )}

              <div className="space-y-2">
                {activeSchedule.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-border bg-bg p-4 text-center text-xs text-text-muted">
                    No timetable slots in this schedule. Click <strong>Add Slot</strong> to add one.
                  </div>
                ) : (
                  activeSchedule.map((slot, idx) => (
                    <div
                      key={slot.id}
                      className="space-y-2 rounded-lg border border-border bg-bg p-2.5"
                    >
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 sm:items-center">
                        <div className="sm:col-span-6">
                          <Input
                            value={slot.title}
                            onChange={(e) =>
                              handleUpdateScheduleSlot(idx, { title: e.target.value })
                            }
                            placeholder="Activity title"
                            aria-label={`Title for ${slot.id}`}
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2 sm:col-span-6">
                          <Input
                            type="time"
                            value={slot.startTime}
                            onChange={(e) =>
                              handleUpdateScheduleSlot(idx, { startTime: e.target.value })
                            }
                            aria-label={`Start time for ${slot.title}`}
                          />
                          <Input
                            type="time"
                            value={slot.endTime}
                            onChange={(e) =>
                              handleUpdateScheduleSlot(idx, { endTime: e.target.value })
                            }
                            aria-label={`End time for ${slot.title}`}
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="flex items-center gap-1.5">
                            <Input
                              type="number"
                              min={5}
                              max={1440}
                              value={slot.durationMinutes}
                              onChange={(e) =>
                                handleUpdateScheduleSlot(idx, {
                                  durationMinutes: Number(e.target.value) || 5,
                                })
                              }
                              className="w-20"
                              aria-label={`Minutes for ${slot.title}`}
                            />
                            <span className="text-xs text-text-muted">min</span>
                          </div>
                          <Select
                            value={slot.type}
                            onChange={(e) => {
                              const nextType = e.target.value as RoutineBlockType;
                              handleUpdateScheduleSlot(idx, {
                                type: nextType,
                                category: nextType === 'study' ? slot.category ?? 'DSA' : undefined,
                              });
                            }}
                            className="w-28"
                            aria-label={`Type for ${slot.title}`}
                          >
                            <option value="routine">Routine</option>
                            <option value="study">Study</option>
                          </Select>
                          {slot.type === 'study' && (
                            <Select
                              value={slot.category ?? 'DSA'}
                              onChange={(e) =>
                                handleUpdateScheduleSlot(idx, {
                                  category: e.target.value as StudyCategory,
                                })
                              }
                              className="w-36"
                              aria-label={`Category for ${slot.title}`}
                            >
                              {STUDY_CATEGORIES.map((c) => (
                                <option key={c} value={c}>
                                  {c}
                                </option>
                              ))}
                            </Select>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 ml-auto">
                          <Badge variant={slot.type === 'study' ? 'accent' : 'outline'}>
                            {slot.type === 'study' ? slot.category ?? 'Study' : 'Routine'}
                          </Badge>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            onClick={() => handleDeleteScheduleSlot(slot)}
                            title={`Remove ${slot.title}`}
                            aria-label={`Remove ${slot.title}`}
                          >
                            <Trash2 className="h-4 w-4 text-red-500" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      </form>

      {/* Appearance */}
      <Card>
        <CardHeader>
          <CardTitle>Appearance & Theme</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-text-secondary">Theme Mode</p>
            <div className="flex flex-wrap gap-2">
              {(['dark', 'light', 'system'] as ThemeMode[]).map((mode) => (
                <Button
                  key={mode}
                  size="sm"
                  variant={draft.theme === mode ? 'primary' : 'outline'}
                  onClick={() => handleThemeChange(mode)}
                >
                  {mode.charAt(0).toUpperCase() + mode.slice(1)}
                </Button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-medium text-text-secondary">Accent Color</p>
            <div className="flex flex-wrap gap-2">
              {ACCENT_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => handleAccentChange(opt.value)}
                  className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium ${
                    draft.accentColor === opt.value
                      ? 'border-accent bg-accent-soft text-accent'
                      : 'border-border bg-bg text-text-secondary'
                  }`}
                >
                  <span
                    className="h-3 w-3 rounded-full"
                    style={{ backgroundColor: opt.hex }}
                  />
                  <span>{opt.label}</span>
                </button>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Cloud Sync (Private GitHub Gist) */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Cloud className="h-4 w-4 text-accent" />
            <span>Cloud Sync (Private GitHub Gist)</span>
          </CardTitle>
          <Badge variant={gistConfig.token ? 'success' : 'outline'}>
            {gistConfig.lastSyncedAt
              ? `Synced ${formatDateDisplay(gistConfig.lastSyncedAt.slice(0, 10), settings.dateFormat)}`
              : gistConfig.token
                ? 'Configured'
                : 'Not Connected'}
          </Badge>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-xl border border-border bg-bg p-3.5 text-xs text-text-secondary space-y-1.5">
            <p className="font-semibold text-text-primary">
              Sync Across Mobile, Desktop, or Any Browser (Free, Zero-Backend)
            </p>
            <p>
              Enter the same GitHub Personal Access Token (with <code>gist</code> permission) and
              optional encryption passphrase on your phone and laptop. Your credentials stay strictly
              in this browser&apos;s <code>localStorage</code> and are never uploaded or committed.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-text-secondary">
                GitHub Personal Access Token (gist scope)
              </label>
              <div className="flex gap-1.5">
                <Input
                  type={showToken ? 'text' : 'password'}
                  value={gistConfig.token}
                  onChange={(e) => {
                    const next = { ...gistConfig, token: e.target.value };
                    setGistConfig(next);
                    saveGistConfig(next);
                  }}
                  placeholder="ghp_... or github_pat_..."
                />
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  onClick={() => setShowToken((s) => !s)}
                  aria-label={showToken ? 'Hide token' : 'Show token'}
                >
                  {showToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </Button>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-text-secondary">
                Encryption Passphrase (optional AES-256-GCM)
              </label>
              <Input
                type="password"
                value={gistConfig.passphrase}
                onChange={(e) => {
                  const next = { ...gistConfig, passphrase: e.target.value };
                  setGistConfig(next);
                  saveGistConfig(next);
                }}
                placeholder="Leave blank for plain JSON or set secret key"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 items-end">
            <div>
              <label className="mb-1 block text-xs font-medium text-text-secondary">
                Private Gist ID (auto-detected on Connect / Pull)
              </label>
              <Input
                value={gistConfig.gistId}
                onChange={(e) => {
                  const next = { ...gistConfig, gistId: e.target.value };
                  setGistConfig(next);
                  saveGistConfig(next);
                }}
                placeholder="Auto-filled when you connect or push"
              />
            </div>

            <div className="space-y-2">
              <label className="flex items-center gap-2 rounded-lg border border-border bg-bg px-3 py-2 text-xs text-text-secondary cursor-pointer min-h-[40px]">
                <input
                  type="checkbox"
                  checked={gistConfig.autoPushOnChange}
                  onChange={(e) => {
                    const next = { ...gistConfig, autoPushOnChange: e.target.checked };
                    setGistConfig(next);
                    saveGistConfig(next);
                  }}
                  className="h-4 w-4 accent-indigo-500"
                />
                <span>Auto-push changes to Cloud Gist automatically (4s delay)</span>
              </label>

              <label className="flex items-center gap-2 rounded-lg border border-border bg-bg px-3 py-2 text-xs text-text-secondary cursor-pointer min-h-[40px]">
                <input
                  type="checkbox"
                  checked={gistConfig.autoPullOnLoad}
                  onChange={(e) => {
                    const next = { ...gistConfig, autoPullOnLoad: e.target.checked };
                    setGistConfig(next);
                    saveGistConfig(next);
                  }}
                  className="h-4 w-4 accent-indigo-500"
                />
                <span>Auto-pull & merge newer cloud backup on app open / tab focus</span>
              </label>
            </div>
          </div>

          {connectedUser && (
            <p className="text-xs text-emerald-500">
              Connected as <strong>@{connectedUser}</strong>
              {gistConfig.gistId ? ` · Gist ID: ${gistConfig.gistId}` : ''}
            </p>
          )}

          <div className="flex flex-wrap gap-2.5">
            <Button
              type="button"
              variant="outline"
              disabled={syncBusy || !gistConfig.token.trim()}
              onClick={async () => {
                setSyncBusy(true);
                try {
                  const res = await gistSyncService.verifyTokenAndFindGist(gistConfig.token);
                  setConnectedUser(res.login);
                  if (res.existingGistId) {
                    const next = { ...gistConfig, gistId: res.existingGistId };
                    setGistConfig(next);
                    saveGistConfig(next);
                  }
                  addToast({
                    title: `Connected as @${res.login}`,
                    description: res.existingGistId
                      ? `Found existing cloud backup (${res.existingGistId})`
                      : 'No existing cloud gist yet — click Push to create one.',
                    variant: 'success',
                  });
                } catch (err) {
                  addToast({
                    title: 'GitHub connection failed',
                    description: err instanceof Error ? err.message : 'Check token',
                    variant: 'error',
                  });
                } finally {
                  setSyncBusy(false);
                }
              }}
            >
              <RefreshCw className="h-4 w-4" />
              <span>Connect & Detect Gist</span>
            </Button>

            <Button
              type="button"
              disabled={syncBusy || !gistConfig.token.trim()}
              onClick={async () => {
                setSyncBusy(true);
                try {
                  const res = await gistSyncService.pushToGist(gistConfig);
                  setGistConfig(loadGistConfig());
                  addToast({
                    title: 'Pushed backup to Private GitHub Gist',
                    description: `Gist ${res.gistId} updated.`,
                    variant: 'success',
                  });
                } catch (err) {
                  addToast({
                    title: 'Cloud push failed',
                    description: err instanceof Error ? err.message : 'Unable to push',
                    variant: 'error',
                  });
                } finally {
                  setSyncBusy(false);
                }
              }}
            >
              <CloudUpload className="h-4 w-4" />
              <span>Push Local → Cloud</span>
            </Button>

            <Button
              type="button"
              variant="secondary"
              disabled={syncBusy || !gistConfig.token.trim()}
              onClick={async () => {
                setSyncBusy(true);
                try {
                  const res = await gistSyncService.pullPreviewFromGist(gistConfig);
                  setGistConfig(loadGistConfig());
                  setPreview(res.preview);
                  setReplaceConfirmed(false);
                } catch (err) {
                  addToast({
                    title: 'Cloud pull failed',
                    description: err instanceof Error ? err.message : 'Unable to pull',
                    variant: 'error',
                  });
                } finally {
                  setSyncBusy(false);
                }
              }}
            >
              <CloudDownload className="h-4 w-4" />
              <span>Pull Cloud → Preview</span>
            </Button>

            {gistConfig.token && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  clearGistConfig();
                  setGistConfig(loadGistConfig());
                  setConnectedUser(null);
                  addToast({ title: 'Disconnected GitHub Gist credentials', variant: 'warning' });
                }}
              >
                <Unplug className="h-4 w-4" />
                <span>Forget Credentials</span>
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Backup, Restore, Exports & Storage */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Database className="h-4 w-4 text-accent" />
            <span>Backup, Restore & Exports</span>
          </CardTitle>
          <Badge variant="outline">
            Last Backup:{' '}
            {settings.lastBackupAt
              ? formatDateDisplay(settings.lastBackupAt.slice(0, 10), settings.dateFormat)
              : 'Never'}
          </Badge>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-xl border border-border bg-bg p-3.5 text-xs text-text-secondary space-y-1.5">
            <p className="font-semibold text-text-primary">
              Offline Local Storage Notice (Desktop ↔ Mobile Transfer)
            </p>
            <p>
              All data lives locally in your browser&apos;s IndexedDB and does not automatically
              synchronize across devices. To move progress between desktop and phone, click{' '}
              <strong>Export JSON Backup</strong> on one device and{' '}
              <strong>Import JSON Backup</strong> on the other.
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <Button
              onClick={async () => {
                await backupService.exportBackupFile();
                addToast({ title: 'JSON backup exported', variant: 'success' });
              }}
            >
              <Download className="h-4 w-4" />
              <span>Export JSON Backup</span>
            </Button>

            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-transparent px-4 py-2 text-sm font-medium text-text-primary hover:bg-bg-elevated min-h-[40px]">
              <Upload className="h-4 w-4" />
              <span>Import JSON Backup</span>
              <input
                type="file"
                accept="application/json,.json"
                onChange={handleBackupUpload}
                className="sr-only"
              />
            </label>

            <Button
              variant="outline"
              onClick={() => exportStudySessionsCsv(sessions)}
              disabled={sessions.length === 0}
            >
              Study Sessions CSV
            </Button>
            <Button
              variant="outline"
              onClick={() => exportDsaProblemsCsv(dsaProblems)}
              disabled={dsaProblems.length === 0}
            >
              DSA CSV
            </Button>
            <Button
              variant="outline"
              onClick={() => exportJobApplicationsCsv(jobs)}
              disabled={jobs.length === 0}
            >
              Jobs CSV
            </Button>
          </div>

          {/* Storage Usage */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-bg p-3.5 text-xs">
            <div className="flex items-center gap-2.5">
              <HardDrive className="h-4 w-4 text-text-secondary" />
              <div>
                <p className="font-medium text-text-primary">
                  IndexedDB Storage:{' '}
                  {storageInfo.supported
                    ? `${formatBytes(storageInfo.usageBytes)} used of ${formatBytes(storageInfo.quotaBytes)}`
                    : 'Usage estimate unavailable in this browser'}
                </p>
                <p className="text-text-muted">
                  Persistent storage status:{' '}
                  {storageInfo.persisted ? 'Granted (protected from eviction)' : 'Best-effort'}
                </p>
              </div>
            </div>
            {!storageInfo.persisted && (
              <Button size="sm" variant="outline" onClick={handleRequestPersistence}>
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Request Persistent Storage</span>
              </Button>
            )}
          </div>

          {/* Danger Zone: Reset */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/5 p-3.5">
            <div>
              <p className="text-sm font-semibold text-red-400">Reset Application Data</p>
              <p className="text-xs text-text-secondary">
                Permanently clears all custom tasks, solved DSA logs, sessions, notes, and resets
                to generic seven-day example defaults.
              </p>
            </div>
            <Button variant="danger" size="sm" onClick={() => setResetOpen(true)}>
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset All Data</span>
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Backup Import Preview Modal */}
      <Modal
        open={Boolean(preview)}
        onClose={() => setPreview(null)}
        title="Import Backup Preview"
      >
        {preview && !preview.valid && (
          <div className="space-y-3">
            <p className="text-sm text-red-500">{preview.error}</p>
            <Button variant="outline" onClick={() => setPreview(null)}>
              Close
            </Button>
          </div>
        )}

        {preview && preview.valid && preview.counts && (
          <div className="space-y-4">
            <div className="rounded-lg border border-border bg-bg p-3 text-xs space-y-1">
              <p>
                <strong>Exported:</strong> {preview.exportedAt}
              </p>
              <p>
                <strong>Schema Version:</strong> v{preview.schemaVersion}
              </p>
              <p className="pt-1 text-text-secondary">
                {preview.counts.tasks} tasks ({preview.counts.completedTasks} completed) ·{' '}
                {preview.counts.dsaProblems} DSA problems · {preview.counts.studySessions} study
                sessions · {preview.counts.notes} notes · {preview.counts.jobApplications} jobs
              </p>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-medium text-text-secondary">Import Strategy</p>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant={importMode === 'merge' ? 'primary' : 'outline'}
                  onClick={() => setImportMode('merge')}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Merge (Recommended)
                </Button>
                <Button
                  variant={importMode === 'replace' ? 'danger' : 'outline'}
                  onClick={() => setImportMode('replace')}
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Replace Existing
                </Button>
              </div>
              {importMode === 'replace' && (
                <label className="flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-500/10 p-2.5 text-xs text-red-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={replaceConfirmed}
                    onChange={(e) => setReplaceConfirmed(e.target.checked)}
                    className="h-4 w-4 accent-red-600"
                  />
                  <span>I understand Replace will overwrite all current local data.</span>
                </label>
              )}
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setPreview(null)}>
                Cancel
              </Button>
              <Button
                disabled={importMode === 'replace' && !replaceConfirmed}
                onClick={executeImport}
              >
                Confirm Import
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Strong Reset Confirmation Modal */}
      <Modal
        open={resetOpen}
        onClose={() => {
          setResetOpen(false);
          setResetText('');
        }}
        title="Confirm Full Data Reset"
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-xs text-text-secondary">
            Export a JSON backup first if you want to keep your history. Type{' '}
            <strong className="text-red-500">RESET</strong> below to wipe and re-seed fresh
            defaults.
          </p>
          <Input
            value={resetText}
            onChange={(e) => setResetText(e.target.value)}
            placeholder="Type RESET to confirm"
          />
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setResetOpen(false);
                setResetText('');
              }}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={resetText !== 'RESET'}
              onClick={async () => {
                await backupService.resetAllData();
                setResetOpen(false);
                setResetText('');
                addToast({ title: 'Application reset to fresh defaults', variant: 'warning' });
              }}
            >
              Wipe & Reset
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
