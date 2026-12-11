/**
 * Scenes in the editor, for the scene navigator and the timeline. Everything
 * the timeline shows lives in the script itself, so it moves, saves, undoes and
 * compares with the script:
 *
 * - a scene is a heading and what follows it; its storyline and short title are
 *   attributes of the heading, and its summary is a synopsis right after the heading
 *   (Fountain's "= …");
 * - a card is a scene planned on the timeline and not written yet: a non-printing
 *   comment where the scene will go;
 * - an act starts at a section of depth 1 (Fountain's "# Act One").
 *
 * A scene (or card) runs to the next heading, card or section, so moving scenes
 * leaves act breaks where they are. What comes before the first scene stays put.
 * Every change here is one undoable step.
 */
import { closeHistory } from 'prosemirror-history';
import type { Node as PMNode } from 'prosemirror-model';
import { TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import { schema } from './schema';

export interface SceneEntry {
  /** The heading's id. */
  id: string;
  /** 1-based, in script order. */
  number: number;
  heading: string;
  /** The storyline's id, if the scene has one. */
  storyline: string | null;
}

/** What the timeline shows, in script order. */
export type TimelineEntry =
  | {
      kind: 'scene';
      id: string;
      number: number;
      heading: string;
      /** The short title set on the timeline, if any. */
      title: string | null;
      summary: string;
      storyline: string | null;
    }
  | {
      kind: 'card';
      id: string;
      title: string | null;
      summary: string;
      storyline: string | null;
    }
  | { kind: 'act'; id: string; name: string };

/** Fields of a scene or card the timeline edits; absent fields stay as they are. */
export interface SceneFields {
  title?: string | null;
  storyline?: string | null;
  summary?: string;
}

const isHeading = (node: PMNode) => node.type.name === 'sceneHeading';
const isComment = (node: PMNode, kind?: string) =>
  node.type.name === 'comment' && (kind === undefined || node.attrs.kind === kind);
const isCard = (node: PMNode) => isComment(node, 'card');
const isSection = (node: PMNode) => isComment(node, 'section');
/** Sections of depth 1 are acts; deeper ones (sequences) only end scenes. */
const isAct = (node: PMNode) => isSection(node) && ((node.attrs.depth as number | null) ?? 1) <= 1;
/** Where one scene ends and the next thing on the timeline begins. */
const isBoundary = (node: PMNode) => isHeading(node) || isCard(node) || isSection(node);

interface Range {
  id: string;
  node: PMNode;
  /** Index among the document's top-level nodes. */
  index: number;
  from: number;
  to: number;
}

/** Headings, cards and sections, each with what belongs to it (sections: only themselves). */
function ranges(doc: PMNode): Range[] {
  const out: Range[] = [];
  doc.forEach((node, pos, index) => {
    if (!isBoundary(node)) return;
    const last = out.at(-1);
    if (last && !isSection(last.node)) last.to = pos;
    out.push({ id: node.attrs.id as string, node, index, from: pos, to: pos + node.nodeSize });
  });
  const last = out.at(-1);
  if (last && !isSection(last.node)) last.to = doc.content.size;
  return out;
}

/** A top-level node by id. */
function find(doc: PMNode, id: string): { node: PMNode; pos: number; index: number } | null {
  let found: { node: PMNode; pos: number; index: number } | null = null;
  doc.forEach((node, pos, index) => {
    if (!found && node.attrs.id === id) found = { node, pos, index };
  });
  return found;
}

/** The synopsis that is a scene's summary: right after its heading, past other comments only. */
function summaryOf(doc: PMNode, headingIndex: number): { node: PMNode; pos: number } | null {
  let pos = 0;
  for (let i = 0; i <= headingIndex; i++) pos += doc.child(i).nodeSize;
  for (let i = headingIndex + 1; i < doc.childCount; i++) {
    const node = doc.child(i);
    if (!isComment(node) || isBoundary(node)) return null;
    if (isComment(node, 'synopsis')) return { node, pos };
    pos += node.nodeSize;
  }
  return null;
}

export function sceneEntries(doc: PMNode): SceneEntry[] {
  const scenes: SceneEntry[] = [];
  doc.forEach((node) => {
    if (!isHeading(node)) return;
    scenes.push({
      id: node.attrs.id as string,
      number: scenes.length + 1,
      heading: node.textContent,
      storyline: (node.attrs.storyline as string | null) ?? null,
    });
  });
  return scenes;
}

export function timelineEntries(doc: PMNode): TimelineEntry[] {
  const entries: TimelineEntry[] = [];
  let number = 0;
  doc.forEach((node, _pos, index) => {
    const id = node.attrs.id as string;
    if (isHeading(node)) {
      number++;
      entries.push({
        kind: 'scene',
        id,
        number,
        heading: node.textContent,
        title: (node.attrs.title as string | null) || null,
        summary: (summaryOf(doc, index)?.node.attrs.text as string | undefined) ?? '',
        storyline: (node.attrs.storyline as string | null) || null,
      });
    } else if (isCard(node)) {
      entries.push({
        kind: 'card',
        id,
        title: (node.attrs.title as string | null) || null,
        summary: node.attrs.text as string,
        storyline: (node.attrs.storyline as string | null) || null,
      });
    } else if (isAct(node)) {
      entries.push({ kind: 'act', id, name: node.attrs.text as string });
    }
  });
  return entries;
}

/** The same as isOutline (screenplay/summary.ts), on the editor's document. */
export function isOutlineDoc(doc: PMNode): boolean {
  let planned = false;
  for (let i = 0; i < doc.childCount; i++) {
    const node = doc.child(i);
    if (isComment(node)) {
      const text = (node.attrs.text as string).trim();
      if (isCard(node) || (isComment(node, 'synopsis') && text)) planned = true;
      continue;
    }
    if (!node.textContent.trim()) continue;
    if (!isHeading(node) && node.type.name !== 'transition') return false;
  }
  return planned;
}

/** Whether two scene lists show the same thing (so the navigator needn't redraw). */
export function sameScenes(a: readonly SceneEntry[], b: readonly SceneEntry[]): boolean {
  return (
    a.length === b.length &&
    a.every((s, i) => {
      const o = b[i]!;
      return s.id === o.id && s.heading === o.heading && s.storyline === o.storyline;
    })
  );
}

/** Where the scene's heading starts, or null if there is no such scene. */
export function scenePosition(doc: PMNode, id: string): number | null {
  const found = find(doc, id);
  return found && isHeading(found.node) ? found.pos : null;
}

/**
 * Moves the scene or card `id` (with everything up to the next heading, card or
 * section) to just before `before` (a heading, card or section), or to the end for
 * null, and sets `fields` on it (a drag into another storyline's row). A moved scene
 * gets the caret. Null when nothing would change.
 */
export function moveSceneTransaction(
  state: EditorState,
  id: string,
  before: string | null,
  fields: SceneFields = {},
): Transaction | null {
  const tr = state.tr;
  moveIn(tr, id, before);
  setFieldsIn(tr, id, fields);
  return tr.docChanged ? closeHistory(tr) : null;
}

function moveIn(tr: Transaction, id: string, before: string | null): void {
  const all = ranges(tr.doc);
  const scene = all.find((r) => r.id === id && !isSection(r.node));
  if (!scene) return;
  const target = before === null ? tr.doc.content.size : all.find((r) => r.id === before)?.from;
  if (target === undefined || (target >= scene.from && target <= scene.to)) return;
  const content = tr.doc.slice(scene.from, scene.to).content;
  tr.delete(scene.from, scene.to);
  const at = tr.mapping.map(target);
  tr.insert(at, content);
  if (isHeading(scene.node)) tr.setSelection(TextSelection.create(tr.doc, at + 1));
}

/** Sets a scene's or card's storyline, title or summary. Null when nothing changes. */
export function setSceneFieldsTransaction(
  state: EditorState,
  id: string,
  fields: SceneFields,
): Transaction | null {
  const tr = state.tr;
  setFieldsIn(tr, id, fields);
  return tr.docChanged ? closeHistory(tr) : null;
}

function setFieldsIn(tr: Transaction, id: string, fields: SceneFields): void {
  const found = find(tr.doc, id);
  if (!found || !(isHeading(found.node) || isCard(found.node))) return;
  const { node, pos, index } = found;
  const attrs = { ...node.attrs };
  if (fields.title !== undefined) attrs.title = fields.title?.trim() || null;
  if (fields.storyline !== undefined) attrs.storyline = fields.storyline || null;
  const summary = fields.summary?.trim();
  if (isCard(node) && summary !== undefined) attrs.text = summary;
  if (Object.keys(attrs).some((k) => attrs[k] !== node.attrs[k])) {
    tr.setNodeMarkup(pos, undefined, attrs);
  }
  if (isHeading(node) && summary !== undefined) {
    const current = summaryOf(tr.doc, index);
    if (current && !summary) {
      tr.delete(current.pos, current.pos + current.node.nodeSize);
    } else if (current && current.node.attrs.text !== summary) {
      tr.setNodeMarkup(current.pos, undefined, { ...current.node.attrs, text: summary });
    } else if (!current && summary) {
      tr.insert(pos + node.nodeSize, comment('synopsis', summary));
    }
  }
}

function comment(kind: string, text: string, attrs: Record<string, unknown> = {}): PMNode {
  return schema.nodes.comment!.create({ kind, text, ...attrs });
}

/** Where a new card or act goes: before `before`, or at the end. */
function insertionPoint(doc: PMNode, before: string | null): number | null {
  if (before === null) return doc.content.size;
  return find(doc, before)?.pos ?? null;
}

export interface NewCard {
  id: string;
  title: string | null;
  summary: string;
  storyline: string | null;
}

/** A card (a scene planned, not written) before `before`, or at the end. */
export function insertCardTransaction(
  state: EditorState,
  card: NewCard,
  before: string | null,
): Transaction | null {
  const at = insertionPoint(state.doc, before);
  if (at === null) return null;
  const node = comment('card', card.summary.trim(), {
    id: card.id,
    title: card.title?.trim() || null,
    storyline: card.storyline,
  });
  return closeHistory(state.tr.insert(at, node));
}

/**
 * "Write this scene": the card becomes an empty scene heading where it was, keeping
 * its id, storyline and title, with its summary as the scene's synopsis. The caret
 * goes into the heading.
 */
export function writeCardTransaction(state: EditorState, id: string): Transaction | null {
  const found = find(state.doc, id);
  if (!found || !isCard(found.node)) return null;
  const { node, pos } = found;
  const heading = schema.nodes.sceneHeading!.create({
    id,
    storyline: node.attrs.storyline as string | null,
    title: node.attrs.title as string | null,
  });
  const summary = (node.attrs.text as string).trim();
  const nodes = summary ? [heading, comment('synopsis', summary)] : [heading];
  const tr = state.tr.replaceWith(pos, pos + node.nodeSize, nodes);
  tr.setSelection(TextSelection.create(tr.doc, pos + 1));
  return closeHistory(tr);
}

/** Removes a card or an act break. */
export function removeTimelineItemTransaction(state: EditorState, id: string): Transaction | null {
  const found = find(state.doc, id);
  if (!found || !(isCard(found.node) || isSection(found.node))) return null;
  return closeHistory(state.tr.delete(found.pos, found.pos + found.node.nodeSize));
}

/** Starts an act (a section of depth 1) just before the scene or card `before`. */
export function insertActTransaction(
  state: EditorState,
  act: { id: string; name: string },
  before: string,
): Transaction | null {
  const at = insertionPoint(state.doc, before);
  if (at === null) return null;
  return closeHistory(
    state.tr.insert(at, comment('section', act.name.trim(), { id: act.id, depth: 1 })),
  );
}

export function renameActTransaction(
  state: EditorState,
  id: string,
  name: string,
): Transaction | null {
  const found = find(state.doc, id);
  const text = name.trim();
  if (!found || !isSection(found.node) || !text || found.node.attrs.text === text) return null;
  return closeHistory(state.tr.setNodeMarkup(found.pos, undefined, { ...found.node.attrs, text }));
}
