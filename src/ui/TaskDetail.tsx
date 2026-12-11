import { useEffect, useRef, useState } from 'preact/hooks';
import type { RecurrenceFreq, Task } from '../types';
import { deleteTask, setDueDate, setRecurrence, updateTask } from '../data';
import { formatDateTime } from '../logic/dates';
import { splitLinks } from '../logic/links';
import { Sheet } from './Sheet';
import { Subtasks } from './Subtasks';

export function TaskDetail({ listId, task, onClose }: { listId: string; task: Task; onClose: () => void }) {
  const [title, setTitle] = useState(task.title);
  const [notes, setNotes] = useState(task.notes ?? '');
  // Notes show with clickable links until clicked, then switch to the text box.
  const [editingNotes, setEditingNotes] = useState(false);
  // Where to put the cursor when the text box opens (the clicked spot, or the end).
  const notesCaret = useRef<number | null>(null);
  const notesRef = useRef<HTMLTextAreaElement>(null);

  // Only reset local fields when a different task is opened, not on every sync.
  useEffect(() => {
    setTitle(task.title);
    setNotes(task.notes ?? '');
    setEditingNotes(false);
  }, [task.id]);

  // Grow the notes box with its content.
  useEffect(() => {
    const el = notesRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [notes, editingNotes]);

  // Focus the text box once it replaces the read-only view.
  useEffect(() => {
    const el = notesRef.current;
    if (!editingNotes || !el || document.activeElement === el) return;
    const at = notesCaret.current ?? el.value.length;
    el.focus();
    el.setSelectionRange(at, at);
  }, [editingNotes]);

  const editNotes = (caret: number | null) => {
    notesCaret.current = caret;
    setEditingNotes(true);
  };

  const saveText = () => {
    const patch: { title?: string; notes?: string | null } = {};
    const t = title.trim();
    if (t && t !== task.title) patch.title = t;
    const n = notes.trim() ? notes : null;
    if (n !== task.notes) patch.notes = n;
    if (Object.keys(patch).length) updateTask(listId, task.id, patch);
  };

  const close = () => {
    saveText();
    onClose();
  };

  const freq: RecurrenceFreq | '' = task.recurrence?.freq ?? '';
  const interval = task.recurrence?.interval ?? 1;

  const changeFreq = (v: string) => {
    if (!v) setRecurrence(listId, task, null);
    else setRecurrence(listId, task, { freq: v as RecurrenceFreq, interval: v === 'weekdays' ? 1 : interval });
  };
  const changeInterval = (v: string) => {
    const n = Math.max(1, Math.min(99, Math.floor(Number(v) || 1)));
    if (task.recurrence) setRecurrence(listId, task, { ...task.recurrence, interval: n });
  };

  const remove = () => {
    if (confirm(`Delete "${task.title}"?`)) {
      deleteTask(listId, task.id);
      onClose();
    }
  };

  return (
    <Sheet title={task.completed ? 'Completed task' : 'Task'} onClose={close}>
      <label class="field">
        <span>Title</span>
        <input
          value={title}
          onInput={(e) => setTitle(e.currentTarget.value)}
          onBlur={saveText}
          onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
        />
      </label>

      <Subtasks key={task.id} listId={listId} taskId={task.id} subtasks={task.subtasks ?? []} />

      {editingNotes || !notes.trim() ? (
        <label class="field">
          <span>Notes</span>
          <textarea
            ref={notesRef}
            rows={3}
            value={notes}
            placeholder="Add a note"
            onInput={(e) => setNotes(e.currentTarget.value)}
            onFocus={() => setEditingNotes(true)}
            onBlur={() => {
              saveText();
              setEditingNotes(false);
            }}
          />
        </label>
      ) : (
        <div class="field">
          <span>Notes</span>
          <NotesView notes={notes} onEdit={editNotes} />
        </div>
      )}

      <div class="field-row">
        <label class="field grow">
          <span>Due date</span>
          <input
            type="date"
            value={task.dueDate ?? ''}
            onChange={(e) => setDueDate(listId, task, e.currentTarget.value || null)}
          />
        </label>
        {task.dueDate && (
          <button
            class="small"
            onClick={() =>
              (!task.recurrence || confirm('Clearing the due date also stops this task from repeating. Continue?')) &&
              setDueDate(listId, task, null)
            }
          >
            Clear
          </button>
        )}
      </div>

      <div class="field-row">
        <label class="field grow">
          <span>Repeat</span>
          <select value={freq} onChange={(e) => changeFreq(e.currentTarget.value)}>
            <option value="">Doesn't repeat</option>
            <option value="daily">Daily</option>
            <option value="weekdays">Weekdays</option>
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
            <option value="yearly">Yearly</option>
          </select>
        </label>
        {freq && freq !== 'weekdays' && (
          <label class="field interval">
            <span>Every</span>
            <input
              type="number"
              min={1}
              max={99}
              inputMode="numeric"
              value={interval}
              onChange={(e) => changeInterval(e.currentTarget.value)}
            />
          </label>
        )}
      </div>
      {freq && (
        <p class="hint">Checking this off creates the next one. Un-checking removes it again.</p>
      )}

      <dl class="facts">
        <dt>Created</dt>
        <dd>
          {formatDateTime(task.createdAt.toDate())}
          {task.createdBy ? ` by ${task.createdBy}` : ''}
        </dd>
        {task.completedAt && (
          <>
            <dt>Completed</dt>
            <dd>{formatDateTime(task.completedAt.toDate())}</dd>
          </>
        )}
      </dl>

      <button class="danger" onClick={remove}>
        Delete task
      </button>
    </Sheet>
  );
}

/** Notes as text with clickable links. Clicking anywhere but a link starts editing. */
function NotesView({ notes, onEdit }: { notes: string; onEdit: (caret: number | null) => void }) {
  const ref = useRef<HTMLDivElement>(null);

  const click = (e: MouseEvent) => {
    const el = ref.current;
    if (!el || (e.target as Element).closest('a')) return;
    // Let a drag-to-select finish without jumping into the text box.
    const sel = getSelection();
    if (sel && !sel.isCollapsed && el.contains(sel.anchorNode)) return;
    onEdit(caretOffsetAt(el, e.clientX, e.clientY));
  };

  const keyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' || e.target !== ref.current) return;
    e.preventDefault();
    onEdit(null);
  };

  return (
    <div
      ref={ref}
      class="notes-view"
      tabIndex={0}
      title="Click to edit"
      onClick={click}
      onKeyDown={keyDown}
    >
      {splitLinks(notes).map((p, i) =>
        p.url ? (
          <a key={i} href={p.url} target="_blank" rel="noopener noreferrer">
            {p.text}
          </a>
        ) : (
          p.text
        ),
      )}
    </div>
  );
}

/** The character offset in `root`'s text under a point, so editing starts where the user clicked. */
function caretOffsetAt(root: HTMLElement, x: number, y: number): number | null {
  let node: Node | null = null;
  let offset = 0;
  const pos = document.caretPositionFromPoint?.(x, y);
  const range = pos ? null : document.caretRangeFromPoint?.(x, y);
  if (pos) {
    node = pos.offsetNode;
    offset = pos.offset;
  } else if (range) {
    node = range.startContainer;
    offset = range.startOffset;
  }
  if (!node || !root.contains(node)) return null;
  const before = document.createRange();
  before.setStart(root, 0);
  before.setEnd(node, offset);
  return before.toString().length;
}
