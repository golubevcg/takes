import { useEffect, useRef, useState, type FormEvent } from 'react';

export interface BranchDialogProps {
  /** "New branch", "Rename branch". */
  title: string;
  /** What happens, under the title. */
  note: string;
  /** The name to start from (renaming). */
  initial?: string;
  /** The button: "Start branch", "Rename". */
  action: string;
  /** Why a name won't do (taken, empty, "main"), or null. */
  problem: (name: string) => string | null;
  /** Resolves once done; rejects with a message. */
  onSubmit: (name: string) => Promise<void>;
  onCancel: () => void;
}

/** "New branch…" and "Rename…": a name for a version of the script to write in. */
export function BranchDialog({
  title,
  note,
  initial = '',
  action,
  problem,
  onSubmit,
  onCancel,
}: BranchDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }, []);

  // Only say what's wrong once something was typed.
  const issue = name.trim() ? problem(name) : null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    const why = problem(name);
    if (why) return setError(why);
    setBusy(true);
    try {
      await onSubmit(name.trim());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  const message = issue ?? error;
  return (
    <dialog
      ref={dialog}
      className="dialog"
      aria-labelledby="branch-title"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      <form onSubmit={(event) => void submit(event)}>
        <h2 id="branch-title">{title}</h2>
        <p className="dialog-note">{note}</p>
        <label className="dialog-field">
          <span>Name</span>
          <input
            autoFocus
            type="text"
            value={name}
            placeholder="alt-ending"
            aria-invalid={!!issue || undefined}
            aria-describedby={message ? 'branch-problem' : undefined}
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
          />
        </label>
        {message && (
          <p id="branch-problem" className="dialog-problem" role="alert">
            {message}
          </p>
        )}
        <div className="dialog-buttons">
          <button type="button" className="button" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="submit"
            className="button button-primary"
            disabled={busy || !name.trim() || !!issue}
          >
            {action}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export interface CombineDialogProps {
  /** How many points are combined, and the newest snapshot's name to start from. */
  count: number;
  name: string;
  onCombine: (name: string) => void;
  onCancel: () => void;
}

/** "Combine into one": the name of the one snapshot a run of points becomes. */
export function CombineDialog({ count, name: initial, onCombine, onCancel }: CombineDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(initial);

  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="dialog"
      aria-labelledby="combine-title"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onCombine(name);
        }}
      >
        <h2 id="combine-title">Combine {count} points into one</h2>
        <p className="dialog-note">
          The list shows one snapshot instead, at the newest of them. Every edit is still kept.
        </p>
        <label className="dialog-field">
          <span>Name</span>
          <input autoFocus type="text" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="dialog-buttons">
          <button type="button" className="button" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="button button-primary">
            Combine
          </button>
        </div>
      </form>
    </dialog>
  );
}
