import { useRef, useState } from 'preact/hooks';
import type { Task } from '../types';
import { describeRecurrence, dueStatus, formatDue, formatShortDate } from '../logic/dates';
import { findLinks, hasTextBesidesLinks, linkLabel } from '../logic/links';
import { subtaskProgress } from '../logic/subtasks';

interface Props {
  task: Task;
  today: string;
  draggable: boolean;
  onToggle: (task: Task) => void;
  onOpen: (task: Task) => void;
}

export function TaskRow({ task, today, draggable, onToggle, onOpen }: Props) {
  // Brief checked state before an active task leaves the list, so the tap feels acknowledged.
  const [checking, setChecking] = useState(false);
  const checked = task.completed || checking;
  // A quick second tap must not check the same task off twice (for a repeating task
  // that would create two next occurrences). A ref, since state updates lag a tap.
  const checkingRef = useRef(false);

  const toggle = (e: Event) => {
    e.stopPropagation();
    if (!task.completed) {
      if (checkingRef.current) return;
      checkingRef.current = true;
      setChecking(true);
      setTimeout(() => onToggle(task), 180);
    } else {
      onToggle(task);
    }
  };

  const meta: preact.JSX.Element[] = [];
  const progress = subtaskProgress(task.subtasks);
  if (progress) meta.push(<span key="subtasks">{progress}</span>);
  if (task.completed && task.completedAt) {
    meta.push(<span key="done">Completed {formatShortDate(task.completedAt.toDate())}</span>);
  }
  if (task.dueDate && !task.completed) {
    const st = dueStatus(task.dueDate, today);
    meta.push(
      <span key="due" class={`due due-${st}`}>
        {formatDue(task.dueDate, today)}
      </span>,
    );
  } else if (task.dueDate && task.completed) {
    meta.push(<span key="due">Due {formatDue(task.dueDate, today)}</span>);
  }
  if (task.recurrence) {
    meta.push(
      <span key="rec" title={describeRecurrence(task.recurrence)}>
        ↻ {describeRecurrence(task.recurrence)}
      </span>,
    );
  }
  // A link in the notes opens straight from the row (e.g. an article to read).
  const links = task.notes ? findLinks(task.notes) : [];
  if (links.length) {
    meta.push(
      <a
        key="link"
        class="note-link"
        href={links[0]}
        target="_blank"
        rel="noopener noreferrer"
        title={links[0]}
        onClick={(e) => e.stopPropagation()}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1.2 1.2" />
          <path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2" />
        </svg>
        {linkLabel(links[0])}
        {links.length > 1 && <span class="more"> +{links.length - 1}</span>}
      </a>,
    );
  }
  if (task.notes && hasTextBesidesLinks(task.notes)) {
    meta.push(<span key="notes" title="Has notes">☰ Note</span>);
  }

  return (
    <li class={`task${checked ? ' is-done' : ''}`} data-id={task.id}>
      <button
        class={`check${checked ? ' checked' : ''}`}
        onClick={toggle}
        aria-label={task.completed ? 'Mark as not done' : 'Mark as done'}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="10" />
          <path d="M7.5 12.5l3 3 6-6.5" />
        </svg>
      </button>
      <div class="task-body" onClick={() => onOpen(task)}>
        <div class="task-title">{task.title || <i class="muted">Untitled</i>}</div>
        {meta.length > 0 && <div class="task-meta">{meta}</div>}
      </div>
      {draggable && (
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
      )}
    </li>
  );
}
