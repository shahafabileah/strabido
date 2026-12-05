import { useRef, useState } from 'preact/hooks';
import type { TodoList } from '../types';
import { createList } from '../data';
import { useSortable } from './useSortable';

interface Props {
  lists: TodoList[];
  loaded: boolean;
  currentId: string | null;
  email: string;
  onSelect: (id: string) => void;
  onReorder: (from: number, to: number) => void;
  onSignOut: () => void;
}

export function ListsPane({ lists, loaded, currentId, email, onSelect, onReorder, onSignOut }: Props) {
  const [draft, setDraft] = useState('');
  const ulRef = useRef<HTMLUListElement>(null);
  useSortable(ulRef, onReorder);

  const add = (e: Event) => {
    e.preventDefault();
    if (!draft.trim()) return;
    const id = createList(draft, email);
    setDraft('');
    onSelect(id);
  };

  return (
    <nav class="lists-pane">
      <header class="lists-head">
        <img src="/favicon.svg" alt="" class="logo" />
        <h1>Strabido</h1>
        <button class="link small" onClick={() => confirm(`Sign out ${email}?`) && onSignOut()}>
          Sign out
        </button>
      </header>
      <div class="scroll">
        <ul class="lists" ref={ulRef}>
          {lists.map((l) => (
            <li key={l.id} class={l.id === currentId ? 'current' : ''}>
              <button class="list-link" onClick={() => onSelect(l.id)}>
                <span class="list-name">{l.name}</span>
                {l.memberEmails.length > 1 && (
                  <span class="shared-badge" title={`Shared with ${l.memberEmails.length - 1}`}>
                    👥
                  </span>
                )}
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
          ))}
        </ul>
        {loaded && lists.length === 0 && <p class="empty">No lists yet. Create one below.</p>}
      </div>
      <form class="add new-list" onSubmit={add}>
        <span class="plus">+</span>
        <input value={draft} onInput={(e) => setDraft(e.currentTarget.value)} placeholder="New list" autocomplete="off" />
      </form>
    </nav>
  );
}
