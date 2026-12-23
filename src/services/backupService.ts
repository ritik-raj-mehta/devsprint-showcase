import { z } from 'zod';
import { BACKUP_SCHEMA_VERSION } from '@/constants';
import { db, withMutationTrackingSuppressed } from '@/database/db';
import { ensureDatabaseSeeded } from '@/database/seed';
import type { BackupPayload } from '@/types';
import { downloadFile } from '@/utils/export';

const backupSchema = z.object({
  app: z.literal('DevSprint'),
  schemaVersion: z.number().int().positive(),
  exportedAt: z.string(),
  data: z.object({
    settings: z.array(z.any()),
    roadmapDays: z.array(z.any()),
    tasks: z.array(z.any()),
    routineCompletions: z.array(z.any()).optional().default([]),
    dsaTopics: z.array(z.any()),
    dsaProblems: z.array(z.any()),
    syllabusTopics: z.array(z.any()),
    revisions: z.array(z.any()),
    projects: z.array(z.any()),
    projectTasks: z.array(z.any()),
    studySessions: z.array(z.any()),
    activeTimer: z.array(z.any()).optional().default([]),
    notes: z.array(z.any()),
    resources: z.array(z.any()),
    interviewQuestions: z.array(z.any()),
    machineCoding: z.array(z.any()),
    mockInterviews: z.array(z.any()),
    readinessChecklist: z.array(z.any()),
    jobApplications: z.array(z.any()),
    habits: z.array(z.any()).optional().default([]),
    habitLogs: z.array(z.any()).optional().default([]),
  }),
});

export interface BackupPreview {
  valid: boolean;
  error?: string;
  schemaVersion?: number;
  exportedAt?: string;
  counts?: {
    tasks: number;
    completedTasks: number;
    dsaProblems: number;
    syllabusTopics: number;
    studySessions: number;
    notes: number;
    jobApplications: number;
    revisions: number;
    mockInterviews: number;
  };
  payload?: BackupPayload;
}

