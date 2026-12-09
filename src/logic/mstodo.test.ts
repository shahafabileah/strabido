import { describe, expect, it } from 'vitest';
import { graphDueDate, importOrder, mapRecurrence, mapTask, noteText, type GraphTask } from './mstodo';

const now = new Date('2026-12-08T20:00:00Z');
let n = 0;
const opts = { newId: () => `s${++n}`, now };

describe('graphDueDate', () => {
  const utc = (dateTime: string) => ({ dateTime, timeZone: 'UTC' });

  it('reads the dates in your To Do data as To Do shows them', () => {
    // Set in the app (midnight Pacific): Tree bonds, Thu Dec 10; monthly rent, Jan 1.
    expect(graphDueDate(utc('2026-12-10T08:00:00.0000000'))).toBe('2026-12-10');
    expect(graphDueDate(utc('2027-01-01T08:00:00.0000000'))).toBe('2027-01-01');
    // Moved forward by To Do's repeat (midnight at UTC+13): rent shown Jan 1,
    // "Work out" checked off Dec 8 and shown as due Tomorrow.
    expect(graphDueDate(utc('2026-12-31T11:00:00.0000000'))).toBe('2027-01-01');
    expect(graphDueDate(utc('2026-12-08T11:00:00.0000000'))).toBe('2026-12-09');
  });

  it('works for midnight in any zone from UTC-10 to UTC+13', () => {
    expect(graphDueDate(utc('2027-01-01T10:00:00'))).toBe('2027-01-01'); // Hawaii
    expect(graphDueDate(utc('2027-07-01T07:00:00'))).toBe('2027-07-01'); // Pacific Daylight
    expect(graphDueDate(utc('2027-01-01T05:00:00'))).toBe('2027-01-01'); // New York
    expect(graphDueDate(utc('2027-01-01T00:00:00'))).toBe('2027-01-01'); // UTC
    expect(graphDueDate(utc('2026-12-31T23:00:00'))).toBe('2027-01-01'); // Berlin
    expect(graphDueDate(utc('2026-12-31T15:00:00'))).toBe('2027-01-01'); // Tokyo
    expect(graphDueDate(utc('2026-12-31T11:00:00'))).toBe('2027-01-01'); // Auckland, summer
  });

  it('takes the date part when the time is already in a named zone', () => {
    expect(graphDueDate({ dateTime: '2026-12-10T00:00:00.0000000', timeZone: 'Pacific Standard Time' })).toBe(
      '2026-12-10',
    );
  });
});

describe('noteText', () => {
  it('keeps plain text, trimmed', () => {
    expect(noteText({ content: '  line 1\r\nline 2  ', contentType: 'text' })).toBe('line 1\nline 2');
  });
  it('strips HTML', () => {
    expect(noteText({ content: '<p>Hi &amp; bye</p><p>2&nbsp;&lt;3 &#127873;</p>', contentType: 'html' })).toBe(
      'Hi & bye\n2 <3 🎁',
    );
  });
  it('empty → null', () => {
    expect(noteText({ content: '', contentType: 'text' })).toBeNull();
    expect(noteText(undefined)).toBeNull();
  });
});

describe('mapRecurrence', () => {
  const due = '2026-12-10';
  it('maps simple repeats directly', () => {
    expect(mapRecurrence({ type: 'daily', interval: 2 }, due)).toEqual({ recurrence: { freq: 'daily', interval: 2 } });
    expect(mapRecurrence({ type: 'weekly', interval: 1, daysOfWeek: ['thursday'] }, due)).toEqual({
      recurrence: { freq: 'weekly', interval: 1 },
    });
    expect(mapRecurrence({ type: 'absoluteMonthly', interval: 1, dayOfMonth: 31 }, '2026-11-30')).toEqual({
      recurrence: { freq: 'monthly', interval: 1, anchorDay: 31 },
    });
    expect(mapRecurrence({ type: 'absoluteYearly', interval: 1, dayOfMonth: 10, month: 12 }, due)).toEqual({
      recurrence: { freq: 'yearly', interval: 1, anchorDay: 10 },
    });
  });

  it('Mon–Fri weekly is weekdays', () => {
    const days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];
    expect(mapRecurrence({ type: 'weekly', interval: 1, daysOfWeek: days }, due).recurrence).toEqual({
      freq: 'weekdays',
      interval: 1,
    });
  });

  it('approximates patterns Strabido cannot express, with a note', () => {
    const multi = mapRecurrence({ type: 'weekly', interval: 1, daysOfWeek: ['thursday', 'tuesday'] }, due);
    expect(multi.recurrence).toEqual({ freq: 'weekly', interval: 1 });
    expect(multi.note).toContain('Tuesday, Thursday');

    const rel = mapRecurrence({ type: 'relativeMonthly', interval: 1, daysOfWeek: ['monday'], index: 'second' }, due);
    expect(rel.recurrence).toEqual({ freq: 'monthly', interval: 1, anchorDay: 10 });
    expect(rel.note).toContain('second Monday');
  });
});

