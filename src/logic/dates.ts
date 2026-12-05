import type { Recurrence } from '../types';

// All due-date math works on plain "YYYY-MM-DD" strings, treated as calendar dates
// (via UTC internally), so time zones and DST can never shift a date by a day.

export function toISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function todayISO(now: Date = new Date()): string {
  return toISODate(now);
}

function parse(iso: string): { y: number; m: number; d: number } {
  const [y, m, d] = iso.split('-').map(Number);
  return { y, m, d };
}

function fromUTC(t: number): string {
  const dt = new Date(t);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(iso: string, n: number): string {
  const { y, m, d } = parse(iso);
  return fromUTC(Date.UTC(y, m - 1, d + n));
}

function daysInMonth(y: number, m: number): number {
  // m is 1-12
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Add months, landing on `anchorDay` (clamped to the length of the target month). */
export function addMonths(iso: string, n: number, anchorDay?: number): string {
  const { y, m, d } = parse(iso);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const day = Math.min(anchorDay ?? d, daysInMonth(ny, nm));
  return `${ny}-${String(nm).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function weekday(iso: string): number {
  const { y, m, d } = parse(iso);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
}

/** The due date of the next occurrence after one due on `due`. */
export function nextDueDate(due: string, rec: Recurrence): string {
  const n = Math.max(1, Math.floor(rec.interval || 1));
  switch (rec.freq) {
    case 'daily':
      return addDays(due, n);
    case 'weekdays': {
      let next = addDays(due, 1);
      while (weekday(next) === 0 || weekday(next) === 6) next = addDays(next, 1);
      return next;
    }
    case 'weekly':
      return addDays(due, 7 * n);
    case 'monthly':
      return addMonths(due, n, rec.anchorDay);
    case 'yearly':
      return addMonths(due, 12 * n, rec.anchorDay);
  }
}

export type DueStatus = 'overdue' | 'today' | 'future';

export function dueStatus(due: string, today: string = todayISO()): DueStatus {
  if (due < today) return 'overdue';
  if (due === today) return 'today';
  return 'future';
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function formatDue(due: string, today: string = todayISO()): string {
  if (due === today) return 'Today';
  if (due === addDays(today, 1)) return 'Tomorrow';
  if (due === addDays(today, -1)) return 'Yesterday';
  const { y, m, d } = parse(due);
  const base = `${DAYS[weekday(due)]}, ${MONTHS[m - 1]} ${d}`;
  return y === parse(today).y ? base : `${base}, ${y}`;
}

/** Short date for timestamps (created/completed), e.g. "Dec 4" or "Dec 4, 2019". */
export function formatShortDate(d: Date, now: Date = new Date()): string {
  const base = `${MONTHS[d.getMonth()]} ${d.getDate()}`;
  return d.getFullYear() === now.getFullYear() ? base : `${base}, ${d.getFullYear()}`;
}

export function formatDateTime(d: Date): string {
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function describeRecurrence(rec: Recurrence): string {
  const n = Math.max(1, Math.floor(rec.interval || 1));
  const unit = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' } as const;
  if (rec.freq === 'weekdays') return 'Weekdays';
  if (n === 1) return { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', yearly: 'Yearly' }[rec.freq];
  return `Every ${n} ${unit[rec.freq]}s`;
}
