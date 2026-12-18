import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Task, TodoList } from '../types';
import { useActiveTasks, useCompletedTasks } from '../hooks';
import { addTask, completeTask, isUntouched, moveTask, placeNewTasks, uncompleteTask } from '../data';
import { isUnplaced } from '../logic/tasks';
import { sortOrdered } from '../logic/order';
import { formatDue } from '../logic/dates';
import { useSortable } from './useSortable';
import { TaskRow } from './TaskRow';
import { TaskDetail } from './TaskDetail';
import { ListSettings } from './ListSettings';

const PAGE = 50;

interface Props {
  list: TodoList;
  email: string;
  today: string;
  online: boolean;
  onBack: () => void;
}

export function ListView({ list, email, today, online, onBack }: Props) {
  const active = useActiveTasks(list.id);
  const [completedCount, setCompletedCount] = useState(0);
  const completed = useCompletedTasks(list.id, completedCount);
  const [openId, setOpenId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const ulRef = useRef<HTMLUListElement>(null);

  const sorted = useMemo(() => sortOrdered(active.tasks), [active.tasks]);

  useSortable(ulRef, (from, to) => moveTask(list.id, sorted, from, to));

  // Tasks added from outside the app (the voice shortcut) arrive without a place in
  // the list; give them one. Only from live data, and at most once per task, so a
  // failed write can't loop.
  const placeTried = useRef(new Set<string>());
  useEffect(() => {
    if (!active.live) return;
    const todo = active.tasks.filter((t) => isUnplaced(t) && !placeTried.current.has(t.id));
    if (todo.length === 0) return;
    placeNewTasks(list.id, active.tasks).forEach((id) => placeTried.current.add(id));
  }, [list.id, active.live, active.tasks]);

  const add = (e: Event) => {
    e.preventDefault();
    const title = draft.trim();
    if (!title) return;
    addTask(list.id, title, email, active.tasks);
    setDraft('');
  };

  const toggle = (task: Task) => {
    if (!task.completed) {
      completeTask(list.id, task);
      return;
    }
    let removeNext: string | null = null;
    if (task.nextTaskId) {
      const next = active.tasks.find((t) => t.id === task.nextTaskId);
      if (next) {
        if (isUntouched(next)) removeNext = next.id;
        else if (
          confirm(
            `The next occurrence (${next.dueDate ? formatDue(next.dueDate, today) : 'no date'}) was edited since it was created. Remove it anyway?`,
          )
        )
          removeNext = next.id;
      }
    }
    uncompleteTask(list.id, task, removeNext);
  };

  const openTask =
    (openId && (active.tasks.find((t) => t.id === openId) ?? completed.tasks.find((t) => t.id === openId))) || null;

  const shared = list.memberEmails.length > 1;

  return (
    <section class="list-view">
      <header class="list-head">
        <button class="icon back" onClick={onBack} aria-label="All lists">
          ‹
        </button>
        <h1 title={list.name}>{list.name}</h1>
        <span class="status">
          {!online ? 'Offline' : active.pending ? 'Saving…' : shared ? 'Shared' : ''}
        </span>
        <button class="icon" onClick={() => setSettingsOpen(true)} aria-label="List settings">
          ⋯
        </button>
      </header>

      <form class="add" onSubmit={add}>
        <span class="plus">+</span>
        <input
          value={draft}
          onInput={(e) => setDraft(e.currentTarget.value)}
          placeholder="Add a task"
          enterKeyHint="enter"
          autocomplete="off"
          autocorrect="on"
        />
      </form>

      <div class="scroll">
        <ul class="tasks" ref={ulRef}>
          {sorted.map((t) => (
            <TaskRow
              key={t.id}
              task={t}
              today={today}
              draggable
              onToggle={toggle}
              onOpen={(x) => setOpenId(x.id)}
            />
          ))}
        </ul>
        {active.loaded && sorted.length === 0 && <p class="empty">Nothing to do here.</p>}

        <div class="completed-section">
          {completedCount === 0 ? (
            <button class="link" onClick={() => setCompletedCount(PAGE)}>
              Show completed
            </button>
          ) : (
            <>
              <button class="link" onClick={() => setCompletedCount(0)}>
                Hide completed
              </button>
              {completed.error && <p class="msg error">Couldn't load completed tasks: {completed.error}</p>}
              <ul class="tasks done">
                {completed.tasks.map((t) => (
                  <TaskRow
                    key={t.id}
                    task={t}
                    today={today}
                    draggable={false}
                    onToggle={toggle}
                    onOpen={(x) => setOpenId(x.id)}
                  />
                ))}
              </ul>
              {completed.loaded && completed.tasks.length === 0 && <p class="empty">No completed tasks.</p>}
              {completed.tasks.length >= completedCount && (
                <button class="link" onClick={() => setCompletedCount((n) => n + PAGE)}>
                  Load more
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {openTask && <TaskDetail listId={list.id} task={openTask} onClose={() => setOpenId(null)} />}
      {settingsOpen && <ListSettings list={list} email={email} onClose={() => setSettingsOpen(false)} onDeleted={onBack} />}
    </section>
  );
}
