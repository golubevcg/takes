import { useRef, useState, type KeyboardEvent } from 'react';
import type { SceneFields } from '../editor/scenes';
import type { Idea, Storyline } from '../screenplay/model';
import {
  formatLength,
  pageRange,
  placeOf,
  storylineLetter,
  storylineName,
  type TimelineItem,
} from './model';

export interface TimelineDetailsProps {
  item: TimelineItem | null;
  idea: Idea | null;
  storylines: readonly Storyline[];
  /** A scene's fields are shown for editing ("Edit card"); a card's always are. */
  editing: boolean;
  onEdit: (editing: boolean) => void;
  onFields: (id: string, fields: SceneFields) => void;
  onIdeaText: (id: string, text: string) => void;
  onGoToScene: (id: string) => void;
  onWriteScene: (id: string) => void;
  onDeleteIdea: (id: string) => void;
  /** Escape in a field: back to the selected block. */
  onLeave: () => void;
}

/** The selected block's details, beside the timeline. */
export function TimelineDetails(props: TimelineDetailsProps) {
  const { item, idea, storylines } = props;

  if (idea) {
    return (
      <aside className="timeline-details" aria-label="Idea">
        <p className="details-kind">Idea · not placed yet</p>
        <Field
          key={idea.id}
          label="Idea"
          value={idea.text}
          multiline
          onCommit={(text) => text.trim() && props.onIdeaText(idea.id, text.trim())}
          onLeave={props.onLeave}
        />
        <p className="details-note">Drag it into a storyline’s row to place it in the script.</p>
        <div className="details-buttons">
          <button type="button" className="button" onClick={() => props.onDeleteIdea(idea.id)}>
            Delete idea
          </button>
        </div>
      </aside>
    );
  }

  if (!item) {
    return (
      <aside className="timeline-details" aria-label="Details">
        <p className="details-empty">Select a scene to see its details.</p>
      </aside>
    );
  }

  const storyline = storylines.find((s) => s.id === item.storyline) ?? null;
  const index = storyline ? storylines.indexOf(storyline) : -1;
  const color = storyline ? `sl-${storyline.color}` : 'sl-none';
  const where = storyline
    ? `${storylineLetter(index)} · ${storyline.name || 'Untitled'}`
    : 'No storyline';
  const card = item.kind === 'card';
  const kind = card ? 'Card' : `Scene ${item.number}`;
  const fields = card || props.editing;
  const commit = (f: SceneFields) => props.onFields(item.id, f);

  return (
    <aside className="timeline-details" aria-label={card ? 'Card' : 'Scene'}>
      <p className="details-kind">
        <span className={`sl-swatch ${color}`} aria-hidden="true" />
        {kind} · {where}
      </p>
      {card ? (
        <p className="details-heading" data-placeholder="">
          INT./EXT. — [LOCATION] — [TIME]
        </p>
      ) : (
        <p className="details-heading">{item.heading || 'Untitled scene'}</p>
      )}
      {fields ? (
        <>
          <Field
            key={`${item.id}-title`}
            label="Title"
            value={item.title ?? ''}
            placeholder={placeOf(item.heading) || (card ? 'New card' : `Scene ${item.number}`)}
            onCommit={(title) => commit({ title })}
            onLeave={props.onLeave}
          />
          <Field
            key={`${item.id}-summary`}
            label="Synopsis"
            value={item.summary}
            placeholder="Type a one-line synopsis…"
            multiline
            onCommit={(summary) => commit({ summary })}
            onLeave={props.onLeave}
          />
          <label className="details-field">
            <span>Storyline</span>
            <select
              value={item.storyline ?? ''}
              onChange={(e) => commit({ storyline: e.target.value || null })}
            >
              {storylines.map((s) => (
                <option key={s.id} value={s.id}>
                  {storylineName(storylines, s.id)}
                </option>
              ))}
              <option value="">No storyline</option>
            </select>
          </label>
        </>
      ) : (
        <p className="details-summary" data-empty={item.summary ? undefined : ''}>
          {item.summary || 'No synopsis yet.'}
        </p>
      )}
      {!card && (
        <p className="details-pages">
          <span>{pageRange(item)}</span>
          <span>{formatLength(item.length)}</span>
        </p>
      )}
      {card && (
        <p className="details-note">
          Not in the script yet. Choose “Write this scene” and an empty scene heading is added to
          the script at this point, with your synopsis as a note.
        </p>
      )}
      <div className="details-buttons">
        {card ? (
          <button
            type="button"
            className="button button-primary"
            onClick={() => props.onWriteScene(item.id)}
          >
            Write this scene
          </button>
        ) : (
          <>
            <button
              type="button"
              className="button button-primary"
              onClick={() => props.onGoToScene(item.id)}
            >
              Go to scene
            </button>
            <button
              type="button"
              className="button"
              aria-pressed={props.editing}
              onClick={() => props.onEdit(!props.editing)}
            >
              {props.editing ? 'Done' : 'Edit card'}
            </button>
          </>
        )}
      </div>
    </aside>
  );
}

interface FieldProps {
  label: string;
  value: string;
  placeholder?: string;
  multiline?: boolean;
  onCommit: (value: string) => void;
  onLeave: () => void;
}

/**
 * A text field that changes the script when it's done with (Enter, or leaving it):
 * one undoable step per edit, not per keystroke. Escape puts it back.
 */
function Field({ label, value, placeholder, multiline, onCommit, onLeave }: FieldProps) {
  /** What is being typed; null when not editing (the field shows `value`). */
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);

  function commit() {
    if (cancelled.current) {
      cancelled.current = false;
      return;
    }
    if (draft !== null && draft.trim() !== value.trim()) onCommit(draft);
    setDraft(null);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) {
    // Keys typed here aren't the timeline's (arrows, Delete, undo in the script).
    event.stopPropagation();
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (draft !== null && draft.trim() !== value.trim()) onCommit(draft);
      setDraft(null);
      cancelled.current = true;
      onLeave();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      cancelled.current = true;
      setDraft(null);
      onLeave();
    }
  }

  const shared = {
    value: draft ?? value,
    placeholder,
    onFocus: () => {
      cancelled.current = false;
      setDraft(value);
    },
    onChange: (e: { target: { value: string } }) => setDraft(e.target.value.replace(/\n/g, ' ')),
    onBlur: commit,
    onKeyDown,
  };

  return (
    <label className="details-field">
      <span>{label}</span>
      {multiline ? <textarea rows={3} {...shared} /> : <input type="text" {...shared} />}
    </label>
  );
}
