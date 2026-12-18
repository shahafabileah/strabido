import { useEffect, useState } from 'preact/hooks';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { onSnapshot, query, where, orderBy, limit } from 'firebase/firestore';
import { auth } from './firebase';
import { listsCol, tasksCol, userDoc, normEmail } from './data';
import type { Task, TodoList, UserProfile } from './types';
import { toTask } from './logic/tasks';
import {
  bootLists,
  bootProfile,
  bootTasks,
  clearSnapshot,
  saveLists,
  saveProfile,
  saveTasks,
  snapshotUid,
} from './snapshot';

export function useAuthUser(): { user: User | null; ready: boolean; refresh: () => void } {
  const [user, setUser] = useState<User | null>(auth.currentUser);
  const [ready, setReady] = useState(false);
  const [, setTick] = useState(0);
  useEffect(
    () =>
      onAuthStateChanged(auth, (u) => {
        // The startup snapshot belongs to whoever was signed in last; drop it if that's
        // not who's signed in now (including sign-out).
        if (snapshotUid() && snapshotUid() !== u?.uid) clearSnapshot();
        setUser(u);
        setReady(true);
      }),
    [],
  );
  // user.reload() mutates the same object, so force a re-render after it.
  return { user, ready, refresh: () => setTick((n) => n + 1) };
}

export function useOnline(): boolean {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

export function useProfile(uid: string | null): UserProfile | null {
  const [profile, setProfile] = useState<UserProfile | null>(bootProfile);
  useEffect(() => {
    if (!uid) return;
    return onSnapshot(
      userDoc(uid),
      (s) => {
        const p = (s.data() as UserProfile) ?? null;
        saveProfile(p);
        setProfile(p);
      },
      (e) => console.error('profile', e),
    );
  }, [uid]);
  return profile;
}

export function useLists(email: string | null): { lists: TodoList[]; loaded: boolean } {
  const [state, setState] = useState<{ lists: TodoList[]; loaded: boolean }>(() => {
    const saved = bootLists();
    return saved ? { lists: saved, loaded: true } : { lists: [], loaded: false };
  });
  useEffect(() => {
    if (!email) return;
    const q = query(listsCol(), where('memberEmails', 'array-contains', normEmail(email)));
    return onSnapshot(
      q,
      (s) => {
        const lists = s.docs.map((d) => ({ id: d.id, ...d.data() }) as TodoList);
        saveLists(lists);
        setState({ lists, loaded: true });
      },
      (e) => console.error('lists', e),
    );
  }, [email]);
  return state;
}

export interface ActiveTasksState {
  tasks: Task[];
  loaded: boolean;
  /** Local edits not yet confirmed by the server. */
  pending: boolean;
  /** From Firestore (as opposed to the startup snapshot). */
  live: boolean;
}

/** Until live data arrives, start from the startup snapshot if it has this list. */
function initialTasks(listId: string | null): ActiveTasksState {
  const saved = listId ? bootTasks(listId) : null;
  return saved
    ? { tasks: saved, loaded: true, pending: false, live: false }
    : { tasks: [], loaded: false, pending: false, live: false };
}

export function useActiveTasks(listId: string | null): ActiveTasksState {
  const [state, setState] = useState<ActiveTasksState>(() => initialTasks(listId));
  useEffect(() => {
    setState(initialTasks(listId));
    if (!listId) return;
    const q = query(tasksCol(listId), where('completed', '==', false));
    return onSnapshot(
      q,
      { includeMetadataChanges: true },
      (s) => {
        const tasks = s.docs.map((d) => toTask(d.id, d.data()));
        saveTasks(listId, tasks);
        setState({ tasks, loaded: true, pending: s.metadata.hasPendingWrites, live: true });
      },
      (e) => console.error('active tasks', e),
    );
  }, [listId]);
  return state;
}

/** Completed tasks, newest first, loaded only when shown and `count` at a time. */
export function useCompletedTasks(listId: string | null, count: number): { tasks: Task[]; loaded: boolean; error: string | null } {
  const [state, setState] = useState<{ tasks: Task[]; loaded: boolean; error: string | null }>({
    tasks: [],
    loaded: false,
    error: null,
  });
  useEffect(() => {
    if (!listId || count <= 0) {
      setState({ tasks: [], loaded: false, error: null });
      return;
    }
    const q = query(tasksCol(listId), where('completed', '==', true), orderBy('completedAt', 'desc'), limit(count));
    return onSnapshot(
      q,
      (s) =>
        setState({ tasks: s.docs.map((d) => toTask(d.id, d.data())), loaded: true, error: null }),
      (e) => {
        console.error('completed tasks', e);
        setState((st) => ({ ...st, loaded: true, error: e.message }));
      },
    );
  }, [listId, count]);
  return state;
}

/** Re-render once a minute-ish across midnight so "Today"/overdue colors stay right. */
export function useToday(): string {
  const get = () => {
    const d = new Date();
    return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  };
  const [, setKey] = useState(get());
  useEffect(() => {
    const id = setInterval(() => setKey(get()), 60_000);
    const vis = () => setKey(get());
    document.addEventListener('visibilitychange', vis);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', vis);
    };
  }, []);
  return get();
}
