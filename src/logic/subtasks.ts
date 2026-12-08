import type { Subtask } from '../types';

// Subtasks live as one array on their task, and the array order is the display
// order. Every change writes the whole array back, so these helpers return a new
// array, or the same one when nothing changed (so the caller can skip the write).

/** New subtasks go at the bottom, like Microsoft To Do. */
export function addSubtask(list: Subtask[], id: string, text: string): Subtask[] {
  const t = text.trim();
  if (!t) return list;
  return [...list, { id, text: t, done: false }];
}

/** Clearing the text keeps the old text; deleting is a separate action. */
export function editSubtask(list: Subtask[], id: string, text: string): Subtask[] {
  const t = text.trim();
  const cur = list.find((s) => s.id === id);
  if (!cur || !t || t === cur.text) return list;
  return list.map((s) => (s.id === id ? { ...s, text: t } : s));
}

export function toggleSubtask(list: Subtask[], id: string): Subtask[] {
  return list.map((s) => (s.id === id ? { ...s, done: !s.done } : s));
}

export function removeSubtask(list: Subtask[], id: string): Subtask[] {
  return list.filter((s) => s.id !== id);
}

export function moveSubtask(list: Subtask[], from: number, to: number): Subtask[] {
  if (from === to || from < 0 || from >= list.length) return list;
  const rest = list.filter((_, i) => i !== from);
  const at = Math.max(0, Math.min(to, rest.length));
  return [...rest.slice(0, at), list[from], ...rest.slice(at)];
}

/** For the next occurrence of a repeating task: same subtasks, none done. */
export function resetSubtasks(list: Subtask[]): Subtask[] {
  return list.map((s) => ({ ...s, done: false }));
}

/** "2 of 5" for the task row, or null when there are no subtasks. */
export function subtaskProgress(list: Subtask[] | undefined): string | null {
  if (!list?.length) return null;
  return `${list.filter((s) => s.done).length} of ${list.length}`;
}
