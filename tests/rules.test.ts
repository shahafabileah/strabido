// Security-rules tests. Run against the Firestore emulator with `npm run test:rules`
// (the GitHub Action does this on every push).
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { arrayUnion, collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from 'firebase/firestore';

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
