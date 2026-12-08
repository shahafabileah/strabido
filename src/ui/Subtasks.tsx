import { useEffect, useRef, useState } from 'preact/hooks';
import type { Subtask } from '../types';
import { newId, setSubtasks } from '../data';
import { addSubtask, editSubtask, moveSubtask, removeSubtask, toggleSubtask } from '../logic/subtasks';
import { useSortable } from './useSortable';

/** The subtask checklist inside the task sheet. Key it by task id. */
export function Subtasks({ listId, taskId, subtasks }: { listId: string; taskId: string; subtasks: Subtask[] }) {
  // Every change rewrites the whole array. Build each change on the last array we
  // wrote, not on props, so two quick changes (e.g. a blur-save then a tap on a
  // checkbox) don't undo each other before the cache sync re-renders us.
  const latest = useRef(subtasks);
  const seen = useRef(subtasks);
  if (seen.current !== subtasks) {
    seen.current = subtasks;
    latest.current = subtasks;
  }
  const change = (fn: (list: Subtask[]) => Subtask[]) => {
    const next = fn(latest.current);
    if (next === latest.current) return;
    latest.current = next;
    setSubtasks(listId, taskId, next);
  };

  const ulRef = useRef<HTMLUListElement>(null);
  useSortable(ulRef, (from, to) => change((l) => moveSubtask(l, from, to)));

  const [draft, setDraft] = useState('');
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const commitDraft = () => {
    change((l) => addSubtask(l, newId(), draftRef.current));
    draftRef.current = ''; // a blur right after Enter must not add it twice
  };
  const addDraft = () => {
    commitDraft();
    setDraft('');
  };
  // Closing the sheet doesn't always blur the input (iOS), so keep a typed draft.
  useEffect(() => commitDraft, []);

  return (
    <div class="field">
      <span>Subtasks</span>
      <ul class="subtasks" ref={ulRef}>
        {subtasks.map((s) => (
          <SubtaskRow
            key={s.id}
            subtask={s}
            onToggle={() => change((l) => toggleSubtask(l, s.id))}
            onEdit={(text) => change((l) => editSubtask(l, s.id, text))}
            onRemove={() => change((l) => removeSubtask(l, s.id))}
          />
        ))}
      </ul>
      <form
        class="subtask-add"
        onSubmit={(e) => {
          e.preventDefault();
          addDraft();
        }}
      >
        <span class="plus">+</span>
        <input
          value={draft}
          placeholder="Add a subtask"
          enterKeyHint="enter"
          autocomplete="off"
          onInput={(e) => setDraft(e.currentTarget.value)}
          onBlur={addDraft}
        />
      </form>
    </div>
  );
}

interface RowProps {
  subtask: Subtask;
  onToggle: () => void;
  onEdit: (text: string) => void;
  onRemove: () => void;
}

function SubtaskRow({ subtask, onToggle, onEdit, onRemove }: RowProps) {
  const [text, setText] = useState(subtask.text);
  const textRef = useRef(text);
  textRef.current = text;
  const editRef = useRef(onEdit);
  editRef.current = onEdit;

  // Pick up edits synced from elsewhere.
  useEffect(() => setText(subtask.text), [subtask.text]);
  // Save an unsaved edit if the sheet closes without a blur (iOS).
  useEffect(() => () => editRef.current(textRef.current), []);

  return (
    <li class={`subtask${subtask.done ? ' is-done' : ''}`}>
      <button
        type="button"
        class={`check${subtask.done ? ' checked' : ''}`}
        onClick={onToggle}
        aria-label={subtask.done ? 'Mark subtask as not done' : 'Mark subtask as done'}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="10" />
          <path d="M7.5 12.5l3 3 6-6.5" />
        </svg>
      </button>
      <input
        class="subtask-text"
        value={text}
        enterKeyHint="done"
        onInput={(e) => setText(e.currentTarget.value)}
        onBlur={() => {
          onEdit(text);
          if (!text.trim()) setText(subtask.text);
        }}
        onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
      />
      <button type="button" class="subtask-remove" onClick={onRemove} aria-label="Delete subtask">
        ×
      </button>
      <span class="drag-handle" aria-label="Drag to reorder">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="9" cy="6" r="1.6" />
          <circle cx="15" cy="6" r="1.6" />
          <circle cx="9" cy="12" r="1.6" />
          <circle cx="15" cy="12" r="1.6" />
          <circle cx="9" cy="18" r="1.6" />
          <circle cx="15" cy="18" r="1.6" />
        </svg>
      </span>
    </li>
  );
}
