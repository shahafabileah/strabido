import { describe, expect, it } from 'vitest';
import { Timestamp } from 'firebase/firestore';
import { decode, encode, type Snapshot } from './snapshot';

const ts = new Timestamp(1_765_000_000, 123_000_000);

const snap: Snapshot = {
  v: 1,
  uid: 'u1',
  email: 'a@example.com',
  profile: { email: 'a@example.com', listOrder: ['l1'] },
  lists: [{ id: 'l1', name: 'Foo', ownerEmail: 'a@example.com', memberEmails: ['a@example.com'], createdAt: ts }],
  listId: 'l1',
  tasks: [
    {
      id: 't1',
      title: 'Milk',
      notes: null,
      createdAt: ts,
      createdBy: 'a@example.com',
      updatedAt: ts,
      sortKey: 'a0',
      completed: false,
      completedAt: null,
      dueDate: '2026-12-08',
      recurrence: { freq: 'weekly', interval: 1 },
      seriesId: 's1',
      nextTaskId: null,
    },
  ],
};

describe('startup snapshot', () => {
  it('round-trips, turning timestamps back into Timestamps', () => {
    const back = decode(encode(snap))!;
    expect(back).toEqual(snap);
    expect(back.tasks![0].createdAt).toBeInstanceOf(Timestamp);
    expect(back.tasks![0].createdAt.toMillis()).toBe(ts.toMillis());
    expect(back.lists![0].createdAt.toMillis()).toBe(ts.toMillis());
  });
  it('ignores missing, corrupt or old-format data', () => {
    expect(decode(null)).toBeNull();
    expect(decode('{not json')).toBeNull();
    expect(decode(JSON.stringify({ ...snap, v: 0 }))).toBeNull();
  });
});
