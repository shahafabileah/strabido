import { Timestamp } from 'firebase/firestore';
import type { Task, TodoList, UserProfile } from './types';

// ---------------------------------------------------------------------------
// Startup snapshot: a small copy of the last screen, so the app opens instantly.
//
// Why: on every launch, Firebase Auth checks the saved login with Google's servers
// (one or two network round trips) before it reports who is signed in, and Firestore
// won't read even its local cache until that check is done. So the app used to sit on
// a blank screen for up to ~1s whenever it was online. (It was actually faster in
// airplane mode, where the check fails instantly and Firebase keeps the saved login.)
//
// So we keep who's signed in, their lists, and the open tasks of the most recently
// viewed list in localStorage, which can be read synchronously the moment the app
// starts. The app renders from that straight away, while Firebase starts up in the
// background. Each piece is used only until the live Firestore data for it arrives;
// after that the snapshot is only written (to stay current for the next launch),
// never read again. Changes made in the first moment are sent to Firestore as usual
// and show up once the live data takes over.
//
// The snapshot is deleted when the app learns nobody (or someone else) is signed in.
// ---------------------------------------------------------------------------

const KEY = 'strabido:snapshot';
const VERSION = 1;

export interface Snapshot {
  v: number;
  uid: string;
  email: string;
  profile: UserProfile | null;
  lists: TodoList[] | null;
  /** The most recently viewed list, and its active (not completed) tasks. */
  listId: string | null;
  tasks: Task[] | null;
}

const TIMESTAMP_TYPE = 'firestore/timestamp/1.0'; // what Timestamp.toJSON() writes

export function encode(s: Snapshot): string {
  return JSON.stringify(s);
}

export function decode(raw: string | null): Snapshot | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(raw, (_k, v) => (v && v.type === TIMESTAMP_TYPE ? Timestamp.fromJSON(v) : v));
    return s && s.v === VERSION && s.uid ? (s as Snapshot) : null;
  } catch {
    return null;
  }
}

function load(): Snapshot | null {
  try {
    return decode(localStorage.getItem(KEY));
  } catch {
    return null; // storage unavailable
  }
}

function save() {
  try {
    if (current) localStorage.setItem(KEY, encode(current));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage full or unavailable: next launch just starts the slow way */
  }
}

/** What was saved last time, read once at launch. Pieces are dropped as live data replaces them. */
let boot: Snapshot | null = load();
/** What we keep saving while someone is signed in. */
let current: Snapshot | null = boot && { ...boot };

/** Who was signed in last time, so the app can show their screen before Firebase is ready. */
export function bootUser(): { uid: string; email: string } | null {
  return boot && { uid: boot.uid, email: boot.email };
}

export const bootProfile = () => boot?.profile ?? null;
export const bootLists = () => boot?.lists ?? null;
export const bootTasks = (listId: string) => (boot?.listId === listId ? boot.tasks : null);

/** Start (or keep) the snapshot for this user. Call before anything is saved for them. */
export function startSnapshot(uid: string, email: string) {
  if (current?.uid === uid) return;
  boot = null;
  current = { v: VERSION, uid, email, profile: null, lists: null, listId: null, tasks: null };
}

/** Forget everything, e.g. on sign-out or when a different user signs in. */
export function clearSnapshot() {
  boot = current = null;
  save();
}

/** The uid the snapshot belongs to, if any. */
export const snapshotUid = () => current?.uid ?? null;

export function saveProfile(profile: UserProfile | null) {
  if (boot) boot.profile = null;
  if (!current) return;
  current.profile = profile;
  save();
}

export function saveLists(lists: TodoList[]) {
  if (boot) boot.lists = null;
  if (!current) return;
  current.lists = lists;
  save();
}

export function saveTasks(listId: string, tasks: Task[]) {
  if (boot) boot.tasks = boot.listId = null;
  if (!current) return;
  current.listId = listId;
  current.tasks = tasks;
  save();
}
