import { useEffect, useLayoutEffect, useRef } from 'react';
import type { NoteChange } from './convert';
import { NoteEditorController, type NoteSnapshot } from './controller';
import type { NoteBlock } from './model';

export interface NoteViewProps {
  /** The note to show when the editor is created; later loads go through the controller. */
  initialBlocks: readonly NoteBlock[];
  onReady: (controller: NoteEditorController | null) => void;
  onUpdate: (snapshot: NoteSnapshot) => void;
  /** Every edit, as a window of blocks, for the document store. */
  onChange?: (change: NoteChange) => void;
  onEscape?: () => void;
  /** Take the focus when the editor is created (not while something else is being named). */
  autoFocus?: boolean;
}

/** Mounts the ProseMirror note editor. */
export function NoteView({
  initialBlocks,
  onReady,
  onUpdate,
  onChange,
  onEscape,
  autoFocus = true,
}: NoteViewProps) {
  const editorRef = useRef<HTMLDivElement>(null);
  // Keep the latest callbacks without recreating the editor.
  const callbacks = useRef({ onReady, onUpdate, onChange, onEscape, initialBlocks, autoFocus });
  useLayoutEffect(() => {
    callbacks.current = { onReady, onUpdate, onChange, onEscape, initialBlocks, autoFocus };
  });

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const controller = new NoteEditorController(editor, {
      blocks: callbacks.current.initialBlocks,
      onUpdate: (snapshot) => callbacks.current.onUpdate(snapshot),
      onChange: (change) => callbacks.current.onChange?.(change),
      onEscape: () => callbacks.current.onEscape?.(),
    });
    callbacks.current.onReady(controller);
    if (callbacks.current.autoFocus) controller.focus();
    return () => {
      callbacks.current.onReady(null);
      controller.destroy();
    };
  }, []);

  // ProseMirror owns this element and everything inside it.
  return <div ref={editorRef} className="note-mount" />;
}
