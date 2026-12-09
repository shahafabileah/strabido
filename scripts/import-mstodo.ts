// Import one Microsoft To Do list into Strabido.
//
//   npm run import:mstodo                                  # show your To Do lists
//   npm run import:mstodo -- --list "Groceries" --dry-run  # preview, writes nothing
//   npm run import:mstodo -- --list "Groceries"            # import open tasks
//   npm run import:mstodo -- --list "Groceries" --completed  # ...and completed ones
//
// Reads from Microsoft Graph with an access token you copy from Graph Explorer, and
// writes to Firestore signed in as you (email + password), so the normal security
// rules apply. Safe to re-run: tasks already imported into the list are skipped.
// A dry run only reads To Do; it doesn't sign in to Strabido.
// See "Importing from Microsoft To Do" in the README.

import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { FetchProvider } from '@firebase/auth/internal';
import {
  Timestamp,
  collection,
  doc,
  getDocs,
  getFirestore,
  query,
  type Firestore,
  terminate,
  where,
  writeBatch,
} from 'firebase/firestore';
import { generateNKeysBetween } from 'fractional-indexing';
import { firebaseConfig } from '../src/firebaseConfig';
import { describeRecurrence, formatDue } from '../src/logic/dates';
import {
  importOrder,
  isCompleted,
  mapTask,
  type GraphChecklistItem,
  type GraphList,
  type GraphTask,
  type ImportedTask,
} from '../src/logic/mstodo';
import { sortOrdered } from '../src/logic/order';
import type { Task, TodoList } from '../src/types';

const GRAPH = 'https://graph.microsoft.com/v1.0';
const APP_URL = 'https://strabido.web.app';
const BATCH_SIZE = 400; // Firestore allows 500 writes per batch
const PREVIEW = 25;
const PAGE_SIZE = 100;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

const USAGE = `Usage:
  npm run import:mstodo                                    list your To Do lists
  npm run import:mstodo -- --list "<name>" [options]       import one list

Options:
  --list <name>     To Do list to import (name, not case-sensitive)
  --completed       also import completed tasks (default: open tasks only)
  --dry-run         show what would be imported; write nothing (no Strabido sign-in)
  --email <email>   your Strabido sign-in email (or set STRABIDO_EMAIL)
  --raw             print the date and repeat fields To Do sends for each task, then stop

Secrets are asked for, or read from MS_GRAPH_TOKEN and STRABIDO_PASSWORD.`;

// ----- Prompts -------------------------------------------------------------------

async function ask(question: string, hidden = false): Promise<string> {
  // Hidden input: echo goes to a sink. terminal:true puts the TTY in raw mode, which
  // also lifts macOS's 1024-character line limit (Graph tokens are longer).
  const sink = new Writable({ write: (_c, _e, cb) => cb() });
  const rl = createInterface({ input: process.stdin, output: hidden ? sink : process.stdout, terminal: true });
  rl.on('SIGINT', () => process.exit(130));
  if (hidden) process.stdout.write(question);
  const answer = await rl.question(hidden ? '' : question);
  rl.close();
  if (hidden) process.stdout.write('\n');
  return answer.trim();
}

// ----- Microsoft Graph -------------------------------------------------------------

class GraphError extends Error {
  constructor(
    readonly status: number,
    body: string,
  ) {
    super(`Microsoft Graph returned ${status}: ${body.slice(0, 300)}`);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function graphGet(token: string, url: string): Promise<any> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url.startsWith('http') ? url : GRAPH + url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if ((res.status === 429 || res.status >= 500) && attempt < 5) {
      const wait = Number(res.headers.get('Retry-After')) || 2 ** attempt;
      await sleep(wait * 1000);
      continue;
    }
    if (res.status === 401) {
      throw new Error(
        'Microsoft rejected the access token (they expire after about an hour). ' +
          'Copy a fresh one from Graph Explorer → "Access token" and try again.',
      );
    }
    if (!res.ok) throw new GraphError(res.status, await res.text());
    return res.json();
  }
}

/** Follows @odata.nextLink until every page is read. */
async function graphGetAll<T>(token: string, path: string, onPage?: (total: number) => void): Promise<T[]> {
  const out: T[] = [];
  let url: string | undefined = path;
  while (url) {
    const page: { value: T[]; '@odata.nextLink'?: string } = await graphGet(token, url);
    out.push(...page.value);
    onPage?.(out.length);
    url = page['@odata.nextLink'];
  }
  return out;
}

