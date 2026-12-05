import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing';

// Ordering uses "fractional index" strings: tasks are shown sorted by sortKey, and
// moving a task just gives it a new key between its new neighbours. One drag = one
// write, and every device sorts the same stored keys the same way.
//
// Keys are compared with plain code-unit comparison (not localeCompare), which is
// what fractional-indexing expects.

export interface Ordered {
  id: string;
  sortKey: string;
}

export function compareOrdered(a: Ordered, b: Ordered): number {
  if (a.sortKey < b.sortKey) return -1;
  if (a.sortKey > b.sortKey) return 1;
  // Tie-break on id so even duplicate keys sort identically on every device.
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function sortOrdered<T extends Ordered>(items: T[]): T[] {
  return [...items].sort(compareOrdered);
}

function between(a: string | null, b: string | null): string | null {
  try {
    return generateKeyBetween(a, b);
  } catch {
    return null; // duplicate/invalid neighbours: caller must rebalance
  }
}

/** Fresh, evenly spaced keys for `n` items. */
export function freshKeys(n: number): string[] {
  return generateNKeysBetween(null, null, n);
}

/** Key for a new item at the top or bottom of an already-sorted list. */
export function keyAtEdge(sorted: Ordered[], top: boolean): string | null {
  if (sorted.length === 0) return between(null, null);
  return top ? between(null, sorted[0].sortKey) : between(sorted[sorted.length - 1].sortKey, null);
}

export type MoveResult =
  | { kind: 'single'; id: string; sortKey: string }
  | { kind: 'rebalance'; keys: { id: string; sortKey: string }[] };

/**
 * Move the item at `from` to position `to` in a sorted list.
 * Normally yields one new key; if neighbouring keys are broken (duplicates from
 * concurrent edits, or bad imported data) it re-keys the whole list instead.
 */
export function planMove(sorted: Ordered[], from: number, to: number): MoveResult | null {
  if (from === to || from < 0 || from >= sorted.length) return null;
  const moving = sorted[from];
  const rest = sorted.filter((_, i) => i !== from);
  const clamped = Math.max(0, Math.min(to, rest.length));
  const prev = rest[clamped - 1]?.sortKey ?? null;
  const next = rest[clamped]?.sortKey ?? null;
  const key = between(prev, next);
  if (key !== null) return { kind: 'single', id: moving.id, sortKey: key };

  const reordered = [...rest.slice(0, clamped), moving, ...rest.slice(clamped)];
  const keys = freshKeys(reordered.length);
  return { kind: 'rebalance', keys: reordered.map((t, i) => ({ id: t.id, sortKey: keys[i] })) };
}
