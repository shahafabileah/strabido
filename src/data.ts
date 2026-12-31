import {
  Timestamp,
  collection,
  doc,
  setDoc,
  updateDoc,
  writeBatch,
  arrayUnion,
  arrayRemove,
  getDocs,
  query,
  limit,
} from 'firebase/firestore';
import { db } from './firebase';
import type { Recurrence, Subtask, Task, TodoList } from './types';
import { freshKeys, keyAtEdge, planMove, sortOrdered } from './logic/order';
import { nextDueDate, todayISO } from './logic/dates';
import { resetSubtasks } from './logic/subtasks';
import { planPlacement } from './logic/tasks';

// ---------------------------------------------------------------------------
// Writes apply to the local cache immediately (the UI updates at once), but the
// returned promise only settles when the server confirms, which never happens
// while offline. So we never await writes in the UI: `fire` sends them off and
// reports real failures (e.g. permission denied) to the error listener.
// ---------------------------------------------------------------------------

type ErrorListener = (message: string) => void;
let errorListener: ErrorListener = (m) => console.error(m);
export function onWriteError(fn: ErrorListener) {
  errorListener = fn;
}
export function fire(p: Promise<unknown>, explain?: (e: unknown) => string | undefined) {
  p.catch((e: unknown) => {
    console.error(e);
    errorListener(explain?.(e) ?? (e instanceof Error ? e.message : String(e)));
  });
}

export const listsCol = () => collection(db, 'lists');
export const listDoc = (listId: string) => doc(db, 'lists', listId);
export const tasksCol = (listId: string) => collection(db, 'lists', listId, 'tasks');
export const taskDoc = (listId: string, taskId: string) => doc(db, 'lists', listId, 'tasks', taskId);
export const userDoc = (uid: string) => doc(db, 'users', uid);

export const newId = () => doc(collection(db, '_ids')).id;
const now = () => Timestamp.now();
export const normEmail = (e: string) => e.trim().toLowerCase();

// ----- Users -----------------------------------------------------------------

export function ensureUserDoc(uid: string, email: string) {
  fire(setDoc(userDoc(uid), { email: normEmail(email) }, { merge: true }));
}

export function setListOrder(uid: string, listOrder: string[]) {
  fire(setDoc(userDoc(uid), { listOrder }, { merge: true }));
}

// ----- Lists -----------------------------------------------------------------

export function createList(name: string, ownerEmail: string): string {
  const id = newId();
  const email = normEmail(ownerEmail);
  fire(
    setDoc(listDoc(id), {
      name: name.trim() || 'Untitled list',
      ownerEmail: email,
      memberEmails: [email],
      createdAt: now(),
    }),
  );
  return id;
}

export function updateList(listId: string, patch: Partial<Pick<TodoList, 'name'>>) {
  fire(updateDoc(listDoc(listId), patch));
}

export function addMember(listId: string, email: string) {
  fire(updateDoc(listDoc(listId), { memberEmails: arrayUnion(normEmail(email)) }));
}

export function removeMember(listId: string, email: string) {
  fire(updateDoc(listDoc(listId), { memberEmails: arrayRemove(normEmail(email)) }));
}

/** Deletes every task (in chunks), then the list itself. Needs a connection. */
export async function deleteList(listId: string) {
  for (;;) {
    const snap = await getDocs(query(tasksCol(listId), limit(400)));
    if (snap.empty) break;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  }
  const batch = writeBatch(db);
  batch.delete(listDoc(listId));
  await batch.commit();
}

// ----- Tasks -----------------------------------------------------------------

/** Re-key all active tasks in their current order (repairs broken keys). */
function rebalance(listId: string, sortedActive: Task[]): string[] {
  const keys = freshKeys(sortedActive.length + 1);
  const batch = writeBatch(db);
  sortedActive.forEach((t, i) => batch.update(taskDoc(listId, t.id), { sortKey: keys[i + 1] }));
  fire(batch.commit());
  return keys;
}

/** New tasks always go at the top, like Microsoft To Do. */
export function addTask(listId: string, title: string, createdBy: string, activeTasks: Task[]) {
  const sorted = sortOrdered(activeTasks);
  const sortKey = keyAtEdge(sorted, true) ?? rebalance(listId, sorted)[0];
  const t = now();
  const id = newId();
  fire(
    setDoc(taskDoc(listId, id), {
      title: title.trim(),
      notes: null,
      createdAt: t,
      createdBy: normEmail(createdBy),
      updatedAt: t,
      sortKey,
      completed: false,
      completedAt: null,
      dueDate: null,
      recurrence: null,
      seriesId: null,
      nextTaskId: null,
    } satisfies Omit<Task, 'id'>),
  );
}

/**
 * Give tasks added from outside the app (no sortKey yet) a real place at the top of
 * the list. See src/logic/tasks.ts. Returns the ids it wrote keys for.
 */
