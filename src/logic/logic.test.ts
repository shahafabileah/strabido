import { describe, expect, it } from 'vitest';
import { addMonths, dueStatus, formatDue, nextDueDate } from './dates';
import { findLinks, hasTextBesidesLinks, linkLabel, splitLinks } from './links';
import { keyAtEdge, planMove, sortOrdered, freshKeys } from './order';
import {
  addSubtask,
  editSubtask,
  moveSubtask,
  removeSubtask,
  resetSubtasks,
  subtaskProgress,
  toggleSubtask,
} from './subtasks';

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

describe('subtasks', () => {
  const mk = (...texts: string[]) => texts.map((text, i) => ({ id: `s${i}`, text, done: false }));
  const ids = (list: { id: string }[]) => list.map((s) => s.id);

  it('adds at the bottom, trimmed, and ignores blank text', () => {
    const list = mk('a');
    expect(addSubtask(list, 'x', '  b ')).toEqual([...list, { id: 'x', text: 'b', done: false }]);
    expect(addSubtask(list, 'x', '   ')).toBe(list);
  });
  it('edits text, keeping the old text when cleared or unchanged', () => {
    const list = mk('a', 'b');
    expect(editSubtask(list, 's1', ' c ')[1].text).toBe('c');
    expect(editSubtask(list, 's1', '  ')).toBe(list);
    expect(editSubtask(list, 's1', 'b')).toBe(list);
    expect(editSubtask(list, 'nope', 'z')).toBe(list);
  });
  it('toggles and removes', () => {
    const list = mk('a', 'b');
    expect(toggleSubtask(list, 's0')[0].done).toBe(true);
    expect(toggleSubtask(toggleSubtask(list, 's0'), 's0')[0].done).toBe(false);
    expect(ids(removeSubtask(list, 's0'))).toEqual(['s1']);
  });
  it('moves up and down', () => {
    const list = mk('a', 'b', 'c', 'd');
    expect(ids(moveSubtask(list, 3, 0))).toEqual(['s3', 's0', 's1', 's2']);
    expect(ids(moveSubtask(list, 0, 2))).toEqual(['s1', 's2', 's0', 's3']);
    expect(ids(moveSubtask(list, 1, 99))).toEqual(['s0', 's2', 's3', 's1']);
    expect(moveSubtask(list, 1, 1)).toBe(list);
  });
  it('resets for the next occurrence and reports progress', () => {
    const list = toggleSubtask(mk('a', 'b', 'c'), 's1');
    expect(subtaskProgress(list)).toBe('1 of 3');
    expect(resetSubtasks(list).every((s) => !s.done)).toBe(true);
    expect(subtaskProgress([])).toBeNull();
    expect(subtaskProgress(undefined)).toBeNull();
  });
});

describe('links in notes', () => {
  it('finds a bare link', () => {
    const url = 'https://wsvincent.com/why-is-1m-tokens-the-new-ceiling/?utm_source=tldrnewsletter';
    expect(splitLinks(url)).toEqual([{ text: url, url }]);
    expect(hasTextBesidesLinks(url)).toBe(false);
    expect(hasTextBesidesLinks(`  ${url}\n`)).toBe(false);
  });
  it('splits text and links, and joins back to the original', () => {
    const notes = 'Read this: https://a.com/x and http://b.org.\nThen https://c.io';
    expect(findLinks(notes)).toEqual(['https://a.com/x', 'http://b.org', 'https://c.io']);
    expect(splitLinks(notes).map((p) => p.text).join('')).toBe(notes);
    expect(hasTextBesidesLinks(notes)).toBe(true);
  });
  it('leaves trailing punctuation out of the link', () => {
    expect(findLinks('see https://a.com/x, then https://b.com/y!')).toEqual(['https://a.com/x', 'https://b.com/y']);
    expect(findLinks('(see https://a.com/x)')).toEqual(['https://a.com/x']);
    expect(findLinks('"https://a.com/x"')).toEqual(['https://a.com/x']);
  });
  it('keeps brackets that belong to the link', () => {
    expect(findLinks('https://en.wikipedia.org/wiki/Foo_(bar)')).toEqual(['https://en.wikipedia.org/wiki/Foo_(bar)']);
    expect(findLinks('(https://en.wikipedia.org/wiki/Foo_(bar))')).toEqual(['https://en.wikipedia.org/wiki/Foo_(bar)']);
  });
  it('only links http and https', () => {
    expect(findLinks('javascript:alert(1) ftp://a.com www.a.com mailto:x@y.com')).toEqual([]);
    expect(findLinks('https://')).toEqual([]);
    expect(splitLinks('just text')).toEqual([{ text: 'just text' }]);
    expect(splitLinks('')).toEqual([]);
  });
  it('labels a link by its site', () => {
    expect(linkLabel('https://www.vercel.com/blog/ai')).toBe('vercel.com');
    expect(linkLabel('http://sub.example.org:8080/a')).toBe('sub.example.org');
  });
});
