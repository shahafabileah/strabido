// Security-rules tests. Run against the Firestore emulator with `npm run test:rules`
// (the GitHub Action does this on every push).
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { arrayUnion, collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore';

let env: RulesTestEnvironment;

const OWNER = { uid: 'u-owner', email: 'owner@example.com' };
const WIFE = { uid: 'u-wife', email: 'wife@example.com' };
const STRANGER = { uid: 'u-stranger', email: 'stranger@example.com' };

const ctx = (u: { uid: string; email: string }, verified = true) =>
  env.authenticatedContext(u.uid, { email: u.email, email_verified: verified }).firestore() as any;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-strabido',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});

afterAll(async () => {
  await env.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore() as any;
    await setDoc(doc(db, 'lists/groceries'), {
      name: 'Groceries',
      ownerEmail: OWNER.email,
      memberEmails: [OWNER.email, WIFE.email],
    });
    await setDoc(doc(db, 'lists/private'), {
      name: 'Private',
      ownerEmail: OWNER.email,
      memberEmails: [OWNER.email],
    });
    await setDoc(doc(db, 'lists/groceries/tasks/milk'), { title: 'Milk', completed: false });
    await setDoc(doc(db, 'lists/private/tasks/secret'), { title: 'Secret', completed: false });
  });
});

describe('lists', () => {
  it('members can read, others cannot', async () => {
    await assertSucceeds(getDoc(doc(ctx(WIFE), 'lists/groceries')));
    await assertFails(getDoc(doc(ctx(WIFE), 'lists/private')));
    await assertFails(getDoc(doc(ctx(STRANGER), 'lists/groceries')));
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore() as any, 'lists/groceries')));
  });

  it('unverified emails get nothing', async () => {
    await assertFails(getDoc(doc(ctx(OWNER, false), 'lists/private')));
  });

  it('the "my lists" query works for members', async () => {
    const q = query(collection(ctx(WIFE), 'lists'), where('memberEmails', 'array-contains', WIFE.email));
    await assertSucceeds(getDocs(q));
    const bad = query(collection(ctx(STRANGER), 'lists'), where('memberEmails', 'array-contains', WIFE.email));
    await assertFails(getDocs(bad));
  });

  it('anyone verified can create their own list, not one owned by someone else', async () => {
    await assertSucceeds(
      setDoc(doc(ctx(STRANGER), 'lists/s1'), { name: 'Mine', ownerEmail: STRANGER.email, memberEmails: [STRANGER.email] }),
    );
    await assertFails(
      setDoc(doc(ctx(STRANGER), 'lists/s2'), { name: 'Fake', ownerEmail: OWNER.email, memberEmails: [STRANGER.email] }),
    );
  });

  it('only the owner changes sharing', async () => {
    await assertFails(updateDoc(doc(ctx(WIFE), 'lists/groceries'), { memberEmails: arrayUnion(STRANGER.email) }));
    await assertSucceeds(updateDoc(doc(ctx(OWNER), 'lists/groceries'), { memberEmails: arrayUnion(STRANGER.email) }));
  });

  it('members can rename; nobody can remove the owner', async () => {
    await assertSucceeds(updateDoc(doc(ctx(WIFE), 'lists/groceries'), { name: 'Food' }));
    await assertFails(updateDoc(doc(ctx(OWNER), 'lists/groceries'), { memberEmails: [WIFE.email] }));
  });

  it('only the owner can delete', async () => {
    await assertFails(deleteDoc(doc(ctx(WIFE), 'lists/groceries')));
    await assertSucceeds(deleteDoc(doc(ctx(OWNER), 'lists/groceries')));
  });
});

describe('tasks', () => {
  it('members can read and write tasks in shared lists', async () => {
    await assertSucceeds(getDoc(doc(ctx(WIFE), 'lists/groceries/tasks/milk')));
    await assertSucceeds(setDoc(doc(ctx(WIFE), 'lists/groceries/tasks/eggs'), { title: 'Eggs', completed: false }));
    await assertSucceeds(getDocs(query(collection(ctx(WIFE), 'lists/groceries/tasks'), where('completed', '==', false))));
  });

  it('a repeating task already checked off cannot be checked off again (no duplicate next occurrence)', async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore() as any;
      await setDoc(doc(db, 'lists/groceries/tasks/gym'), {
        title: 'Work out',
        completed: true,
        completedAt: 1,
        recurrence: { freq: 'weekdays', interval: 1 },
        nextTaskId: 'gym2',
      });
    });
    const db = ctx(WIFE);
    // What completeTask sends from a device that still shows the task as open.
    const batch = writeBatch(db);
    batch.set(doc(db, 'lists/groceries/tasks/gym3'), { title: 'Work out', completed: false });
    batch.update(doc(db, 'lists/groceries/tasks/gym'), { completed: true, completedAt: 2, nextTaskId: 'gym3' });
    await assertFails(batch.commit());
    let spawned = true;
    await env.withSecurityRulesDisabled(async (c) => {
      spawned = (await getDoc(doc(c.firestore() as any, 'lists/groceries/tasks/gym3'))).exists();
    });
    expect(spawned).toBe(false);

    // Everything else on a checked-off task still works: editing it, un-checking it,
    // and checking it off again after that.
    await assertSucceeds(updateDoc(doc(db, 'lists/groceries/tasks/gym'), { title: 'Gym' }));
    await assertSucceeds(updateDoc(doc(db, 'lists/groceries/tasks/gym'), { completed: false, nextTaskId: null }));
    await assertSucceeds(updateDoc(doc(db, 'lists/groceries/tasks/gym'), { completed: true, nextTaskId: 'gym4' }));
  });

  it('checking off a task that has no next occurrence twice is harmless and allowed', async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      await setDoc(doc(c.firestore() as any, 'lists/groceries/tasks/done'), { title: 'Done', completed: true, nextTaskId: null });
    });
    await assertSucceeds(
      updateDoc(doc(ctx(WIFE), 'lists/groceries/tasks/done'), { completed: true, completedAt: 2, nextTaskId: null }),
    );
  });

  it('non-members cannot touch tasks', async () => {
    await assertFails(getDoc(doc(ctx(WIFE), 'lists/private/tasks/secret')));
    await assertFails(setDoc(doc(ctx(STRANGER), 'lists/groceries/tasks/x'), { title: 'x' }));
    await assertFails(getDocs(collection(ctx(STRANGER), 'lists/groceries/tasks')));
  });
});

describe('user profiles', () => {
  it('are private to their owner', async () => {
    await assertSucceeds(setDoc(doc(ctx(OWNER), `users/${OWNER.uid}`), { email: OWNER.email }));
    await assertFails(getDoc(doc(ctx(WIFE), `users/${OWNER.uid}`)));
  });
});
