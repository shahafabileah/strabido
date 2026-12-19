// Strabido Alexa skill: "Alexa, tell grocery helper to add milk and eggs."
//
// Runs as an AWS Lambda "Event" function (Node.js), triggered by the Alexa Skills Kit.
// Paste this whole file over the function's index.mjs and fill in the four values
// below. It does what the iPhone shortcut does: swaps the voice account's saved login
// for a sign-in token, then adds one task per item to the list through Firestore's
// REST API. The app
// fills in the task's other fields and gives it a place at the top (src/logic/tasks.ts).
//
// Plain Node with no dependencies (only `https`), so there's nothing to install.

import https from 'node:https';

// ----- Fill these in ------------------------------------------------------------------
// The voice account's saved login (refresh token), from `npm run voice:setup` or the
// first box of the iPhone shortcut. Treat it like a password.
const SAVED_LOGIN = 'PASTE THE SAVED LOGIN HERE';
// The list's id: the part after /l/ in the app's address bar when the list is open.
const LIST_ID = 'PASTE THE LIST ID HERE';
// What Alexa calls the list, and who the tasks are "added by".
const LIST_NAME = 'Groceries';
const ADDED_BY = 'PASTE THE VOICE ACCOUNT EMAIL HERE';
// ---------------------------------------------------------------------------------------

// Public by design (same as src/firebaseConfig.ts). Access comes from the saved login.
const API_KEY = 'AIzaSyDLyFUPDtgxwYia99KaP7cXLiW1qV-alUE';
const PROJECT = 'strabido';
// The API key only accepts requests from the app's website, so say we're from there.
const APP_URL = 'https://strabido.web.app';

/** "milk, eggs and bread." → ["Milk", "Eggs", "Bread"] */
export function splitItems(spoken) {
  return String(spoken || '')
    .split(/(?:\s*(?:,|\.|\band\b)\s*)+/i)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1));
}

/** "Milk", "Milk and eggs", "Milk, eggs and bread" */
export function sayList(items) {
  const lower = items.map((s) => s.toLowerCase());
  if (lower.length <= 1) return lower.join('');
  return `${lower.slice(0, -1).join(', ')} and ${lower[lower.length - 1]}`;
}

/** POST and parse JSON. Rejects on a non-2xx status. */
export function httpsPost(url, body, headers) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      url,
      {
        method: 'POST',
        headers: { Referer: `${APP_URL}/`, 'Content-Length': Buffer.byteLength(body), ...headers },
        timeout: 5000,
      },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (text += c));
        res.on('end', () => {
          if (res.statusCode < 200 || res.statusCode >= 300) {
            reject(new Error(`${new URL(url).host} returned ${res.statusCode}: ${text.slice(0, 300)}`));
            return;
          }
          try {
            resolve(JSON.parse(text));
          } catch (e) {
            reject(e);
          }
        });
      },
    );
    req.on('timeout', () => req.destroy(new Error(`${new URL(url).host} timed out`)));
    req.on('error', reject);
    req.end(body);
  });
}

/** Adds the items to the list. `post` is httpsPost (swappable for tests). */
async function addItems(items, post, now = new Date()) {
  const token = await post(
    `https://securetoken.googleapis.com/v1/token?key=${API_KEY}`,
    new URLSearchParams({ grant_type: 'refresh_token', refresh_token: SAVED_LOGIN }).toString(),
    { 'Content-Type': 'application/x-www-form-urlencoded' },
  );
  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/lists/${LIST_ID}/tasks`;
  await Promise.all(
    items.map((title, i) =>
      post(
        url,
        JSON.stringify({
          fields: {
            title: { stringValue: title },
            completed: { booleanValue: false },
            // A millisecond apart, so the app stacks them like items typed one by one
            // (the last one said ends up on top).
            createdAt: { timestampValue: new Date(now.getTime() + i).toISOString() },
            createdBy: { stringValue: ADDED_BY },
          },
        }),
        { 'Content-Type': 'application/json', Authorization: `Bearer ${token.id_token}` },
      ),
    ),
  );
}

function speak(text, endSession = true, reprompt) {
  const response = { outputSpeech: { type: 'PlainText', text }, shouldEndSession: endSession };
  if (reprompt) response.reprompt = { outputSpeech: { type: 'PlainText', text: reprompt } };
  return { version: '1.0', response };
}

const HELP = `Say, for example, add milk and eggs.`;

export function createHandler(post) {
  return async function handler(event) {
    const request = (event && event.request) || {};
    if (request.type === 'LaunchRequest') {
      return speak(`What should I add to ${LIST_NAME}?`, false, HELP);
    }
    if (request.type !== 'IntentRequest') return { version: '1.0', response: {} }; // e.g. SessionEnded

    const intent = request.intent || {};
    switch (intent.name) {
      case 'AddItemIntent': {
        const items = splitItems(intent.slots && intent.slots.items && intent.slots.items.value);
        if (items.length === 0) return speak(`I didn't catch that. ${HELP}`, false, HELP);
        try {
          await addItems(items, post);
          return speak(`Added ${sayList(items)}.`);
        } catch (e) {
          console.error('Adding items failed', e);
          return speak(`Sorry, I couldn't add that to ${LIST_NAME}.`);
        }
      }
      case 'AMAZON.HelpIntent':
      case 'AMAZON.FallbackIntent':
        return speak(HELP, false, HELP);
      default: // Stop, Cancel, NavigateHome
        return speak('OK.');
    }
  };
}

export const handler = createHandler(httpsPost);
