import { Timestamp } from 'firebase/firestore';
import { generateNKeysBetween } from 'fractional-indexing';
import type { Task } from '../types';
import { freshKeys, sortOrdered } from './order';

// ---------------------------------------------------------------------------
// Tasks added from outside the app.
//
// The iPhone voice shortcut writes tasks straight to Firestore through its REST API.
// It can't easily work out a sortKey (that needs the list's current keys and the
// fractional-indexing math), so outside writers only send:
//
//   { title, completed: false, createdAt, createdBy }
//
// When the app reads a task, toTask fills in every other field with its default.
// A task with no sortKey is "unplaced": it sorts above everything else (an empty
// key compares lowest), and the first app that sees it gives it a real key at the
// top of the list (planPlacement), so it behaves like any other task from then on.
// ---------------------------------------------------------------------------

const EPOCH = Timestamp.fromMillis(0);

/** A task document as stored, with defaults for any fields an outside writer left out. */
export function toTask(id: string, data: Record<string, unknown>): Task {
  const d = data as Partial<Task>;
  const createdAt = d.createdAt ?? d.updatedAt ?? EPOCH;
  return {
    ...d,
    id,
    title: typeof d.title === 'string' ? d.title : '',
    notes: d.notes ?? null,
    createdAt,
    createdBy: d.createdBy ?? '',
    updatedAt: d.updatedAt ?? createdAt,
    sortKey: typeof d.sortKey === 'string' ? d.sortKey : '',
    completed: d.completed ?? false,
    completedAt: d.completedAt ?? null,
    dueDate: d.dueDate ?? null,
    recurrence: d.recurrence ?? null,
    seriesId: d.seriesId ?? null,
    nextTaskId: d.nextTaskId ?? null,
  };
}

export const isUnplaced = (t: Task) => t.sortKey === '';

/**
 * New sortKeys for the unplaced tasks among `active`: all at the top, newest first,
 * like tasks added in the app. Empty when there's nothing to place. If the existing
 * keys are broken, re-keys the whole list instead (unplaced first, then the rest in
 * their current order).
 */
export function planPlacement(active: Task[]): { id: string; sortKey: string }[] {
  const unplaced = active
    .filter(isUnplaced)
    .sort((a, b) => b.createdAt.toMillis() - a.createdAt.toMillis() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (unplaced.length === 0) return [];
  const placed = sortOrdered(active.filter((t) => !isUnplaced(t)));
  try {
    const keys = generateNKeysBetween(null, placed[0]?.sortKey ?? null, unplaced.length);
    return unplaced.map((t, i) => ({ id: t.id, sortKey: keys[i] }));
  } catch {
    const all = [...unplaced, ...placed];
    const keys = freshKeys(all.length);
    return all.map((t, i) => ({ id: t.id, sortKey: keys[i] }));
  }
}