/** One status line, rewritten in place on a terminal. */
function progress(text: string) {
  if (process.stdout.isTTY) process.stdout.write(`\r\x1b[K${text}`);
}
function progressDone(text: string) {
  if (process.stdout.isTTY) process.stdout.write('\r\x1b[K');
  console.log(text);
}

/**
 * Reads a list's tasks. The To Do API doesn't document which query options it takes,
 * so this asks for all the helpful ones (skip completed tasks, big pages, steps
 * included) and drops whichever it rejects, keeping the skip-completed filter longest:
 * it's the big saver on lists with years of completed tasks.
 */
async function fetchTasks(
  token: string,
  listId: string,
  includeCompleted: boolean,
): Promise<{ tasks: GraphTask[]; expanded: boolean }> {
  const base = `/me/todo/lists/${encodeURIComponent(listId)}/tasks`;
  const opts = { top: true, filter: !includeCompleted, expand: true };
  for (;;) {
    const params = [
      opts.filter && `$filter=${encodeURIComponent("status ne 'completed'")}`,
      opts.top && `$top=${PAGE_SIZE}`,
      opts.expand && '$expand=checklistItems',
    ].filter(Boolean);
    try {
      const tasks = await graphGetAll<GraphTask>(token, `${base}?${params.join('&')}`, (n) =>
        progress(`  read ${plural(n, includeCompleted ? 'task' : 'open task')}…`),
      );
      return { tasks, expanded: opts.expand };
    } catch (e) {
      if (!(e instanceof GraphError && e.status === 400)) throw e;
      const drop = (['expand', 'top', 'filter'] as const).find((k) => opts[k]);
      if (!drop) throw e;
      opts[drop] = false;
    }
  }
}

async function fetchChecklists(token: string, listId: string, tasks: GraphTask[]) {
  const queue = [...tasks];
  let done = 0;
  const worker = async () => {
    for (let t = queue.shift(); t; t = queue.shift()) {
      const path = `/me/todo/lists/${encodeURIComponent(listId)}/tasks/${encodeURIComponent(t.id)}/checklistItems`;
      t.checklistItems = await graphGetAll<GraphChecklistItem>(token, path);
      progress(`  read steps for ${done++ + 1} of ${plural(tasks.length, 'task')}…`);
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
}

// ----- Strabido ----------------------------------------------------------------------

// The Firebase API key only accepts requests from the app's website (an HTTP-referrer
// restriction set in Google Cloud). Browsers send that automatically; here we have
// to, or sign-in fails with "permission-denied-on-the-service". Firebase Auth keeps
// its own reference to fetch, so it has to be handed this one explicitly.
FetchProvider.initialize(
  (input, init) => {
    const headers = new Headers(init?.headers);
    headers.set('Referer', `${APP_URL}/`);
    return fetch(input, { ...init, headers });
  },
  Headers,
  Response,
);

/** Same format as Firestore's auto ids. */
function newId(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(20)), (b) => chars[b % chars.length]).join('');
}

// ----- Output ----------------------------------------------------------------------

function describe(t: ImportedTask): string {
  const bits = [`${t.completed ? '☑' : '☐'} ${t.title}`];
  if (t.dueDate) bits.push(`due ${formatDue(t.dueDate)}`);
  if (t.recurrence) bits.push(describeRecurrence(t.recurrence).toLowerCase());
  if (t.subtasks.length) bits.push(plural(t.subtasks.length, 'subtask'));
  if (t.notes) bits.push('notes');
  return '  ' + bits.join(' · ');
}

function printSection(title: string, tasks: ImportedTask[]) {
  if (!tasks.length) return;
  console.log(`\n${title} (${tasks.length}):`);
  tasks.slice(0, PREVIEW).forEach((t) => console.log(describe(t)));
  if (tasks.length > PREVIEW) console.log(`  … and ${tasks.length - PREVIEW} more`);
}

// ----- Main ------------------------------------------------------------------------

