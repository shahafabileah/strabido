import type { Recurrence, Subtask } from '../types';
import { todayISO } from './dates';

// Turns Microsoft To Do tasks (as returned by Microsoft Graph) into Strabido task
// fields. Pure functions only: fetching and writing live in scripts/import-mstodo.ts.

// ----- Microsoft Graph shapes (only the fields we read) ----------------------------

/** A wall-clock time plus the zone it's in, e.g. { dateTime: "2026-12-10T08:00:00.0000000", timeZone: "UTC" }. */
export interface GraphDateTime {
  dateTime: string;
  timeZone: string;
}

export interface GraphPattern {
  type: 'daily' | 'weekly' | 'absoluteMonthly' | 'relativeMonthly' | 'absoluteYearly' | 'relativeYearly' | string;
  interval?: number;
  daysOfWeek?: string[];
  dayOfMonth?: number;
  month?: number;
  index?: string;
}

export interface GraphChecklistItem {
  id: string;
  displayName: string;
  isChecked: boolean;
}

export interface GraphTask {
  id: string;
  title?: string;
  body?: { content?: string; contentType?: string };
  status?: string;
  importance?: string;
  createdDateTime?: string;
  completedDateTime?: GraphDateTime | null;
  dueDateTime?: GraphDateTime | null;
  recurrence?: { pattern?: GraphPattern } | null;
  isReminderOn?: boolean;
  hasAttachments?: boolean;
  categories?: string[];
  checklistItems?: GraphChecklistItem[];
}

export interface GraphList {
  id: string;
  displayName: string;
  isOwner?: boolean;
  isShared?: boolean;
  wellknownListName?: string;
}

// ----- Dates -------------------------------------------------------------------------

const UTC_ZONES = new Set(['utc', 'etc/utc', 'gmt', 'etc/gmt', 'coordinated universal time']);
const isUTC = (zone: string) => UTC_ZONES.has(zone.trim().toLowerCase());

/** "2026-12-10T08:00:00.0000000" (UTC) → Date. Other zones are read as UTC too (off by hours at most). */
export function graphInstant(dt: GraphDateTime): Date {
  return new Date(dt.dateTime.slice(0, 19) + 'Z');
}

/**
 * The calendar date a To Do due date means, as "YYYY-MM-DD". To Do due dates have no
 * time of day, but they arrive as a UTC time that is midnight *somewhere*, and which
 * midnight varies even within one list:
 * - Your midnight now: Jan 1 in California (winter) is "2027-01-01T08:00:00".
 * - Your midnight in the other half of the year: a monthly task set up in summer
 *   keeps Pacific Daylight midnight, "2027-01-01T07:00:00", which is 11 PM Dec 31 in
 *   winter. Likewise for tasks created while you were in another time zone.
 * - Midnight UTC, "2027-01-01T00:00:00", on the next occurrence To Do creates when
 *   you check off a repeating task.
 * So: midnight UTC is taken as a plain date (in zones far east of UTC it is closer to
 * the next local midnight), and anything else is rounded to the nearest midnight in
 * your zone.
 */
export function graphLocalDate(dt: GraphDateTime, timeZone: string): string {
  if (!isUTC(dt.timeZone) || /T00:00(:00(\.0*)?)?$/.test(dt.dateTime)) return dt.dateTime.slice(0, 10);
  const nearestMidnight = new Date(graphInstant(dt).getTime() + 12 * 60 * 60 * 1000);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(nearestMidnight);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

// ----- Notes -------------------------------------------------------------------------

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** Plain text from a To Do note (which may be HTML). Empty → null. */
export function noteText(body: GraphTask['body']): string | null {
  let s = body?.content ?? '';
  if (body?.contentType?.toLowerCase() === 'html') {
    s = s
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|h\d)>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e: string) => {
        if (e[0] === '#') {
          const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
          return Number.isFinite(code) ? String.fromCodePoint(code) : m;
        }
        return ENTITIES[e.toLowerCase()] ?? m;
      });
  }
  s = s
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return s || null;
}

// ----- Repeats -----------------------------------------------------------------------

const DAY_ORDER = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/**
 * Strabido repeats from the due date, every N days/weeks/months/years (or weekdays).
 * To Do patterns that need more than that ("Tue and Thu", "2nd Monday") come back as
 * the closest Strabido repeat plus a note saying what changed.
 */