export const backupService = {
  async createBackupPayload(): Promise<BackupPayload> {
    const exportedAt = new Date().toISOString();
    const [
      settings,
      roadmapDays,
      tasks,
      routineCompletions,
      dsaTopics,
      dsaProblems,
      syllabusTopics,
      revisions,
      projects,
      projectTasks,
      studySessions,
      activeTimer,
      notes,
      resources,
      interviewQuestions,
      machineCoding,
      mockInterviews,
      readinessChecklist,
      jobApplications,
      habits,
      habitLogs,
    ] = await Promise.all([
      db.settings.toArray(),
      db.roadmapDays.toArray(),
      db.tasks.toArray(),
      db.routineCompletions.toArray(),
      db.dsaTopics.toArray(),
      db.dsaProblems.toArray(),
      db.syllabusTopics.toArray(),
      db.revisions.toArray(),
      db.projects.toArray(),
      db.projectTasks.toArray(),
      db.studySessions.toArray(),
      db.activeTimer.toArray(),
      db.notes.toArray(),
      db.resources.toArray(),
      db.interviewQuestions.toArray(),
      db.machineCoding.toArray(),
      db.mockInterviews.toArray(),
      db.readinessChecklist.toArray(),
      db.jobApplications.toArray(),
      db.habits.toArray(),
      db.habitLogs.toArray(),
    ]);

    return {
      app: 'DevSprint',
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt,
      data: {
        settings,
        roadmapDays,
        tasks,
        routineCompletions,
        dsaTopics,
        dsaProblems,
        syllabusTopics,
        revisions,
        projects,
        projectTasks,
        studySessions,
        activeTimer,
        notes,
        resources,
        interviewQuestions,
        machineCoding,
        mockInterviews,
        readinessChecklist,
        jobApplications,
        habits,
        habitLogs,
      },
    };
  },

  async exportBackupFile(): Promise<string> {
    const payload = await this.createBackupPayload();
    const dateStamp = payload.exportedAt.slice(0, 10);
    downloadFile(
      JSON.stringify(payload, null, 2),
      `devsprint-backup-${dateStamp}.json`,
      'application/json'
    );
    await db.settings.update('default', {
      lastBackupAt: payload.exportedAt,
      updatedAt: payload.exportedAt,
    });
    return payload.exportedAt;
  },

  validateAndPreview(rawJson: string): BackupPreview {
    try {
      const parsed = JSON.parse(rawJson);
      const res = backupSchema.safeParse(parsed);
      if (!res.success) {
        return {
          valid: false,
          error: 'Invalid DevSprint backup structure: ' + res.error.issues[0]?.message,
        };
      }
      const d = res.data.data;
      return {
        valid: true,
        schemaVersion: res.data.schemaVersion,
        exportedAt: res.data.exportedAt,
        counts: {
          tasks: d.tasks.length,
          completedTasks: d.tasks.filter((t) => t?.status === 'completed').length,
          dsaProblems: d.dsaProblems.length,
          syllabusTopics: d.syllabusTopics.filter((s) => s?.completed).length,
          studySessions: d.studySessions.length,
          notes: d.notes.length,
          jobApplications: d.jobApplications.length,
          revisions: d.revisions.length,
          mockInterviews: d.mockInterviews.length,
        },
        payload: res.data as BackupPayload,
      };
    } catch (err) {
      return {
        valid: false,
        error: err instanceof Error ? err.message : 'Unable to parse JSON backup file',
      };
    }
  },

  async importBackup(payload: BackupPayload, mode: 'merge' | 'replace'): Promise<void> {
    const d = payload.data;
    const allTables = [
      db.settings,
      db.roadmapDays,
      db.tasks,
      db.routineCompletions,
      db.dsaTopics,
      db.dsaProblems,
      db.syllabusTopics,
      db.revisions,
      db.projects,
      db.projectTasks,
      db.studySessions,
      db.activeTimer,
      db.notes,
      db.resources,
      db.interviewQuestions,
      db.machineCoding,
      db.mockInterviews,
      db.readinessChecklist,
      db.jobApplications,
      db.habits,
      db.habitLogs,
    ];

    await withMutationTrackingSuppressed(async () => {
      await db.transaction('rw', allTables, async () => {
        if (mode === 'replace') {
          await Promise.all(allTables.map((t) => t.clear()));
        }

        if (d.settings.length) await db.settings.bulkPut(d.settings);
        if (d.roadmapDays.length) await db.roadmapDays.bulkPut(d.roadmapDays);
        if (d.tasks.length) await db.tasks.bulkPut(d.tasks);
        if (d.routineCompletions.length) await db.routineCompletions.bulkPut(d.routineCompletions);
        if (d.dsaTopics.length) await db.dsaTopics.bulkPut(d.dsaTopics);
        if (d.dsaProblems.length) await db.dsaProblems.bulkPut(d.dsaProblems);
        if (d.syllabusTopics.length) await db.syllabusTopics.bulkPut(d.syllabusTopics);
        if (d.revisions.length) await db.revisions.bulkPut(d.revisions);
        if (d.projects.length) await db.projects.bulkPut(d.projects);
        if (d.projectTasks.length) await db.projectTasks.bulkPut(d.projectTasks);
        if (d.studySessions.length) await db.studySessions.bulkPut(d.studySessions);
        if (d.activeTimer?.length) {
          if (mode === 'replace') {
            await db.activeTimer.bulkPut(d.activeTimer);
          } else {
            for (const incoming of d.activeTimer) {
              if (!incoming?.id) continue;
              const existing = await db.activeTimer.get(incoming.id);
              if (!existing) {
                await db.activeTimer.put(incoming);
                continue;
              }
              const incomingMs = incoming.updatedAt ? Date.parse(incoming.updatedAt) : NaN;
              const existingMs = existing.updatedAt ? Date.parse(existing.updatedAt) : NaN;
              if (
                !Number.isNaN(existingMs) &&
                (Number.isNaN(incomingMs) || incomingMs <= existingMs)
              ) {
                continue;
              }
              await db.activeTimer.put(incoming);
            }
          }
        }
        if (d.notes.length) await db.notes.bulkPut(d.notes);
        if (d.resources.length) await db.resources.bulkPut(d.resources);
        if (d.interviewQuestions.length) await db.interviewQuestions.bulkPut(d.interviewQuestions);
        if (d.machineCoding.length) await db.machineCoding.bulkPut(d.machineCoding);
        if (d.mockInterviews.length) await db.mockInterviews.bulkPut(d.mockInterviews);
        if (d.readinessChecklist.length) await db.readinessChecklist.bulkPut(d.readinessChecklist);
        if (d.jobApplications.length) await db.jobApplications.bulkPut(d.jobApplications);
        if (d.habits?.length) await db.habits.bulkPut(d.habits);
        if (d.habitLogs?.length) await db.habitLogs.bulkPut(d.habitLogs);
      });
    });

    await ensureDatabaseSeeded();
  },

  async resetAllData(): Promise<void> {
    const allTables = [
      db.settings,
      db.roadmapDays,
      db.tasks,
      db.routineCompletions,
      db.dsaTopics,
      db.dsaProblems,
      db.syllabusTopics,
      db.revisions,
      db.projects,
      db.projectTasks,
      db.studySessions,
      db.activeTimer,
      db.notes,
      db.resources,
      db.interviewQuestions,
      db.machineCoding,
      db.mockInterviews,
      db.readinessChecklist,
      db.jobApplications,
      db.habits,
      db.habitLogs,
    ];
    await withMutationTrackingSuppressed(async () => {
      await db.transaction('rw', allTables, async () => {
        await Promise.all(allTables.map((t) => t.clear()));
      });
    });
    await ensureDatabaseSeeded();
  },
};