describe('mapTask', () => {
  const base: GraphTask = {
    id: 'ms-1',
    title: ' Pay rent ',
    status: 'notStarted',
    createdDateTime: '2026-01-02T03:04:05.123Z',
    body: { content: '', contentType: 'text' },
  };

  it('maps an open task with subtasks', () => {
    const t = mapTask(
      {
        ...base,
        dueDateTime: { dateTime: '2026-12-10T08:00:00.0000000', timeZone: 'UTC' },
        checklistItems: [
          { id: 'c1', displayName: 'Write check', isChecked: true },
          { id: 'c2', displayName: '  ', isChecked: false },
          { id: 'c3', displayName: 'Mail it', isChecked: false },
        ],
        importance: 'high',
      },
      opts,
    );
    expect(t).toMatchObject({
      importedFrom: 'ms-1',
      title: 'Pay rent',
      notes: null,
      completed: false,
      completedAt: null,
      dueDate: '2026-12-10',
      recurrence: null,
      dropped: ['starred'],
      warnings: [],
    });
    expect(t.createdAt.toISOString()).toBe('2026-01-02T03:04:05.123Z');
    expect(t.subtasks.map((s) => [s.text, s.done])).toEqual([
      ['Write check', true],
      ['Mail it', false],
    ]);
  });

  it('completed tasks keep their completion time but stop repeating', () => {
    const t = mapTask(
      {
        ...base,
        status: 'completed',
        completedDateTime: { dateTime: '2026-11-01T00:00:00.0000000', timeZone: 'UTC' },
        dueDateTime: { dateTime: '2026-11-01T07:00:00.0000000', timeZone: 'UTC' },
        recurrence: { pattern: { type: 'absoluteMonthly', interval: 1, dayOfMonth: 1 } },
      },
      opts,
    );
    expect(t.completed).toBe(true);
    expect(t.completedAt?.toISOString()).toBe('2026-11-01T00:00:00.000Z');
    expect(t.recurrence).toBeNull();
  });

  it('a repeating task without a due date gets today', () => {
    const t = mapTask({ ...base, recurrence: { pattern: { type: 'daily', interval: 1 } } }, opts);
    expect(t.dueDate).toBe('2026-12-08');
    expect(t.recurrence).toEqual({ freq: 'daily', interval: 1 });
    expect(t.warnings).toHaveLength(1);
  });
});

describe('importOrder', () => {
  it('open newest first, then completed most recent first', () => {
    const at = (id: string, created: string, completed?: string) =>
      mapTask(
        {
          id,
          status: completed ? 'completed' : 'notStarted',
          createdDateTime: created,
          completedDateTime: completed ? { dateTime: completed, timeZone: 'UTC' } : null,
        },
        opts,
      );
    const order = importOrder([
      at('old', '2026-01-01T00:00:00Z'),
      at('doneEarly', '2026-01-01T00:00:00Z', '2026-02-01T00:00:00'),
      at('new', '2026-06-01T00:00:00Z'),
      at('doneLate', '2026-01-01T00:00:00Z', '2026-03-01T00:00:00'),
    ]).map((t) => t.importedFrom);
    expect(order).toEqual(['new', 'old', 'doneLate', 'doneEarly']);
  });
});
