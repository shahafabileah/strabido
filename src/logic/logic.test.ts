import { describe, expect, it } from 'vitest';
import { addMonths, dueStatus, formatDue, nextDueDate } from './dates';
import { keyAtEdge, planMove, sortOrdered, freshKeys } from './order';

describe('recurrence', () => {
  it('monthly keeps the anchor day across short months', () => {
    const rec = { freq: 'monthly' as const, interval: 1, anchorDay: 31 };
    expect(nextDueDate('2026-01-31', rec)).toBe('2026-02-28');
    expect(nextDueDate('2026-02-28', rec)).toBe('2026-03-31');
    expect(nextDueDate('2028-01-31', rec)).toBe('2028-02-29');
  });
  it('monthly crosses year end', () => {
    expect(nextDueDate('2026-12-01', { freq: 'monthly', interval: 1, anchorDay: 1 })).toBe('2027-01-01');
    expect(addMonths('2026-11-15', 3)).toBe('2027-02-15');
  });
  it('daily, weekly, every N', () => {
    expect(nextDueDate('2026-12-31', { freq: 'daily', interval: 1 })).toBe('2027-01-01');
    expect(nextDueDate('2026-03-07', { freq: 'weekly', interval: 2 })).toBe('2026-03-21');
  });
  it('weekdays skips the weekend', () => {
    expect(nextDueDate('2026-12-04', { freq: 'weekdays', interval: 1 })).toBe('2026-12-07'); // Fri -> Mon
    expect(nextDueDate('2026-12-07', { freq: 'weekdays', interval: 1 })).toBe('2026-12-08');
  });
  it('yearly handles Feb 29', () => {
    expect(nextDueDate('2028-02-29', { freq: 'yearly', interval: 1, anchorDay: 29 })).toBe('2029-02-28');
  });
  it('DST weekends do not shift dates', () => {
    expect(nextDueDate('2026-03-07', { freq: 'daily', interval: 1 })).toBe('2026-03-08');
    expect(nextDueDate('2026-03-08', { freq: 'daily', interval: 1 })).toBe('2026-03-09');
    expect(nextDueDate('2026-10-31', { freq: 'daily', interval: 1 })).toBe('2026-11-01');
  });
});

describe('due display', () => {
  it('status colors', () => {
    expect(dueStatus('2026-12-03', '2026-12-04')).toBe('overdue');
    expect(dueStatus('2026-12-04', '2026-12-04')).toBe('today');
    expect(dueStatus('2026-12-05', '2026-12-04')).toBe('future');
  });
  it('labels', () => {
    expect(formatDue('2026-12-04', '2026-12-04')).toBe('Today');
    expect(formatDue('2026-12-05', '2026-12-04')).toBe('Tomorrow');
    expect(formatDue('2026-12-03', '2026-12-04')).toBe('Yesterday');
    expect(formatDue('2026-12-08', '2026-12-04')).toBe('Tue, Dec 8');
    expect(formatDue('2027-01-08', '2026-12-04')).toBe('Fri, Jan 8, 2027');
  });
});

describe('ordering', () => {
  const mk = (keys: string[]) => keys.map((k, i) => ({ id: `t${i}`, sortKey: k }));
  it('moves an item with a single new key', () => {
    const items = mk(freshKeys(4)); // a0 a1 a2 a3
    const r = planMove(items, 3, 0)!;
    expect(r.kind).toBe('single');
    if (r.kind !== 'single') return;
    const after = sortOrdered(items.map((t) => (t.id === r.id ? { ...t, sortKey: r.sortKey } : t)));
    expect(after.map((t) => t.id)).toEqual(['t3', 't0', 't1', 't2']);
  });
  it('moves down correctly', () => {
    const items = mk(freshKeys(4));
    const r = planMove(items, 0, 2)!;
    if (r.kind !== 'single') throw new Error('expected single');
    const after = sortOrdered(items.map((t) => (t.id === r.id ? { ...t, sortKey: r.sortKey } : t)));
    expect(after.map((t) => t.id)).toEqual(['t1', 't2', 't0', 't3']);
  });
  it('rebalances when neighbours share a key', () => {
    const items = sortOrdered(mk(['a0', 'a1', 'a1', 'a2']));
    const r = planMove(items, 0, 1)!; // drop between the two a1s
    expect(r.kind).toBe('rebalance');
    if (r.kind !== 'rebalance') return;
    expect(r.keys.map((k) => k.id)).toEqual(['t1', 't0', 't2', 't3']);
    const keys = r.keys.map((k) => k.sortKey);
    expect([...keys].sort()).toEqual(keys);
    expect(new Set(keys).size).toBe(4);
  });
  it('edge keys', () => {
    const items = mk(freshKeys(2));
    expect(keyAtEdge(items, true)! < items[0].sortKey).toBe(true);
    expect(keyAtEdge(items, false)! > items[1].sortKey).toBe(true);
    expect(keyAtEdge([], true)).toBeTruthy();
  });
  it('ties break by id deterministically', () => {
    const a = sortOrdered([{ id: 'b', sortKey: 'a0' }, { id: 'a', sortKey: 'a0' }]);
    expect(a.map((x) => x.id)).toEqual(['a', 'b']);
  });
});
