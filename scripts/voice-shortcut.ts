// Builds the "Groceries" Apple Shortcut as a file, so nobody has to assemble it by hand.
//
// A .shortcut file is a property list of actions (the format is undocumented; the
// keys below are the ones the Shortcuts app itself writes). macOS's `plutil` turns
// our JSON into a binary plist and `shortcuts sign` signs it so iOS will import it.
//
// The saved login is NOT written into the file. The first action is a Text action
// holding a placeholder; after adding the shortcut, paste the login over it.
// (An import question would be neater, but on macOS 27 it kept asking for the login
// again instead of finishing the import.)

import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

interface Output {
  uuid: string;
  name: string;
}

type Part = string | Output | { variable: string } | 'CurrentDate';

export const LOGIN_PLACEHOLDER = 'PASTE THE SAVED LOGIN HERE';

const OBJ = '￼'; // where a variable sits inside a text field

function attachment(p: Exclude<Part, string> | 'CurrentDate') {
  if (p === 'CurrentDate') return { Type: 'CurrentDate' };
  if ('variable' in p) return { Type: 'Variable', VariableName: p.variable };
  return { Type: 'ActionOutput', OutputUUID: p.uuid, OutputName: p.name };
}

/** A text field made of plain text and variables. */
function text(...parts: (Part | 'CurrentDate')[]) {
  let s = '';
  const attachmentsByRange: Record<string, unknown> = {};
  for (const p of parts) {
    if (typeof p === 'string' && p !== 'CurrentDate') {
      s += p;
    } else {
      attachmentsByRange[`{${s.length}, 1}`] = attachment(p);
      s += OBJ;
    }
  }
  return { Value: { string: s, attachmentsByRange }, WFSerializationType: 'WFTextTokenString' };
}

/** A field that takes a single variable. */
const ref = (p: Output) => ({ Value: attachment(p), WFSerializationType: 'WFTextTokenAttachment' });

/** A key/value table, e.g. HTTP headers or a form body. */
function table(entries: [string, ReturnType<typeof text>][]) {
  return {
    Value: {
      WFDictionaryFieldValueItems: entries.map(([k, v]) => ({ WFItemType: 0, WFKey: text(k), WFValue: v })),
    },
    WFSerializationType: 'WFDictionaryFieldValue',
  };
}

const action = (id: string, params: Record<string, unknown>) => ({
  WFWorkflowActionIdentifier: `is.workflow.actions.${id}`,
  WFWorkflowActionParameters: params,
});

const out = (name: string): Output => ({ uuid: randomUUID().toUpperCase(), name });

export interface ShortcutValues {
  /** securetoken URL that swaps the saved login for a sign-in token. */
  tokenUrl: string;
  /** Firestore URL of the list's tasks collection. */
  tasksUrl: string;
  /** Recorded as "added by" on each task. */
  addedBy: string;
  listName: string;
  appUrl: string;
}