export function mapRecurrence(
  p: GraphPattern,
  dueDate: string,
): { recurrence: Recurrence | null; note?: string } {
  const n = Math.max(1, Math.floor(p.interval || 1));
  const every = (unit: string) => (n === 1 ? `every ${unit}` : `every ${n} ${unit}s`);
  const dueDay = Number(dueDate.slice(8, 10));
  const days = (p.daysOfWeek ?? []).map((d) => d.toLowerCase()).filter((d) => DAY_ORDER.includes(d));
  const dayNames = [...new Set(days)].sort((a, b) => DAY_ORDER.indexOf(a) - DAY_ORDER.indexOf(b)).map(cap);
  const nth = p.index ?? 'first';

  switch (p.type) {
    case 'daily':
      return { recurrence: { freq: 'daily', interval: n } };
    case 'weekly': {
      const set = new Set(days);
      const weekdays = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];
      if (n === 1 && set.size === 5 && weekdays.every((d) => set.has(d))) {
        return { recurrence: { freq: 'weekdays', interval: 1 } };
      }
      const recurrence: Recurrence = { freq: 'weekly', interval: n };
      if (set.size <= 1) return { recurrence };
      return {
        recurrence,
        note: `repeats on ${dayNames.join(', ')} in To Do; imported as ${every('week')} from the due date`,
      };
    }
    case 'absoluteMonthly':
      return { recurrence: { freq: 'monthly', interval: n, anchorDay: p.dayOfMonth || dueDay } };
    case 'relativeMonthly':
      return {
        recurrence: { freq: 'monthly', interval: n, anchorDay: dueDay },
        note: `repeats on the ${nth} ${dayNames.join('/')} of the month in To Do; imported as ${every('month')} on day ${dueDay}`,
      };
    case 'absoluteYearly':
      return { recurrence: { freq: 'yearly', interval: n, anchorDay: p.dayOfMonth || dueDay } };
    case 'relativeYearly':
      return {
        recurrence: { freq: 'yearly', interval: n, anchorDay: dueDay },
        note: `repeats on the ${nth} ${dayNames.join('/')} of a month in To Do; imported as ${every('year')} on its due date`,
      };
    default:
      return { recurrence: null, note: `repeat type "${p.type}" isn't supported; imported without repeating` };
  }
}

// ----- Tasks -------------------------------------------------------------------------

/** Strabido fields for one To Do task (ids, sort keys and timestamps are added by the caller). */
export interface ImportedTask {
  importedFrom: string;
  title: string;
  notes: string | null;
  createdAt: Date;
  completed: boolean;
  completedAt: Date | null;
  dueDate: string | null;
  recurrence: Recurrence | null;
  subtasks: Subtask[];
  /** Things To Do had that Strabido can't hold, or that changed on the way in. */
  warnings: string[];
  /** To Do features with no Strabido equivalent, dropped: 'starred', 'reminder', … */
  dropped: string[];
}

export interface MapOptions {
  /** IANA zone the due dates are read in, e.g. "America/Los_Angeles". */
  timeZone: string;
  /** Id generator for subtasks. */
  newId: () => string;
  /** For tests. */
  now?: Date;
}

export const isCompleted = (t: GraphTask) => t.status === 'completed';

export function mapTask(t: GraphTask, opts: MapOptions): ImportedTask {
  const now = opts.now ?? new Date();
  const completed = isCompleted(t);
  const warnings: string[] = [];
  const dropped: string[] = [];

  let dueDate = t.dueDateTime?.dateTime ? graphLocalDate(t.dueDateTime, opts.timeZone) : null;

  // Completed occurrences don't repeat in Strabido: the open occurrence carries the
  // series. Keeping it here would spawn a duplicate if you un-check and re-check it.
  let recurrence: Recurrence | null = null;
  const pattern = t.recurrence?.pattern;
  if (pattern && !completed) {
    if (!dueDate) {
      dueDate = todayISO(now);
      warnings.push('repeats but had no due date; due date set to today');
    }
    const r = mapRecurrence(pattern, dueDate);
    recurrence = r.recurrence;
    if (r.note) warnings.push(r.note);
  }

  if (t.importance === 'high') dropped.push('starred');
  if (t.isReminderOn) dropped.push('reminder');
  if (t.hasAttachments) dropped.push('attachments');
  if (t.categories?.length) dropped.push('categories');

  const completedAt = completed
    ? t.completedDateTime?.dateTime
      ? graphInstant(t.completedDateTime)
      : now
    : null;

  return {
    importedFrom: t.id,
    title: t.title?.trim() || '(untitled)',
    notes: noteText(t.body),
    createdAt: t.createdDateTime ? new Date(t.createdDateTime) : now,
    completed,
    completedAt,
    dueDate,
    recurrence,
    subtasks: (t.checklistItems ?? [])
      .filter((c) => c.displayName?.trim())
      .map((c) => ({ id: opts.newId(), text: c.displayName.trim(), done: !!c.isChecked })),
    warnings,
    dropped,
  };
}

/**
 * The order imported tasks go into the list, top first. The To Do API doesn't expose
 * your hand-sorted order, so open tasks go newest first (where Strabido puts new
 * tasks), followed by completed ones, most recently completed first.
 */
export function importOrder(tasks: ImportedTask[]): ImportedTask[] {
  const t = (d: Date | null) => d?.getTime() ?? 0;
  return [...tasks].sort((a, b) => {
    if (a.completed !== b.completed) return a.completed ? 1 : -1;
    return a.completed ? t(b.completedAt) - t(a.completedAt) : t(b.createdAt) - t(a.createdAt);
  });
}
