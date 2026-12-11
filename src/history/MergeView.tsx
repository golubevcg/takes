/**
 * Bringing one branch into another: the scenes that differ, each side
 * of the one in view, and the writer's choice for it. The merge itself is worked
 * out in src/screenplay/merge.ts; the window around this applies it on Finish.
 */
import { useEffect, useRef } from 'react';
import type { ScriptEditorController } from '../editor/controller';
import { ScriptView } from '../editor/ScriptView';
import {
  decidedCount,
  defaultChoice,
  type MergeChoice,
  type MergePlan,
  type MergeScene,
} from '../screenplay/merge';
import {
  plainText,
  type ScriptBlock,
  type ScriptComment,
  type ScriptSettings,
} from '../screenplay/model';
import { BranchIcon } from '../shell/icons';
import { placeOf } from '../timeline/model';
import { layoutRow } from './compare';
import { Row } from './CompareView';

export interface MergeSide {
  name: string;
  /** "You · Today, 02:40": who wrote it last, and when. */
  when: string;
}

export interface MergeViewProps {
  plan: MergePlan;
  choices: ReadonlyMap<string, MergeChoice>;
  /** The scene in view. */
  active: string | null;
  /** The scene being combined by hand, if any. */
  combining: string | null;
  /** The branch open (being merged into) and the one coming in. */
  target: MergeSide;
  source: MergeSide;
  /** Snapshots the branch brings. */
  snapshots: number;
  /** Everything in the branch is here already. */
  nothing: boolean;
  settings: ScriptSettings;
  onActivate: (id: string) => void;
  onChoose: (id: string, choice: MergeChoice) => void;
  onCombine: (id: string) => void;
  onCombined: (id: string, blocks: ScriptBlock[]) => void;
  onCancelCombine: () => void;
  onFinish: () => void;
  onCancel: () => void;
}

/** "The Anchor": the scene's timeline title, else its place. */
function sceneTitle(scene: MergeScene): string {
  if (scene.id === '') return 'Before the first scene';
  const heading = (scene.ours ?? scene.theirs ?? [])[0];
  if (!heading || heading.type === 'comment') return 'Untitled scene';
  const text = plainText(heading.content);
  return heading.title || placeOf(text) || text || 'Untitled scene';
}

function describe(scene: MergeScene, target: string, source: string): string {
  switch (scene.kind) {
    case 'theirs':
      return `Changed only in ${source}`;
    case 'added':
      return `New in ${source}`;
    case 'moved':
      return `Moved in ${source}`;
    case 'both':
      return 'Changed on both sides';
    case 'cutTheirs':
      return scene.changedInOurs ? `Cut in ${source}, changed in ${target}` : `Cut in ${source}`;
    case 'cutOurs':
      return `Cut in ${target}, changed in ${source}`;
  }
}

function question(scene: MergeScene, target: string, source: string): string {
  switch (scene.kind) {
    case 'theirs':
      return `Changed only in ${source}, so it comes in as ${source} has it.`;
    case 'added':
      return `New in ${source}, so it comes in.`;
    case 'moved':
      return `Moved in ${source}, so it moves here too.`;
    case 'both':
      return 'Both versions changed this scene. Which do you want?';
    case 'cutTheirs':
      return `${source} cut this scene. Keep it, or cut it here too?`;
    case 'cutOurs':
      return `${target} cut this scene, and ${source} changed it. Leave it out, or bring it back?`;
  }
}

const COMMENT_LABELS: Record<ScriptComment['kind'], string> = {
  note: 'Note',
  synopsis: 'Summary',
  section: 'Section',
  boneyard: 'Cut text',
  card: 'Card',
};