export function buildShortcut(v: ShortcutValues) {
  const login = out('Text');
  const dictated = out('Dictated Text');
  const separated = out('Updated Text');
  const trimmed = out('Updated Text');
  const items = out('Split Text');
  const tokenResponse = out('Contents of URL');
  const idToken = out('Dictionary Value');
  const now = out('Formatted Date');
  const body = out('Text');
  const loop = randomUUID().toUpperCase();

  const actions = [
    // 0. The saved login (pasted in by hand after adding the shortcut).
    action('gettext', { UUID: login.uuid, WFTextActionText: LOGIN_PLACEHOLDER }),
    // 1. Listen.
    action('dictatetext', { UUID: dictated.uuid, WFDictateTextStopListening: 'After Pause' }),
    // 2-4. "Milk, eggs and bread." → milk|eggs|bread → three items. Runs of separators
    //      collapse, and leading/trailing ones are dropped, so there are no blank items.
    action('text.replace', {
      UUID: separated.uuid,
      WFInput: text(dictated),
      WFReplaceTextFind: '(\\s*(,|\\.|\\band\\b)\\s*)+',
      WFReplaceTextReplace: '|',
      WFReplaceTextRegularExpression: true,
      WFReplaceTextCaseSensitive: false,
    }),
    action('text.replace', {
      UUID: trimmed.uuid,
      WFInput: text(separated),
      WFReplaceTextFind: '^\\|+|\\|+$',
      WFReplaceTextReplace: '',
      WFReplaceTextRegularExpression: true,
      WFReplaceTextCaseSensitive: false,
    }),
    action('text.split', {
      UUID: items.uuid,
      text: text(trimmed),
      WFTextSeparator: 'Custom',
      WFTextCustomSeparator: '|',
    }),
    // 5-6. Swap the saved login for a sign-in token (good for an hour).
    action('downloadurl', {
      UUID: tokenResponse.uuid,
      WFURL: v.tokenUrl,
      WFHTTPMethod: 'POST',
      ShowHeaders: true,
      WFHTTPHeaders: table([['Referer', text(`${v.appUrl}/`)]]),
      WFHTTPBodyType: 'Form',
      WFFormValues: table([
        ['grant_type', text('refresh_token')],
        ['refresh_token', text(login)],
      ]),
    }),
    action('getvalueforkey', {
      UUID: idToken.uuid,
      WFInput: ref(tokenResponse),
      WFDictionaryKey: 'id_token',
      WFGetDictionaryValueType: 'Value',
    }),
    // 7. "Added" time, e.g. 2026-12-18T15:05:00-08:00.
    action('format.date', {
      UUID: now.uuid,
      WFDate: text('CurrentDate'),
      WFDateFormatStyle: 'ISO 8601',
      WFISO8601IncludeTime: true,
    }),
    // 8-11. One task per item.
    action('repeat.each', { GroupingIdentifier: loop, WFControlFlowMode: 0, WFInput: ref(items) }),
    action('gettext', {
      UUID: body.uuid,
      WFTextActionText: text(
        '{"fields":{"title":{"stringValue":"',
        { variable: 'Repeat Item' },
        '"},"completed":{"booleanValue":false},"createdAt":{"timestampValue":"',
        now,
        `"},"createdBy":{"stringValue":${JSON.stringify(v.addedBy)}}}}`,
      ),
    }),
    action('downloadurl', {
      UUID: randomUUID().toUpperCase(),
      WFURL: v.tasksUrl,
      WFHTTPMethod: 'POST',
      ShowHeaders: true,
      WFHTTPHeaders: table([
        ['Authorization', text('Bearer ', idToken)],
        ['Content-Type', text('application/json')],
      ]),
      WFHTTPBodyType: 'File',
      WFRequestVariable: ref(body),
    }),
    action('repeat.each', { GroupingIdentifier: loop, WFControlFlowMode: 2, UUID: randomUUID().toUpperCase() }),
    // 12. Say what was added.
    action('notification', {
      WFNotificationActionTitle: v.listName,
      WFNotificationActionBody: text('Added: ', dictated),
      WFNotificationActionSound: false,
    }),
  ];

  return {
    WFWorkflowActions: actions,
    WFWorkflowClientVersion: '2607.0.2',
    WFWorkflowMinimumClientVersion: 900,
    WFWorkflowMinimumClientVersionString: '900',
    WFWorkflowIcon: { WFWorkflowIconStartColor: 4292093695, WFWorkflowIconGlyphNumber: 59446 },
    WFWorkflowInputContentItemClasses: ['WFStringContentItem'],
    WFWorkflowTypes: [],
    WFQuickActionSurfaces: [],
    WFWorkflowHasShortcutInputVariables: false,
  };
}

/** Writes a signed .shortcut file and returns its path. macOS only. */
export function writeShortcut(v: ShortcutValues, fileName: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'strabido-shortcut-'));
  const json = join(dir, 'unsigned.json');
  const unsigned = join(dir, 'unsigned.shortcut');
  const signed = join(dir, fileName);
  writeFileSync(json, JSON.stringify(buildShortcut(v)));
  execFileSync('plutil', ['-convert', 'binary1', json, '-o', unsigned]);
  execFileSync('shortcuts', ['sign', '--mode', 'anyone', '--input', unsigned, '--output', signed], { stdio: 'pipe' });
  return signed;
}