export function placeNewTasks(listId: string, activeTasks: Task[]): string[] {
  const plan = planPlacement(activeTasks);
  if (plan.length === 0) return [];
  const batch = writeBatch(db);
  plan.forEach((k) => batch.update(taskDoc(listId, k.id), { sortKey: k.sortKey }));
  fire(batch.commit());
  return plan.map((k) => k.id);
}

export type TaskPatch = Partial<Pick<Task, 'title' | 'notes' | 'dueDate' | 'recurrence' | 'seriesId' | 'subtasks'>>;

export function updateTask(listId: string, taskId: string, patch: TaskPatch) {
  fire(updateDoc(taskDoc(listId, taskId), { ...patch, updatedAt: now() }));
}

export function setRecurrence(listId: string, task: Task, rec: Recurrence | null) {
  const patch: TaskPatch = { recurrence: rec };
  if (rec) {
    if (!task.dueDate) patch.dueDate = todayISO();
    if (!task.seriesId) patch.seriesId = newId();
    if (rec.freq === 'monthly' || rec.freq === 'yearly') {
      const due = patch.dueDate ?? task.dueDate!;
      rec.anchorDay = Number(due.slice(8, 10));
    } else {
      delete rec.anchorDay;
    }
  }
  updateTask(listId, task.id, patch);
}

/** Change the due date, keeping a monthly/yearly series anchored to the new day. */
export function setDueDate(listId: string, task: Task, due: string | null) {
  const patch: TaskPatch = { dueDate: due };
  if (task.recurrence) {
    if (!due) {
      patch.recurrence = null; // a repeating task needs a due date to repeat from
    } else if (task.recurrence.freq === 'monthly' || task.recurrence.freq === 'yearly') {
      patch.recurrence = { ...task.recurrence, anchorDay: Number(due.slice(8, 10)) };
    }
  }
  updateTask(listId, task.id, patch);
}

/** Writes the whole subtask array (last write wins if two people edit at once). */
export function setSubtasks(listId: string, taskId: string, subtasks: Subtask[]) {
  updateTask(listId, taskId, { subtasks });
}

export function deleteTask(listId: string, taskId: string) {
  const batch = writeBatch(db);
  batch.delete(taskDoc(listId, taskId));
  fire(batch.commit());
}

export function moveTask(listId: string, sortedActive: Task[], from: number, to: number) {
  const plan = planMove(sortedActive, from, to);
  if (!plan) return;
  const t = now();
  if (plan.kind === 'single') {
    fire(updateDoc(taskDoc(listId, plan.id), { sortKey: plan.sortKey, updatedAt: t }));
  } else {
    const batch = writeBatch(db);
    plan.keys.forEach((k) => batch.update(taskDoc(listId, k.id), { sortKey: k.sortKey }));
    fire(batch.commit());
  }
}

/**
 * Check off a task. For a repeating task, this also creates the next occurrence in
 * the same spot in the list (with its subtasks unchecked), and remembers its id so
 * undo can remove it cleanly.
 */
export function completeTask(listId: string, task: Task) {
  const t = now();
  const batch = writeBatch(db);
  let nextTaskId: string | null = null;

  if (task.recurrence) {
    nextTaskId = newId();
    const base = task.dueDate ?? todayISO();
    batch.set(taskDoc(listId, nextTaskId), {
      title: task.title,
      notes: task.notes,
      createdAt: t,
      createdBy: task.createdBy,
      updatedAt: t,
      sortKey: task.sortKey, // takes over the completed task's slot
      completed: false,
      completedAt: null,
      dueDate: nextDueDate(base, task.recurrence),
      recurrence: task.recurrence,
      seriesId: task.seriesId ?? task.id,
      nextTaskId: null,
      subtasks: resetSubtasks(task.subtasks ?? []),
    } satisfies Omit<Task, 'id'>);
  }

  batch.update(taskDoc(listId, task.id), {
    completed: true,
    completedAt: t,
    nextTaskId,
    updatedAt: t,
  });
  // If this device was showing an out-of-date copy and the task had already been
  // checked off elsewhere, the security rules refuse this (see firestore.rules), so
  // no second next occurrence gets created. Say so plainly.
  fire(batch.commit(), (e) =>
    nextTaskId && (e as { code?: string }).code === 'permission-denied'
      ? `"${task.title}" was already checked off on another device, so it wasn't checked off again.`
      : undefined,
  );
}

/** Whether a spawned occurrence is still exactly as it was created. */
export function isUntouched(task: Task): boolean {
  return task.updatedAt.toMillis() === task.createdAt.toMillis();
}

/**
 * Un-check a task. If it had spawned a next occurrence, that occurrence is removed
 * too (when `removeNext` is true), so you don't end up with two months of rent.
 */
export function uncompleteTask(listId: string, task: Task, removeNextId: string | null) {
  const batch = writeBatch(db);
  if (removeNextId) batch.delete(taskDoc(listId, removeNextId));
  batch.update(taskDoc(listId, task.id), {
    completed: false,
    completedAt: null,
    nextTaskId: null,
    updatedAt: now(),
  });
  fire(batch.commit());
}
