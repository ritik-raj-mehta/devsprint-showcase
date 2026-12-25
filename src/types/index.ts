export type ThemeMode = 'dark' | 'light' | 'system';
export type AccentColor = 'indigo' | 'blue' | 'emerald' | 'violet' | 'amber';
export type DateFormatOption = 'DD-MM-YYYY' | 'MM-DD-YYYY' | 'YYYY-MM-DD';
export type TimeFormatOption = '12h' | '24h';

export type StudyCategory = 'DSA' | 'Development' | 'Project' | 'CS' | 'Interview' | 'Career';
export type TaskPriority = 'low' | 'medium' | 'high' | 'critical';
export type TaskStatus = 'pending' | 'in_progress' | 'completed' | 'skipped' | 'postponed';

export type RoutineBlockType = 'routine' | 'study';

export interface ScheduleSlotTemplate {
  id: string;
  startTime: string; // HH:mm 24h internal
  endTime: string; // HH:mm 24h internal
  title: string;
  type: RoutineBlockType;
  category?: StudyCategory;
  durationMinutes: number;
  optional?: boolean;
}

export interface GymScheduleConfig {
  enabledDays: number[]; // 0 = Sun, 1 = Mon ... 6 = Sat
  startTime: string;
  endTime: string;
}

export interface TimerPreferences {
  pomodoroMinutes: number;
  focusMinutes: number;
  shortBreakMinutes: number;
  longBreakMinutes: number;
  soundEnabled: boolean;
  notificationsEnabled: boolean;
}

export interface UserSettings {
  showcaseDemoVersion?: number;
  id: 'default';
  userName: string;
  startDate: string; // YYYY-MM-DD
  totalDays: number; // default 112
  endDate: string; // YYYY-MM-DD computed or custom
  weekdayStudyMinutes: number; // default 180
  weekendStudyMinutes: number; // default 300
  dsaTargetMin: number; // 220
  dsaTargetMax: number; // 250
  dsaGoal: number; // default 235 (within 220-250)
  dsaLanguage: string; // C++
  dsaResourceName: string;
  dsaResourceUrl: string;
  mockInterviewTarget: number; // 5
  jobApplicationTarget: number; // 150
  activeProjectIds: string[];
  timezone: string; // Asia/Kolkata
  timeFormat: TimeFormatOption; // 12h
  dateFormat: DateFormatOption; // DD-MM-YYYY
  theme: ThemeMode;
  accentColor: AccentColor;
  revisionIntervals: number[]; // [1, 3, 7, 15]
  weekdaySchedule: ScheduleSlotTemplate[];
  weekendSchedule: ScheduleSlotTemplate[];
  gymSchedule: GymScheduleConfig;
  timerPreferences: TimerPreferences;
  backupReminderDays: number;
  lastBackupAt: string | null;
  updatedAt: string;
}

export interface RoadmapDay {
  id: string; // day-001 .. day-112
  dayNumber: number; // 1..112
  weekNumber: number; // 1..16
  monthNumber: number; // 1..4
  date: string; // YYYY-MM-DD
  dayOfWeek: string; // Monday..Sunday
  title: string;
  focusSummary: string;
  practicalProject?: string;
  milestoneNote?: string;
}

export interface SubtaskItem {
  id: string;
  title: string;
  completed: boolean;
}

