import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { SceneEntry } from '../editor/scenes';
import type { Storyline } from '../screenplay/model';
import { undoOrRedo } from '../shell/shortcuts';

export interface SceneListProps {
  scenes: readonly SceneEntry[];
  /** The script's storylines: each scene shows its storyline's colour. */
  storylines: readonly Storyline[];
  /** The scene the caret is in. */
  active: string | null;
  onJump: (id: string) => void;
  /** Moves a scene before another, or to the end (null). */
  onMove: (id: string, before: string | null) => void;
  /** Cmd/Ctrl+Z and its opposite, in the list: they take back a move. */
  onUndo: () => void;
  onRedo: () => void;
}

/** How far the pointer must travel before a press becomes a drag. */
const DRAG_THRESHOLD = 4;

interface Drag {
  id: string;
  startY: number;
  moving: boolean;
}

/**
 * The scene navigator: number, storyline colour (an empty square for
 * none), heading. Click jumps to the scene; drag, or Alt+Up/Down, moves it.
 * Dragging uses pointer events: the desktop webviews don't all pass HTML drag and
 * drop to the page.
 */
export function SceneList(props: SceneListProps) {
  const { scenes, storylines, active, onJump, onMove } = props;
  const ref = useRef<HTMLOListElement>(null);
  const drag = useRef<Drag | null>(null);
  /** After a drag, the click that ends it is not a jump. */
  const dragged = useRef(false);
  const [drop, setDrop] = useState<{ id: string; before: string | null } | null>(null);
  const [focused, setFocused] = useState<string | null>(null);

  // Keep the current scene in view as the caret moves through the script.
  useEffect(() => {
    if (!active) return;
    ref.current
      ?.querySelector(`[data-scene="${CSS.escape(active)}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const colors = new Map(storylines.map((s) => [s.id, s]));

  const tabStop = scenes.some((s) => s.id === focused)
    ? focused
    : scenes.some((s) => s.id === active)
      ? active
      : (scenes[0]?.id ?? null);

  function focusScene(id: string) {
    setFocused(id);
    ref.current?.querySelector<HTMLElement>(`[data-scene="${CSS.escape(id)}"]`)?.focus();
  }

  /** Once the list has changed: the scene's row keeps focus, or the Tab stop if it has gone. */
  function keepFocus(id: string) {
    requestAnimationFrame(() => {
      const rows = ref.current;
      if (rows?.querySelector(`[data-scene="${CSS.escape(id)}"]`)) focusScene(id);
      else rows?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
    });
  }

  /** The scene the pointer is above the middle of, or null below the last one. */
  function dropTarget(y: number): string | null {
    const rows = ref.current?.querySelectorAll<HTMLElement>('[data-scene]') ?? [];
    for (const row of rows) {
      const rect = row.getBoundingClientRect();
      if (y < rect.top + rect.height / 2) return row.dataset.scene ?? null;
    }
    return null;
  }

  function onPointerDown(event: PointerEvent<HTMLButtonElement>, id: string) {
    if (event.button !== 0) return;
    drag.current = { id, startY: event.clientY, moving: false };
    dragged.current = false;
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    if (!current) return;
    if (!current.moving && Math.abs(event.clientY - current.startY) < DRAG_THRESHOLD) return;
    current.moving = true;
    // Scroll the list when dragging near its edges.
    const list = ref.current?.parentElement;
    if (list) {
      const rect = list.getBoundingClientRect();
      if (event.clientY < rect.top + 24) list.scrollBy(0, -8);
      else if (event.clientY > rect.bottom - 24) list.scrollBy(0, 8);
    }
    const before = dropTarget(event.clientY);
    setDrop((d) => (d?.id === current.id && d.before === before ? d : { id: current.id, before }));
  }

  function onPointerUp(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    drag.current = null;
    if (!current?.moving) return;
    dragged.current = true;
    setDrop(null);
    // From the pointer: in a quick drag, `drop` is still where it was a moment ago.
    onMove(current.id, dropTarget(event.clientY));
    keepFocus(current.id);
  }

  function onPointerCancel() {
    drag.current = null;
    setDrop(null);
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const scene = scenes[index]!;
    const step = undoOrRedo(event.nativeEvent);
    if (step) {
      event.preventDefault();
      if (step === 'undo') props.onUndo();
      else props.onRedo();
      keepFocus(scene.id);
      return;
    }
    if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      if (event.key === 'ArrowUp' && index > 0) onMove(scene.id, scenes[index - 1]!.id);
      if (event.key === 'ArrowDown' && index < scenes.length - 1) {
        onMove(scene.id, scenes[index + 2]?.id ?? null);
      }
      keepFocus(scene.id);
      return;
    }
    const target = {
      ArrowDown: index + 1,
      ArrowUp: index - 1,
      Home: 0,
      End: scenes.length - 1,
    }[event.key];
    if (target === undefined || event.altKey) return;
    event.preventDefault();
    const next = scenes[Math.max(0, Math.min(scenes.length - 1, target))];
    if (next) focusScene(next.id);
  }

  if (!scenes.length) {
    return <p className="scene-empty">No scenes yet. Scene headings appear here.</p>;
  }

  return (
    <ol
      ref={ref}
      className="scene-list"
      aria-label="Scenes"
      data-dragging={drop ? '' : undefined}
      data-drop-end={drop && drop.before === null ? '' : undefined}
    >
      {scenes.map((scene, index) => (
        <li key={scene.id}>
          <button
            type="button"
            className="scene-row"
            data-scene={scene.id}
            aria-current={scene.id === active ? 'location' : undefined}
            aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
            title={`${scene.heading || 'Untitled scene'}\nDrag or press Alt+↑/↓ to move`}
            tabIndex={scene.id === tabStop ? 0 : -1}
            data-drop-before={drop?.before === scene.id ? '' : undefined}
            data-moving={drop?.id === scene.id ? '' : undefined}
            onFocus={() => setFocused(scene.id)}
            onPointerDown={(event) => onPointerDown(event, scene.id)}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerCancel}
            onClick={() => {
              if (dragged.current) {
                dragged.current = false;
                return;
              }
              onJump(scene.id);
            }}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            <span className="scene-number">{scene.number}</span>
            <SceneColour storyline={scene.storyline ? colors.get(scene.storyline) : undefined} />
            <span className="scene-heading">{scene.heading || 'Untitled scene'}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

function SceneColour({ storyline }: { storyline: Storyline | undefined }) {
  return (
    <span
      className={`scene-colour sl-swatch ${storyline ? `sl-${storyline.color}` : 'sl-none'}`}
      title={storyline ? storyline.name || 'Untitled storyline' : 'No storyline'}
      aria-hidden="true"
    />
  );
}