async function main() {
  const { values: args } = parseArgs({
    options: {
      list: { type: 'string' },
      completed: { type: 'boolean', default: false },
      'dry-run': { type: 'boolean', default: false },
      raw: { type: 'boolean', default: false },
      email: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (args.help) return console.log(USAGE);

  const token =
    process.env.MS_GRAPH_TOKEN?.trim() ||
    (await ask('Microsoft Graph access token (from Graph Explorer → "Access token"): ', true));
  if (!token) throw new Error('No access token given.');

  // 1. Find the To Do list.
  const todoLists = await graphGetAll<GraphList>(token, '/me/todo/lists');
  const listNames = () => todoLists.map((l) => `  ${l.displayName}${l.isShared ? '  (shared)' : ''}`).join('\n');
  if (!args.list) {
    console.log(`Your Microsoft To Do lists:\n${listNames()}\n\n${USAGE}`);
    return;
  }
  const wanted = args.list.trim().toLowerCase();
  const matches = todoLists.filter((l) => l.displayName.trim().toLowerCase() === wanted);
  if (matches.length !== 1) {
    throw new Error(
      `${matches.length ? 'More than one' : 'No'} To Do list is named "${args.list}". Your lists:\n${listNames()}`,
    );
  }
  const todoList = matches[0];

  // 2. Read its tasks.
  const dryRun = args['dry-run'];
  console.log(`Reading "${todoList.displayName}" from Microsoft To Do…`);
  const { tasks: fetched, expanded } = await fetchTasks(token, todoList.id, args.completed);
  progressDone(`  read ${plural(fetched.length, args.completed ? 'task' : 'open task')}.`);
  const wantedTasks = fetched.filter((t) => args.completed || !isCompleted(t));

  if (args.raw) {
    // For diagnosing date problems: exactly what Graph sent, nothing written.
    const fields = ['status', 'dueDateTime', 'startDateTime', 'reminderDateTime', 'recurrence', 'createdDateTime', 'lastModifiedDateTime'];
    for (const t of wantedTasks) {
      const raw = t as unknown as Record<string, unknown>;
      console.log(`\n${t.title}`);
      for (const f of fields) if (raw[f] != null) console.log(`  ${f}: ${JSON.stringify(raw[f])}`);
    }
    return;
  }

  // 3. Sign in to Strabido and find a previous import of this list, if any. A dry
  //    run skips this, so it previews the whole list.
  let db: Firestore | null = null;
  let email = '';
  let existingList: TodoList | undefined;
  let existingTasks: Task[] = [];
  if (!dryRun) {
    email = (args.email || process.env.STRABIDO_EMAIL || (await ask('Strabido email: '))).toLowerCase();
    const password = process.env.STRABIDO_PASSWORD || (await ask('Strabido password: ', true));
    const app = initializeApp(firebaseConfig);
    db = getFirestore(app);
    const { user } = await signInWithEmailAndPassword(getAuth(app), email, password);
    if (!user.emailVerified) throw new Error('Confirm your email in the Strabido app first, then try again.');

    const listsSnap = await getDocs(query(collection(db, 'lists'), where('memberEmails', 'array-contains', email)));
    existingList = listsSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as TodoList)
      .find((l) => l.importedFrom === todoList.id);
    if (existingList) {
      const snap = await getDocs(collection(db, 'lists', existingList.id, 'tasks'));
      existingTasks = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Task);
    }
  }
  const alreadyImported = new Set(existingTasks.map((t) => t.importedFrom).filter(Boolean));
  const toImport = wantedTasks.filter((t) => !alreadyImported.has(t.id));

  if (!expanded && toImport.length) {
    await fetchChecklists(token, todoList.id, toImport);
    progressDone(`  read steps for ${plural(toImport.length, 'task')}.`);
  }

  // 4. Map and report.
  const mapped = importOrder(toImport.map((t) => mapTask(t, { newId })));
  const open = mapped.filter((t) => !t.completed);
  const done = mapped.filter((t) => t.completed);
  const skippedExisting = wantedTasks.length - toImport.length;

  console.log(`\nTo Do list:     "${todoList.displayName}"`);
  console.log(
    dryRun
      ? `Strabido list:  not checked in a dry run (a re-run skips tasks imported before)`
      : existingList
        ? `Strabido list:  "${existingList.name}" (imported before; ${plural(existingTasks.length, 'task')} there now)`
        : `Strabido list:  new list "${todoList.displayName}", owned by ${email}`,
  );
  printSection('Open tasks to add', open);
  printSection('Completed tasks to add', done);
  if (!args.completed) console.log('\nCompleted tasks are left out (add --completed to include them).');
  if (skippedExisting) console.log(`Skipping ${plural(skippedExisting, 'task')} already imported into this list.`);

  const warned = mapped.filter((t) => t.warnings.length);
  if (warned.length) {
    console.log('\nChanged on the way in:');
    warned.forEach((t) => t.warnings.forEach((w) => console.log(`  ! "${t.title}": ${w}`)));
  }
  // Name the tasks, so you can re-create a reminder or star by hand if it matters.
  const droppedBy = new Map<string, ImportedTask[]>();
  mapped.forEach((t) => t.dropped.forEach((d) => droppedBy.set(d, [...(droppedBy.get(d) ?? []), t])));
  if (droppedBy.size) {
    console.log('\nNot carried over (Strabido has no equivalent):');
    for (const [what, tasks] of droppedBy) {
      console.log(`  ${what}, on ${plural(tasks.length, 'task')}:`);
      tasks.slice(0, 10).forEach((t) => console.log(`    ${t.completed ? '☑' : '☐'} ${t.title}`));
      if (tasks.length > 10) console.log(`    … and ${tasks.length - 10} more`);
    }
  }

  if (!mapped.length) {
    console.log('\nNothing to import.');
    return db && terminate(db);
  }
  if (dryRun || !db) {
    console.log('\nDry run: nothing was written. Run again without --dry-run to import.');
    return;
  }

  // 5. Write. The list must exist before its tasks: the task rules look it up.
  let listId = existingList?.id;
  if (!listId) {
    listId = newId();
    const batch = writeBatch(db);
    batch.set(doc(db, 'lists', listId), {
      name: todoList.displayName.trim() || 'Imported list',
      ownerEmail: email,
      memberEmails: [email],
      createdAt: Timestamp.now(),
      importedFrom: todoList.id,
    } satisfies Omit<TodoList, 'id'>);
    await batch.commit();
  }

  // New tasks go above everything already in the list, in importOrder.
  const firstKey = sortOrdered(existingTasks)[0]?.sortKey ?? null;
  let keys: string[];
  try {
    keys = generateNKeysBetween(null, firstKey, mapped.length);
  } catch {
    keys = generateNKeysBetween(null, null, mapped.length); // existing keys are malformed
  }

  const createdBy = email;
  const importedAt = Timestamp.now();
  for (let i = 0; i < mapped.length; i += BATCH_SIZE) {
    const batch = writeBatch(db);
    mapped.slice(i, i + BATCH_SIZE).forEach((t, j) => {
      const id = newId();
      batch.set(doc(db, 'lists', listId, 'tasks', id), {
        title: t.title,
        notes: t.notes,
        createdAt: Timestamp.fromDate(t.createdAt),
        createdBy,
        updatedAt: importedAt,
        sortKey: keys[i + j],
        completed: t.completed,
        completedAt: t.completedAt ? Timestamp.fromDate(t.completedAt) : null,
        dueDate: t.dueDate,
        recurrence: t.recurrence,
        seriesId: t.recurrence ? id : null,
        nextTaskId: null,
        subtasks: t.subtasks,
        importedFrom: t.importedFrom,
      } satisfies Omit<Task, 'id'>);
    });
    await batch.commit();
    console.log(`Wrote ${Math.min(i + BATCH_SIZE, mapped.length)} of ${plural(mapped.length, 'task')}…`);
  }

  console.log(`\nDone. Open it at ${APP_URL}/#/l/${listId}`);
  await terminate(db);
}

main().then(
  () => process.exit(0),
  (e: unknown) => {
    const code = (e as { code?: string })?.code ?? '';
    if (code.includes('invalid-credential') || code.includes('wrong-password')) {
      console.error('\nStrabido email or password is incorrect.');
    } else if (code.includes('permission-denied-on-the-service')) {
      console.error(
        `\nFirebase refused the API key. It only accepts requests from allowed websites, and this ` +
          `script says it's ${APP_URL}. If that site was removed from the key's allowed list ` +
          `(Google Cloud console → APIs & Services → Credentials), add it back.`,
      );
    } else {
      console.error(`\n${e instanceof Error ? e.message : String(e)}`);
    }
    process.exit(1);
  },
);
