import type { Timestamp } from 'firebase/firestore';

export type RecurrenceFreq = 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly';

export interface Recurrence {
  freq: RecurrenceFreq;
  /** Every N days/weeks/months/years. Ignored for 'weekdays'. */
  interval: number;
  /**
   * For monthly/yearly: the day of month the series is anchored to, so a task due
   * on the 31st goes Jan 31 → Feb 28 → Mar 31 rather than drifting to the 28th.
   */
  anchorDay?: number;
}

export interface TodoList {
  id: string;
  name: string;
  ownerEmail: string;
  memberEmails: string[];
  createdAt: Timestamp;
  /** Where new tasks go. Defaults to the top, like Microsoft To Do. */
  addToTop?: boolean;
  /** Show each task's creation date in the list (handy for journal-style lists). */
  showCreated?: boolean;
}

export interface Task {
  id: string;
  title: string;
  notes: string | null;
  createdAt: Timestamp;
  createdBy: string;
  updatedAt: Timestamp;
  sortKey: string;
  completed: boolean;
  completedAt: Timestamp | null;
  /** Plain local date "YYYY-MM-DD" (no time zone). */
  dueDate: string | null;
  recurrence: Recurrence | null;
  /** Shared by every instance of one repeating task. */
  seriesId: string | null;
  /** When a repeating task is checked off, the id of the instance it spawned. */
  nextTaskId: string | null;
  /** Original Microsoft To Do id, for imported tasks (makes re-imports idempotent). */
  importedFrom?: string;
}

export interface UserProfile {
  email: string;
  listOrder?: string[];
}
