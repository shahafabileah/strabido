import { describe, expect, it } from 'vitest';
import { graphLocalDate, importOrder, mapRecurrence, mapTask, noteText, type GraphTask } from './mstodo';

const LA = 'America/Los_Angeles';
const now = new Date('2026-12-08T20:00:00Z');
let n = 0;
const opts = { timeZone: LA, newId: () => `s${++n}`, now };

describe('graphLocalDate', () => {
  it('reads UTC due dates as midnight in your zone', () => {
    // Midnight Dec 10 in California, as To Do sends it.
    expect(graphLocalDate({ dateTime: '2026-12-10T08:00:00.0000000', timeZone: 'UTC' }, LA)).toBe('2026-12-10');
    // Midnight Dec 10 in Berlin is still Dec 9 in UTC.
    expect(graphLocalDate({ dateTime: '2026-12-09T23:00:00.0000000', timeZone: 'UTC' }, 'Europe/Berlin')).toBe(
      '2026-12-10',
    );
  });

  it('reads midnight UTC as a plain date (next occurrences of repeating tasks)', () => {
    // Checked off "Work out" on Dec 8 in California; To Do's next one is due Dec 9.
    expect(graphLocalDate({ dateTime: '2026-12-09T00:00:00.0000000', timeZone: 'UTC' }, LA)).toBe('2026-12-09');
    expect(graphLocalDate({ dateTime: '2026-12-09T00:00:00', timeZone: 'UTC' }, 'Europe/Berlin')).toBe('2026-12-09');
    expect(graphLocalDate({ dateTime: '2026-12-09T00:00:00.0000000', timeZone: 'UTC' }, 'Asia/Tokyo')).toBe(
      '2026-12-09',
    );
    // Local midnight still converts, on either side of UTC.
    expect(graphLocalDate({ dateTime: '2026-12-09T15:00:00.0000000', timeZone: 'UTC' }, 'Asia/Tokyo')).toBe(
      '2026-12-10',
    );
  });

  it('rounds to the nearest local midnight (daylight saving, other zones)', () => {
    const utc = (dateTime: string) => ({ dateTime, timeZone: 'UTC' });
    // Rentals: monthly tasks due Jan 1, set up in summer (Pacific Daylight midnight).
    expect(graphLocalDate(utc('2027-01-01T07:00:00.0000000'), LA)).toBe('2027-01-01');
    // Pacific Standard midnight, and a date set from the East Coast.
    expect(graphLocalDate(utc('2027-01-01T08:00:00.0000000'), LA)).toBe('2027-01-01');
    expect(graphLocalDate(utc('2027-01-01T05:00:00.0000000'), LA)).toBe('2027-01-01');
    // Summer date set in winter (PST midnight = 1 AM PDT).
    expect(graphLocalDate(utc('2027-07-01T08:00:00.0000000'), LA)).toBe('2027-07-01');
    // Berlin, standard and summer midnight, read in winter.
    expect(graphLocalDate(utc('2026-12-31T23:00:00.0000000'), 'Europe/Berlin')).toBe('2027-01-01');
    expect(graphLocalDate(utc('2026-12-31T22:00:00.0000000'), 'Europe/Berlin')).toBe('2027-01-01');
  });

  it('takes the date part when the time is already in a named zone', () => {
    expect(graphLocalDate({ dateTime: '2026-12-10T00:00:00.0000000', timeZone: 'Pacific Standard Time' }, LA)).toBe(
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
