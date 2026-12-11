import { useEffect, useRef, useState, type FormEvent } from 'react';
import { STORYLINE_COLORS, type Storyline, type StorylineColor } from '../screenplay/model';

const COLOR_NAMES: Record<StorylineColor, string> = {
  blue: 'Blue',
  orange: 'Orange',
  grey: 'Grey',
  green: 'Green',
  purple: 'Purple',
  rose: 'Rose',
  teal: 'Teal',
  ochre: 'Ochre',
};

export type StorylineDialogState =
  | { kind: 'new'; color: StorylineColor; letter: string }
  | { kind: 'edit'; storyline: Storyline; letter: string }
  | { kind: 'delete'; storyline: Storyline; letter: string; scenes: number };

export interface StorylineDialogProps {
  state: StorylineDialogState;
  onSave: (fields: Pick<Storyline, 'name' | 'description' | 'color'>) => void;
  onDelete: () => void;
  onCancel: () => void;
}

/** New storyline, edit one, or confirm deleting one. */
export function StorylineDialog({ state, onSave, onDelete, onCancel }: StorylineDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const initial = state.kind === 'new' ? null : state.storyline;
  const [name, setName] = useState(initial?.name ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [color, setColor] = useState<StorylineColor>(
    state.kind === 'new' ? state.color : state.storyline.color,
  );

  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }, []);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (state.kind === 'delete') onDelete();
    else onSave({ name: name.trim(), description: description.trim(), color });
  }

  const title =
    state.kind === 'new'
      ? `New storyline ${state.letter}`
      : state.kind === 'edit'
        ? `Storyline ${state.letter}`
        : `Delete storyline ${state.letter}?`;

  return (
    <dialog
      ref={dialog}
      className="dialog"
      aria-labelledby="storyline-title"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      <form onSubmit={submit}>
        <h2 id="storyline-title">{title}</h2>
        {state.kind === 'delete' ? (
          <p className="dialog-note">
            “{state.storyline.name || 'Untitled'}” is removed from the timeline.{' '}
            {state.scenes === 0
              ? 'No scenes are in it.'
              : state.scenes === 1
                ? 'Its one scene stays in the script, with no storyline.'
                : `Its ${state.scenes} scenes stay in the script, with no storyline.`}
          </p>
        ) : (
          <>
            <label className="dialog-field">
              <span>Name</span>
              <input
                autoFocus
                type="text"
                value={name}
                placeholder="Maya"
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label className="dialog-field">
              <span>What it’s about</span>
              <input
                type="text"
                value={description}
                placeholder="The wreck"
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>
            <fieldset className="swatches">
              <legend>Colour</legend>
              {STORYLINE_COLORS.map((c) => (
                <label key={c} className={`swatch sl-${c}`} title={COLOR_NAMES[c]}>
                  <input
                    type="radio"
                    name="storyline-color"
                    value={c}
                    checked={color === c}
                    onChange={() => setColor(c)}
                  />
                  <span className="visually-hidden">{COLOR_NAMES[c]}</span>
                </label>
              ))}
            </fieldset>
          </>
        )}
        <div className="dialog-buttons">
          <button type="button" className="button" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="submit"
            className="button button-primary"
            autoFocus={state.kind === 'delete'}
          >
            {state.kind === 'new'
              ? 'Add storyline'
              : state.kind === 'edit'
                ? 'Save'
                : 'Delete storyline'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