/** One side of a scene, as it prints, marking what the other side hasn't got. */
function Printed({
  blocks,
  other,
  settings,
}: {
  blocks: readonly ScriptBlock[];
  other: readonly ScriptBlock[];
  settings: ScriptSettings;
}) {
  const otherKeys = new Set(other.map((b) => JSON.stringify(b)));
  // The first printed line has no blank line above it.
  const first = blocks.findIndex((b) => b.type !== 'comment');
  return (
    <div className="compare-text merge-text">
      {blocks.map((block, i) => {
        const changed = !otherKeys.has(JSON.stringify(block));
        if (block.type === 'comment') {
          const label =
            block.kind === 'section' && (block.depth ?? 1) === 1
              ? 'Act'
              : COMMENT_LABELS[block.kind];
          return (
            <p
              key={`${block.id}-${i}`}
              className="merge-comment"
              data-changed={changed || undefined}
            >
              <span>{label}</span> {block.title ? `${block.title} — ` : ''}
              {block.text}
            </p>
          );
        }
        const row = layoutRow(block, changed ? 'onlyA' : 'same', settings, i === first, null);
        return <Row key={`${block.id}-${i}`} row={row} />;
      })}
    </div>
  );
}

/** "Bring alt-ending into main". */
export function MergeView(props: MergeViewProps) {
  const { plan, choices, target, source } = props;
  const combiner = useRef<ScriptEditorController | null>(null);
  const root = useRef<HTMLElement>(null);

  // Keyboard users start at the scene in view (or Close, with nothing to bring in).
  useEffect(() => {
    const el = root.current;
    const first =
      el?.querySelector<HTMLElement>('.merge-list [aria-current]') ??
      el?.querySelector<HTMLElement>('.merge-header .button');
    first?.focus();
  }, []);
  const scene = plan.scenes.find((s) => s.id === props.active) ?? plan.scenes[0] ?? null;
  const decided = decidedCount(plan, choices);
  const total = plan.scenes.length;
  const auto = plan.scenes.filter((s) => s.auto).length;
  const choice = scene ? (choices.get(scene.id) ?? defaultChoice(scene)) : null;
  const combining = scene !== null && props.combining === scene.id;

  const summary = props.nothing
    ? `${target.name} already has everything in ${source.name}.`
    : [
        props.snapshots === 0
          ? null
          : props.snapshots === 1
            ? '1 snapshot'
            : `${props.snapshots} snapshots`,
        total === 1 ? '1 scene differs' : `${total} scenes differ`,
        `${auto} merged automatically`,
      ]
        .filter(Boolean)
        .join(' · ');

  function badge(s: MergeScene): { text: string; kind: string } {
    const c = choices.get(s.id);
    if (c) {
      const text =
        c.take === 'combined' ? 'Combined' : c.take === 'ours' ? target.name : source.name;
      return { text, kind: 'decided' };
    }
    if (s.auto) return { text: `Auto · ${source.name}`, kind: 'auto' };
    return { text: 'Choose', kind: 'choose' };
  }

  function next() {
    if (!scene) return;
    const at = plan.scenes.indexOf(scene);
    const after = [...plan.scenes.slice(at + 1), ...plan.scenes.slice(0, at)];
    const target = after.find((s) => !s.auto && !choices.has(s.id)) ?? after[0];
    if (target) props.onActivate(target.id);
  }

  const pressed = (take: MergeChoice['take']) => choice?.take === take;

  return (
    <section ref={root} className="merge" aria-label={`Bring ${source.name} into ${target.name}`}>
      <header className="merge-header">
        <BranchIcon size={22} className="merge-icon" />
        <div className="merge-heading">
          <h2>
            Bring <span className="merge-source">{source.name}</span> into{' '}
            <span className="merge-target">{target.name}</span>
          </h2>
          <p>{summary}</p>
        </div>
        <button type="button" className="button" onClick={props.onCancel}>
          {props.nothing ? 'Close' : 'Cancel'}
        </button>
        {!props.nothing && (
          <button
            type="button"
            className="button button-primary"
            disabled={decided < total || props.combining !== null}
            onClick={props.onFinish}
          >
            {total ? `Finish merge · ${decided} of ${total} decided` : 'Finish merge'}
          </button>
        )}
      </header>

      <div className="merge-body">
        <nav className="merge-list" aria-label="Changed scenes">
          <h3>Changed scenes</h3>
          <ol>
            {plan.scenes.map((s) => {
              const b = badge(s);
              return (
                <li key={s.id || 'opening'}>
                  <button
                    type="button"
                    aria-current={s === scene || undefined}
                    onClick={() => props.onActivate(s.id)}
                  >
                    <span className="merge-number">{s.number ?? ''}</span>
                    <span className="merge-scene">
                      <span className="merge-title">{sceneTitle(s)}</span>
                      <span className="merge-what">{describe(s, target.name, source.name)}</span>
                    </span>
                    <span className="merge-badge" data-kind={b.kind}>
                      {b.text}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          <div className="merge-help">
            <p>
              Scenes changed on only one side are merged for you. You only choose where both sides
              changed, or where a scene was cut.
            </p>
            <p>
              Nothing is final until you finish: the merge itself becomes a snapshot you can undo.
            </p>
          </div>
        </nav>

        <div className="merge-main">
          {scene ? (
            <>
              <div className="merge-cards">
                <article
                  className="merge-card"
                  data-side="target"
                  data-editing={combining || undefined}
                  aria-label={combining ? 'Combined version' : target.name}
                >
                  <header>
                    <span className="merge-dot" aria-hidden="true" />
                    <span className="merge-card-name">
                      {combining ? `Combined · from ${target.name}` : target.name}
                    </span>
                    <span className="merge-when">{target.when}</span>
                  </header>
                  {combining ? (
                    <div className="merge-editor">
                      <ScriptView
                        initialBlocks={
                          choice?.take === 'combined'
                            ? choice.blocks
                            : (scene.ours ?? scene.theirs ?? [])
                        }
                        onReady={(c) => (combiner.current = c)}
                        onUpdate={() => {}}
                        onEscape={props.onCancelCombine}
                      />
                    </div>
                  ) : scene.ours ? (
                    <Printed
                      blocks={scene.ours}
                      other={scene.theirs ?? []}
                      settings={props.settings}
                    />
                  ) : (
                    <p className="merge-absent">Not in {target.name}: cut here.</p>
                  )}
                </article>
                <article className="merge-card" data-side="source" aria-label={source.name}>
                  <header>
                    <span className="merge-dot" aria-hidden="true" />
                    <span className="merge-card-name">{source.name}</span>
                    <span className="merge-when">{source.when}</span>
                  </header>
                  {scene.theirs ? (
                    <Printed
                      blocks={scene.theirs}
                      other={scene.ours ?? []}
                      settings={props.settings}
                    />
                  ) : (
                    <p className="merge-absent">Not in {source.name}: cut there.</p>
                  )}
                </article>
              </div>

              <div className="merge-decide" role="group" aria-label="Decide">
                {combining ? (
                  <>
                    <p>
                      {scene.number !== null ? `Scene ${scene.number} · ` : ''}
                      Make this version what you want; {source.name}’s is beside it to copy from.
                    </p>
                    <button type="button" className="button" onClick={props.onCancelCombine}>
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="button button-primary"
                      onClick={() => {
                        const c = combiner.current;
                        if (c) props.onCombined(scene.id, c.blocks);
                      }}
                    >
                      Use this version
                    </button>
                  </>
                ) : (
                  <>
                    <p>
                      {scene.number !== null ? `Scene ${scene.number} · ` : ''}
                      {question(scene, target.name, source.name)}
                    </p>
                    <button
                      type="button"
                      className="button"
                      aria-pressed={pressed('ours')}
                      onClick={() => props.onChoose(scene.id, { take: 'ours' })}
                    >
                      Keep {target.name}
                    </button>
                    <button
                      type="button"
                      className="button"
                      aria-pressed={pressed('theirs')}
                      onClick={() => props.onChoose(scene.id, { take: 'theirs' })}
                    >
                      Take {source.name}
                    </button>
                    <button
                      type="button"
                      className="button"
                      aria-pressed={pressed('combined')}
                      onClick={() => props.onCombine(scene.id)}
                    >
                      Combine by hand…
                    </button>
                    <button
                      type="button"
                      className="merge-next"
                      onClick={next}
                      disabled={total < 2}
                    >
                      Next scene →
                    </button>
                  </>
                )}
              </div>
            </>
          ) : (
            <div className="merge-empty">
              <p>
                {props.nothing
                  ? `Nothing to bring in: ${target.name} already has everything in ${source.name}.`
                  : `No scene differs. Finish to bring in the rest of ${source.name}: its snapshots, storylines and ideas.`}
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
