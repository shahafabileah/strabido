import { useEffect, useRef, useState } from 'preact/hooks';
import type { RecurrenceFreq, Task } from '../types';
import { deleteTask, setDueDate, setRecurrence, updateTask } from '../data';
import { formatDateTime } from '../logic/dates';
import { Sheet } from './Sheet';
import { Subtasks } from './Subtasks';

export function TaskDetail({ listId, task, onClose }: { listId: string; task: Task; onClose: () => void }) {
  const [title, setTitle] = useState(task.title);
  const [notes, setNotes] = useState(task.notes ?? '');
  const notesRef = useRef<HTMLTextAreaElement>(null);

  // Only reset local fields when a different task is opened, not on every sync.
  useEffect(() => {
    setTitle(task.title);
    setNotes(task.notes ?? '');
  }, [task.id]);

  // Grow the notes box with its content.
  useEffect(() => {
    const el = notesRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [notes]);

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

      <label class="field">
        <span>Notes</span>
        <textarea
          ref={notesRef}
          rows={3}
          value={notes}
          placeholder="Add a note"
          onInput={(e) => setNotes(e.currentTarget.value)}
          onBlur={saveText}
        />
      </label>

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
