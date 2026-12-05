import { useState } from 'preact/hooks';
import type { TodoList } from '../types';
import { addMember, deleteList, normEmail, removeMember, updateList } from '../data';
import { Sheet } from './Sheet';

interface Props {
  list: TodoList;
  email: string;
  onClose: () => void;
  onDeleted: () => void;
}

export function ListSettings({ list, email, onClose, onDeleted }: Props) {
  const [name, setName] = useState(list.name);
  const [newMember, setNewMember] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const isOwner = normEmail(email) === list.ownerEmail;

  const saveName = () => {
    const n = name.trim();
    if (n && n !== list.name) updateList(list.id, { name: n });
  };

  const share = (e: Event) => {
    e.preventDefault();
    const m = normEmail(newMember);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m)) {
      setMsg('Enter a valid email address.');
      return;
    }
    addMember(list.id, m);
    setNewMember('');
    setMsg(`Shared with ${m}. They'll see it after signing in with that email.`);
  };

  const remove = async () => {
    if (!confirm(`Delete "${list.name}" and all its tasks, including completed ones? This can't be undone.`)) return;
    if (!navigator.onLine) {
      setMsg('Deleting a list needs a connection.');
      return;
    }
    setDeleting(true);
    try {
      await deleteList(list.id);
      onClose();
      onDeleted();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err));
      setDeleting(false);
    }
  };

  return (
    <Sheet
      title="List settings"
      onClose={() => {
        saveName();
        onClose();
      }}
    >
      <label class="field">
        <span>Name</span>
        <input value={name} onInput={(e) => setName(e.currentTarget.value)} onBlur={saveName} />
      </label>

      <label class="check-field">
        <input
          type="checkbox"
          checked={list.addToTop !== false}
          onChange={(e) => updateList(list.id, { addToTop: e.currentTarget.checked })}
        />
        Add new tasks at the top (otherwise at the bottom)
      </label>
      <label class="check-field">
        <input
          type="checkbox"
          checked={!!list.showCreated}
          onChange={(e) => updateList(list.id, { showCreated: e.currentTarget.checked })}
        />
        Show the date each task was added
      </label>

      <h3>Shared with</h3>
      <ul class="members">
        {list.memberEmails.map((m) => (
          <li key={m}>
            <span>
              {m}
              {m === list.ownerEmail && <span class="muted"> (owner)</span>}
              {m === normEmail(email) && m !== list.ownerEmail && <span class="muted"> (you)</span>}
            </span>
            {isOwner && m !== list.ownerEmail && (
              <button class="small" onClick={() => confirm(`Stop sharing with ${m}?`) && removeMember(list.id, m)}>
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>
      {isOwner ? (
        <form class="field-row" onSubmit={share}>
          <input
            class="grow"
            type="email"
            placeholder="Their email address"
            value={newMember}
            onInput={(e) => setNewMember(e.currentTarget.value)}
          />
          <button class="small" type="submit">
            Share
          </button>
        </form>
      ) : (
        <p class="hint">Only the owner ({list.ownerEmail}) can change sharing.</p>
      )}

      {msg && <p class="msg">{msg}</p>}

      {isOwner && (
        <button class="danger" onClick={remove} disabled={deleting}>
          {deleting ? 'Deleting…' : 'Delete list'}
        </button>
      )}
    </Sheet>
  );
}
