import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ScriptBlock } from '../screenplay/model';
import { chooseSuggestion, type AutocompleteState } from './autocomplete';
import { ScriptEditorController, type EditorSnapshot } from './controller';
import type { BlockChange } from './convert';

export interface ScriptViewProps {
  /** The script to show when the editor is created; later loads go through the controller. */
  initialBlocks: readonly ScriptBlock[];
  onReady: (controller: ScriptEditorController | null) => void;
  onUpdate: (snapshot: EditorSnapshot) => void;
  /** Every edit, as a window of blocks, for the document store. */
  onChange?: (change: BlockChange) => void;
  onEscape?: () => void;
  /** Take the focus when the editor is created (not while something else is being named). */
  autoFocus?: boolean;
}

interface Suggestions {
  state: AutocompleteState;
  controller: ScriptEditorController;
  /** Relative to the editor mount. */
  position: { left: number; top: number };
}

/** Mounts the ProseMirror editor and draws its suggestion list. */
export function ScriptView({
  initialBlocks,
  onReady,
  onUpdate,
  onChange,
  onEscape,
  autoFocus = true,
}: ScriptViewProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const [suggestions, setSuggestions] = useState<Suggestions | null>(null);
  // Keep the latest callbacks without recreating the editor.
  const callbacks = useRef({ onReady, onUpdate, onChange, onEscape, initialBlocks, autoFocus });
  useLayoutEffect(() => {
    callbacks.current = { onReady, onUpdate, onChange, onEscape, initialBlocks, autoFocus };
  });

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    let created: ScriptEditorController | null = null;
    const controller = new ScriptEditorController(editor, {
      blocks: callbacks.current.initialBlocks,
      onUpdate: (snapshot) => {
        const ac = snapshot.autocomplete;
        const container = mountRef.current;
        if (ac.active && created && container) {
          // Just below the start of the word being completed.
          const coords = created.view.coordsAtPos(ac.from);
          const rect = container.getBoundingClientRect();
          const position = { left: coords.left - rect.left - 9, top: coords.bottom - rect.top + 4 };
          setSuggestions({ state: ac, controller: created, position });
        } else {
          setSuggestions(null);
        }
        callbacks.current.onUpdate(snapshot);
      },
      onChange: (change) => callbacks.current.onChange?.(change),
      onEscape: () => callbacks.current.onEscape?.(),
    });
    created = controller;
    callbacks.current.onReady(controller);
    if (callbacks.current.autoFocus) controller.focus();
    return () => {
      callbacks.current.onReady(null);
      controller.destroy();
    };
  }, []);

  return (
    <div ref={mountRef} className="script-mount">
      {/* ProseMirror owns this element and everything inside it. */}
      <div ref={editorRef} />
      {suggestions && <SuggestionList suggestions={suggestions} />}
    </div>
  );
}

function SuggestionList({ suggestions }: { suggestions: Suggestions }) {
  const { state, controller, position } = suggestions;
  return (
    <ul
      id="autocomplete-list"
      className="autocomplete"
      role="listbox"
      aria-label="Suggestions"
      style={position}
      // Keep the caret in the script.
      onMouseDown={(event) => event.preventDefault()}
    >
      {state.items.map((item, i) => (
        <li
          key={item}
          id={`autocomplete-${i}`}
          role="option"
          aria-selected={i === state.index}
          onClick={() => chooseSuggestion(controller.view, i)}
        >
          {item}
        </li>
      ))}
    </ul>
  );
}
