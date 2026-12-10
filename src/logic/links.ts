// Finds web links in a task's notes so they can be shown as clickable links.
// Notes stay plain text; this only decides how they're displayed.

/** A run of note text. `url` is set when the run is a link (and equals `text`). */
export interface NotePart {
  text: string;
  url?: string;
}

const URL_RE = /\bhttps?:\/\/[^\s<>"]+/gi;

/** Punctuation that usually ends the sentence, not the link: "see https://x.com/a." */
const TRAILING = /[.,;:!?'"*]/;
const CLOSERS: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

function count(s: string, ch: string): number {
  return s.split(ch).length - 1;
}

/** Drops trailing punctuation, keeping closing brackets the link itself opened (Wikipedia-style). */
function trimUrl(raw: string): string {
  let url = raw;
  for (;;) {
    const last = url.slice(-1);
    const opener = CLOSERS[last];
    if (TRAILING.test(last)) url = url.slice(0, -1);
    else if (opener && count(url, opener) < count(url, last)) url = url.slice(0, -1);
    else return url;
  }
}

function isValidUrl(s: string): boolean {
  try {
    return Boolean(new URL(s).hostname);
  } catch {
    return false;
  }
}

/** Splits notes into plain-text and link parts, in order. Joining every `text` gives back the notes. */
export function splitLinks(notes: string): NotePart[] {
  const parts: NotePart[] = [];
  let pos = 0;
  for (const m of notes.matchAll(URL_RE)) {
    const url = trimUrl(m[0]);
    if (!isValidUrl(url)) continue;
    if (m.index > pos) parts.push({ text: notes.slice(pos, m.index) });
    parts.push({ text: url, url });
    pos = m.index + url.length;
  }
  if (pos < notes.length) parts.push({ text: notes.slice(pos) });
  return parts;
}

/** Every link in the notes, in order. */
export function findLinks(notes: string): string[] {
  return splitLinks(notes).flatMap((p) => (p.url ? [p.url] : []));
}

/** True when the notes hold something besides links and whitespace. */
export function hasTextBesidesLinks(notes: string): boolean {
  return splitLinks(notes).some((p) => !p.url && p.text.trim());
}

/** Short label for a link: its site name without "www.", e.g. "wsvincent.com". */
export function linkLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}
