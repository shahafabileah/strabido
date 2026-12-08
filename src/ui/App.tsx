import { useCallback, useEffect, useMemo, useState } from 'preact/hooks';
import { signOut } from 'firebase/auth';
import { auth } from '../firebase';
import { useAuthUser, useLists, useOnline, useProfile, useToday } from '../hooks';
import { ensureUserDoc, onWriteError, setListOrder } from '../data';
import { bootUser, startSnapshot } from '../snapshot';
import { todayISO } from '../logic/dates';
import type { TodoList } from '../types';
import { SignIn, VerifyEmail } from './Auth';
import { ListsPane } from './ListsPane';
import { ListView } from './ListView';
import { UpdateBanner } from './UpdateBanner';

const LAST_LIST = 'strabido:lastList';

function readRoute(): string | null {
  const m = location.hash.match(/^#\/l\/([\w-]+)/);
  return m ? m[1] : null;
}

export function App() {
  // Outside the sign-in gate so it works signed out, and isn't remounted on sign-in.
  return (
    <>
      <Root />
      <UpdateBanner />
    </>
  );
}

function Root() {
  const { user, ready, refresh } = useAuthUser();

  if (!ready) {
    // Firebase is still checking the login (see src/snapshot.ts). If someone was signed
    // in last time, show their last screen now instead of waiting. When the check
    // confirms it's them, this same <Main> just carries on with live data.
    const last = bootUser();
    return last ? <Main key={last.uid} uid={last.uid} email={last.email} /> : <div class="splash" />;
  }
  if (!user) return <SignIn />;
  if (!user.emailVerified) return <VerifyEmail user={user} onVerified={refresh} />;
  return <Main key={user.uid} uid={user.uid} email={user.email!} />;
}

function Main({ uid, email }: { uid: string; email: string }) {
  useState(() => startSnapshot(uid, email)); // once, before any child saves to it
  const online = useOnline();
  useToday(); // re-render when the date changes
  const today = todayISO();
  const profile = useProfile(uid);
  const { lists, loaded } = useLists(email);
  const [route, setRoute] = useState<string | null>(() => {
    const r = readRoute();
    if (r) return r;
    // Open straight into the last list you used: fastest path to adding an item.
    let last: string | null = null;
    try {
      last = localStorage.getItem(LAST_LIST);
    } catch {
      /* storage unavailable */
    }
    if (last) history.replaceState(null, '', `#/l/${last}`);
    return last;
  });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => ensureUserDoc(uid, email), [uid, email]);
  useEffect(() => onWriteError((m) => setError(m)), []);
  useEffect(() => {
    const on = () => setRoute(readRoute());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  const ordered: TodoList[] = useMemo(() => {
    const order = profile?.listOrder ?? [];
    const pos = new Map(order.map((id, i) => [id, i]));
    return [...lists].sort((a, b) => {
      const pa = pos.get(a.id) ?? Infinity;
      const pb = pos.get(b.id) ?? Infinity;
      if (pa !== pb) return pa - pb;
      return a.createdAt?.toMillis?.() - b.createdAt?.toMillis?.() || a.name.localeCompare(b.name);
    });
  }, [lists, profile?.listOrder]);

  const current = ordered.find((l) => l.id === route) ?? null;

  // If the routed list doesn't exist (deleted/unshared), `current` is null and the
  // overview shows instead, with no special handling needed.

  const select = useCallback((id: string) => {
    try {
      localStorage.setItem(LAST_LIST, id);
    } catch {
      /* ignore */
    }
    location.hash = `#/l/${id}`;
  }, []);

  const back = useCallback(() => {
    try {
      localStorage.removeItem(LAST_LIST);
    } catch {
      /* ignore */
    }
    location.hash = '#/';
  }, []);

  const reorderLists = (from: number, to: number) => {
    const ids = ordered.map((l) => l.id);
    const [moved] = ids.splice(from, 1);
    ids.splice(to, 0, moved);
    setListOrder(uid, ids);
  };

  return (
    <div class="app" data-view={current ? 'list' : 'lists'}>
      <ListsPane
        lists={ordered}
        loaded={loaded}
        currentId={current?.id ?? null}
        email={email}
        onSelect={select}
        onReorder={reorderLists}
        onSignOut={() => signOut(auth)}
      />
      <main class="main">
        {current ? (
          <ListView list={current} email={email} today={today} online={online} onBack={back} />
        ) : (
          <div class="placeholder">{loaded ? 'Pick a list' : ''}</div>
        )}
      </main>
      {error && (
        <div class="toast" onClick={() => setError(null)}>
          Couldn't save a change: {error}
        </div>
      )}
    </div>
  );
}
