import type { ReactNode } from 'react';
import type { TextRun } from '../screenplay/model';
import { isListType, listNumbers, type NoteBlock } from './model';

function Run({ run }: { run: TextRun }) {
  let node: ReactNode = run.text;
  if (run.underline) node = <u>{node}</u>;
  if (run.italic) node = <em>{node}</em>;
  if (run.bold) node = <strong>{node}</strong>;
  return node;
}

/** A note drawn read-only, as the editor draws it: for looking at an earlier version. */
export function NoteStatic({ blocks }: { blocks: readonly NoteBlock[] }) {
  const numbers = listNumbers(blocks);
  return (
    <div className="note-text note-static" aria-label="Note text (earlier version)">
      {blocks.map((block, i) => {
        const Tag = block.type === 'heading' ? 'h1' : block.type === 'subheading' ? 'h2' : 'p';
        const number = numbers[i];
        return (
          <Tag
            key={block.id}
            className={`note-block note-${block.type}`}
            data-indent={isListType(block.type) ? String(block.indent ?? 0) : undefined}
            data-number={number ? `${number}.` : undefined}
          >
            {block.content.map((run, k) => (
              <Run key={k} run={run} />
            ))}
          </Tag>
        );
      })}
    </div>
  );
}
