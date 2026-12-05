import { useState } from 'preact/hooks';
import type { Task } from '../types';
import { describeRecurrence, dueStatus, formatDue, formatShortDate } from '../logic/dates';

interface Props {
  task: Task;
  today: string;
  showCreated: boolean;
  draggable: boolean;
  onToggle: (task: Task) => void;
  onOpen: (task: Task) => void;
}

export function TaskRow({ task, today, showCreated, draggable, onToggle, onOpen }: Props) {
  // Brief checked state before an active task leaves the list, so the tap feels acknowledged.
  const [checking, setChecking] = useState(false);
  const checked = task.completed || checking;

  const toggle = (e: Event) => {
    e.stopPropagation();
    if (!task.completed) {
      setChecking(true);
      setTimeout(() => onToggle(task), 180);
    } else {
      onToggle(task);
    }
  };

  const meta: preact.JSX.Element[] = [];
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
  if (task.notes) meta.push(<span key="notes" title="Has notes">☰ Note</span>);
  if (showCreated && task.createdAt) {
    meta.push(<span key="created">Added {formatShortDate(task.createdAt.toDate())}</span>);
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
