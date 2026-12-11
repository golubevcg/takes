import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronIcon, CloseIcon } from './icons';

export interface FindQueryValue {
  text: string;
  caseSensitive: boolean;
}

export interface FindBarProps {
  /** Text to start with: the selection, when Find opened over one. */
  initial: string;
  /** Matches so far; null before anything is typed. */
  result: { count: number; current: number } | null;
  /** Lets the window put the focus back in the Find field (Cmd/Ctrl+F again). */
  focusRef: { current: (() => void) | null };
  onFind: (query: FindQueryValue | null) => void;
  onNext: (direction: 1 | -1) => void;
  onReplace: (text: string) => void;
  onReplaceAll: (text: string) => void;
  onClose: () => void;
}

/**
 * Find and replace, at the top right of the page: Enter finds the next match, Shift+Enter the
 * previous one; in Replace, Enter replaces the current match. Esc closes.
 */
export function FindBar({
  initial,
  result,
  focusRef,
  onFind,
  onNext,
  onReplace,
  onReplaceAll,
  onClose,
}: FindBarProps) {
  const [text, setText] = useState(initial);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [replacement, setReplacement] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const replaceInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    focusRef.current = () => {
      input.current?.focus();
      input.current?.select();
    };
    focusRef.current();
    return () => {
      focusRef.current = null;
    };
  }, [focusRef]);

  // Finding follows every change of the text or of Match case.
  const find = useRef(onFind);
  useEffect(() => {
    find.current = onFind;
  });
  useEffect(() => {
    find.current(text ? { text, caseSensitive } : null);
  }, [text, caseSensitive]);

  function onKeyDown(event: KeyboardEvent, field: 'find' | 'replace') {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (field === 'find') onNext(event.shiftKey ? -1 : 1);
      else if (event.ctrlKey || event.metaKey) onReplaceAll(replacement);
      else onReplace(replacement);
    }
  }

  const count = !result
    ? ''
    : result.count === 0
      ? 'No results'
      : `${result.current + 1} of ${result.count}`;
  const none = !result?.count;

  return (
    <div
      className="find-bar"
      role="search"
      aria-label="Find and replace"
      onKeyDown={(event) => {
        // Esc closes from anywhere in the bar, a button as well as a field.
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
    >
      <div className="find-row">
        <button
          type="button"
          className="find-toggle"
          aria-label="Replace"
          aria-expanded={replacing}
          title="Replace"
          onClick={() => setReplacing(!replacing)}
        >
          <ChevronIcon size={14} />
        </button>
        <input
          ref={input}
          type="text"
          aria-label="Find"
          placeholder="Find"
          value={text}
          spellCheck={false}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => onKeyDown(e, 'find')}
        />
        <button
          type="button"
          className="find-option"
          aria-label="Match case"
          aria-pressed={caseSensitive}
          title="Match case"
          onClick={() => setCaseSensitive(!caseSensitive)}
        >
          Aa
        </button>
        <span className="find-count" aria-live="polite">
          {count}
        </span>
        <button
          type="button"
          className="find-button"
          aria-label="Previous match"
          title="Previous match (Shift+Enter)"
          disabled={none}
          onClick={() => onNext(-1)}
        >
          <ChevronIcon size={14} className="find-up" />
        </button>
        <button
          type="button"
          className="find-button"
          aria-label="Next match"
          title="Next match (Enter)"
          disabled={none}
          onClick={() => onNext(1)}
        >
          <ChevronIcon size={14} className="find-down" />
        </button>
        <button
          type="button"
          className="find-button"
          aria-label="Close find"
          title="Close (Esc)"
          onClick={onClose}
        >
          <CloseIcon size={14} />
        </button>
      </div>
      {replacing && (
        <div className="find-row">
          <input
            ref={replaceInput}
            type="text"
            aria-label="Replace with"
            placeholder="Replace with"
            value={replacement}
            spellCheck={false}
            onChange={(e) => setReplacement(e.target.value)}
            onKeyDown={(e) => onKeyDown(e, 'replace')}
          />
          <button
            type="button"
            className="button"
            disabled={none}
            // The buttons turn off with the last match: the focus stays in the bar.
            onClick={() => {
              onReplace(replacement);
              replaceInput.current?.focus();
            }}
          >
            Replace
          </button>
          <button
            type="button"
            className="button"
            disabled={none}
            onClick={() => {
              onReplaceAll(replacement);
              replaceInput.current?.focus();
            }}
          >
            Replace all
          </button>
        </div>
      )}
    </div>
  );
}