export interface StudyTask {
  id: string;
  dayNumber: number | null; // 1..112 for roadmap tasks, null for standalone custom tasks
  scheduledDate: string; // YYYY-MM-DD
  originalDate: string; // YYYY-MM-DD
  title: string;
  description: string;
  subtopics: string[];
  category: StudyCategory;
  priority: TaskPriority;
  status: TaskStatus;
  estimatedMinutes: number;
  actualMinutes: number;
  notes: string;
  resourceUrls: { label: string; url: string }[];
  subtasks: SubtaskItem[];
  linkedSyllabusIds: string[];
  linkedDsaTopicId?: string;
  linkedProjectId?: string;
  isCustom: boolean;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RoutineCompletion {
  id: string; // `${date}::${slotId}`
  date: string;
  slotId: string;
  completed: boolean;
  updatedAt: string;
}

export interface DsaTopic {
  id: string;
  order: number;
  name: string;
  targetCount: number;
  description: string;
}

export type DsaDifficulty = 'Easy' | 'Medium' | 'Hard';
export type DsaProblemStatus =
  | 'Not Started'
  | 'Attempted'
  | 'Solved'
  | 'Needs Revision'
  | 'Mastered';

export interface DsaProblem {
  id: string;
  topicId: string;
  title: string;
  url: string;
  difficulty: DsaDifficulty;
  status: DsaProblemStatus;
  dateAttempted: string | null;
  dateSolved: string | null;
  timeTakenMinutes: number;
  attempts: number;
  bruteForceNotes: string;
  optimalNotes: string;
  timeComplexity: string;
  spaceComplexity: string;
  cppNotes: string;
  confidence: number; // 1..5
  bookmarked: boolean;
  needsRevision: boolean;
  isSeeded: boolean;
  createdAt: string;
  updatedAt: string;
}

export type SyllabusDomain = 'dev' | 'cs';

export interface SyllabusTopic {
  id: string;
  domain: SyllabusDomain;
  subject: string;
  subjectOrder: number;
  topicOrder: number;
  title: string;
  targetHours?: number; // used especially for CS subjects
  completed: boolean;
  confidence: number; // 1..5
  notes: string;
  resourceUrls: { label: string; url: string }[];
  needsRevision: boolean;
  timeSpentMinutes: number;
  completedAt: string | null;
  updatedAt: string;
}

export type RevisionEntityType = 'dsa' | 'syllabus' | 'custom';
export type RevisionStatus = 'pending' | 'completed' | 'skipped';

export interface RevisionHistoryEntry {
  revisedAt: string;
  intervalDays: number;
  confidence: number;
  notes: string;
}

export interface RevisionEntry {
  id: string;
  entityType: RevisionEntityType;
  entityId: string;
  title: string;
  category: string;
  stepIndex: number; // index into UserSettings.revisionIntervals
  intervalDays: number;
  dueDate: string; // YYYY-MM-DD
  status: RevisionStatus;
  confidence: number; // 1..5
  notes: string;
  history: RevisionHistoryEntry[];
  createdAt: string;
  updatedAt: string;
}

export type ProjectStatus = 'planned' | 'active' | 'completed' | 'optional';
export type ProjectTaskStage = 'backlog' | 'todo' | 'in_progress' | 'review' | 'done';

export interface ProjectRecord {
  id: string;
  name: string;
  tagline: string;
  description: string;
  status: ProjectStatus;
  isOptional: boolean;
  enabled: boolean;
  startWeek: number;
  endWeek: number;
  techStack: string[];
  githubUrl: string;
  liveUrl: string;
  notes: string;
  deadline: string; // YYYY-MM-DD
  createdAt: string;
  updatedAt: string;
}

export interface ProjectTask {
  id: string;
  projectId: string;
  title: string;
  description: string;
  kind: 'milestone' | 'feature' | 'task';
  stage: ProjectTaskStage;
  priority: TaskPriority;
  weekNumber?: number;
  dueDate?: string;
  estimatedHours: number;
  actualHours: number;
  dependencies: string[];
  completed: boolean;
  createdAt: string;
  updatedAt: string;
}

export type TimerMode = 'stopwatch' | 'pomodoro' | 'focus50' | 'custom' | 'short_break' | 'long_break';

export interface StudySession {
  id: string;
  date: string; // YYYY-MM-DD
  category: StudyCategory;
  durationMinutes: number;
  startedAt: string; // ISO
  endedAt: string; // ISO
  mode: TimerMode | 'manual';
  taskId: string | null;
  taskTitle: string | null;
  notes: string;
  isManual: boolean;
  sessionToken?: string | null;
  createdAt: string;
}

export interface ActiveTimerState {
  id: 'active';
  mode: TimerMode;
  status: 'idle' | 'running' | 'paused';
  startedAtMs: number | null; // wall clock ms when last resumed
  accumulatedMs: number;
  targetMs: number | null; // null for stopwatch
  category: StudyCategory;
  taskId: string | null;
  notes: string;
  sessionToken: string | null; // prevents duplicate saving
  autoCompleteTask?: boolean;
  allowPostCompletion?: boolean; // deliberate extra revision/practice session started after warning on a completed task
  updatedAt?: string; // ISO timestamp for newest-wins cross-device sync merge
}

export type NoteCategory =
  | 'JavaScript'
  | 'React'
  | 'Node.js'
  | 'SQL'
  | 'DSA'
  | 'CS'
  | 'System Design'
  | 'Interview Questions'
  | 'General';

export interface NoteRecord {
  id: string;
  title: string;
  content: string;
  category: NoteCategory;
  tags: string[];
  pinned: boolean;
  linkedTaskId?: string;
  linkedDsaProblemId?: string;
  linkedProjectId?: string;
  linkedSyllabusId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface LearningResource {
  id: string;
  title: string;
  url: string;
  category: string;
  description: string;
  bookmarked: boolean;
  isSeeded: boolean;
  createdAt: string;
  updatedAt: string;
}

export type InterviewCategory =
  | 'DSA'
  | 'JavaScript'
  | 'React'
  | 'TypeScript'
  | 'Node.js'
  | 'Express.js'
  | 'MongoDB'
  | 'SQL'
  | 'DBMS'
  | 'Operating Systems'
  | 'Computer Networks'
  | 'OOP'
  | 'System Design'
  | 'HR';

export interface InterviewQuestion {
  id: string;
  category: InterviewCategory;
  question: string;
  answer: string;
  notes: string;
  confidence: number; // 1..5
  practiced: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MachineCodingChallenge {
  id: string;
  title: string;
  targetMinutes: number;
  completed: boolean;
  actualMinutes: number;
  repoUrl: string;
  notes: string;
  completedAt: string | null;
  updatedAt: string;
}

export interface MockInterview {
  id: string;
  date: string; // YYYY-MM-DD
  type: string;
  durationMinutes: number;
  questionsAsked: string;
  score: number; // 1..10
  feedback: string;
  weakTopics: string;
  improvementActions: string;
  status: 'scheduled' | 'completed' | 'cancelled';
  createdAt: string;
  updatedAt: string;
}

export interface ReadinessItem {
  id: string;
  title: string;
  completed: boolean;
  notes: string;
  updatedAt: string;
}

export type JobStatus =
  | 'Saved'
  | 'Applied'
  | 'Recruiter Screening'
  | 'Online Assessment'
  | 'Technical Interview'
  | 'HR Interview'
  | 'Offer'
  | 'Rejected'
  | 'Withdrawn';

export type WorkMode = 'Remote' | 'Hybrid' | 'Onsite';

export interface JobApplication {
  id: string;
  companyName: string;
  jobTitle: string;
  jobUrl: string;
  location: string;
  workMode: WorkMode;
  expectedSalary: string;
  applicationDate: string; // YYYY-MM-DD or ''
  recruiterName: string;
  recruiterContact: string;
  interviewDate: string; // YYYY-MM-DD or ''
  followUpDate: string; // YYYY-MM-DD or ''
  notes: string;
  status: JobStatus;
  createdAt: string;
  updatedAt: string;
}

export type HabitFrequencyType = 'daily' | 'weekdays';

export type HabitIconName =
  | 'dumbbell'
  | 'code'
  | 'droplets'
  | 'book'
  | 'sun'
  | 'moon'
  | 'flame'
  | 'heart'
  | 'check'
  | 'coffee';

export interface HabitSubStep {
  id: string;
  title: string;
  durationSeconds: number;
}

export interface HabitRecord {
  id: string;
  title: string;
  description: string;
  category: string;
  color: string; // hex
  icon: HabitIconName;
  frequency: HabitFrequencyType;
  daysOfWeek: number[]; // 0=Sun..6=Sat
  targetPerDay: number; // >= 1
  reminderTime: string; // HH:mm or ''
  startDate: string; // YYYY-MM-DD
  subSteps: HabitSubStep[];
  archived: boolean;
  isSeeded: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface HabitLog {
  id: string; // `${habitId}::${date}`
  habitId: string;
  date: string; // YYYY-MM-DD
  count: number;
  target: number;
  completed: boolean;
  completedStepIds: string[];
  notes: string;
  updatedAt: string;
}

export interface BackupPayload {
  app: 'DevSprint';
  schemaVersion: number;
  exportedAt: string;
  data: {
    settings: UserSettings[];
    roadmapDays: RoadmapDay[];
    tasks: StudyTask[];
    routineCompletions: RoutineCompletion[];
    dsaTopics: DsaTopic[];
    dsaProblems: DsaProblem[];
    syllabusTopics: SyllabusTopic[];
    revisions: RevisionEntry[];
    projects: ProjectRecord[];
    projectTasks: ProjectTask[];
    studySessions: StudySession[];
    activeTimer?: ActiveTimerState[];
    notes: NoteRecord[];
    resources: LearningResource[];
    interviewQuestions: InterviewQuestion[];
    machineCoding: MachineCodingChallenge[];
    mockInterviews: MockInterview[];
    readinessChecklist: ReadinessItem[];
    jobApplications: JobApplication[];
    habits?: HabitRecord[];
    habitLogs?: HabitLog[];
  };
}
