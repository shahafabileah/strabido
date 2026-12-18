import { describe, expect, it } from 'vitest';
import { Timestamp } from 'firebase/firestore';
import { generateKeyBetween } from 'fractional-indexing';
import { planPlacement, toTask } from './tasks';
import { sortOrdered } from './order';

const at = (ms: number) => Timestamp.fromMillis(ms);

describe('tasks added from outside the app', () => {
  it('fills in every field the voice shortcut leaves out', () => {
    const t = toTask('v1', { title: 'milk', completed: false, createdAt: at(1000), createdBy: 'a@b.c' });
    expect(t).toMatchObject({
      id: 'v1',
      title: 'milk',
      notes: null,
      createdBy: 'a@b.c',
      sortKey: '',
      completed: false,
      completedAt: null,
      dueDate: null,
      recurrence: null,
      seriesId: null,
      nextTaskId: null,
    });
    expect(t.updatedAt.toMillis()).toBe(1000); // so it counts as untouched
    expect(t.subtasks).toBeUndefined();
  });

  it('leaves complete tasks alone', () => {
    const data = {
      title: 'x', notes: 'n', createdAt: at(1), createdBy: 'a', updatedAt: at(2), sortKey: 'a0',
      completed: false, completedAt: null, dueDate: '2026-12-18', recurrence: null, seriesId: null,
      nextTaskId: null, subtasks: [{ id: 's', text: 't', done: false }],
    };
    expect(toTask('t', data)).toEqual({ id: 't', ...data });
  });

  it('shows unplaced tasks above everything', () => {
    const a = toTask('a', { title: 'a', sortKey: generateKeyBetween(null, null), createdAt: at(1) });
    const v = toTask('v', { title: 'v', createdAt: at(2) });
    expect(sortOrdered([a, v]).map((t) => t.id)).toEqual(['v', 'a']);
  });

  it('places new tasks at the top, newest first, without touching the rest', () => {
    const k0 = generateKeyBetween(null, null);
    const k1 = generateKeyBetween(k0, null);
    const tasks = [
      toTask('a', { title: 'a', sortKey: k0, createdAt: at(1) }),
      toTask('b', { title: 'b', sortKey: k1, createdAt: at(2) }),
      toTask('old', { title: 'old', createdAt: at(10) }),
      toTask('new', { title: 'new', createdAt: at(20) }),
    ];
    const plan = planPlacement(tasks);
    expect(plan.map((p) => p.id)).toEqual(['new', 'old']);
    const keyed = tasks.map((t) => ({ ...t, sortKey: plan.find((p) => p.id === t.id)?.sortKey ?? t.sortKey }));
    expect(sortOrdered(keyed).map((t) => t.id)).toEqual(['new', 'old', 'a', 'b']);
  });

  it('does nothing when every task has a place', () => {
    expect(planPlacement([toTask('a', { title: 'a', sortKey: 'a0', createdAt: at(1) })])).toEqual([]);
  });

  it('re-keys the whole list if the existing keys are broken', () => {
    const tasks = [
      toTask('bad', { title: 'bad', sortKey: 'not a key', createdAt: at(1) }),
      toTask('v', { title: 'v', createdAt: at(2) }),
    ];
    const plan = planPlacement(tasks);
    expect(plan.map((p) => p.id)).toEqual(['v', 'bad']);
    expect(plan[0].sortKey < plan[1].sortKey).toBe(true);
  });
});
