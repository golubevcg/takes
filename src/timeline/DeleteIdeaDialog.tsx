import { useEffect, useRef } from 'react';

/** Asks before deleting an idea: ideas have no undo, only an earlier version brings one back. */
export function DeleteIdeaDialog(props: {
  text: string;
  onDelete: () => void;
  onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="dialog"
      aria-labelledby="delete-idea-title"
      onCancel={(event) => {
        event.preventDefault();
        props.onCancel();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          props.onDelete();
        }}
      >
        <h2 id="delete-idea-title">Delete this idea?</h2>
        <p className="dialog-note">“{props.text}”</p>
        <div className="dialog-buttons">
          <button type="button" className="button" onClick={props.onCancel}>
            Cancel
          </button>
          <button type="submit" className="button button-primary" autoFocus>
            Delete idea
          </button>
        </div>
      </form>
    </dialog>
  );
}
