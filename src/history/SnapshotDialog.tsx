import { useEffect, useRef, useState, type FormEvent } from 'react';

export interface SnapshotDialogProps {
  /** The number "Mark as Draft N" would give. */
  nextDraft: number;
  /** What is being kept, when it isn't now: "Edited · Today, 14:05–15:20". */
  of: string | null;
  onSave: (name: string, draft: boolean) => void;
  onCancel: () => void;
}

/** "Save snapshot…": a name, and optionally a draft number. */
export function SnapshotDialog({ nextDraft, of, onSave, onCancel }: SnapshotDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState('');
  const [draft, setDraft] = useState(false);

  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }, []);

  function submit(event: FormEvent) {
    event.preventDefault();
    onSave(name, draft);
  }

  return (
    <dialog
      ref={dialog}
      className="dialog"
      aria-labelledby="snapshot-title"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      <form onSubmit={submit}>
        <h2 id="snapshot-title">Save snapshot</h2>
        {of && <p className="dialog-note">Keeps {of} as a snapshot.</p>}
        <label className="dialog-field">
          <span>Name</span>
          <input
            autoFocus
            type="text"
            value={name}
            placeholder="Tightened cold open"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="dialog-check">
          <input type="checkbox" checked={draft} onChange={(e) => setDraft(e.target.checked)} />
          <span>Mark as Draft {nextDraft}</span>
        </label>
        <div className="dialog-buttons">
          <button type="button" className="button" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="button button-primary">
            Save snapshot
          </button>
        </div>
      </form>
    </dialog>
  );
}
