// Sets up the iPhone voice shortcut: signs in once as the voice account, finds the
// list, builds the shortcut file (scripts/voice-shortcut.ts) and opens it in the
// Shortcuts app, and prints the saved login to paste into its first box (so the
// password never goes into the shortcut). With --test it also adds one test task,
// using exactly the requests the shortcut makes.
//
// Talks to Firebase's REST APIs directly (not the Firebase SDK) on purpose: these are
// the same calls the shortcut makes, so a successful --test proves the recipe works.

import { Writable } from 'node:stream';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { execFileSync } from 'node:child_process';
import { firebaseConfig } from '../src/firebaseConfig';
import { LOGIN_PLACEHOLDER, writeShortcut } from './voice-shortcut';

const APP_URL = 'https://strabido.web.app';
const KEY = firebaseConfig.apiKey;
const PROJECT = firebaseConfig.projectId;
const DOCS = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
const TOKEN_URL = `https://securetoken.googleapis.com/v1/token?key=${KEY}`;

const USAGE = `Usage: npm run voice:setup -- [options]

  --email <email>   the voice account's email (or set STRABIDO_EMAIL)
  --list <name>     the list the shortcut adds to (default: Groceries)
  --test            also add a task "Test from voice setup" to that list
  --no-open         write the shortcut file but don't open it

The password is asked for, or read from STRABIDO_PASSWORD.`;

async function ask(question: string, hidden = false): Promise<string> {
  const sink = new Writable({ write: (_c, _e, cb) => cb() });
  const rl = createInterface({ input: process.stdin, output: hidden ? sink : process.stdout, terminal: true });
  rl.on('SIGINT', () => process.exit(130));
  if (hidden) process.stdout.write(question);
  const answer = await rl.question(hidden ? '' : question);
  rl.close();
  if (hidden) process.stdout.write('\n');
  return answer.trim();
}

/** POST and parse JSON, with a readable error. */
async function post(url: string, body: string, headers: Record<string, string>): Promise<any> {
  // The API key only accepts requests from the app's website (see README), so send
  // the Referer a browser would. The shortcut sends the same header.
  const res = await fetch(url, { method: 'POST', body, headers: { Referer: `${APP_URL}/`, ...headers } });
  const text = await res.text();
  if (!res.ok) {
    let message = text.slice(0, 400);
    try {
      message = JSON.parse(text).error?.message ?? message;
    } catch {
      /* not JSON */
    }
    if (message === 'INVALID_LOGIN_CREDENTIALS') message = 'wrong email or password';
    throw new Error(`${new URL(url).host} returned ${res.status}: ${message}`);
  }
  return JSON.parse(text);
}

const postJson = (url: string, data: unknown, token?: string) =>
  post(url, JSON.stringify(data), {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  });

/** Like the Shortcuts "Format Date" action set to ISO 8601: 2026-12-18T15:05:00-08:00 */
function isoWithOffset(d: Date): string {
  const pad = (n: number) => String(Math.abs(n)).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` +
    `${off >= 0 ? '+' : '-'}${pad(Math.trunc(off / 60))}:${pad(off % 60)}`
  );
}

/** The task the shortcut writes. The app fills in the other fields (src/logic/tasks.ts). */
function taskBody(title: string, createdAt: string, createdBy: string) {
  return {
    fields: {
      title: { stringValue: title },
      completed: { booleanValue: false },
      createdAt: { timestampValue: createdAt },
      createdBy: { stringValue: createdBy },
    },
  };
}

async function main() {
  const { values: args } = parseArgs({
    options: {
      email: { type: 'string' },
      list: { type: 'string', default: 'Groceries' },
      test: { type: 'boolean', default: false },
      'no-open': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (args.help) {
    console.log(USAGE);
    return;
  }

  const email = (args.email || process.env.STRABIDO_EMAIL || (await ask('Voice account email: '))).toLowerCase();
  const password = process.env.STRABIDO_PASSWORD || (await ask('Voice account password: ', true));

  // 1. Sign in once with the password, to get the long-lived refresh token.
  const signIn = await postJson(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${KEY}`, {
    email,
    password,
    returnSecureToken: true,
  });
  const refreshToken: string = signIn.refreshToken;
  const lookup = await postJson(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${KEY}`, {
    idToken: signIn.idToken,
  });
  if (!lookup.users?.[0]?.emailVerified) {
    throw new Error(
      `${email} hasn't confirmed its email yet. Sign in as it at ${APP_URL} (a private window), ` +
        'click the link in the email it sends, then run this again.',
    );
  }
  console.log(`Signed in as ${email}.`);

  // 2. Swap the refresh token for a short-lived ID token, exactly as the shortcut does.
  const swapped = await post(
    TOKEN_URL,
    new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken }).toString(),
    { 'Content-Type': 'application/x-www-form-urlencoded' },
  );
  const idToken: string = swapped.id_token;

  // 3. Find the list among the lists shared with this account.
  const rows: any[] = await postJson(
    `${DOCS}:runQuery`,
    {
      structuredQuery: {
        from: [{ collectionId: 'lists' }],
        where: {
          fieldFilter: { field: { fieldPath: 'memberEmails' }, op: 'ARRAY_CONTAINS', value: { stringValue: email } },
        },
      },
    },
    idToken,
  );
  const lists = rows
    .filter((r) => r.document)
    .map((r) => ({ id: String(r.document.name).split('/').pop()!, name: r.document.fields?.name?.stringValue ?? '' }));
  if (lists.length === 0) throw new Error(`No lists are shared with ${email}. Share the list with it in the app first.`);
  const want = args.list!.trim().toLowerCase();
  const matches = lists.filter((l) => l.name.trim().toLowerCase() === want);
  if (matches.length !== 1) {
    const names = lists.map((l) => `"${l.name}"`).join(', ');
    throw new Error(
      matches.length === 0
        ? `No list named "${args.list}" is shared with ${email}. Lists it can see: ${names}`
        : `${matches.length} lists are named "${args.list}"; rename one so the shortcut adds to the right one.`,
    );
  }
  const list = matches[0];
  const tasksUrl = `${DOCS}/lists/${list.id}/tasks`;
  console.log(`Found "${list.name}" (${lists.length} list${lists.length === 1 ? '' : 's'} shared with this account).`);

  // 4. Optionally add a test task, as the shortcut would.
  if (args.test) {
    const created = await postJson(tasksUrl, taskBody('Test from voice setup', isoWithOffset(new Date()), email), idToken);
    console.log(`Added "Test from voice setup" (${String(created.name).split('/').pop()}). Check it's at the top of ${list.name}, then delete it.`);
  }

  // 5. Build the shortcut and print the saved login to paste into it.
  const file = writeShortcut(
    { tokenUrl: TOKEN_URL, tasksUrl, addedBy: email, listName: list.name, appUrl: APP_URL },
    `${list.name}.shortcut`,
  );
  console.log(`
Shortcut file: ${file}

After adding the shortcut, open it and replace "${LOGIN_PLACEHOLDER}" in the first
box with the saved login below. Treat it like a password: it lets
whoever has it edit the lists shared with ${email}. To revoke it, disable that user in
the Firebase console.

${refreshToken}
`);
  if (!args['no-open']) execFileSync('open', [file]);
}

main().catch((e: unknown) => {
  console.error(`\nError: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
